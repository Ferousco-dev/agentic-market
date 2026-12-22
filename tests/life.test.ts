import assert from "node:assert/strict";
import { test } from "node:test";
import { allMoney, ECONOMY, postOffer, purse, Refusal } from "../src/economy.ts";
import { parseAction } from "../src/keeper.ts";
import { become, birth, cv, death, lastNotes, LIFE, liveJobs, liveLoans, offerJob, offerLoan, payJobs, repayLoan, settleLoans, takeJob, takeLoan, addNote } from "../src/life.ts";
import { migrate } from "../src/migrations.ts";
import { PACE } from "../src/pacer.ts";
import type { Sql } from "../src/sql.ts";
import { asking, memorySql, speech, testVillage } from "./helpers.ts";
import type { TestVillage } from "./helpers.ts";

const BRAIN_IDS = ["minimax", "deepseek", "glm"];

function world(): { sql: Sql; id: (name: string) => number; snapshot: () => string } {
  const { sql } = memorySql();
  migrate(sql);
  const id = (name: string): number => Number(sql.run("SELECT id FROM villagers WHERE name = ?", name)[0].id);
  const snapshot = (): string =>
    JSON.stringify([
      sql.run("SELECT id, name, occupation, money, tokens_left, alive FROM villagers ORDER BY id"),
      sql.run("SELECT * FROM holdings ORDER BY villager_id, good_id"),
      sql.run("SELECT * FROM loans ORDER BY id"),
      sql.run("SELECT * FROM jobs ORDER BY id"),
    ]);
  return { sql, id, snapshot };
}

function refusal(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    if (error instanceof Refusal) return error.code;
    throw error;
  }
  return "allowed";
}

const terms = (toId: number, more: Partial<{ amount: number; repay: number; days: number; good: string | null; qty: number }> = {}) => ({
  toId, amount: 10_000, repay: 11_500, days: 5, good: "yam" as string | null, qty: 6, ...more,
});

test("a loan moves the money, holds the pledge, and repaying gives the pledge back", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [tola, ade] = [w.id("Mama Tola"), w.id("Ade")];
  const loan = offerLoan(w.sql, 1, tola, terms(ade));
  assert.equal(purse(w.sql, ade).money, 20_000);
  const taken = takeLoan(w.sql, 1, ade, loan);
  assert.deepEqual([taken.status, taken.dueDay], ["active", 6]);
  assert.deepEqual([purse(w.sql, ade).money, purse(w.sql, tola).money], [30_000, 240_000]);
  assert.deepEqual(purse(w.sql, ade).holdings, [{ good: "yam", qty: 40, locked: 6 }]);
  assert.equal(refusal(() => postOffer(w.sql, 1, ade, { side: "sell", good: "yam", qty: 35, price: 2000, toId: null })), "not_enough_goods");
  repayLoan(w.sql, ade, loan);
  assert.deepEqual([purse(w.sql, ade).money, purse(w.sql, tola).money], [18_500, 251_500]);
  assert.deepEqual(purse(w.sql, ade).holdings, [{ good: "yam", qty: 40, locked: 0 }]);
  assert.equal(liveLoans(w.sql).length, 0);
  assert.equal(allMoney(w.sql), total);
});

