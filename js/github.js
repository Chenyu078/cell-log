(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CellGitHub = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function bytesToBase64(bytes) {
    var binary = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    var clean = String(b64 || "").replace(/\s+/g, "");
    var binary = atob(clean);
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }

  function utf8ToBase64(text) {
    return bytesToBase64(new TextEncoder().encode(text));
  }

  function base64ToUtf8(b64) {
    return new TextDecoder().decode(base64ToBytes(b64));
  }

  function ApiError(status, message, apiMessage) {
    var error = new Error(message);
    error.name = "ApiError";
    error.status = status;
    error.apiMessage = apiMessage || "";
    return error;
  }

  function explainStatus(status, apiMessage) {
    if (status === 401) return "令牌无效或已过期。请用新令牌重新生成 data/editor.enc.json。";
    if (status === 403) return "令牌不能写这个仓库。请确认它有本仓库 Contents 的读和写权限。";
    if (status === 404) return "找不到仓库或 data/log.json。请核对 log.json 里的 repository。";
    if (status === 409) return "保存冲突，重试后仍然失败，请再试一次。";
    var extra = apiMessage ? " " + apiMessage : "";
    return "保存失败（" + status + "）。" + extra;
  }

  function contentsUrl(owner, repo, path) {
    return (
      "https://api.github.com/repos/" +
      encodeURIComponent(owner) +
      "/" +
      encodeURIComponent(repo) +
      "/contents/" +
      path
    );
  }

  function authHeaders(token) {
    return {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  async function readError(response) {
    var apiMessage = "";
    try {
      var body = await response.json();
      if (body && body.message) apiMessage = String(body.message);
    } catch (err) {
      apiMessage = "";
    }
    return ApiError(response.status, explainStatus(response.status, apiMessage), apiMessage);
  }

  async function readLog(options) {
    var fetchImpl = options.fetchImpl || fetch;
    var path = options.path || "data/log.json";
    var response = await fetchImpl(contentsUrl(options.owner, options.repo, path), {
      headers: authHeaders(options.token),
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw await readError(response);
    var file = await response.json();
    return {
      sha: file.sha,
      data: JSON.parse(base64ToUtf8(file.content || "")),
    };
  }

  async function commitLog(options) {
    var fetchImpl = options.fetchImpl || fetch;
    var maxAttempts = options.maxAttempts || 4;
    var path = options.path || "data/log.json";
    var now = options.now;
    if (!now) {
      now = function () {
        if (globalThis.CellLog && globalThis.CellLog.shanghaiISO) return globalThis.CellLog.shanghaiISO();
        return new Date().toISOString();
      };
    }
    var url = contentsUrl(options.owner, options.repo, path);
    var lastError = null;

    for (var attempt = 1; attempt <= maxAttempts; attempt += 1) {
      var got = await fetchImpl(url, {
        headers: authHeaders(options.token),
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!got.ok) throw await readError(got);
      var file = await got.json();
      var current = JSON.parse(base64ToUtf8(file.content || ""));
      // Re-apply this edit onto the file we just fetched, so a 409 keeps the other person's changes.
      var next = options.mutate(current);
      if (!next || typeof next !== "object") throw new Error("保存内容无效");
      next.updatedAt = now();
      var encoded = utf8ToBase64(JSON.stringify(next, null, 2) + "\n");
      var put = await fetchImpl(url, {
        method: "PUT",
        headers: Object.assign({ "Content-Type": "application/json" }, authHeaders(options.token)),
        referrerPolicy: "no-referrer",
        body: JSON.stringify({
          message: options.message,
          content: encoded,
          sha: file.sha,
        }),
      });
      if (put.status === 409 && attempt < maxAttempts) {
        lastError = await readError(put);
        continue;
      }
      if (!put.ok) throw await readError(put);
      return { data: next, attempts: attempt };
    }

    throw lastError || ApiError(409, explainStatus(409));
  }

  return {
    utf8ToBase64: utf8ToBase64,
    base64ToUtf8: base64ToUtf8,
    explainStatus: explainStatus,
    readLog: readLog,
    commitLog: commitLog,
  };
});
