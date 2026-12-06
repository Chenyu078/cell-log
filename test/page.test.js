const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("unlock prompt and placeholder key file", function () {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const prompt = "光明何在，___";
  assert.equal(html.includes(prompt), true);
  assert.deepEqual(
    Array.from(prompt).map((char) => char.codePointAt(0)),
    [0x5149, 0x660e, 0x4f55, 0x5728, 0xff0c, 0x5f, 0x5f, 0x5f]
  );
  assert.equal(html.includes("记住这台设备"), true);
  assert.equal(html.includes("添加记录"), true);
  assert.equal(html.includes("添加计划"), true);
  assert.equal(/src="https?:/.test(html), false);
  const key = JSON.parse(fs.readFileSync(path.join(root, "data/editor.enc.json"), "utf8"));
  const packed = JSON.stringify(key);
  assert.equal(packed.includes("github_pat_"), false);
  assert.equal(packed.includes("ghp_"), false);
  if (key.configured === false) {
    assert.deepEqual(key, { configured: false });
  } else {
    assert.equal(key.configured, true);
    assert.equal(key.kdf, "PBKDF2-SHA256");
    assert.equal(key.cipher, "AES-256-GCM");
    assert.equal(typeof key.ciphertext, "string");
  }
  const page = [html, fs.readFileSync(path.join(root, "css/styles.css"), "utf8"), fs.readFileSync(path.join(root, "js/app.js"), "utf8")].join("\n");
  assert.equal(page.includes("细胞皿"), false);
});