test("the keeper refuses every loan ask that breaks a rule, and a refusal changes nothing", () => {
  const w = world();
  const [tola, ade, bisi, kunle] = [w.id("Mama Tola"), w.id("Ade"), w.id("Bisi"), w.id("Kunle")];
  const offered = offerLoan(w.sql, 1, tola, terms(ade));
  const tooBig = offerLoan(w.sql, 1, kunle, terms(ade, { amount: 30_001, repay: 31_000, good: null }));
  const bigPledge = offerLoan(w.sql, 1, tola, terms(ade, { qty: 41 }));
  const active = offerLoan(w.sql, 1, tola, terms(bisi, { good: "rice", qty: 5, amount: 70_000, repay: 80_000 }));
  takeLoan(w.sql, 1, bisi, active);
  w.sql.run("UPDATE villagers SET money = 100 WHERE id = ?", bisi);
  w.sql.run("UPDATE villagers SET money = money + 129900 WHERE id = ?", tola);
  const before = w.snapshot();
  const asks: Array<[string, () => unknown]> = [
    ["bad_person", () => offerLoan(w.sql, 1, tola, terms(tola))],
    ["bad_person", () => offerLoan(w.sql, 1, tola, terms(999))],
    ["bad_amount", () => offerLoan(w.sql, 1, tola, terms(ade, { amount: 0 }))],
    ["bad_amount", () => offerLoan(w.sql, 1, tola, terms(ade, { amount: 1.5 }))],
    ["bad_amount", () => offerLoan(w.sql, 1, tola, terms(ade, { amount: LIFE.maxLoan + 1, repay: LIFE.maxLoan + 1 }))],
    ["bad_repayment", () => offerLoan(w.sql, 1, tola, terms(ade, { repay: 9_999 }))],
    ["bad_repayment", () => offerLoan(w.sql, 1, tola, terms(ade, { repay: 30_001 }))],
    ["bad_days", () => offerLoan(w.sql, 1, tola, terms(ade, { days: 0 }))],
    ["bad_days", () => offerLoan(w.sql, 1, tola, terms(ade, { days: LIFE.maxLoanDays + 1 }))],
    ["unknown_good", () => offerLoan(w.sql, 1, tola, terms(ade, { good: "gold" }))],
    ["bad_quantity", () => offerLoan(w.sql, 1, tola, terms(ade, { qty: 0 }))],
    ["no_such_loan", () => takeLoan(w.sql, 1, ade, 999)],
    ["not_for_you", () => takeLoan(w.sql, 1, bisi, offered)],
    ["not_enough_goods", () => takeLoan(w.sql, 1, ade, bigPledge)],
    ["lender_cannot_pay", () => takeLoan(w.sql, 1, ade, tooBig)],
    ["no_such_loan", () => takeLoan(w.sql, 1, bisi, active)],
    ["no_such_loan", () => repayLoan(w.sql, ade, offered)],
    ["not_your_loan", () => repayLoan(w.sql, ade, active)],
    ["not_enough_money", () => repayLoan(w.sql, bisi, active)],
  ];
  for (const [code, ask] of asks) assert.equal(refusal(ask), code);
  assert.equal(w.snapshot(), before);
});

test("a lender who offers money they do not have is named", () => {
  const w = world();
  const loan = offerLoan(w.sql, 1, w.id("Kunle"), terms(w.id("Ade"), { amount: 50_000, repay: 55_000, good: null }));
  try {
    takeLoan(w.sql, 1, w.id("Ade"), loan);
    assert.fail("money was lent that did not exist");
  } catch (error) {
    assert.ok(error instanceof Refusal);
    assert.deepEqual([error.code, error.brokenBy], ["lender_cannot_pay", w.id("Kunle")]);
  }
});

test("when many race to take one loan, only the named borrower gets it, once", async () => {
  const w = world();
  const total = allMoney(w.sql);
  const loan = offerLoan(w.sql, 1, w.id("Mama Tola"), terms(w.id("Ade")));
  const racers = ["Ade", "Bisi", "Ade", "Kunle", "Ade", "Iya Sade"];
  const results = await Promise.all(racers.map(async (name) => refusal(() => takeLoan(w.sql, 1, w.id(name), loan))));
  assert.equal(results.filter((r) => r === "allowed").length, 1);
  assert.equal(purse(w.sql, w.id("Ade")).money, 30_000);
  assert.equal(purse(w.sql, w.id("Ade")).holdings[0].locked, 6);
  assert.equal(allMoney(w.sql), total);
});

test("a loan not repaid by its night is a default, and the lender keeps the pledge", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [tola, ade] = [w.id("Mama Tola"), w.id("Ade")];
  const loan = offerLoan(w.sql, 1, tola, terms(ade, { days: 2 }));
  const stale = offerLoan(w.sql, 1, tola, terms(w.id("Bisi"), { good: null }));
  takeLoan(w.sql, 1, ade, loan);
  assert.deepEqual(settleLoans(w.sql, 2), { defaulted: [], expired: 0 });
  const settled = settleLoans(w.sql, 3);
  assert.deepEqual([settled.defaulted.map((l) => l.id), settled.expired], [[loan], 1]);
  assert.deepEqual(purse(w.sql, ade).holdings, [{ good: "yam", qty: 34, locked: 0 }]);
  assert.equal(purse(w.sql, tola).holdings.find((h) => h.good === "yam")?.qty, 6);
  assert.equal(purse(w.sql, ade).money, 30_000);
  assert.equal(refusal(() => repayLoan(w.sql, ade, loan)), "no_such_loan");
  assert.equal(refusal(() => takeLoan(w.sql, 3, w.id("Bisi"), stale)), "no_such_loan");
  assert.equal(settleLoans(w.sql, 4).defaulted.length, 0);
  assert.equal(allMoney(w.sql), total);
});

