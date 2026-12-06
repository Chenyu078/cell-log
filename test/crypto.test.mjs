import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { encryptToken } from "../tools/make-editor-key.mjs";

const require = createRequire(import.meta.url);
const cryptoJs = require("../js/crypto.js");

test("placeholder key is not configured", function () {
  assert.equal(cryptoJs.inspectKey({ configured: false }), "unconfigured");
  assert.equal(cryptoJs.inspectKey({ configured: true, iterations: 1000 }), "invalid");
});

test("browser decrypts the file written by the node tool", async function () {
  const token = "test-token-not-real-皿";
  const password = "self-test-password";
  const payload = await encryptToken(token, password);
  assert.equal(cryptoJs.inspectKey(payload), "ready");
  assert.equal(payload.iterations >= 600000, true);
  assert.equal(JSON.stringify(payload).includes(token), false);
  assert.equal(JSON.stringify(payload).includes(password), false);
  assert.equal(await cryptoJs.decryptSecret(payload, password), token);
  await assert.rejects(() => cryptoJs.decryptSecret(payload, password + "-wrong"), /密码不正确/);
});
