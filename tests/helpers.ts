import { DatabaseSync } from "node:sqlite";
import type { ChatResult } from "../src/ai.ts";
import { makeKeeper } from "../src/keeper.ts";
import type { Keeper } from "../src/keeper.ts";
import { migrate } from "../src/migrations.ts";
import type { Row, Sql } from "../src/sql.ts";

export function memorySql(): { sql: Sql; close: () => void } {
  const db = new DatabaseSync(":memory:");
  const sql: Sql = {
    run: (query, ...params) => db.prepare(query).all(...(params as never[])) as Row[],
    script: (statements) => db.exec(statements),
    atomic: (work) => {
      db.exec("SAVEPOINT work");
      try {
        const result = work();
        db.exec("RELEASE work");
        return result;
      } catch (error) {
        db.exec("ROLLBACK TO work");
        db.exec("RELEASE work");
        throw error;
      }
    },
  };
  return { sql, close: () => db.close() };
}

export interface TestVillage {
  sql: Sql;
  keeper: Keeper;
  clock: { now: number };
  calls: Array<{ brain: string; prompt: string }>;
  replies: ChatResult[];
  // Numbers the keeper will roll next, for weather and bad luck. Empty means a plain day.
  luck: number[];
}

export function speech(to: string, say: string): ChatResult {
  return { ok: true, text: JSON.stringify({ to, say }), inputTokens: 100, outputTokens: 20 };
}

export function asking(to: string, say: string, ask: Record<string, unknown>): ChatResult {
  return { ok: true, text: JSON.stringify({ to, say, do: ask }), inputTokens: 100, outputTokens: 20 };
}

// A whole village in memory, with a fake model that answers from a queue.
export function testVillage(): TestVillage {
  const { sql } = memorySql();
  migrate(sql);
  const clock = { now: Date.UTC(2026, 11, 22, 9, 0, 0) };
  const calls: TestVillage["calls"] = [];
  const replies: ChatResult[] = [];
  const luck: number[] = [];
  const keeper = makeKeeper(sql, {
    now: () => clock.now,
    random: () => luck.shift() ?? 0.5,
    chat: async (brain, messages) => {
      calls.push({ brain: brain.id, prompt: messages.map((m) => m.content).join("\n") });
      return replies.shift() ?? speech("all", "E kaaro o");
    },
  });
  return { sql, keeper, clock, calls, replies, luck };
}