test("hired work pays a wage each night and adds to what the farm yields", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [ade, kunle, bisi] = [w.id("Ade"), w.id("Kunle"), w.id("Bisi")];
  const job = offerJob(w.sql, 1, ade, { toId: kunle, wage: 1_500, days: 2, work: " carry yam " });
  const other = offerJob(w.sql, 1, bisi, { toId: kunle, wage: 900, days: 1, work: "sweep the stall" });
  assert.deepEqual(payJobs(w.sql, 1).paid, []);
  assert.equal(takeJob(w.sql, kunle, job).work, "carry yam");
  assert.equal(refusal(() => takeJob(w.sql, kunle, other)), "already_working");
  const first = payJobs(w.sql, 1);
  assert.deepEqual([first.paid.map((j) => j.daysLeft), first.bonus], [[1], { [ade]: LIFE.workerBonus }]);
  assert.deepEqual([purse(w.sql, ade).money, purse(w.sql, kunle).money], [18_500, 31_500]);
  const second = payJobs(w.sql, 2);
  assert.equal(second.paid[0].daysLeft, 0);
  assert.equal(liveJobs(w.sql).filter((j) => j.status === "active").length, 0);
  const third = payJobs(w.sql, 3);
  assert.deepEqual([third.paid.length, third.expired], [0, 1]);
  assert.equal(cv(w.sql, kunle, 3).jobsDone, 1);
  assert.equal(allMoney(w.sql), total);
});

test("an employer who cannot pay loses the worker and it goes on their record", () => {
  const w = world();
  const [ade, kunle] = [w.id("Ade"), w.id("Kunle")];
  takeJob(w.sql, kunle, offerJob(w.sql, 1, ade, { toId: kunle, wage: 25_000, days: 3, work: "weed the farm" }));
  const night = payJobs(w.sql, 1);
  assert.deepEqual([night.paid.length, night.unpaid.length, night.bonus], [0, 1, {}]);
  assert.deepEqual([purse(w.sql, ade).money, purse(w.sql, kunle).money], [20_000, 30_000]);
  assert.equal(cv(w.sql, ade, 2).jobsUnpaid, 1);
  assert.equal(liveJobs(w.sql).length, 0);
});

test("the keeper refuses job asks that break a rule", () => {
  const w = world();
  const [ade, kunle, bisi] = [w.id("Ade"), w.id("Kunle"), w.id("Bisi")];
  const job = offerJob(w.sql, 1, ade, { toId: kunle, wage: 1_000, days: 1, work: "carry yam" });
  const before = w.snapshot();
  const asks: Array<[string, () => unknown]> = [
    ["bad_person", () => offerJob(w.sql, 1, ade, { toId: ade, wage: 1, days: 1, work: "work" })],
    ["bad_wage", () => offerJob(w.sql, 1, ade, { toId: kunle, wage: 0, days: 1, work: "work" })],
    ["bad_wage", () => offerJob(w.sql, 1, ade, { toId: kunle, wage: LIFE.maxWage + 1, days: 1, work: "work" })],
    ["bad_days", () => offerJob(w.sql, 1, ade, { toId: kunle, wage: 1, days: LIFE.maxJobDays + 1, work: "work" })],
    ["bad_words", () => offerJob(w.sql, 1, ade, { toId: kunle, wage: 1, days: 1, work: "<script>alert(1)</script>" })],
    ["bad_words", () => offerJob(w.sql, 1, ade, { toId: kunle, wage: 1, days: 1, work: "x".repeat(41) })],
    ["not_for_you", () => takeJob(w.sql, bisi, job)],
    ["no_such_job", () => takeJob(w.sql, kunle, 999)],
  ];
  for (const [code, ask] of asks) assert.equal(refusal(ask), code);
  assert.equal(w.snapshot(), before);
});

