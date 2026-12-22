import { DatabaseSync } from "node:sqlite";
import type { Row, Sql } from "../src/sql.ts";

export function memorySql(): { sql: Sql; close: () => void } {
  const db = new DatabaseSync(":memory:");
  const sql: Sql = {
    run: (query, ...params) => db.prepare(query).all(...(params as never[])) as Row[],
    script: (statements) => db.exec(statements),
  };
  return { sql, close: () => db.close() };
}
