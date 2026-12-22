import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword } from "../src/password.ts";
import { route } from "../src/routes.ts";
import type { Env } from "../src/routes.ts";
import { SESSION } from "../src/sessions.ts";
import { testVillage } from "./helpers.ts";

const token = "k".repeat(40);
const password = "test passphrase for the village";
const passwordHash = await hashPassword(password);
const origin = "https://village.test";

function world(extra: Record<string, unknown> = {}) {
  const village = testVillage();
  const env = {
    VILLAGE: { getByName: () => village.keeper },
    ASSETS: { fetch: async (request: Request) => new Response("file:" + new URL(request.url).pathname, { headers: { "content-type": "text/html" } }) },
    ADMIN_TOKEN: token,
    OWNER_PASSWORD_HASH: passwordHash,
    ...extra,
  } as unknown as Env;
  return { village, env };
}

function call(path: string, options: { method?: string; bearer?: string; cookie?: string; origin?: string | null; body?: unknown; ip?: string } = {}): Request {
  const headers: Record<string, string> = {};
  if (options.bearer) headers.authorization = "Bearer " + options.bearer;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.origin !== null && options.method === "POST") headers.origin = options.origin ?? origin;
  if (options.ip) headers["cf-connecting-ip"] = options.ip;
  return new Request(origin + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : typeof options.body === "string" ? options.body : JSON.stringify(options.body),
  });
}

async function signIn(env: Env): Promise<string> {
  const reply = await route(call("/api/login", { method: "POST", body: { password } }), env);
  assert.equal(reply.status, 200);
  return reply.headers.get("set-cookie")!.split(";")[0];
}

test("health and the sign-in page are public, with strict headers", async () => {
  const { env } = world();
  const health = await route(call("/api/health"), env);
  assert.deepEqual(await health.json(), { ok: true });
  const page = await route(call("/login"), env);
  assert.equal(await page.text(), "file:/login");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.match(page.headers.get("content-security-policy")!, /script-src 'self'/);
  assert.equal(page.headers.get("content-security-policy")!.includes("unsafe-inline"), false);
});

test("everything else is closed to strangers", async () => {
  const { env } = world();
  for (const path of ["/api/status", "/api/galaxy", "/assets/app.js", "/assets/app.css", "/app", "/api/anything", "/login.html"]) {
    assert.equal((await route(call(path), env)).status, 401, path);
  }
  for (const path of ["/api/village/turn", "/api/village/run", "/api/logout"]) {
    assert.equal((await route(call(path, { method: "POST", body: { on: true } }), env)).status, 401, path);
  }
  const home = await route(call("/"), env);
  assert.deepEqual([home.status, home.headers.get("location")], [302, "/login"]);
  assert.equal((await route(call("/api/galaxy", { cookie: "__Host-village=made-up" }), env)).status, 401);
  assert.equal((await route(call("/api/status", { bearer: "wrong".repeat(8) }), env)).status, 401);
});

test("the right password opens a session with a locked-down cookie", async () => {
  const { env } = world();
  const reply = await route(call("/api/login", { method: "POST", body: { password } }), env);
  const cookie = reply.headers.get("set-cookie")!;
  for (const part of ["__Host-village=", "HttpOnly", "Secure", "SameSite=Strict", "Path=/", `Max-Age=${SESSION.lifeMs / 1000}`]) assert.ok(cookie.includes(part), part);
  assert.equal((await reply.text()).includes(cookie.split("=")[1].split(";")[0]), false);
  const session = cookie.split(";")[0];
  assert.equal(await (await route(call("/", { cookie: session }), env)).text(), "file:/app");
  const galaxy = await (await route(call("/api/galaxy?after=0", { cookie: session }), env)).json();
  assert.equal(galaxy.villagers.length, 6);
});

