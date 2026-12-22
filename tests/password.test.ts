import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, newSessionToken, passwordMatches } from "../src/password.ts";

test("the right password matches and nothing else does", async () => {
  const stored = await hashPassword("a long test passphrase");
  assert.equal(stored.includes("a long test passphrase"), false);
  assert.equal(await passwordMatches("a long test passphrase", stored), true);
  assert.equal(await passwordMatches("a long test passphrasE", stored), false);
  assert.equal(await passwordMatches("", stored), false);
  assert.notEqual(stored, await hashPassword("a long test passphrase"));
});

test("a missing, weak or broken stored hash lets nobody in", async () => {
  const [, , salt, hash] = (await hashPassword("x")).split(":");
  for (const stored of [undefined, null, "", "plain-password", `pbkdf2:1:${salt}:${hash}`, `md5:100000:${salt}:${hash}`, "pbkdf2:100000::", "pbkdf2:100000:!!:!!"]) {
    assert.equal(await passwordMatches("x", stored), false, String(stored));
  }
});

test("session tokens are long, random and safe in a cookie", () => {
  const a = newSessionToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, newSessionToken());
});

test("a correct password is still refused when its stored hash is too weak", async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("x"), "PBKDF2", false, ["deriveBits"]);
  const weak = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 1000 }, key, 256));
  const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  assert.equal(await passwordMatches("x", `pbkdf2:1000:${b64(salt)}:${b64(weak)}`), false);
});
