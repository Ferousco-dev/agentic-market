import { isOwner } from "./auth.ts";
import { providersReady } from "./config.ts";
import type { Galaxy, TurnResult, VillageStatus } from "./keeper.ts";
import { newSessionToken, passwordMatches, sha256Hex } from "./password.ts";
import { SESSION } from "./sessions.ts";

type Maybe<T> = T | Promise<T>;

export interface KeeperRpc {
  status(): Maybe<VillageStatus>;
  galaxy(afterId: number): Maybe<Galaxy>;
  turn(): Maybe<TurnResult>;
  setRunning(on: boolean): Maybe<boolean>;
  createSession(idHash: string): Maybe<void>;
  sessionLive(idHash: string): Maybe<boolean>;
  endSession(idHash: string): Maybe<void>;
  loginBlocked(whoHash: string): Maybe<boolean>;
  recordLoginFailure(whoHash: string): Maybe<void>;
}

export interface Env {
  VILLAGE: { getByName(name: string): KeeperRpc };
  ASSETS: { fetch(request: Request): Promise<Response> };
  ADMIN_TOKEN?: string;
  OWNER_PASSWORD_HASH?: string;
}

const VILLAGE_NAME = "main";
const COOKIE = "__Host-village";
const MAX_BODY_BYTES = 2_048;

// SEC-3: deny by default. Anything not listed here needs the owner.
const PUBLIC_PAGES: Readonly<Record<string, string>> = {
  "/login": "/login",
  "/assets/base.css": "/assets/base.css",
  "/assets/login.css": "/assets/login.css",
  "/assets/login.js": "/assets/login.js",
};
const OWNER_PAGES: Readonly<Record<string, string>> = {
  "/": "/app",
  "/assets/app.css": "/assets/app.css",
  "/assets/app.js": "/assets/app.js",
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' https://api.fontshare.com; font-src https://cdn.fontshare.com; " +
    "img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...extra },
  });
}

export function problem(status: number, error: string, message: string): Response {
  return json({ ok: false, error, message }, status);
}

function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

function cookieToken(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE && rest.length) return rest.join("=");
  }
  return null;
}

function sameOrigin(request: Request): boolean {
  return request.headers.get("origin") === new URL(request.url).origin;
}

async function smallJson(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function page(env: Env, request: Request, assetPath: string): Promise<Response> {
  const asset = await env.ASSETS.fetch(new Request(new URL(assetPath, request.url), { method: "GET" }));
  if (!asset.ok) return problem(404, "not_found", "That page does not exist.");
  const headers = new Headers(SECURITY_HEADERS);
  headers.set("content-type", asset.headers.get("content-type") ?? "application/octet-stream");
  return new Response(asset.body, { status: 200, headers });
}

async function login(request: Request, env: Env, keeper: KeeperRpc): Promise<Response> {
  if (!sameOrigin(request)) return problem(403, "wrong_origin", "Please sign in from the village page.");
  const who = await sha256Hex("visitor:" + (request.headers.get("cf-connecting-ip") ?? "local"));
  if (await keeper.loginBlocked(who)) {
    return problem(429, "too_many_tries", "Too many tries. Please wait a few minutes and try again.");
  }
  const body = await smallJson(request);
  const password = typeof body?.password === "string" ? body.password : "";
  if (!(await passwordMatches(password, env.OWNER_PASSWORD_HASH))) {
    await keeper.recordLoginFailure(who);
    return problem(401, "sign_in_refused", "That password did not match. Please try again.");
  }
  const token = newSessionToken();
  await keeper.createSession(await sha256Hex(token));
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(token, SESSION.lifeMs / 1000) });
}

export async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const keeper = env.VILLAGE.getByName(VILLAGE_NAME);

  if (method === "GET" && path === "/api/health") return json({ ok: true });
  if (method === "GET" && path in PUBLIC_PAGES) return page(env, request, PUBLIC_PAGES[path]);
  if (method === "POST" && path === "/api/login") return login(request, env, keeper);
  if (method !== "GET" && method !== "POST") {
    return problem(405, "method_not_allowed", "That action is not available here.");
  }

  const byToken = await isOwner(request.headers.get("authorization"), env.ADMIN_TOKEN);
  const cookie = cookieToken(request);
  const cookieHash = cookie ? await sha256Hex(cookie) : null;
  const bySession = cookieHash !== null && (await keeper.sessionLive(cookieHash));
  if (!byToken && !bySession) {
    if (method === "GET" && path === "/") {
      return new Response(null, { status: 302, headers: { ...SECURITY_HEADERS, location: "/login" } });
    }
    return problem(401, "sign_in_needed", "Please sign in to see this.");
  }

  if (method === "GET") {
    if (path in OWNER_PAGES) return page(env, request, OWNER_PAGES[path]);
    if (path === "/api/status") {
      return json({ ok: true, village: await keeper.status(), providersReady: providersReady(env as unknown as Record<string, unknown>) });
    }
    if (path === "/api/galaxy") {
      const after = Number(url.searchParams.get("after") ?? "0");
      return json({ ok: true, ...(await keeper.galaxy(Number.isFinite(after) && after > 0 ? after : 0)) });
    }
    return problem(404, "not_found", "That page does not exist.");
  }

  // A browser session must come from our own page. A bearer token cannot be forged by another site.
  if (!byToken && !sameOrigin(request)) return problem(403, "wrong_origin", "Please use the village page for that.");
  if (path === "/api/logout") {
    if (cookieHash) await keeper.endSession(cookieHash);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
  }
  if (path === "/api/village/run") {
    const body = await smallJson(request);
    if (typeof body?.on !== "boolean") return problem(400, "bad_request", "Say whether the village should be awake.");
    return json({ ok: true, running: await keeper.setRunning(body.on) });
  }
  if (path === "/api/village/turn") return json({ ok: true, result: await keeper.turn() });
  return problem(404, "not_found", "That page does not exist.");
}
