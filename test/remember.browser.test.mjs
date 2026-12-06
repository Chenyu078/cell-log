// Headless check that「记住这台设备」survives a new page in the same browser
// context, and that edit dialogs do not scroll sideways at a phone width.
// The key file is generated in memory and GitHub is intercepted. Nothing is written
// into data/. Run with Chrome available, for example:
//   NODE_PATH=/path/to/node_modules node --test test/remember.browser.test.mjs
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { encryptToken } from "../tools/make-editor-key.mjs";

const root = join(import.meta.dirname, "..");
const password = "remember-device-test";
const token = "ghp_test_not_a_real_token";

let chromium = null;
try {
  const require = createRequire(import.meta.url);
  chromium = require("playwright-core").chromium;
} catch {
  chromium = null;
}

const chromePath = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium"]
  .filter(Boolean)
  .find((path) => existsSync(path));

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

let server;
let origin;
let browser;
let keyFile;
let logBody;

async function listen() {
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", origin || "http://127.0.0.1");
      let rel = decodeURIComponent(url.pathname);
      rel = rel === "/" ? "index.html" : rel.replace(/^\/+/, "");
      const path = normalize(join(root, rel));
      if (path !== root && !path.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      const body = await readFile(path);
      res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream", "cache-control": "no-store" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
}

async function arm(page, github) {
  await page.route("**/data/editor.enc.json*", (route) => {
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(keyFile) });
  });
  await page.route("**/api.github.com/**", (route) => {
    if (github === "fail") return route.abort("failed");
    if (github === "401") {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ message: "Bad credentials" }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ sha: "abc", encoding: "base64", content: Buffer.from(logBody, "utf8").toString("base64") }),
    });
  });
}

async function unlock(page) {
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#edit-toggle-label");
  if ((await page.locator("#edit-toggle-label").textContent()) === "退出编辑") return;
  await page.click("#edit-toggle");
  await page.waitForSelector("#unlock-dialog[open]");
  await page.fill("#unlock-password", password);
  await page.click("#unlock-submit");
  await page.waitForSelector("body.is-editor", { timeout: 30000 });
}

test.before(async () => {
  if (!chromium || !chromePath) return;
  keyFile = await encryptToken(token, password);
  logBody = await readFile(join(root, "data/log.json"), "utf8");
  await listen();
  browser = await chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test("remembered device opens straight into editing", { skip: !chromium || !chromePath, timeout: 60000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, bypassCSP: true });
  const page = await context.newPage();
  await arm(page, 200);
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.click("#edit-toggle");
  await page.waitForSelector("#unlock-dialog[open]");
  assert.equal(await page.isChecked("#remember-device"), true);
  await page.fill("#unlock-password", password);
  await page.click("#unlock-submit");
  await page.waitForSelector("body.is-editor", { timeout: 30000 });
  const saved = await page.evaluate(() => ({
    token: localStorage.getItem("celllog.token"),
    remember: localStorage.getItem("celllog.rememberDevice"),
    checked: document.getElementById("remember-device").checked,
  }));
  assert.equal(saved.token, token);
  assert.equal(saved.remember, "1");
  assert.equal(saved.checked, true);
  await page.close();

  const again = await context.newPage();
  await arm(again, 200);
  await again.goto(origin + "/", { waitUntil: "networkidle" });
  await again.waitForSelector("body.is-editor");
  const restored = await again.evaluate(() => ({
    editor: document.body.classList.contains("is-editor"),
    label: document.getElementById("edit-toggle-label").textContent,
    bar: document.getElementById("editor-bar").hidden,
    dialog: document.getElementById("unlock-dialog").open,
    session: sessionStorage.getItem("celllog.token"),
    local: localStorage.getItem("celllog.token"),
  }));
  assert.equal(restored.editor, true);
  assert.equal(restored.label, "退出编辑");
  assert.equal(restored.bar, false);
  assert.equal(restored.dialog, false);
  assert.equal(restored.session, null);
  assert.equal(restored.local, token);
  await context.close();
});

test("unchecked remember stays off and does not keep the token", { skip: !chromium || !chromePath, timeout: 60000 }, async () => {
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();
  await arm(page, 200);
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.click("#edit-toggle");
  await page.waitForSelector("#unlock-dialog[open]");
  await page.uncheck("#remember-device");
  await page.fill("#unlock-password", password);
  await page.click("#unlock-submit");
  await page.waitForSelector("body.is-editor", { timeout: 30000 });
  const saved = await page.evaluate(() => ({
    token: localStorage.getItem("celllog.token"),
    remember: localStorage.getItem("celllog.rememberDevice"),
  }));
  assert.equal(saved.token, null);
  assert.equal(saved.remember, "0");
  await page.close();
  const again = await context.newPage();
  await arm(again, 200);
  await again.goto(origin + "/", { waitUntil: "networkidle" });
  await again.waitForTimeout(200);
  const label = await again.locator("#edit-toggle-label").textContent();
  assert.equal(label, "编辑");
  await again.click("#edit-toggle");
  await again.waitForSelector("#unlock-dialog[open]");
  assert.equal(await again.isChecked("#remember-device"), false);
  await context.close();
});