test("a wrong password, a missing hash or another site cannot sign in", async () => {
  const { env } = world();
  const wrong = await route(call("/api/login", { method: "POST", body: { password: "nope" } }), env);
  assert.deepEqual([wrong.status, (await wrong.json()).error, wrong.headers.get("set-cookie")], [401, "sign_in_refused", null]);
  assert.equal((await route(call("/api/login", { method: "POST", body: "not json" }), env)).status, 401);
  assert.equal((await route(call("/api/login", { method: "POST", body: { password: "x".repeat(5000) } }), env)).status, 401);
  assert.equal((await route(call("/api/login", { method: "POST", body: { password }, origin: "https://evil.test" }), env)).status, 403);
  assert.equal((await route(call("/api/login", { method: "POST", body: { password }, origin: null }), env)).status, 403);
  const unset = world({ OWNER_PASSWORD_HASH: undefined });
  assert.equal((await route(call("/api/login", { method: "POST", body: { password } }), unset.env)).status, 401);
});

test("five wrong tries block that visitor, even with the right password, but not others", async () => {
  const { env } = world();
  for (let i = 0; i < SESSION.maxFailures; i++) {
    assert.equal((await route(call("/api/login", { method: "POST", body: { password: "nope" }, ip: "203.0.113.9" }), env)).status, 401);
  }
  const blocked = await route(call("/api/login", { method: "POST", body: { password }, ip: "203.0.113.9" }), env);
  assert.deepEqual([blocked.status, (await blocked.json()).error], [429, "too_many_tries"]);
  assert.equal((await route(call("/api/login", { method: "POST", body: { password }, ip: "198.51.100.7" }), env)).status, 200);
});

test("signing out ends the session at once", async () => {
  const { env } = world();
  const session = await signIn(env);
  const out = await route(call("/api/logout", { method: "POST", cookie: session }), env);
  assert.ok(out.headers.get("set-cookie")!.includes("Max-Age=0"));
  assert.equal((await route(call("/api/galaxy", { cookie: session }), env)).status, 401);
});

test("a session expires at its time limit", async () => {
  const { env, village } = world();
  const session = await signIn(env);
  village.clock.now += SESSION.lifeMs;
  assert.equal((await route(call("/api/galaxy", { cookie: session }), env)).status, 401);
});

test("another site cannot use the owner's session to act", async () => {
  const { env, village } = world();
  const session = await signIn(env);
  for (const path of ["/api/village/turn", "/api/village/run", "/api/logout"]) {
    assert.equal((await route(call(path, { method: "POST", cookie: session, origin: "https://evil.test", body: { on: true } }), env)).status, 403, path);
  }
  assert.equal(village.keeper.running(), false);
  assert.equal(village.calls.length, 0);
  assert.equal((await route(call("/api/galaxy", { cookie: session }), env)).status, 200);
});

test("the owner can wake the village, take a turn and rest it", async () => {
  const { env, village } = world();
  const session = await signIn(env);
  const woke = await route(call("/api/village/run", { method: "POST", cookie: session, body: { on: true } }), env);
  assert.deepEqual(await woke.json(), { ok: true, running: true });
  assert.equal((await route(call("/api/village/run", { method: "POST", cookie: session, body: { on: "yes" } }), env)).status, 400);
  const turn = await (await route(call("/api/village/turn", { method: "POST", cookie: session }), env)).json();
  assert.deepEqual(turn.result, { spoke: true, eventId: 1 });
  const galaxy = await (await route(call("/api/galaxy", { cookie: session }), env)).json();
  assert.deepEqual([galaxy.events.length, galaxy.running, galaxy.lastId], [1, true, 1]);
  await route(call("/api/village/run", { method: "POST", cookie: session, body: { on: false } }), env);
  assert.equal(village.keeper.running(), false);
});

test("the owner token works for tools, and no reply ever carries a secret", async () => {
  const { env } = world({ DAHL_API_KEY: "secretsecretsecret" });
  const reply = await route(call("/api/status", { bearer: token }), env);
  const text = await reply.text();
  assert.deepEqual(JSON.parse(text).providersReady, ["dahl"]);
  for (const secret of ["secretsecret", token, passwordHash]) assert.equal(text.includes(secret), false);
  assert.equal((await route(call("/api/village/turn", { method: "POST", bearer: token, origin: null }), env)).status, 200);
  assert.equal((await route(call("/nope", { bearer: token }), env)).status, 404);
  assert.equal((await route(call("/api/health", { method: "DELETE" }), env)).status, 405);
});
