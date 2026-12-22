import { DurableObject } from "cloudflare:workers";
import { chat } from "./ai.ts";
import { PROVIDER_BASE_URLS, providerKey } from "./config.ts";
import { makeKeeper } from "./keeper.ts";
import type { Galaxy, Keeper, TurnResult, VillageStatus } from "./keeper.ts";
import { logIsProtected, migrate } from "./migrations.ts";
import type { Sql } from "./sql.ts";

const TURN_GAP_MS = 10_000;

// VIL-1: the keeper. One instance per village, one writer.
export class Village extends DurableObject {
  private readonly keeper: Keeper;

  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    const storage = ctx.storage.sql;
    const sql: Sql = {
      run: (query, ...params) => storage.exec(query, ...params).toArray(),
      script: (statements) => {
        storage.exec(statements);
      },
      atomic: (work) => ctx.storage.transactionSync(work),
    };
    this.keeper = makeKeeper(sql, {
      now: () => Date.now(),
      random: () => Math.random(),
      chat: async (brain, messages) => {
        const key = providerKey(env, brain.provider);
        const baseUrl = PROVIDER_BASE_URLS[brain.provider];
        if (!key || !baseUrl) return { ok: false, error: "key_refused" };
        return chat({ baseUrl, key, model: brain.model, messages, maxTokens: 2048 });
      },
    });
    ctx.blockConcurrencyWhile(async () => {
      migrate(sql);
      if (!logIsProtected(sql)) throw new Error("log_unprotected");
    });
  }

  status(): VillageStatus { return this.keeper.status(); }
  galaxy(afterId: number): Galaxy { return this.keeper.galaxy(afterId); }
  turn(): Promise<TurnResult> { return this.keeper.turn(); }
  createSession(idHash: string): void { this.keeper.createSession(idHash); }
  sessionLive(idHash: string): boolean { return this.keeper.sessionLive(idHash); }
  endSession(idHash: string): void { this.keeper.endSession(idHash); }
  loginBlocked(whoHash: string): boolean { return this.keeper.loginBlocked(whoHash); }
  recordLoginFailure(whoHash: string): void { this.keeper.recordLoginFailure(whoHash); }

  // VIL-6: the one switch. Off cancels the next turn at once.
  async setRunning(on: boolean): Promise<boolean> {
    this.keeper.setRunning(on);
    if (on) await this.ctx.storage.setAlarm(Date.now() + 1_000);
    else await this.ctx.storage.deleteAlarm();
    return on;
  }

  async alarm(): Promise<void> {
    if (!this.keeper.running()) return;
    try {
      await this.keeper.turn();
    } finally {
      if (this.keeper.running()) await this.ctx.storage.setAlarm(Date.now() + TURN_GAP_MS);
    }
  }
}
