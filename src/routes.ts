import { isOwner } from "./auth.ts";
import { providersReady } from "./config.ts";
import type { VillageStatus } from "./village.ts";

export interface Env {
  VILLAGE: { getByName(name: string): { status(): Promise<VillageStatus> | VillageStatus } };
  ADMIN_TOKEN?: string;
}

const VILLAGE_NAME = "main";
const PUBLIC_PATHS = new Set(["/api/health"]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
    },
  });
}

export function problem(status: number, error: string, message: string): Response {
  return json({ ok: false, error, message }, status);
}

export async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET") {
    return problem(405, "method_not_allowed", "That action is not available here.");
  }
  if (!PUBLIC_PATHS.has(pathname)) {
    if (!(await isOwner(request.headers.get("authorization"), env.ADMIN_TOKEN))) {
      return problem(401, "sign_in_needed", "Please sign in to see this.");
    }
  }
  if (pathname === "/api/health") return json({ ok: true });
  if (pathname === "/api/status") {
    const village = await env.VILLAGE.getByName(VILLAGE_NAME).status();
    return json({
      ok: true,
      village,
      providersReady: providersReady(env as unknown as Record<string, unknown>),
    });
  }
  return problem(404, "not_found", "That page does not exist.");
}