test("a child is born from the parent's own strength, money and food, never from nothing", () => {
  const w = world();
  const total = allMoney(w.sql);
  const ade = w.id("Ade");
  const tokens = (): number => Number(w.sql.run("SELECT SUM(tokens_left) AS n FROM villagers")[0].n);
  const strength = tokens();
  const yam = (): number => Number(w.sql.run("SELECT SUM(qty) AS n FROM holdings WHERE good_id = 'yam'")[0].n);
  const child = birth(w.sql, 4, ade, "  Tunde ", BRAIN_IDS);
  assert.deepEqual([child.name, child.brainId], ["Tunde", "minimax"]);
  const row = w.sql.run("SELECT occupation, place_id, parent_id, born_day, alive FROM villagers WHERE id = ?", child.id)[0];
  assert.deepEqual({ ...row }, { occupation: "young yam farmer", place_id: "village", parent_id: ade, born_day: 4, alive: 1 });
  assert.deepEqual(purse(w.sql, child.id), { money: LIFE.giftMoney, tokens: LIFE.giftTokens, holdings: [{ good: "yam", qty: LIFE.giftFood, locked: 0 }] });
  assert.deepEqual([purse(w.sql, ade).money, purse(w.sql, ade).tokens], [20_000 - LIFE.giftMoney, 40_000 - LIFE.giftTokens]);
  assert.deepEqual([allMoney(w.sql), tokens(), yam()], [total, strength, 40]);
  assert.equal(cv(w.sql, ade, 4).children, 1);
});

test("the keeper refuses a birth unless every condition is met", () => {
  const w = world();
  const ade = w.id("Ade");
  const before = w.snapshot();
  const set = (column: string, value: number): void => {
    w.sql.run(`UPDATE villagers SET ${column} = ? WHERE id = ?`, value, ade);
  };
  assert.equal(refusal(() => birth(w.sql, 3, ade, "Tunde", BRAIN_IDS)), "too_young");
  for (const name of ["", "x", "T", "all", "Keeper", "Tunde2", "<b>Tunde</b>", "A".repeat(21), "Tun-de"]) {
    assert.equal(refusal(() => birth(w.sql, 4, ade, name, BRAIN_IDS)), "bad_name", name);
  }
  assert.equal(refusal(() => birth(w.sql, 4, ade, "bisi", BRAIN_IDS)), "name_taken");
  assert.equal(refusal(() => birth(w.sql, 4, ade, "Tunde", [])), "no_brain");
  set("tokens_left", LIFE.parentTokens - 1);
  assert.equal(refusal(() => birth(w.sql, 4, ade, "Tunde", BRAIN_IDS)), "too_weak");
  set("tokens_left", 40_000);
  set("money", LIFE.parentMoney - 1);
  assert.equal(refusal(() => birth(w.sql, 4, ade, "Tunde", BRAIN_IDS)), "not_enough_money");
  set("money", 20_000);
  assert.equal(w.snapshot(), before);

  postOffer(w.sql, 4, ade, { side: "sell", good: "yam", qty: 31, price: 2000, toId: null });
  assert.equal(refusal(() => birth(w.sql, 4, ade, "Tunde", BRAIN_IDS)), "not_enough_food");
  assert.equal(refusal(() => birth(w.sql, 4, w.id("Mama Tola"), "Tunde", BRAIN_IDS)), "not_enough_food");
  w.sql.run("UPDATE villagers SET alive = 0 WHERE name = 'Kunle'");
  assert.equal(refusal(() => birth(w.sql, 4, w.id("Kunle"), "Tunde", BRAIN_IDS)), "not_alive");
});

test("the village cannot grow past its cap, and a parent must rest between children", () => {
  const w = world();
  const bisi = w.id("Bisi");
  birth(w.sql, 4, bisi, "Tunde", BRAIN_IDS);
  assert.equal(refusal(() => birth(w.sql, 4 + LIFE.birthRestDays - 1, bisi, "Sola", BRAIN_IDS)), "too_soon");
  w.sql.run("UPDATE villagers SET tokens_left = 80000 WHERE id = ?", bisi);
  assert.equal(birth(w.sql, 4 + LIFE.birthRestDays, bisi, "Sola", BRAIN_IDS).brainId, "deepseek");
  for (let i = 0; w.sql.run("SELECT COUNT(*) AS n FROM villagers WHERE alive = 1")[0].n < LIFE.populationCap; i++) {
    w.sql.run("INSERT INTO villagers (name, occupation, place_id, brain_id) VALUES (?, 'trader', 'village', 'glm')", "Extra" + "abcdefgh"[i]);
  }
  w.sql.run("UPDATE villagers SET tokens_left = 80000 WHERE name = 'Alhaji Musa'");
  assert.equal(refusal(() => birth(w.sql, 20, w.id("Alhaji Musa"), "Dele", BRAIN_IDS)), "village_full");
  w.sql.run("UPDATE villagers SET alive = 0 WHERE name = 'Extraa'");
  assert.equal(birth(w.sql, 20, w.id("Alhaji Musa"), "Dele", BRAIN_IDS).name, "Dele");
});

