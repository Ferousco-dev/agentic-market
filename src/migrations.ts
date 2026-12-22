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
