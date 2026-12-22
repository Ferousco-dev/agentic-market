import type { Sql } from "./sql.ts";

// DATA-3: never edit an applied migration. Add a new one at the end.
export const MIGRATIONS: ReadonlyArray<{ name: string; sql: string }> = [
  {
    name: "0001_events",
    sql: `
CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL CHECK (day >= 0),
    at TEXT NOT NULL,
    actor TEXT NOT NULL,
    kind TEXT NOT NULL,
    accepted INTEGER NOT NULL CHECK (accepted IN (0, 1)),
    body TEXT NOT NULL
);
CREATE INDEX events_day ON events (day);
CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only');
END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only');
END;
`,
  },
  {
    name: "0002_sessions",
    sql: `
CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE TABLE login_failures (
    who_hash TEXT NOT NULL,
    at INTEGER NOT NULL
);
CREATE INDEX login_failures_who ON login_failures (who_hash, at);
`,
  },
  {
    name: "0003_world",
    sql: `
CREATE TABLE places (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    state TEXT NOT NULL,
    zone TEXT NOT NULL,
    known_for TEXT NOT NULL
);
CREATE TABLE villagers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    occupation TEXT NOT NULL,
    place_id TEXT NOT NULL REFERENCES places (id),
    brain_id TEXT NOT NULL,
    parent_id INTEGER REFERENCES villagers (id),
    alive INTEGER NOT NULL DEFAULT 1 CHECK (alive IN (0, 1)),
    last_turn INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE pace (
    provider TEXT PRIMARY KEY,
    state TEXT NOT NULL
);
CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
INSERT INTO places (id, name, state, zone, known_for) VALUES
    ('village', 'Abule Oja', 'Oyo', 'South-west', 'yam, cassava and garri, maize, aso-oke cloth'),
    ('bodija', 'Bodija market, Ibadan', 'Oyo', 'South-west', 'grains, yam, garri and livestock in small lots'),
    ('mile12', 'Mile 12 market, Lagos', 'Lagos', 'South-west', 'tomatoes, pepper, onions and yam from the north'),
    ('zakibiam', 'Zaki Biam yam market', 'Benue', 'Middle belt', 'yam by the hundred tubers'),
    ('dawanau', 'Dawanau grain market, Kano', 'Kano', 'North-west', 'grain, beans and groundnut');
INSERT INTO villagers (name, occupation, place_id, brain_id) VALUES
    ('Ade', 'yam farmer', 'village', 'minimax'),
    ('Bisi', 'rice seller', 'village', 'deepseek'),
    ('Kunle', 'lorry driver', 'village', 'glm'),
    ('Iya Sade', 'garri processor', 'village', 'minimax');
`,
  },
];

export function migrate(
  sql: Sql,
  migrations: ReadonlyArray<{ name: string; sql: string }> = MIGRATIONS,
): string[] {
  sql.script(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);",
  );
  const done = new Set(sql.run("SELECT name FROM schema_migrations").map((r) => r.name));
  const applied: string[] = [];
  for (const migration of migrations) {
    if (done.has(migration.name)) continue;
    sql.script(migration.sql);
    sql.run(
      "INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)",
      migration.name,
      new Date().toISOString(),
    );
    applied.push(migration.name);
  }
  return applied;
}

// VIL-4: the keeper refuses to run unless the database itself blocks log edits.
export function logIsProtected(sql: Sql): boolean {
  const names = new Set(
    sql
      .run("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'events'")
      .map((r) => r.name),
  );
  return names.has("events_no_update") && names.has("events_no_delete");
}
