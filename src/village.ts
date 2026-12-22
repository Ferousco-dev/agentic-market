import { DurableObject } from "cloudflare:workers";
import { count } from "./eventlog.ts";
import { logIsProtected, migrate } from "./migrations.ts";
import type { Sql } from "./sql.ts";

export interface VillageStatus {
  events: number;
  logProtected: boolean;
  migrations: string[];
}

// VIL-1: the keeper. Plain code, one instance per village, one writer.
export class Village extends DurableObject {
  private readonly sql: Sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    const storage = ctx.storage.sql;
    this.sql = {
      run: (query, ...params) => storage.exec(query, ...params).toArray(),
      script: (statements) => {
        storage.exec(statements);
      },
    };
    ctx.blockConcurrencyWhile(async () => {
      migrate(this.sql);
      if (!logIsProtected(this.sql)) throw new Error("log_unprotected");
    });
  }

  status(): VillageStatus {
    return {
      events: count(this.sql),
      logProtected: logIsProtected(this.sql),
      migrations: this.sql
        .run("SELECT name FROM schema_migrations ORDER BY name")
        .map((r) => String(r.name)),
    };
  }
}
