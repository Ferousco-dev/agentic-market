import assert from "node:assert/strict";
import { test } from "node:test";
import { brainsReady, mask, providerKey, providersReady } from "../src/config.ts";

test("lists only providers whose keys are filled in", () => {
  assert.deepEqual(providersReady({ GROQ_API_KEY: "abc123456789xyz", GEMINI_API_KEY: "" }), ["groq"]);
  assert.deepEqual(providersReady({ GROQ_API_KEY: "   " }), []);
  assert.deepEqual(providersReady({}), []);
});

test("a provider with two keys needs both", () => {
  assert.deepEqual(providersReady({ CLOUDFLARE_API_TOKEN: "tok_tok_tok_tok" }), []);
  assert.deepEqual(
    providersReady({ CLOUDFLARE_API_TOKEN: "tok_tok_tok_tok", CLOUDFLARE_ACCOUNT_ID: "acct" }),
    ["cloudflare"],
  );
});

test("mask never shows more than the last four characters", () => {
  assert.equal(mask("supersecretvalue9876"), "****9876");
  assert.equal(mask("short"), "****");
});

test("brains are ready only when their provider has a key", () => {
  assert.deepEqual(brainsReady({}), []);
  const ready = brainsReady({ DAHL_API_KEY: "dahl_key_for_tests_only" });
  assert.deepEqual(ready.map((b) => b.id), ["minimax", "deepseek", "glm"]);
  assert.equal(new Set(ready.map((b) => b.family)).size, 3);
  assert.equal(providerKey({ DAHL_API_KEY: "  " }, "dahl"), null);
  assert.equal(providerKey({ DAHL_API_KEY: "k" }, "nobody"), null);
});
