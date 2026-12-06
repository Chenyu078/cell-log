const assert = require("node:assert/strict");
const test = require("node:test");
const github = require("../js/github.js");
const log = require("../js/log.js");

function githubBase64(value) {
  const raw = Buffer.from(value, "utf8").toString("base64");
  return raw.replace(/.{60}/g, "$&\n");
}

function jsonResponse(body, status) {
  const code = status || 200;
  return {
    ok: code >= 200 && code < 300,
    status: code,
    json: async function () {
      return body;
    },
  };
}

test("utf-8 base64 round trip", function () {
  const text = "皿 9 传 36，80–90%\n";
  assert.equal(github.base64ToUtf8(github.utf8ToBase64(text)), text);
});

test("409 refetch reapplies the edit onto the newer file", async function () {
  const first = { updatedAt: "2026-12-05", cultures: [], events: [], plans: [] };
  const second = {
    updatedAt: "2026-12-06T01:00:00+08:00",
    cultures: [],
    events: [{ id: "evt-other", date: "2026-12-06", cultureId: "hrcec", type: "观察", vessel: "皿", description: "别人先写的" }],
    plans: [],
  };
  let gets = 0;
  let puts = 0;
  const fetchImpl = async function (url, options) {
    assert.equal(options.headers.Authorization, "Bearer test-token");
    assert.equal(url, "https://api.github.com/repos/Chenyu078/cell-log/contents/data/log.json");
    if (!options.method || options.method === "GET") {
      gets += 1;
      const body = gets === 1 ? first : second;
      return jsonResponse({
        sha: gets === 1 ? "sha-a" : "sha-b",
        content: githubBase64(JSON.stringify(body)),
        encoding: "base64",
      });
    }
    puts += 1;
    const sent = JSON.parse(options.body);
    assert.equal(sent.branch, undefined);
    if (puts === 1) {
      assert.equal(sent.sha, "sha-a");
      return jsonResponse({ message: "sha conflict" }, 409);
    }
    assert.equal(sent.sha, "sha-b");
    const decoded = JSON.parse(Buffer.from(sent.content, "base64").toString("utf8"));
    assert.equal(decoded.updatedAt, "2026-12-06T12:00:00+08:00");
    assert.equal(decoded.events.length, 2);
    assert.equal(decoded.events.some((item) => item.id === "evt-other"), true);
    assert.equal(decoded.events.find((item) => item.id === "evt-ours").vessel, "皿");
    return jsonResponse({ content: { sha: "sha-c" } }, 200);
  };

  const result = await github.commitLog({
    fetchImpl: fetchImpl,
    token: "test-token",
    owner: "Chenyu078",
    repo: "cell-log",
    message: "记录：测试",
    now: function () {
      return "2026-12-06T12:00:00+08:00";
    },
    mutate: function (current) {
      return log.applyOp(current, {
        type: "add-event",
        event: {
          id: "evt-ours",
          date: "2026-12-06",
          cultureId: "293t",
          type: "传代",
          vessel: "细胞皿",
          description: "9 传 36",
        },
      });
    },
  });

  assert.equal(gets, 2);
  assert.equal(puts, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.data.events.length, 2);
});
