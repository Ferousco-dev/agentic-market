import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptOffer, allMoney, cancelOffer, die, ECONOMY, expireOffers, night, openOffers, postOffer, purse, Refusal, spendTokens } from "../src/economy.ts";
import { migrate } from "../src/migrations.ts";
import type { Sql } from "../src/sql.ts";
import { memorySql } from "./helpers.ts";

function world(): { sql: Sql; id: (name: string) => number; qty: (name: string, good: string) => number; snapshot: () => string } {
  const { sql } = memorySql();
  migrate(sql);
  const id = (name: string): number => Number(sql.run("SELECT id FROM villagers WHERE name = ?", name)[0].id);
  const qty = (name: string, good: string): number => purse(sql, id(name)).holdings.find((h) => h.good === good)?.qty ?? 0;
  const snapshot = (): string =>
    JSON.stringify([
      sql.run("SELECT id, money, tokens_left, alive FROM villagers ORDER BY id"),
      sql.run("SELECT * FROM holdings ORDER BY villager_id, good_id"),
      sql.run("SELECT * FROM offers ORDER BY id"),
      sql.run("SELECT * FROM trades ORDER BY id"),
    ]);
  return { sql, id, qty, snapshot };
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

const sell = (good: string, qty: number, price: number, toId: number | null = null) => ({ side: "sell" as const, good, qty, price, toId });
const buy = (good: string, qty: number, price: number, toId: number | null = null) => ({ side: "buy" as const, good, qty, price, toId });

test("a sale moves exactly the goods and the money, and no naira appears or vanishes", () => {
  const w = world();
  const total = allMoney(w.sql);
  const offer = postOffer(w.sql, 1, w.id("Bisi"), sell("rice", 5, 1900));
  assert.deepEqual(purse(w.sql, w.id("Bisi")).holdings, [{ good: "rice", qty: 30, locked: 5 }]);
  const trade = acceptOffer(w.sql, 1, w.id("Ade"), offer);
  assert.deepEqual([trade.sellerId, trade.buyerId, trade.qty, trade.price], [w.id("Bisi"), w.id("Ade"), 5, 1900]);
  assert.deepEqual([purse(w.sql, w.id("Ade")).money, purse(w.sql, w.id("Bisi")).money], [20000 - 9500, 60000 + 9500]);
  assert.deepEqual([w.qty("Ade", "rice"), w.qty("Bisi", "rice")], [5, 25]);
  assert.equal(purse(w.sql, w.id("Bisi")).holdings[0].locked, 0);
  assert.equal(openOffers(w.sql).length, 0);
  assert.equal(allMoney(w.sql), total);
});

test("nobody can sell what they do not have, or the same goods twice", () => {
  const w = world();
  assert.equal(refusal(() => postOffer(w.sql, 1, w.id("Ade"), sell("rice", 1, 1900))), "not_enough_goods");
  assert.equal(refusal(() => postOffer(w.sql, 1, w.id("Ade"), sell("yam", 41, 2300))), "not_enough_goods");
  postOffer(w.sql, 1, w.id("Ade"), sell("yam", 30, 2300));
  assert.equal(refusal(() => postOffer(w.sql, 1, w.id("Ade"), sell("yam", 11, 2300))), "not_enough_goods");
  postOffer(w.sql, 1, w.id("Ade"), sell("yam", 10, 2300));
});

test("the keeper refuses every ask that breaks a rule, and a refusal changes nothing", () => {
  const w = world();
  const offer = postOffer(w.sql, 1, w.id("Bisi"), sell("rice", 20, 1900));
  const private_ = postOffer(w.sql, 1, w.id("Bisi"), sell("rice", 2, 1500, w.id("Kunle")));
  const before = w.snapshot();
  const ade = w.id("Ade");
  const asks: Array<[string, () => unknown]> = [
    ["not_enough_money", () => acceptOffer(w.sql, 1, ade, offer)],
    ["own_offer", () => acceptOffer(w.sql, 1, w.id("Bisi"), offer)],
    ["not_for_you", () => acceptOffer(w.sql, 1, ade, private_)],
    ["no_such_offer", () => acceptOffer(w.sql, 1, ade, 999)],
    ["bad_quantity", () => acceptOffer(w.sql, 1, ade, offer, 21)],
    ["bad_quantity", () => acceptOffer(w.sql, 1, ade, offer, 0)],
    ["bad_quantity", () => acceptOffer(w.sql, 1, ade, offer, 1.5)],
    ["bad_quantity", () => acceptOffer(w.sql, 1, ade, offer, -3)],
    ["unknown_good", () => postOffer(w.sql, 1, ade, sell("gold", 1, 10))],
    ["bad_quantity", () => postOffer(w.sql, 1, ade, sell("yam", 0, 10))],
    ["bad_quantity", () => postOffer(w.sql, 1, ade, sell("yam", 2.5, 10))],
    ["bad_quantity", () => postOffer(w.sql, 1, ade, buy("yam", ECONOMY.maxQty + 1, 10))],
    ["bad_price", () => postOffer(w.sql, 1, ade, sell("yam", 1, 0))],
    ["bad_price", () => postOffer(w.sql, 1, ade, sell("yam", 1, -5))],
    ["bad_price", () => postOffer(w.sql, 1, ade, sell("yam", 1, ECONOMY.maxPrice + 1))],
    ["bad_person", () => postOffer(w.sql, 1, ade, sell("yam", 1, 10, ade))],
    ["bad_person", () => postOffer(w.sql, 1, ade, sell("yam", 1, 10, 999))],
    ["not_your_offer", () => cancelOffer(w.sql, ade, offer)],
    ["no_such_offer", () => cancelOffer(w.sql, ade, 999)],
  ];
  for (const [code, ask] of asks) assert.equal(refusal(ask), code);
  assert.equal(w.snapshot(), before);
});

test("an offer can be taken in parts, and never for more than is left", () => {
  const w = world();
  const offer = postOffer(w.sql, 1, w.id("Bisi"), sell("rice", 10, 1000));
  acceptOffer(w.sql, 1, w.id("Ade"), offer, 4);
  assert.deepEqual([openOffers(w.sql)[0].remaining, purse(w.sql, w.id("Bisi")).holdings[0].locked], [6, 6]);
  assert.equal(refusal(() => acceptOffer(w.sql, 1, w.id("Kunle"), offer, 7)), "bad_quantity");
  acceptOffer(w.sql, 1, w.id("Kunle"), offer, 6);
  assert.equal(openOffers(w.sql).length, 0);
  assert.equal(refusal(() => acceptOffer(w.sql, 1, w.id("Iya Sade"), offer)), "no_such_offer");
});

test("when many villagers race for one offer, exactly one gets it", async () => {
  const w = world();
  const total = allMoney(w.sql);
  const offer = postOffer(w.sql, 1, w.id("Ade"), sell("yam", 5, 100));
  const racers = ["Bisi", "Kunle", "Iya Sade", "Alhaji Musa", "Mama Tola"];
  const results = await Promise.all(racers.map(async (name) => refusal(() => acceptOffer(w.sql, 1, w.id(name), offer))));
  assert.equal(results.filter((r) => r === "allowed").length, 1);
  assert.equal(results.filter((r) => r === "no_such_offer").length, racers.length - 1);
  assert.equal(w.qty("Ade", "yam"), 35);
  assert.equal(racers.reduce((sum, name) => sum + w.qty(name, "yam"), 0), 5);
  assert.equal(w.sql.run("SELECT COUNT(*) AS n FROM trades")[0].n, 1);
  assert.equal(allMoney(w.sql), total);
});

test("an offer to buy is a promise, and the keeper names who broke it", () => {
  const w = world();
  const offer = postOffer(w.sql, 1, w.id("Ade"), buy("rice", 20, 1900));
  const before = w.snapshot();
  try {
    acceptOffer(w.sql, 1, w.id("Bisi"), offer);
    assert.fail("the keeper let a buyer take goods without paying");
  } catch (error) {
    assert.ok(error instanceof Refusal);
    assert.deepEqual([error.code, error.brokenBy], ["buyer_cannot_pay", w.id("Ade")]);
  }
  assert.equal(w.snapshot(), before);
  assert.equal(refusal(() => acceptOffer(w.sql, 1, w.id("Kunle"), offer, 1)), "not_enough_goods");
  acceptOffer(w.sql, 1, w.id("Bisi"), offer, 10);
  assert.deepEqual([w.qty("Ade", "rice"), purse(w.sql, w.id("Ade")).money], [10, 1000]);
});

test("cancelled and old offers give the goods back to their owner", () => {
  const w = world();
  const first = postOffer(w.sql, 1, w.id("Ade"), sell("yam", 10, 2300));
  postOffer(w.sql, 1, w.id("Ade"), sell("yam", 5, 2300));
  cancelOffer(w.sql, w.id("Ade"), first);
  assert.equal(purse(w.sql, w.id("Ade")).holdings[0].locked, 5);
  assert.equal(expireOffers(w.sql, 1 + ECONOMY.offerLifeDays - 1), 0);
  assert.equal(expireOffers(w.sql, 1 + ECONOMY.offerLifeDays), 1);
  assert.deepEqual(purse(w.sql, w.id("Ade")).holdings, [{ good: "yam", qty: 40, locked: 0 }]);
  assert.equal(refusal(() => acceptOffer(w.sql, 3, w.id("Bisi"), first)), "no_such_offer");
});

test("a change that fails halfway leaves nothing behind", () => {
  const w = world();
  const before = w.snapshot();
  assert.throws(() =>
    w.sql.atomic(() => {
      w.sql.run("UPDATE villagers SET money = money + 5000 WHERE name = 'Ade'");
      w.sql.run("UPDATE villagers SET money = money - 999999 WHERE name = 'Bisi'");
    }),
  );
  assert.equal(w.snapshot(), before);
});

test("the database itself refuses negative money, negative stock and over-locked goods", () => {
  const w = world();
  assert.throws(() => w.sql.run("UPDATE villagers SET money = -1 WHERE name = 'Ade'"));
  assert.throws(() => w.sql.run("UPDATE holdings SET qty = -1 WHERE good_id = 'yam'"));
  assert.throws(() => w.sql.run("UPDATE holdings SET locked = qty + 1 WHERE good_id = 'yam'"));
  assert.throws(() => w.sql.run("UPDATE villagers SET tokens_left = -1 WHERE name = 'Ade'"));
});

test("at night farms yield, everyone eats one meal, and those without food go hungry", () => {
  const w = world();
  const total = allMoney(w.sql);
  spendTokens(w.sql, w.id("Ade"), 10_000);
  const report = night(w.sql, 1);
  assert.deepEqual(report.produced.map((p) => [p.id, p.good, p.qty]), [[w.id("Ade"), "yam", 6], [w.id("Iya Sade"), "garri", 5]]);
  assert.equal(w.qty("Ade", "yam"), 40 + 6 - 1);
  assert.equal(purse(w.sql, w.id("Ade")).tokens, 40_000 - 10_000 + ECONOMY.tokensPerMeal);
  assert.equal(w.qty("Alhaji Musa", "palm_oil"), 15);
  assert.deepEqual(report.hungry, []);
  assert.equal(report.restocked.length, 0);

  w.sql.run("DELETE FROM holdings WHERE villager_id = ?", w.id("Kunle"));
  w.sql.run("UPDATE villagers SET tokens_left = ? WHERE name = 'Bisi'", ECONOMY.tokensMax - 10);
  const second = night(w.sql, 2);
  assert.deepEqual(second.hungry, [w.id("Kunle")]);
  assert.equal(purse(w.sql, w.id("Kunle")).tokens, 40_000 + ECONOMY.tokensPerMeal);
  assert.equal(purse(w.sql, w.id("Bisi")).tokens, ECONOMY.tokensMax);
  assert.equal(allMoney(w.sql), total);
});

test("food set aside for an offer is not eaten", () => {
  const w = world();
  w.sql.run("UPDATE holdings SET qty = 3 WHERE villager_id = ?", w.id("Kunle"));
  postOffer(w.sql, 1, w.id("Kunle"), sell("garri", 3, 900));
  assert.deepEqual(night(w.sql, 1).hungry, [w.id("Kunle")]);
  assert.deepEqual(purse(w.sql, w.id("Kunle")).holdings, [{ good: "garri", qty: 3, locked: 3 }]);
});

test("the supplier's lorry comes on its day and is paid for, never free", () => {
  const w = world();
  const total = allMoney(w.sql);
  const musa = w.id("Alhaji Musa");
  const before = purse(w.sql, musa);
  const report = night(w.sql, ECONOMY.restockEveryDays);
  const paid = report.restocked.reduce((sum, r) => sum + r.paid, 0);
  assert.deepEqual(report.restocked.map((r) => [r.good, r.qty]), [["rice", 40], ["beans", 30], ["palm_oil", 15]]);
  assert.equal(purse(w.sql, musa).money, before.money - paid);
  assert.ok(paid > 0);
  assert.equal(allMoney(w.sql), total);

  w.sql.run("UPDATE villagers SET money = 3000 WHERE id = ?", musa);
  const poor = night(w.sql, ECONOMY.restockEveryDays * 2);
  assert.deepEqual(poor.restocked.map((r) => [r.good, r.qty]), [["rice", 2]]);
  assert.ok(purse(w.sql, musa).money >= 0);
});

test("a villager who dies leaves everything to the village, and their offers end", () => {
  const w = world();
  const total = allMoney(w.sql);
  const ade = w.id("Ade");
  const offer = postOffer(w.sql, 1, ade, sell("yam", 10, 2300));
  assert.deepEqual(die(w.sql, ade, 3), { heirs: [] });
  assert.deepEqual({ ...w.sql.run("SELECT alive, died_day, money, tokens_left FROM villagers WHERE id = ?", ade)[0] }, { alive: 0, died_day: 3, money: 0, tokens_left: 0 });
  assert.deepEqual(purse(w.sql, ade).holdings, []);
  assert.equal(w.sql.run("SELECT qty FROM commons WHERE good_id = 'yam'")[0].qty, 40);
  assert.equal(allMoney(w.sql), total);
  assert.equal(refusal(() => acceptOffer(w.sql, 3, w.id("Bisi"), offer)), "no_such_offer");
  assert.equal(refusal(() => postOffer(w.sql, 3, ade, buy("rice", 1, 10))), "not_alive");
  assert.equal(refusal(() => postOffer(w.sql, 3, w.id("Bisi"), sell("rice", 1, 10, ade))), "bad_person");
  assert.equal(night(w.sql, 3).produced.some((p) => p.id === ade), false);
});

test("children share what a dead parent leaves, to the last naira", () => {
  const w = world();
  const total = allMoney(w.sql);
  const ade = w.id("Ade");
  w.sql.run("UPDATE villagers SET parent_id = ? WHERE name IN ('Bisi', 'Kunle', 'Iya Sade')", ade);
  w.sql.run("UPDATE villagers SET alive = 0 WHERE name = 'Iya Sade'");
  w.sql.run("UPDATE villagers SET money = 20001 WHERE id = ?", ade);
  w.sql.run("UPDATE villagers SET money = money - 1 WHERE name = 'Mama Tola'");
  assert.deepEqual(die(w.sql, ade, 2).heirs, [w.id("Bisi"), w.id("Kunle")]);
  assert.deepEqual([purse(w.sql, w.id("Bisi")).money, purse(w.sql, w.id("Kunle")).money], [60000 + 10001, 30000 + 10000]);
  assert.deepEqual([w.qty("Bisi", "yam"), w.qty("Kunle", "yam")], [20, 20]);
  assert.equal(allMoney(w.sql), total);
});
