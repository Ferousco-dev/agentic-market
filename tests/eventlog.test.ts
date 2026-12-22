import assert from "node:assert/strict";
import { test } from "node:test";
import { append, count, read } from "../src/eventlog.ts";
import { logIsProtected, migrate, MIGRATIONS } from "../src/migrations.ts";
import { memorySql } from "./helpers.ts";

function village() {
  const db = memorySql();
  migrate(db.sql);
  return db;
}

test("append then read in order", () => {
  const { sql, close } = village();
  const first = append(sql, { day: 1, actor: "ade", kind: "message", body: { to: "bisi", text: "E kaaro" } });
  const second = append(sql, { day: 1, actor: "bisi", kind: "offer", body: { good: "yam" }, accepted: false });
  const events = read(sql);
  assert.deepEqual(events.map((e) => e.id), [first, second]);
  assert.equal(events[0].body.text, "E kaaro");
  assert.equal(events[0].accepted, true);
  assert.equal(events[1].accepted, false);
  assert.deepEqual(read(sql, first).map((e) => e.id), [second]);
  assert.equal(count(sql), 2);
  close();
});

test("log rows cannot be edited", () => {
  const { sql, close } = village();
  append(sql, { day: 1, actor: "ade", kind: "message", body: {} });
  assert.throws(() => sql.run("UPDATE events SET actor = 'someone else'"), /append-only/);
  assert.equal(read(sql)[0].actor, "ade");
  close();
});

test("log rows cannot be deleted", () => {
  const { sql, close } = village();
  append(sql, { day: 1, actor: "ade", kind: "message", body: {} });
  assert.throws(() => sql.run("DELETE FROM events"), /append-only/);
  assert.equal(count(sql), 1);
  close();
});

test("migrating twice applies each migration once", () => {
  const { sql, close } = village();
  assert.deepEqual(migrate(sql), []);
  close();
});

test("the keeper can tell when the log is not protected", () => {
  const { sql, close } = memorySql();
  const withoutTriggers = MIGRATIONS[0].sql.slice(0, MIGRATIONS[0].sql.indexOf("CREATE TRIGGER"));
  migrate(sql, [{ name: "0001_events", sql: withoutTriggers }]);
  assert.equal(logIsProtected(sql), false);
  close();
  const protectedDb = village();
  assert.equal(logIsProtected(protectedDb.sql), true);
  protectedDb.close();
});

test("a migration that fails halfway leaves nothing behind and can be tried again", () => {
  const { sql } = memorySql();
  const broken = [{ name: "0001_broken", sql: "CREATE TABLE half (id INTEGER); INSERT INTO missing_table VALUES (1);" }];
  assert.throws(() => migrate(sql, broken));
  assert.equal(sql.run("SELECT name FROM sqlite_master WHERE name = 'half'").length, 0);
  assert.equal(sql.run("SELECT name FROM schema_migrations").length, 0);
  assert.deepEqual(migrate(sql, [{ name: "0001_broken", sql: "CREATE TABLE half (id INTEGER);" }]), ["0001_broken"]);
});

// Cloudflare's database allows far fewer joined SELECTs in one statement than Node's does,
// so a migration can pass every test here and still fail on the real thing.
test("no migration joins more SELECTs than Cloudflare allows", () => {
  for (const migration of MIGRATIONS) {
    for (const statement of migration.sql.split(";")) {
      const joins = statement.match(/\b(UNION|INTERSECT|EXCEPT)\b/gi)?.length ?? 0;
      assert.ok(joins <= 4, `${migration.name} joins ${joins + 1} SELECTs in one statement`);
    }
  }
});
