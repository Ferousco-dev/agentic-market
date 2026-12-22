// VIL-1: the keeper's rules, as plain code. No model decides anything here.
// This module does not touch Cloudflare, so Node can test it (STACK-7).

import type { ChatMessage, ChatResult } from "./ai.ts";
import { BRAINS } from "./config.ts";
import type { Brain } from "./config.ts";
import { append, count, read } from "./eventlog.ts";
import type { VillageEvent } from "./eventlog.ts";
import { logIsProtected } from "./migrations.ts";
import { failed, fresh, mayCall, refused, succeeded } from "./pacer.ts";
import type { PaceState } from "./pacer.ts";
import * as sessions from "./sessions.ts";
import type { Sql } from "./sql.ts";

export const VILLAGE = {
  turnsPerDay: 300,
  sayMaxChars: 280,
  memory: 8,
  galaxyPage: 500,
} as const;

export interface Place { id: string; name: string; state: string; zone: string; knownFor: string }
export interface Villager { id: number; name: string; occupation: string; placeId: string; brainId: string; family: string; alive: boolean }
export interface Galaxy { places: Place[]; villagers: Villager[]; events: VillageEvent[]; running: boolean; lastId: number }
export interface VillageStatus { events: number; logProtected: boolean; migrations: string[]; running: boolean }
export type TurnResult = { spoke: true; eventId: number } | { spoke: false; reason: string };

export interface Deps {
  now(): number;
  chat(brain: Brain, messages: ChatMessage[]): Promise<ChatResult>;
}

export interface Keeper {
  status(): VillageStatus;
  galaxy(afterId: number): Galaxy;
  turn(): Promise<TurnResult>;
  setRunning(on: boolean): boolean;
  running(): boolean;
  createSession(idHash: string): void;
  sessionLive(idHash: string): boolean;
  endSession(idHash: string): void;
  loginBlocked(whoHash: string): boolean;
  recordLoginFailure(whoHash: string): void;
}

function family(brainId: string): string {
  return BRAINS.find((b) => b.id === brainId)?.family ?? "unknown";
}

export function parseSpeech(text: string, speaker: string, names: string[]): { to: string; say: string } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { to, say } = parsed as { to?: unknown; say?: unknown };
  if (typeof to !== "string" || typeof say !== "string") return null;
  const words = say.trim();
  if (words.length === 0 || words.length > VILLAGE.sayMaxChars) return null;
  const target = to.trim().toLowerCase() === "all" ? "all" : names.find((n) => n.toLowerCase() === to.trim().toLowerCase());
  if (!target || target === speaker) return null;
  return { to: target, say: words };
}

