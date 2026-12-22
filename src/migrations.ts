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
  {
    // Prices are NBS national averages for May 2026, naira per kg (palm oil per 75cl bottle).
    // Sources are in research/prices.csv.
    name: "0004_economy",
    sql: `
CREATE TABLE goods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    base_price INTEGER NOT NULL CHECK (base_price > 0),
    food INTEGER NOT NULL CHECK (food IN (0, 1))
);
INSERT INTO goods (id, name, unit, base_price, food) VALUES
    ('yam', 'yam', 'kg', 2347, 1),
    ('rice', 'local rice', 'kg', 1905, 1),
    ('garri', 'white garri', 'kg', 813, 1),
    ('beans', 'brown beans', 'kg', 1345, 1),
    ('maize', 'white maize', 'kg', 816, 1),
    ('palm_oil', 'palm oil', 'bottle', 2397, 0);
ALTER TABLE villagers ADD COLUMN money INTEGER NOT NULL DEFAULT 0 CHECK (money >= 0);
ALTER TABLE villagers ADD COLUMN tokens_left INTEGER NOT NULL DEFAULT 0 CHECK (tokens_left >= 0);
ALTER TABLE villagers ADD COLUMN produces TEXT REFERENCES goods (id);
ALTER TABLE villagers ADD COLUMN output_per_day INTEGER NOT NULL DEFAULT 0 CHECK (output_per_day >= 0);
ALTER TABLE villagers ADD COLUMN turns_today INTEGER NOT NULL DEFAULT 0;
ALTER TABLE villagers ADD COLUMN born_day INTEGER NOT NULL DEFAULT 1;
ALTER TABLE villagers ADD COLUMN died_day INTEGER;
CREATE TABLE holdings (
    villager_id INTEGER NOT NULL REFERENCES villagers (id),
    good_id TEXT NOT NULL REFERENCES goods (id),
    qty INTEGER NOT NULL CHECK (qty >= 0),
    locked INTEGER NOT NULL DEFAULT 0 CHECK (locked >= 0 AND locked <= qty),
    PRIMARY KEY (villager_id, good_id)
);
CREATE TABLE offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL,
    maker_id INTEGER NOT NULL REFERENCES villagers (id),
    side TEXT NOT NULL CHECK (side IN ('sell', 'buy')),
    good_id TEXT NOT NULL REFERENCES goods (id),
    qty INTEGER NOT NULL CHECK (qty > 0),
    remaining INTEGER NOT NULL CHECK (remaining >= 0 AND remaining <= qty),
    price_each INTEGER NOT NULL CHECK (price_each > 0),
    to_id INTEGER REFERENCES villagers (id),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled', 'expired'))
);
CREATE INDEX offers_open ON offers (status, day);
CREATE TABLE trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL,
    offer_id INTEGER NOT NULL REFERENCES offers (id),
    seller_id INTEGER NOT NULL REFERENCES villagers (id),
    buyer_id INTEGER NOT NULL REFERENCES villagers (id),
    good_id TEXT NOT NULL REFERENCES goods (id),
    qty INTEGER NOT NULL CHECK (qty > 0),
    price_each INTEGER NOT NULL CHECK (price_each > 0)
);
CREATE TABLE commons (
    good_id TEXT PRIMARY KEY REFERENCES goods (id),
    qty INTEGER NOT NULL CHECK (qty >= 0)
);
CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    villager_id INTEGER NOT NULL REFERENCES villagers (id),
    day INTEGER NOT NULL,
    note TEXT NOT NULL
);
INSERT INTO villagers (name, occupation, place_id, brain_id) VALUES
    ('Alhaji Musa', 'supplier', 'village', 'deepseek'),
    ('Mama Tola', 'lender', 'village', 'glm');
UPDATE villagers SET tokens_left = 40000;
UPDATE villagers SET money = 20000, produces = 'yam', output_per_day = 6 WHERE name = 'Ade';
UPDATE villagers SET money = 60000 WHERE name = 'Bisi';
UPDATE villagers SET money = 30000 WHERE name = 'Kunle';
UPDATE villagers SET money = 15000, produces = 'garri', output_per_day = 5 WHERE name = 'Iya Sade';
UPDATE villagers SET money = 150000 WHERE name = 'Alhaji Musa';
UPDATE villagers SET money = 250000 WHERE name = 'Mama Tola';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'yam', 40 FROM villagers WHERE name = 'Ade';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'rice', 30 FROM villagers WHERE name = 'Bisi';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'garri', 6 FROM villagers WHERE name = 'Kunle';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'garri', 30 FROM villagers WHERE name = 'Iya Sade';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'rice', 40 FROM villagers WHERE name = 'Alhaji Musa';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'beans', 30 FROM villagers WHERE name = 'Alhaji Musa';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'palm_oil', 15 FROM villagers WHERE name = 'Alhaji Musa';
INSERT INTO holdings (villager_id, good_id, qty) SELECT id, 'maize', 8 FROM villagers WHERE name = 'Mama Tola';
INSERT INTO meta (key, value) VALUES ('day', '1'), ('commons_money', '0'), ('outside_money', '0');
`,
  },
  {
    name: "0005_life",
    sql: `
CREATE TABLE loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL,
    lender_id INTEGER NOT NULL REFERENCES villagers (id),
    borrower_id INTEGER NOT NULL REFERENCES villagers (id),
    principal INTEGER NOT NULL CHECK (principal > 0),
    due_amount INTEGER NOT NULL CHECK (due_amount >= principal),
    days INTEGER NOT NULL CHECK (days > 0),
    due_day INTEGER,
    collateral_good TEXT REFERENCES goods (id),
    collateral_qty INTEGER NOT NULL DEFAULT 0 CHECK (collateral_qty >= 0),
    status TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'active', 'repaid', 'defaulted', 'expired', 'void'))
);
CREATE INDEX loans_status ON loans (status);
CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL,
    employer_id INTEGER NOT NULL REFERENCES villagers (id),
    worker_id INTEGER NOT NULL REFERENCES villagers (id),
    wage INTEGER NOT NULL CHECK (wage > 0),
    days INTEGER NOT NULL CHECK (days > 0),
    days_left INTEGER NOT NULL CHECK (days_left >= 0),
    work TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'active', 'done', 'unpaid', 'expired', 'void'))
);
CREATE INDEX jobs_status ON jobs (status);
ALTER TABLE villagers ADD COLUMN occupation_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE villagers ADD COLUMN last_birth_day INTEGER NOT NULL DEFAULT 0;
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
    // All of a migration lands, or none of it does. A half-applied one cannot be re-run.
    sql.atomic(() => {
      sql.script(migration.sql);
      sql.run(
        "INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)",
        migration.name,
        new Date().toISOString(),
      );
    });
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
