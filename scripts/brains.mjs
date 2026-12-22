#!/usr/bin/env node
// Owner tool: ask each ready brain one small question, slowly, and show who answers.
// Uses real tokens. Never prints a key.

import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chat } from "../src/ai.ts";
import { brainsReady, providerKey, PROVIDER_BASE_URLS } from "../src/config.ts";
import { failed, fresh, mayCall, PACE, started, succeeded } from "../src/pacer.ts";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev.vars");
if (statSync(file).mode & 0o077) {
  console.log(".dev.vars can be read by other users. Run: chmod 600 .dev.vars");
  process.exit(1);
}
const settings = Object.fromEntries(
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.includes("=") && !line.trim().startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()]),
);

const brains = brainsReady(settings);
if (brains.length === 0) {
  console.log("No brains are ready. Add a key to .dev.vars first.");
  process.exit(1);
}

const question = [
  { role: "system", content: "You are Ade, a yam farmer in a small Yoruba village. Reply with one line of JSON only: {\"say\": string, \"price_per_tuber_naira\": number}." },
  { role: "user", content: "Bisi the rice seller greets you at the market and asks what you want for one yam tuber today." },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pace = {};
for (const brain of brains) {
  let state = pace[brain.provider] ?? fresh();
  while (!mayCall(state, Date.now())) await sleep(250);
  state = started(state);
  const began = Date.now();
  const result = await chat({
    baseUrl: PROVIDER_BASE_URLS[brain.provider],
    key: providerKey(settings, brain.provider),
    model: brain.model,
    messages: question,
    maxTokens: 1024,
  });
  const took = Date.now() - began;
  if (result.ok) {
    state = succeeded(state, Date.now());
    console.log(`${brain.id.padEnd(9)} ok   ${String(took).padStart(6)}ms  in ${result.inputTokens} out ${result.outputTokens}  ${result.text.replace(/\s+/g, " ").slice(0, 150)}`);
  } else {
    state = failed(state, Date.now());
    const wait = result.retryAfterMs ? `, asked to wait ${Math.round(result.retryAfterMs / 1000)}s` : "";
    console.log(`${brain.id.padEnd(9)} no   ${String(took).padStart(6)}ms  ${result.error}${wait}`);
  }
  pace[brain.provider] = state;
}
console.log(`Paced at one call every ${PACE.gapMs / 1000}s per provider.`);