test("a network failure keeps the remembered token and a 401 clears it", { skip: !chromium || !chromePath, timeout: 60000 }, async () => {
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();
  await arm(page, 200);
  await unlock(page);
  await page.close();
  const offline = await context.newPage();
  await arm(offline, "fail");
  await offline.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await offline.waitForSelector("body.is-editor");
  const kept = await offline.evaluate(() => localStorage.getItem("celllog.token"));
  assert.equal(kept, token);
  await offline.close();
  const rejected = await context.newPage();
  await arm(rejected, "401");
  await rejected.goto(origin + "/", { waitUntil: "networkidle" });
  await rejected.waitForTimeout(300);
  const cleared = await rejected.evaluate(() => ({
    editor: document.body.classList.contains("is-editor"),
    token: localStorage.getItem("celllog.token"),
    remember: localStorage.getItem("celllog.rememberDevice"),
  }));
  assert.equal(cleared.editor, false);
  assert.equal(cleared.token, null);
  assert.equal(cleared.remember, "1");
  await context.close();
});

test("restored token shows edit mode before log.json returns", { skip: !chromium || !chromePath, timeout: 60000 }, async () => {
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/data/log.json*", async (route) => {
    await gate;
    await route.continue();
  });
  await page.addInitScript((value) => {
    localStorage.setItem("celllog.token", value);
    localStorage.setItem("celllog.rememberDevice", "1");
  }, token);
  await arm(page, 200);
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const during = await page.evaluate(() => ({
    editor: document.body.classList.contains("is-editor"),
    label: document.getElementById("edit-toggle-label").textContent,
    token: localStorage.getItem("celllog.token"),
  }));
  assert.equal(during.editor, true);
  assert.equal(during.label, "退出编辑");
  assert.equal(during.token, token);
  await page.evaluate(() => document.body.classList.remove("is-editor"));
  await page.click("#edit-toggle");
  const afterClick = await page.evaluate(() => ({
    editor: document.body.classList.contains("is-editor"),
    token: localStorage.getItem("celllog.token"),
    dialog: document.getElementById("unlock-dialog").open,
  }));
  assert.equal(afterClick.token, token);
  assert.equal(afterClick.editor, true);
  assert.equal(afterClick.dialog, false);
  release();
  await page.waitForSelector("#density-body .density-card");
  await context.close();
});

test("edit dialogs do not overflow sideways at 390px", { skip: !chromium || !chromePath, timeout: 60000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, bypassCSP: true });
  const page = await context.newPage();
  await arm(page, 200);
  await unlock(page);
  await page.waitForSelector("#density-body .density-card");
  const cards = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll(".density-card"));
    const doc = document.documentElement;
    return {
      count: nodes.length,
      columns: getComputedStyle(document.querySelector(".density-grid")).gridTemplateColumns.split(" ").length,
      tops: nodes.slice(0, 2).map((node) => Math.round(node.getBoundingClientRect().top)),
      rights: nodes.slice(0, 2).map((node) => Math.round(node.getBoundingClientRect().right)),
      docOverflow: doc.scrollWidth - doc.clientWidth,
    };
  });
  assert.equal(cards.count >= 2, true);
  assert.equal(cards.columns, 2);
  assert.ok(Math.abs(cards.tops[0] - cards.tops[1]) <= 2);
  assert.ok(cards.rights[0] < cards.rights[1]);
  assert.ok(cards.rights[1] <= 390);
  assert.ok(cards.docOverflow <= 1);

  async function openAndMeasure(button, dialogId, firstId, secondId) {
    await page.click(button);
    await page.waitForSelector(dialogId + "[open]");
    if (await page.locator(dialogId + " summary").count()) await page.click(dialogId + " summary");
    const box = await page.evaluate((ids) => {
      const dialog = document.querySelector(ids.dialog);
      const form = dialog.querySelector("form, .dialog-body");
      const first = document.getElementById(ids.first);
      const second = document.getElementById(ids.second);
      const edge = dialog.getBoundingClientRect().right;
      const wide = Array.from(dialog.querySelectorAll("*")).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.right > edge + 1;
      }).map((el) => el.id || el.className || el.tagName);
      const doc = document.documentElement;
      const a = first.getBoundingClientRect();
      const b = second.getBoundingClientRect();
      const overlap = !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
      return {
        wide,
        docOverflow: doc.scrollWidth - doc.clientWidth,
        formScroll: form.scrollWidth - form.clientWidth,
        stacked: b.top >= a.bottom - 1,
        overlap,
      };
    }, { dialog: dialogId, first: firstId, second: secondId });
    assert.deepEqual(box.wide, []);
    assert.ok(box.docOverflow <= 1);
    assert.equal(box.overlap, false);
    assert.equal(box.stacked, true);
    await page.click(dialogId + " .ghost");
    await page.waitForSelector(dialogId + "[open]", { state: "detached" }).catch(() => {});
  }

  await openAndMeasure("#add-event", "#event-dialog", "event-date", "event-time");
  await openAndMeasure("#add-plan", "#plan-dialog", "plan-date", "plan-end");
  await page.click("#add-culture");
  await page.waitForSelector("#culture-dialog[open]");
  const culture = await page.evaluate(() => {
    const dialog = document.getElementById("culture-dialog");
    const edge = dialog.getBoundingClientRect().right;
    const wide = Array.from(dialog.querySelectorAll("*")).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.right > edge + 1;
    });
    return { wide: wide.length, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  assert.equal(culture.wide, 0);
  assert.ok(culture.doc <= 1);
  await context.close();
});
