import type { Sql } from "./sql.ts";

export interface VillageEvent {
  id: number;
  day: number;
  at: string;
  actor: string;
  kind: string;
  accepted: boolean;
  body: Record<string, unknown>;
}

export interface NewEvent {
  day: number;
  actor: string;
  kind: string;
  body: Record<string, unknown>;
  accepted?: boolean;
}

export function append(sql: Sql, event: NewEvent): number {
  const rows = sql.run(
    "INSERT INTO events (day, at, actor, kind, accepted, body) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
    event.day,
    new Date().toISOString(),
    event.actor,
    event.kind,
    event.accepted === false ? 0 : 1,
    JSON.stringify(event.body),
  );
  return Number(rows[0].id);
}

export function read(sql: Sql, afterId = 0, limit = 500): VillageEvent[] {
  return sql
    .run(
      "SELECT id, day, at, actor, kind, accepted, body FROM events WHERE id > ? ORDER BY id LIMIT ?",
      afterId,
      limit,
    )
    .map((r) => ({
      id: Number(r.id),
      day: Number(r.day),
      at: String(r.at),
      actor: String(r.actor),
      kind: String(r.kind),
      accepted: Number(r.accepted) === 1,
      body: JSON.parse(String(r.body)),
    }));
}

export function count(sql: Sql): number {
  return Number(sql.run("SELECT COUNT(*) AS n FROM events")[0].n);
}