test("a villager can take up a new trade, in plain words, and not every day", () => {
  const w = world();
  const kunle = w.id("Kunle");
  assert.equal(become(w.sql, 2, kunle, "  Palm  Oil Trader "), "palm oil trader");
  assert.equal(refusal(() => become(w.sql, 2 + LIFE.occupationRestDays - 1, kunle, "farmer")), "too_soon");
  assert.equal(become(w.sql, 2 + LIFE.occupationRestDays, kunle, "farmer"), "farmer");
  for (const bad of ["", "k", "keeper", "king <b>", "x".repeat(41), "trader; DROP TABLE villagers", "1 trader"]) {
    assert.equal(refusal(() => become(w.sql, 20, kunle, bad)), "bad_words", bad);
  }
});

test("notes are private, short, and only the last few are kept in mind", () => {
  const w = world();
  const ade = w.id("Ade");
  for (let i = 1; i <= 5; i++) addNote(w.sql, i, ade, i === 5 ? "x".repeat(500) : `note ${i}`);
  const notes = lastNotes(w.sql, ade);
  assert.deepEqual(notes.slice(0, 2), ["Day 3: note 3", "Day 4: note 4"]);
  assert.equal(notes[2].length, "Day 5: ".length + LIFE.noteMaxChars);
  assert.deepEqual(lastNotes(w.sql, w.id("Bisi")), []);
});

test("death settles debts first: a dead borrower's pledge goes to the lender, a dead lender's is freed", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [tola, ade, bisi, kunle] = [w.id("Mama Tola"), w.id("Ade"), w.id("Bisi"), w.id("Kunle")];
  takeLoan(w.sql, 1, ade, offerLoan(w.sql, 1, tola, terms(ade)));
  takeLoan(w.sql, 1, bisi, offerLoan(w.sql, 1, tola, terms(bisi, { good: "rice", qty: 4 })));
  const pending = offerLoan(w.sql, 1, tola, terms(kunle, { good: null }));
  takeJob(w.sql, kunle, offerJob(w.sql, 1, ade, { toId: kunle, wage: 500, days: 5, work: "carry yam" }));

  const gone = death(w.sql, ade, 2);
  assert.deepEqual([gone.heirs, gone.seized.length], [[], 1]);
  assert.equal(purse(w.sql, tola).holdings.find((h) => h.good === "yam")?.qty, 6);
  assert.equal(w.sql.run("SELECT qty FROM commons WHERE good_id = 'yam'")[0].qty, 34);
  assert.equal(liveJobs(w.sql).length, 0);
  assert.equal(payJobs(w.sql, 2).paid.length, 0);

  death(w.sql, tola, 3);
  assert.deepEqual(purse(w.sql, bisi).holdings.find((h) => h.good === "rice"), { good: "rice", qty: 30, locked: 0 });
  assert.equal(refusal(() => repayLoan(w.sql, bisi, 2)), "no_such_loan");
  assert.equal(refusal(() => takeLoan(w.sql, 3, kunle, pending)), "no_such_loan");
  assert.equal(liveLoans(w.sql).length, 0);
  assert.equal(allMoney(w.sql), total);
});

// ---------- through the keeper ----------

async function turnOf(v: TestVillage, name: string, reply: ReturnType<typeof speech>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const next = String(v.sql.run("SELECT name FROM villagers WHERE alive = 1 AND turns_today < ? ORDER BY last_turn, id LIMIT 1", ECONOMY.turnsPerDay)[0]?.name ?? "");
    if (next === name) v.replies.push(reply);
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
    if (next === name) return;
  }
  assert.fail(name + " never had a turn");
}
const kinds = (v: TestVillage): string[] => v.keeper.galaxy(0).events.map((e) => e.kind).filter((k) => k !== "message");
async function untilNight(v: TestVillage): Promise<void> {
  for (let i = 0; i < 60; i++) {
    v.clock.now += PACE.gapMs;
    if ((await v.keeper.turn()).spoke === false && v.keeper.galaxy(0).events.at(-1)?.kind === "night") return;
  }
  assert.fail("night never came");
}

