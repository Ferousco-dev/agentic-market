// Village life on top of the ledger: loans with collateral, hired work, children,
// changing trade, private notes, and what the village knows about each person.
// Like the ledger, every function checks first and then changes all or nothing.

import { alive, estate, free, give, purse, Refusal, together, whole } from "./economy.ts";
import type { Sql } from "./sql.ts";

export const LIFE = {
  populationCap: 12,
  minAgeDays: 3,
  birthRestDays: 5,
  parentTokens: 30_000,
  parentMoney: 20_000,
  parentFood: 10,
  giftTokens: 12_000,
  giftMoney: 5_000,
  giftFood: 5,
  maxLoan: 10_000_000,
  maxInterestTimes: 3,
  maxLoanDays: 30,
  maxWage: 100_000,
  maxJobDays: 14,
  workerBonus: 3,
  maxPaidHands: 2,
  offerLifeDays: 2,
  occupationRestDays: 3,
  noteMaxChars: 200,
  notesKept: 3,
} as const;

const NAME = /^[A-Za-z][A-Za-z ]{1,19}$/;
const PLAIN = /^[A-Za-z][A-Za-z ,'-]{1,39}$/;
const TAKEN_NAMES = new Set(["all", "keeper", "everyone", "nobody"]);

const money = (sql: Sql, id: number): number => Number(sql.run("SELECT money FROM villagers WHERE id = ?", id)[0].money);
const pay = (sql: Sql, from: number, to: number, amount: number): void => {
  sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", amount, from);
  sql.run("UPDATE villagers SET money = money + ? WHERE id = ?", amount, to);
};

// ---------- loans ----------

export interface Loan {
  id: number; day: number; lenderId: number; borrowerId: number; principal: number; due: number;
  days: number; dueDay: number | null; good: string | null; qty: number; status: string;
}

function toLoan(r: Record<string, unknown>): Loan {
  return {
    id: Number(r.id), day: Number(r.day), lenderId: Number(r.lender_id), borrowerId: Number(r.borrower_id),
    principal: Number(r.principal), due: Number(r.due_amount), days: Number(r.days),
    dueDay: r.due_day === null ? null : Number(r.due_day), good: r.collateral_good === null ? null : String(r.collateral_good),
    qty: Number(r.collateral_qty), status: String(r.status),
  };
}

export function liveLoans(sql: Sql): Loan[] {
  return sql.run("SELECT * FROM loans WHERE status IN ('offered', 'active') ORDER BY id").map(toLoan);
}

export function offerLoan(
  sql: Sql, day: number, lenderId: number,
  terms: { toId: number; amount: number; repay: number; days: number; good: string | null; qty: number },
): number {
  if (!alive(sql, lenderId)) throw new Refusal("not_alive");
  if (terms.toId === lenderId || !alive(sql, terms.toId)) throw new Refusal("bad_person");
  if (!together(sql, lenderId, terms.toId)) throw new Refusal("not_here");
  if (!whole(terms.amount, 1, LIFE.maxLoan)) throw new Refusal("bad_amount");
  if (!whole(terms.repay, terms.amount, terms.amount * LIFE.maxInterestTimes)) throw new Refusal("bad_repayment");
  if (!whole(terms.days, 1, LIFE.maxLoanDays)) throw new Refusal("bad_days");
  if (terms.good !== null) {
    if (sql.run("SELECT 1 AS ok FROM goods WHERE id = ?", terms.good).length === 0) throw new Refusal("unknown_good");
    if (!whole(terms.qty, 1, 1_000)) throw new Refusal("bad_quantity");
  }
  const row = sql.run(
    "INSERT INTO loans (day, lender_id, borrower_id, principal, due_amount, days, collateral_good, collateral_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    day, lenderId, terms.toId, terms.amount, terms.repay, terms.days, terms.good, terms.good === null ? 0 : terms.qty,
  )[0];
  return Number(row.id);
}

export function takeLoan(sql: Sql, day: number, borrowerId: number, loanId: number): Loan {
  if (!alive(sql, borrowerId)) throw new Refusal("not_alive");
  const row = sql.run("SELECT * FROM loans WHERE id = ? AND status = 'offered'", loanId)[0];
  if (!row) throw new Refusal("no_such_loan");
  const loan = toLoan(row);
  if (loan.borrowerId !== borrowerId) throw new Refusal("not_for_you");
  if (alive(sql, loan.lenderId) && !together(sql, loan.lenderId, borrowerId)) throw new Refusal("not_here");
  return sql.atomic(() => {
    if (loan.good !== null && free(sql, borrowerId, loan.good) < loan.qty) throw new Refusal("not_enough_goods");
    if (!alive(sql, loan.lenderId) || money(sql, loan.lenderId) < loan.principal) throw new Refusal("lender_cannot_pay", loan.lenderId);
    if (loan.good !== null) sql.run("UPDATE holdings SET locked = locked + ? WHERE villager_id = ? AND good_id = ?", loan.qty, borrowerId, loan.good);
    pay(sql, loan.lenderId, borrowerId, loan.principal);
    sql.run("UPDATE loans SET status = 'active', due_day = ? WHERE id = ?", day + loan.days, loan.id);
    return { ...loan, status: "active", dueDay: day + loan.days };
  });
}

function release(sql: Sql, loan: Loan): void {
  if (loan.good !== null && loan.status === "active") {
    sql.run("UPDATE holdings SET locked = locked - ? WHERE villager_id = ? AND good_id = ?", loan.qty, loan.borrowerId, loan.good);
  }
}

export function repayLoan(sql: Sql, borrowerId: number, loanId: number): Loan {
  const row = sql.run("SELECT * FROM loans WHERE id = ? AND status = 'active'", loanId)[0];
  if (!row) throw new Refusal("no_such_loan");
  const loan = toLoan(row);
  if (loan.borrowerId !== borrowerId) throw new Refusal("not_your_loan");
  return sql.atomic(() => {
    if (money(sql, borrowerId) < loan.due) throw new Refusal("not_enough_money");
    pay(sql, borrowerId, loan.lenderId, loan.due);
    release(sql, loan);
    sql.run("UPDATE loans SET status = 'repaid' WHERE id = ?", loan.id);
    return { ...loan, status: "repaid" };
  });
}

// The pledge goes to the lender. Whatever was owed in money is not chased further.
function seize(sql: Sql, loan: Loan): void {
  if (loan.good !== null) {
    sql.run("UPDATE holdings SET qty = qty - ?, locked = locked - ? WHERE villager_id = ? AND good_id = ?", loan.qty, loan.qty, loan.borrowerId, loan.good);
    give(sql, loan.lenderId, loan.good, loan.qty);
  }
  sql.run("UPDATE loans SET status = 'defaulted' WHERE id = ?", loan.id);
}

export function settleLoans(sql: Sql, day: number): { defaulted: Loan[]; expired: number } {
  return sql.atomic(() => {
    const defaulted = liveLoans(sql).filter((l) => l.status === "active" && l.dueDay !== null && l.dueDay <= day);
    defaulted.forEach((loan) => seize(sql, loan));
    const old = liveLoans(sql).filter((l) => l.status === "offered" && day - l.day >= LIFE.offerLifeDays);
    old.forEach((loan) => sql.run("UPDATE loans SET status = 'expired' WHERE id = ?", loan.id));
    return { defaulted, expired: old.length };
  });
}

// ---------- hired work ----------

export interface Job { id: number; day: number; employerId: number; workerId: number; wage: number; days: number; daysLeft: number; work: string; status: string }

function toJob(r: Record<string, unknown>): Job {
  return {
    id: Number(r.id), day: Number(r.day), employerId: Number(r.employer_id), workerId: Number(r.worker_id), wage: Number(r.wage),
    days: Number(r.days), daysLeft: Number(r.days_left), work: String(r.work), status: String(r.status),
  };
}

export function liveJobs(sql: Sql): Job[] {
  return sql.run("SELECT * FROM jobs WHERE status IN ('offered', 'active') ORDER BY id").map(toJob);
}

export function offerJob(sql: Sql, day: number, employerId: number, terms: { toId: number; wage: number; days: number; work: string }): number {
  if (!alive(sql, employerId)) throw new Refusal("not_alive");
  if (terms.toId === employerId || !alive(sql, terms.toId)) throw new Refusal("bad_person");
  if (!together(sql, employerId, terms.toId)) throw new Refusal("not_here");
  if (!whole(terms.wage, 1, LIFE.maxWage)) throw new Refusal("bad_wage");
  if (!whole(terms.days, 1, LIFE.maxJobDays)) throw new Refusal("bad_days");
  const work = terms.work.trim();
  if (!PLAIN.test(work)) throw new Refusal("bad_words");
  const row = sql.run(
    "INSERT INTO jobs (day, employer_id, worker_id, wage, days, days_left, work) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    day, employerId, terms.toId, terms.wage, terms.days, terms.days, work,
  )[0];
  return Number(row.id);
}

export function takeJob(sql: Sql, workerId: number, jobId: number): Job {
  if (!alive(sql, workerId)) throw new Refusal("not_alive");
  const row = sql.run("SELECT * FROM jobs WHERE id = ? AND status = 'offered'", jobId)[0];
  if (!row) throw new Refusal("no_such_job");
  const job = toJob(row);
  if (job.workerId !== workerId) throw new Refusal("not_for_you");
  if (!alive(sql, job.employerId)) throw new Refusal("no_such_job");
  if (!together(sql, job.employerId, workerId)) throw new Refusal("not_here");
  if (sql.run("SELECT 1 AS ok FROM jobs WHERE worker_id = ? AND status = 'active'", workerId).length > 0) throw new Refusal("already_working");
  sql.run("UPDATE jobs SET status = 'active' WHERE id = ?", job.id);
  return { ...job, status: "active" };
}

// Wages are paid each night. An employer who cannot pay loses the worker and is named.
export function payJobs(sql: Sql, day: number): { paid: Job[]; unpaid: Job[]; bonus: Record<number, number>; expired: number } {
  return sql.atomic(() => {
    const paid: Job[] = [];
    const unpaid: Job[] = [];
    const hands: Record<number, number> = {};
    for (const job of liveJobs(sql).filter((j) => j.status === "active")) {
      if (money(sql, job.employerId) < job.wage) {
        sql.run("UPDATE jobs SET status = 'unpaid' WHERE id = ?", job.id);
        unpaid.push(job);
        continue;
      }
      pay(sql, job.employerId, job.workerId, job.wage);
      const left = job.daysLeft - 1;
      sql.run("UPDATE jobs SET days_left = ?, status = ? WHERE id = ?", left, left === 0 ? "done" : "active", job.id);
      paid.push({ ...job, daysLeft: left });
      hands[job.employerId] = Math.min(LIFE.maxPaidHands, (hands[job.employerId] ?? 0) + 1);
    }
    const bonus: Record<number, number> = {};
    for (const [id, count] of Object.entries(hands)) bonus[Number(id)] = count * LIFE.workerBonus;
    const old = liveJobs(sql).filter((j) => j.status === "offered" && day - j.day >= LIFE.offerLifeDays);
    old.forEach((job) => sql.run("UPDATE jobs SET status = 'expired' WHERE id = ?", job.id));
    return { paid, unpaid, bonus, expired: old.length };
  });
}

// ---------- children ----------

// VIL-8: a child is born only when the keeper's checks pass. The parent gives part of
// their own strength, money and food, so nothing is made from nothing.
export function birth(sql: Sql, day: number, parentId: number, wantedName: string, brainIds: readonly string[]): { id: number; name: string; brainId: string } {
  if (!alive(sql, parentId)) throw new Refusal("not_alive");
  const name = wantedName.trim().replace(/\s+/g, " ");
  if (!NAME.test(name) || TAKEN_NAMES.has(name.toLowerCase())) throw new Refusal("bad_name");
  if (sql.run("SELECT 1 AS ok FROM villagers WHERE lower(name) = ?", name.toLowerCase()).length > 0) throw new Refusal("name_taken");
  if (Number(sql.run("SELECT COUNT(*) AS n FROM villagers WHERE alive = 1")[0].n) >= LIFE.populationCap) throw new Refusal("village_full");
  const parent = sql.run("SELECT occupation, place_id, born_day, last_birth_day FROM villagers WHERE id = ?", parentId)[0];
  if (day - Number(parent.born_day) < LIFE.minAgeDays) throw new Refusal("too_young");
  if (Number(parent.last_birth_day) > 0 && day - Number(parent.last_birth_day) < LIFE.birthRestDays) throw new Refusal("too_soon");
  const own = purse(sql, parentId);
  if (own.tokens < LIFE.parentTokens) throw new Refusal("too_weak");
  if (own.money < LIFE.parentMoney) throw new Refusal("not_enough_money");
  const food = sql.run(
    "SELECT h.good_id, h.qty - h.locked AS free FROM holdings h JOIN goods g ON g.id = h.good_id WHERE h.villager_id = ? AND g.food = 1 ORDER BY free DESC, h.good_id LIMIT 1",
    parentId,
  )[0];
  if (!food || Number(food.free) < LIFE.parentFood) throw new Refusal("not_enough_food");
  if (brainIds.length === 0) throw new Refusal("no_brain");
  const counts = new Map(sql.run("SELECT brain_id, COUNT(*) AS n FROM villagers WHERE alive = 1 GROUP BY brain_id").map((r) => [String(r.brain_id), Number(r.n)]));
  const brainId = [...brainIds].sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))[0];

  return sql.atomic(() => {
    const row = sql.run(
      "INSERT INTO villagers (name, occupation, place_id, brain_id, parent_id, born_day, money, tokens_left) VALUES (?, ?, ?, ?, ?, ?, 0, 0) RETURNING id",
      name, "young " + String(parent.occupation), String(parent.place_id), brainId, parentId, day,
    )[0];
    const id = Number(row.id);
    pay(sql, parentId, id, LIFE.giftMoney);
    sql.run("UPDATE villagers SET tokens_left = tokens_left - ?, last_birth_day = ? WHERE id = ?", LIFE.giftTokens, day, parentId);
    sql.run("UPDATE villagers SET tokens_left = ? WHERE id = ?", LIFE.giftTokens, id);
    sql.run("UPDATE holdings SET qty = qty - ? WHERE villager_id = ? AND good_id = ?", LIFE.giftFood, parentId, food.good_id);
    give(sql, id, String(food.good_id), LIFE.giftFood);
    return { id, name, brainId };
  });
}

