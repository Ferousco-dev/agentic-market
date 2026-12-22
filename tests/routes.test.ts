import assert from "node:assert/strict";
import { test } from "node:test";
import { route } from "../src/routes.ts";
import type { Env } from "../src/routes.ts";

const token = "k".repeat(40);
const status = { events: 3, logProtected: true, migrations: ["0001_events"] };

function env(extra: Record<string, unknown> = {}): Env {
  return { VILLAGE: { getByName: () => ({ status: () => status }) }, ADMIN_TOKEN: token, ...extra } as Env;
}

function get(path: string, bearer?: string, method = "GET"): Request {
  return new Request("http://village.test" + path, {
    method,
    headers: bearer ? { authorization: "Bearer " + bearer } : {},
  });
}

test("health is public", async () => {
  const reply = await route(get("/api/health"), env());
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), { ok: true });
  assert.equal(reply.headers.get("cache-control"), "no-store");
});

test("status and every unlisted path need the owner", async () => {
  for (const path of ["/api/status", "/", "/api/anything", "/api/health/"]) {
    const reply = await route(get(path), env());
    assert.equal(reply.status, 401, path);
    assert.equal((await reply.json()).error, "sign_in_needed");
  }
  assert.equal((await route(get("/api/status", "wrong".repeat(8)), env())).status, 401);
});

test("nobody gets in when no owner token is set", async () => {
  const reply = await route(get("/api/status", "undefined"), env({ ADMIN_TOKEN: undefined }));
  assert.equal(reply.status, 401);
});

test("the owner sees the village and which providers are ready, never a key", async () => {
  const reply = await route(get("/api/status", token), env({ GROQ_API_KEY: "secretsecretsecret" }));
  assert.equal(reply.status, 200);
  const text = await reply.text();
  assert.deepEqual(JSON.parse(text), { ok: true, village: status, providersReady: ["groq"] });
  assert.equal(text.includes("secretsecret"), false);
  assert.equal(text.includes(token), false);
});

test("unknown paths and other methods get plain messages", async () => {
  assert.equal((await route(get("/nope", token), env())).status, 404);
  assert.equal((await route(get("/api/health", undefined, "POST"), env())).status, 405);
});
