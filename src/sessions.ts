import type { Sql } from "./sql.ts";

export const SESSION = {
  lifeMs: 12 * 60 * 60 * 1000,
  windowMs: 15 * 60 * 1000,
  maxFailures: 5,
} as const;

// SEC-19: expired rows are cleaned up whenever someone signs in.
export function cleanup(sql: Sql, now: number): void {
  sql.run("DELETE FROM sessions WHERE expires_at <= ?", now);
  sql.run("DELETE FROM login_failures WHERE at <= ?", now - SESSION.windowMs);
}

export function createSession(sql: Sql, idHash: string, now: number): void {
  cleanup(sql, now);
  sql.run("INSERT INTO sessions (id_hash, created_at, expires_at) VALUES (?, ?, ?)", idHash, now, now + SESSION.lifeMs);
}

export function sessionLive(sql: Sql, idHash: string, now: number): boolean {
  return sql.run("SELECT 1 AS live FROM sessions WHERE id_hash = ? AND expires_at > ?", idHash, now).length === 1;
}

export function endSession(sql: Sql, idHash: string): void {
  sql.run("DELETE FROM sessions WHERE id_hash = ?", idHash);
}

// Counted per visitor, so a stranger cannot lock the owner out (SEC-12).
export function loginBlocked(sql: Sql, whoHash: string, now: number): boolean {
  const rows = sql.run("SELECT COUNT(*) AS n FROM login_failures WHERE who_hash = ? AND at > ?", whoHash, now - SESSION.windowMs);
  return Number(rows[0].n) >= SESSION.maxFailures;
}

export function recordLoginFailure(sql: Sql, whoHash: string, now: number): void {
  sql.run("INSERT INTO login_failures (who_hash, at) VALUES (?, ?)", whoHash, now);
}
