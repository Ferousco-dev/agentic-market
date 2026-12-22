import assert from "node:assert/strict";
import { test } from "node:test";
import { chat, LIMITS, spoken } from "../src/ai.ts";
import type { ChatRequest } from "../src/ai.ts";

const request: ChatRequest = {
  baseUrl: "https://provider.test/v1",
  key: "test-key-not-real",
  model: "some/model",
  messages: [{ role: "user", content: "E kaaro" }],
};

function replying(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  };
  return { fetcher, calls };
}

const good = { choices: [{ message: { content: " E kaaro o " } }], usage: { prompt_tokens: 12, completion_tokens: 5 } };

test("a good reply gives text and token counts", async () => {
  const { fetcher, calls } = replying(200, good);
  assert.deepEqual(await chat(request, fetcher), { ok: true, text: "E kaaro o", inputTokens: 12, outputTokens: 5 });
  assert.equal(calls[0].url, "https://provider.test/v1/chat/completions");
  const sent = JSON.parse(String(calls[0].init.body));
  assert.equal(sent.max_tokens, LIMITS.maxOutputTokens);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("the output cap cannot be raised by the caller", async () => {
  const { fetcher, calls } = replying(200, good);
  await chat({ ...request, maxTokens: 999_999 }, fetcher);
  assert.equal(JSON.parse(String(calls[0].init.body)).max_tokens, LIMITS.maxOutputTokens);
});

test("an over-long prompt is refused before any call is made", async () => {
  const { fetcher, calls } = replying(200, good);
  const long = { ...request, messages: [{ role: "user" as const, content: "x".repeat(LIMITS.maxInputChars + 1) }] };
  assert.deepEqual(await chat(long, fetcher), { ok: false, error: "too_long" });
  assert.deepEqual(await chat({ ...request, messages: [] }, fetcher), { ok: false, error: "too_long" });
  assert.equal(calls.length, 0);
});

test("provider refusals become plain codes and never leak the provider's words", async () => {
  const leak = { error: { message: "secret internal detail test-key-not-real" } };
  const cases: Array<[number, string]> = [[429, "slow_down"], [402, "out_of_tokens"], [401, "key_refused"], [403, "key_refused"], [503, "provider_down"], [400, "provider_error"]];
  for (const [status, error] of cases) {
    const result = await chat(request, replying(status, leak).fetcher);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error, error);
    assert.equal(JSON.stringify(result).includes("secret"), false);
  }
});

test("slow down carries the provider's wait", async () => {
  const result = await chat(request, replying(429, {}, { "retry-after": "7" }).fetcher);
  assert.deepEqual(result, { ok: false, error: "slow_down", retryAfterMs: 7000 });
});

test("empty, malformed or odd replies are refused", async () => {
  for (const body of ["not json", {}, { choices: [] }, { choices: [{ message: { content: "   " } }] }, { choices: [{ message: { content: 42 } }] }]) {
    assert.deepEqual(await chat(request, replying(200, body).fetcher), { ok: false, error: "bad_reply" });
  }
  const odd = await chat(request, replying(200, { choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: "many", completion_tokens: -4 } }).fetcher);
  assert.deepEqual(odd, { ok: true, text: "ok", inputTokens: 0, outputTokens: 0 });
});

test("a timeout or a dead network is reported, not thrown", async () => {
  const timeout = async () => { throw new DOMException("took too long", "TimeoutError"); };
  const dead = async () => { throw new TypeError("fetch failed"); };
  assert.deepEqual(await chat(request, timeout), { ok: false, error: "timeout" });
  assert.deepEqual(await chat(request, dead), { ok: false, error: "unreachable" });
});

test("private thinking is removed from what a villager says", async () => {
  assert.equal(spoken("<think>plan the price</think>\n{\"say\": \"E kaaro\"}"), "{\"say\": \"E kaaro\"}");
  assert.equal(spoken("a <THINK>x</THINK> b <think>y</think> c"), "a  b  c");
  assert.equal(spoken("<think>never finished because tokens ran out"), "");
  const body = { choices: [{ message: { content: "<think>only thinking</think>" } }] };
  assert.deepEqual(await chat(request, replying(200, body).fetcher), { ok: false, error: "bad_reply" });
});