// ---------- trade, notes, reputation ----------

export function become(sql: Sql, day: number, id: number, wanted: string): string {
  if (!alive(sql, id)) throw new Refusal("not_alive");
  const occupation = wanted.trim().replace(/\s+/g, " ").toLowerCase();
  if (!PLAIN.test(occupation) || occupation === "keeper") throw new Refusal("bad_words");
  const last = Number(sql.run("SELECT occupation_day FROM villagers WHERE id = ?", id)[0].occupation_day);
  if (last > 0 && day - last < LIFE.occupationRestDays) throw new Refusal("too_soon");
  sql.run("UPDATE villagers SET occupation = ?, occupation_day = ? WHERE id = ?", occupation, day, id);
  return occupation;
}

export function addNote(sql: Sql, day: number, id: number, note: string): void {
  sql.run("INSERT INTO notes (villager_id, day, note) VALUES (?, ?, ?)", id, day, note.trim().slice(0, LIFE.noteMaxChars));
}

export function lastNotes(sql: Sql, id: number): string[] {
  return sql.run("SELECT day, note FROM notes WHERE villager_id = ? ORDER BY id DESC LIMIT ?", id, LIFE.notesKept).reverse().map((r) => `Day ${r.day}: ${r.note}`);
}

// A CV nobody writes for themselves: it is counted from what the keeper recorded.
export interface Cv { age: number; trades: number; loansRepaid: number; loansDefaulted: number; promisesBroken: number; jobsDone: number; jobsUnpaid: number; children: number }

