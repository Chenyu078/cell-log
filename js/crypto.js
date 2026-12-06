(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CellCrypto = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // Must match tools/make-editor-key.mjs: PBKDF2-SHA256, 16-byte salt,
  // >= 600000 iterations, AES-256-GCM, 12-byte IV, standard base64.
  var MIN_ITERATIONS = 600000;

  function base64ToBytes(b64) {
    var clean = String(b64 || "").replace(/\s+/g, "");
    var binary = atob(clean);
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }

  function inspectKey(payload) {
    if (!payload || typeof payload !== "object" || payload.configured !== true) return "unconfigured";
    try {
      if (payload.kdf !== "PBKDF2-SHA256" || payload.cipher !== "AES-256-GCM") return "invalid";
      if (!Number.isInteger(payload.iterations) || payload.iterations < MIN_ITERATIONS) return "invalid";
      var salt = base64ToBytes(payload.salt);
      var iv = base64ToBytes(payload.iv);
      var ciphertext = base64ToBytes(payload.ciphertext);
      if (salt.length !== 16 || iv.length !== 12 || ciphertext.length <= 16) return "invalid";
      return "ready";
    } catch (err) {
      return "invalid";
    }
  }

  async function decryptSecret(payload, password) {
    var status = inspectKey(payload);
    if (status === "unconfigured") throw new Error("编辑未配置");
    if (status !== "ready") throw new Error("密钥文件无效");
    var salt = base64ToBytes(payload.salt);
    var iv = base64ToBytes(payload.iv);
    var ciphertext = base64ToBytes(payload.ciphertext);
    var cryptoObj = globalThis.crypto;
    var material = await cryptoObj.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    var key = await cryptoObj.subtle.deriveKey(
      { name: "PBKDF2", salt: salt, iterations: payload.iterations, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    try {
      var plain = await cryptoObj.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, ciphertext);
      return new TextDecoder().decode(plain);
    } catch (err) {
      var denied = new Error("密码不正确");
      denied.code = "BAD_PASSWORD";
      throw denied;
    }
  }

  return {
    MIN_ITERATIONS: MIN_ITERATIONS,
    inspectKey: inspectKey,
    decryptSecret: decryptSecret,
    base64ToBytes: base64ToBytes,
  };
});
