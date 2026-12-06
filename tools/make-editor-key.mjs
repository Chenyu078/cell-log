#!/usr/bin/env node
// Encrypt one GitHub token with the shared edit password.
// Browser decryption lives in js/crypto.js and must use the same parameters:
// PBKDF2-SHA256, random 16-byte salt, >= 600000 iterations,
// AES-256-GCM, random 12-byte IV, standard base64.
import { webcrypto } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { argv, env, exit, stderr, stdout } from "node:process";

const crypto = webcrypto;
const ITERATIONS = 600000;

function usage() {
  stderr.write(
    [
      "用法：EDIT_TOKEN=... EDIT_PASSWORD=... node tools/make-editor-key.mjs [--out data/editor.enc.json]",
      "自测：node tools/make-editor-key.mjs --self-test",
      "令牌和密码只从环境变量读取，不会写进仓库。生成的 JSON 里只有盐、初始向量和密文。",
      "",
    ].join("\n")
  );
}

function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(b64) {
  return new Uint8Array(Buffer.from(String(b64).replace(/\s+/g, ""), "base64"));
}

async function deriveKey(password, salt, iterations, usages) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

export async function encryptToken(token, password, iterations = ITERATIONS) {
  if (!Number.isInteger(iterations) || iterations < ITERATIONS) {
    throw new Error("iterations 必须是不小于 600000 的整数");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations, ["encrypt"]);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(token)
  );
  return {
    configured: true,
    kdf: "PBKDF2-SHA256",
    cipher: "AES-256-GCM",
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
  };
}

export async function decryptToken(payload, password) {
  const key = await deriveKey(password, base64ToBytes(payload.salt), payload.iterations, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
    key,
    base64ToBytes(payload.ciphertext)
  );
  return new TextDecoder().decode(plain);
}

async function selfTest() {
  const token = "test-token-not-real-皿";
  const password = "self-test-password";
  const first = await encryptToken(token, password);
  const second = await encryptToken(token, password);
  if (first.salt === second.salt || first.iv === second.iv || first.ciphertext === second.ciphertext) {
    throw new Error("salt、iv 或 ciphertext 没有随机");
  }
  if (first.iterations < 600000) throw new Error("iterations 太低");
  if (base64ToBytes(first.salt).length !== 16) throw new Error("salt 长度不对");
  if (base64ToBytes(first.iv).length !== 12) throw new Error("iv 长度不对");
  const packed = JSON.stringify(first);
  if (packed.includes(token) || packed.includes(password)) {
    throw new Error("明文令牌或密码出现在 JSON 里");
  }
  const back = await decryptToken(first, password);
  if (back !== token) throw new Error("往返解密结果不一致");
  let rejected = false;
  try {
    await decryptToken(first, password + "-wrong");
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("错误密码不应该解开");
  stdout.write("self-test ok\n");
}

async function main() {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return;
  }
  if (args.includes("--self-test")) {
    await selfTest();
    return;
  }
  const token = env.EDIT_TOKEN;
  const password = env.EDIT_PASSWORD;
  if (!token || !password) {
    usage();
    exitCode(1);
    return;
  }
  const payload = await encryptToken(token, password);
  const text = JSON.stringify(payload, null, 2) + "\n";
  const outFlag = args.indexOf("--out");
  const outPath = outFlag >= 0 ? args[outFlag + 1] : "data/editor.enc.json";
  if (!outPath) {
    usage();
    exitCode(1);
    return;
  }
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, text);
  stderr.write("wrote " + outPath + "\n");
  stdout.write(text);
}

function exitCode(code) {
  exit(code);
}

const isDirect = argv[1] && argv[1].endsWith("make-editor-key.mjs");
if (isDirect) {
  main().catch((err) => {
    stderr.write(String(err && err.message ? err.message : err) + "\n");
    exit(1);
  });
}