export function cv(sql: Sql, id: number, day: number): Cv {
  const n = (query: string, ...params: unknown[]): number => Number(sql.run(query, ...params)[0].n);
  const who = sql.run("SELECT name, born_day, died_day FROM villagers WHERE id = ?", id)[0];
  return {
    age: Math.max(0, Number(who.died_day ?? day) - Number(who.born_day)),
    trades: n("SELECT COUNT(*) AS n FROM trades WHERE seller_id = ? OR buyer_id = ?", id, id),
    loansRepaid: n("SELECT COUNT(*) AS n FROM loans WHERE borrower_id = ? AND status = 'repaid'", id),
    loansDefaulted: n("SELECT COUNT(*) AS n FROM loans WHERE borrower_id = ? AND status = 'defaulted'", id),
    promisesBroken: n("SELECT COUNT(*) AS n FROM events WHERE kind = 'promise_broken' AND actor = ?", who.name),
    jobsDone: n("SELECT COUNT(*) AS n FROM jobs WHERE worker_id = ? AND status = 'done'", id),
    jobsUnpaid: n("SELECT COUNT(*) AS n FROM jobs WHERE employer_id = ? AND status = 'unpaid'", id),
    children: n("SELECT COUNT(*) AS n FROM villagers WHERE parent_id = ?", id),
  };
}

// ---------- death ----------

// Debts and work are settled before the estate is shared out (VIL-21).
export function death(sql: Sql, id: number, day: number): { heirs: number[]; seized: Loan[] } {
  return sql.atomic(() => {
    const seized: Loan[] = [];
    for (const loan of liveLoans(sql).filter((l) => l.lenderId === id || l.borrowerId === id)) {
      if (loan.status === "offered") {
        sql.run("UPDATE loans SET status = 'expired' WHERE id = ?", loan.id);
      } else if (loan.borrowerId === id) {
        seize(sql, loan);
        seized.push(loan);
      } else {
        release(sql, loan);
        sql.run("UPDATE loans SET status = 'void' WHERE id = ?", loan.id);
      }
    }
    sql.run("UPDATE jobs SET status = 'void' WHERE status IN ('offered', 'active') AND (employer_id = ? OR worker_id = ?)", id, id);
    sql.run("UPDATE trips SET status = 'void' WHERE status = 'offered' AND (passenger_id = ? OR driver_id = ?)", id, id);
    return { heirs: estate(sql, id, day).heirs, seized };
  });
}