test("new asks are read strictly too", () => {
  assert.deepEqual(parseAction('{"do":{"act":"lend","to":" Ade ","amount":10000,"repay":11500,"days":5,"collateral":{"good":"Yam","qty":6}}}'), { act: "lend", to: "Ade", amount: 10000, repay: 11500, days: 5, good: "yam", qty: 6 });
  assert.deepEqual(parseAction('{"do":{"act":"lend","to":"Ade","amount":1,"repay":1,"days":1}}'), { act: "lend", to: "Ade", amount: 1, repay: 1, days: 1, good: null, qty: 0 });
  assert.deepEqual(parseAction('{"do":{"act":"borrow","loan":2}}'), { act: "borrow", loan: 2 });
  assert.deepEqual(parseAction('{"do":{"act":"repay","loan":2}}'), { act: "repay", loan: 2 });
  assert.deepEqual(parseAction('{"do":{"act":"hire","to":"Kunle","wage":1500,"days":3,"work":"carry yam"}}'), { act: "hire", to: "Kunle", wage: 1500, days: 3, work: "carry yam" });
  assert.deepEqual(parseAction('{"do":{"act":"take_job","job":1}}'), { act: "take_job", job: 1 });
  assert.deepEqual(parseAction('{"do":{"act":"child","name":"Tunde"}}'), { act: "child", name: "Tunde" });
  assert.deepEqual(parseAction('{"do":{"act":"become","occupation":"trader"}}'), { act: "become", occupation: "trader" });
  for (const bad of ['{"act":"lend","to":"Ade","amount":"10000","repay":11500,"days":5}', '{"act":"lend","to":"Ade","amount":1,"repay":1,"days":1,"collateral":"yam"}', '{"act":"lend","to":"Ade","amount":1,"repay":1,"days":1,"collateral":{"good":"yam"}}', '{"act":"borrow"}', '{"act":"repay","loan":-2}', '{"act":"hire","to":"Kunle","wage":1500,"days":3}', '{"act":"take_job","job":"1"}', '{"act":"child"}', '{"act":"child","name":5}', '{"act":"become","occupation":null}', '{"act":"mint","amount":1000000}']) {
    assert.equal(parseAction(`{"do":${bad}}`), "bad", bad);
  }
});

test("a loan runs its whole course in the village: offered, taken, and defaulted at night", async () => {
  const v = testVillage();
  await turnOf(v, "Mama Tola", asking("Ade", "Ade, take this for the farm.", { act: "lend", to: "Ade", amount: 10000, repay: 11500, days: 1, collateral: { good: "yam", qty: 6 } }));
  await turnOf(v, "Ade", asking("Mama Tola", "E se o, Mama.", { act: "borrow", loan: 1 }));
  const prompt = v.calls.at(-1)!.prompt;
  assert.ok(prompt.includes("Loan #1: Mama Tola offers you N10,000, repay N11,500 within 1 days, pledge 6 yam"));
  assert.deepEqual(v.keeper.galaxy(0).loans.map((l) => [l.status, l.dueDay]), [["active", 2]]);
  await untilNight(v);
  assert.equal(kinds(v).includes("default"), false);
  await untilNight(v);
  const events = v.keeper.galaxy(0).events;
  const fell = events.find((e) => e.kind === "default")!;
  assert.deepEqual([fell.actor, fell.accepted, fell.body.lender, fell.body.qty], ["Ade", false, "Mama Tola", 6]);
  assert.equal(v.keeper.galaxy(0).villagers.find((x) => x.name === "Ade")!.cv.loansDefaulted, 1);
  v.clock.now += PACE.gapMs;
  await v.keeper.turn();
  assert.ok(v.calls.at(-1)!.prompt.includes("defaulted on 1") || v.calls.at(-1)!.prompt.includes("You are Ade"));
});