export function makeKeeper(sql: Sql, deps: Deps): Keeper {
  const inFlight = new Set<string>();

  const places = (): Place[] =>
    sql.run("SELECT id, name, state, zone, known_for FROM places ORDER BY rowid").map((r) => ({
      id: String(r.id), name: String(r.name), state: String(r.state), zone: String(r.zone), knownFor: String(r.known_for),
    }));

  const villagers = (): Villager[] =>
    sql.run("SELECT id, name, occupation, place_id, brain_id, alive FROM villagers ORDER BY id").map((r) => ({
      id: Number(r.id), name: String(r.name), occupation: String(r.occupation), placeId: String(r.place_id),
      brainId: String(r.brain_id), family: family(String(r.brain_id)), alive: Number(r.alive) === 1,
    }));

  const running = (): boolean => sql.run("SELECT value FROM meta WHERE key = 'running'")[0]?.value === "1";

  const pace = (provider: string): PaceState => {
    const row = sql.run("SELECT state FROM pace WHERE provider = ?", provider)[0];
    return row ? { ...(JSON.parse(String(row.state)) as PaceState), busy: false } : fresh();
  };
  const savePace = (provider: string, state: PaceState): void => {
    sql.run("INSERT INTO pace (provider, state) VALUES (?, ?) ON CONFLICT (provider) DO UPDATE SET state = excluded.state", provider, JSON.stringify(state));
  };

  const day = (now: number): number => {
    const first = sql.run("SELECT at FROM events ORDER BY id LIMIT 1")[0];
    return first ? Math.floor((now - Date.parse(String(first.at))) / 86_400_000) + 1 : 1;
  };

  const turnsToday = (now: number): number => {
    const midnight = new Date(now);
    midnight.setUTCHours(0, 0, 0, 0);
    return Number(sql.run("SELECT COUNT(*) AS n FROM events WHERE kind IN ('message', 'silent', 'message_rejected') AND at >= ?", midnight.toISOString())[0].n);
  };

  async function turn(): Promise<TurnResult> {
    const now = deps.now();
    if (turnsToday(now) >= VILLAGE.turnsPerDay) return { spoke: false, reason: "daily_cap" };
    const everyone = villagers().filter((v) => v.alive);
    if (everyone.length === 0) return { spoke: false, reason: "nobody_alive" };
    const order = sql.run("SELECT id FROM villagers WHERE alive = 1 ORDER BY last_turn, id").map((r) => Number(r.id));
    const today = day(now);

    // The next villager whose own model is not resting. A model that said "slow down"
    // only quiets the villagers who think with it, never the whole village.
    let speaker: Villager | undefined;
    let brain: Brain | undefined;
    for (const id of order) {
      const candidate = everyone.find((v) => v.id === id)!;
      const candidateBrain = BRAINS.find((b) => b.id === candidate.brainId);
      if (!candidateBrain) {
        sql.run("UPDATE villagers SET last_turn = ? WHERE id = ?", now, candidate.id);
        append(sql, { day: today, actor: candidate.name, kind: "silent", accepted: false, body: { reason: "no_brain" } });
        return { spoke: false, reason: "no_brain" };
      }
      if (!mayCall(pace("brain:" + candidateBrain.id), now)) continue;
      speaker = candidate;
      brain = candidateBrain;
      break;
    }
    if (!speaker || !brain) return { spoke: false, reason: "pacing" };
    if (inFlight.has(brain.provider) || !mayCall(pace(brain.provider), now)) return { spoke: false, reason: "pacing" };

    inFlight.add(brain.provider);
    sql.run("UPDATE villagers SET last_turn = ? WHERE id = ?", now, speaker.id);
    const place = places().find((p) => p.id === speaker.placeId)!;
    const neighbours = everyone.filter((v) => v.id !== speaker.id && v.placeId === speaker.placeId);
    const recent = sql
      .run("SELECT actor, body FROM events WHERE kind = 'message' ORDER BY id DESC LIMIT ?", VILLAGE.memory)
      .reverse()
      .map((r) => {
        const body = JSON.parse(String(r.body)) as { to: string; text: string };
        return `${r.actor} to ${body.to}: ${body.text}`;
      });
    const messages: ChatMessage[] = [
      {
        role: "system",
        content:
          `You are ${speaker.name}, a ${speaker.occupation} in ${place.name}, a farming village in ${place.state} State, Nigeria. ` +
          "Speak like a real villager: short, warm and practical, with a Yoruba greeting now and then. You know only what a villager would know. " +
          `Others here: ${neighbours.map((v) => `${v.name} (${v.occupation})`).join(", ")}. ` +
          'Reply with one line of JSON and nothing else: {"to": "<one name from the list, or all>", "say": "<what you say, under 200 characters>"}',
      },
      {
        role: "user",
        content: `Recent talk in the village:\n${recent.length ? recent.join("\n") : "Nobody has spoken yet."}\n\nIt is your turn to speak.`,
      },
    ];

    let result: ChatResult;
    try {
      result = await deps.chat(brain, messages);
    } finally {
      inFlight.delete(brain.provider);
    }
    const after = deps.now();
    const providerPace = pace(brain.provider);
    const brainPace = pace("brain:" + brain.id);
    if (!result.ok) {
      if (result.error === "slow_down") {
        savePace("brain:" + brain.id, refused(brainPace, after, result.retryAfterMs));
        savePace(brain.provider, succeeded(providerPace, after));
      } else {
        savePace(brain.provider, failed(providerPace, after));
      }
      append(sql, { day: today, actor: speaker.name, kind: "silent", accepted: false, body: { reason: result.error, brain: brain.id } });
      return { spoke: false, reason: result.error };
    }
    savePace(brain.provider, succeeded(providerPace, after));
    savePace("brain:" + brain.id, succeeded(brainPace, after));
    const tokens = result.inputTokens + result.outputTokens;
    const speech = parseSpeech(result.text, speaker.name, neighbours.map((v) => v.name));
    if (!speech) {
      append(sql, { day: today, actor: speaker.name, kind: "message_rejected", accepted: false, body: { reason: "bad_shape", brain: brain.id, tokens } });
      return { spoke: false, reason: "bad_shape" };
    }
    const eventId = append(sql, {
      day: today, actor: speaker.name, kind: "message",
      body: { to: speech.to, text: speech.say, place: speaker.placeId, brain: brain.id, tokens },
    });
    return { spoke: true, eventId };
  }

  return {
    status: () => ({
      events: count(sql),
      logProtected: logIsProtected(sql),
      migrations: sql.run("SELECT name FROM schema_migrations ORDER BY name").map((r) => String(r.name)),
      running: running(),
    }),
    galaxy: (afterId) => {
      const events = read(sql, Math.max(0, Math.floor(afterId) || 0), VILLAGE.galaxyPage);
      return { places: places(), villagers: villagers(), events, running: running(), lastId: events.length ? events[events.length - 1].id : afterId };
    },
    turn,
    setRunning: (on) => {
      sql.run("INSERT INTO meta (key, value) VALUES ('running', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", on ? "1" : "0");
      return on;
    },
    running,
    createSession: (idHash) => sessions.createSession(sql, idHash, deps.now()),
    sessionLive: (idHash) => sessions.sessionLive(sql, idHash, deps.now()),
    endSession: (idHash) => sessions.endSession(sql, idHash),
    loginBlocked: (whoHash) => sessions.loginBlocked(sql, whoHash, deps.now()),
    recordLoginFailure: (whoHash) => sessions.recordLoginFailure(sql, whoHash, deps.now()),
  };
}