test("a lender with no money is named when the borrower comes to collect", async () => {
  const v = testVillage();
  await turnOf(v, "Kunle", asking("Ade", "I fit lend you.", { act: "lend", to: "Ade", amount: 90000, repay: 95000, days: 3 }));
  await turnOf(v, "Ade", asking("Kunle", "Bring am.", { act: "borrow", loan: 1 }));
  assert.deepEqual(kinds(v), ["loan_offer", "action_refused", "promise_broken"]);
  const broken = v.keeper.galaxy(0).events.at(-1)!;
  assert.deepEqual([broken.actor, broken.body.to, broken.body.what], ["Kunle", "Ade", "loan"]);
  assert.deepEqual(v.keeper.galaxy(0).loans, []);
});

test("hiring, a new trade, a note and a child all pass through the keeper", async () => {
  const v = testVillage();
  await turnOf(v, "Ade", asking("Kunle", "Kunle, come carry yam.", { act: "hire", to: "Kunle", wage: 1500, days: 2, work: "carry yam" }));
  await turnOf(v, "Kunle", { ok: true, text: JSON.stringify({ to: "Ade", say: "I dey come.", do: { act: "take_job", job: 1 }, note: "Ade pays 1500 a day" }), inputTokens: 100, outputTokens: 20 });
  assert.ok(v.calls.at(-1)!.prompt.includes("Job #1: Ade offers you N1,500 a day for 2 days to carry yam"));
  await turnOf(v, "Iya Sade", asking("all", "I be oil seller now.", { act: "become", occupation: "palm oil seller" }));
  await turnOf(v, "Kunle", speech("all", "Work dey go well."));
  assert.ok(v.calls.at(-1)!.prompt.includes("Your notes:\nDay 1: Ade pays 1500 a day"));
  assert.ok(v.calls.at(-1)!.prompt.includes("Job #1: you work for Ade"));
  assert.ok(v.calls.at(-1)!.prompt.includes("Iya Sade (palm oil seller)"));
  await untilNight(v);
  const night = v.keeper.galaxy(0).events.at(-1)!;
  assert.deepEqual(night.body.produced, [{ who: "Ade", good: "yam", qty: 6 + LIFE.workerBonus }, { who: "Iya Sade", good: "garri", qty: 5 }]);
  assert.ok(kinds(v).includes("wage"));

  v.sql.run("UPDATE meta SET value = '5' WHERE key = 'day'");
  await turnOf(v, "Bisi", asking("all", "I born pikin today!", { act: "child", name: "Tunde" }));
  const born = v.keeper.galaxy(0).events.find((e) => e.kind === "birth")!;
  assert.deepEqual([born.actor, born.body.child], ["Bisi", "Tunde"]);
  const tunde = v.keeper.galaxy(0).villagers.find((x) => x.name === "Tunde")!;
  assert.deepEqual([tunde.parent, tunde.alive, tunde.occupation, tunde.bornDay], ["Bisi", true, "young rice seller", 5]);
  await turnOf(v, "Tunde", speech("Bisi", "Mama, e kaaro."));
  assert.ok(v.calls.at(-1)!.prompt.includes("You are Tunde, a young rice seller"));
});

test("the keeper rolls the weather, and rats eat a tenth of one big food store", async () => {
  const v = testVillage();
  v.luck.push(0.05, 0.01, 0);
  await untilNight(v);
  const events = v.keeper.galaxy(0).events;
  assert.deepEqual(events.find((e) => e.kind === "weather")!.body, { what: "poor_rain" });
  const loss = events.find((e) => e.kind === "loss")!;
  assert.deepEqual([loss.actor, loss.body], ["Ade", { what: "rats", good: "yam", qty: 4 }]);
  assert.deepEqual(events.at(-1)!.body.produced, [{ who: "Ade", good: "yam", qty: 3 }, { who: "Iya Sade", good: "garri", qty: 2 }]);

  v.luck.push(0.95, 0.5);
  await untilNight(v);
  const second = v.keeper.galaxy(0).events;
  assert.deepEqual(second.filter((e) => e.kind === "weather").at(-1)!.body, { what: "good_rain" });
  assert.equal(second.filter((e) => e.kind === "loss").length, 1);
  assert.deepEqual(second.at(-1)!.body.produced, [{ who: "Ade", good: "yam", qty: 9 }, { who: "Iya Sade", good: "garri", qty: 7 }]);
  await untilNight(v);
  assert.equal(v.keeper.galaxy(0).events.filter((e) => e.kind === "weather").length, 2);
});
