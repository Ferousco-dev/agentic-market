import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptOffer, allMoney, ECONOMY, night, openOffers, postOffer, purse, Refusal } from "../src/economy.ts";
import { parseAction } from "../src/keeper.ts";
import { liveJobs, offerJob, offerLoan, takeJob, takeLoan } from "../src/life.ts";
import { migrate } from "../src/migrations.ts";
import { PACE } from "../src/pacer.ts";
import type { Sql } from "../src/sql.ts";
import { liveTrips, marketTrade, nightOnRoad, offerTrip, routesFrom, stalls, startTrip, TRAVEL } from "../src/travel.ts";
import { asking, memorySql, speech, testVillage } from "./helpers.ts";
import type { TestVillage } from "./helpers.ts";

function world(): { sql: Sql; id: (name: string) => number; where: (name: string) => unknown[]; snapshot: () => string } {
  const { sql } = memorySql();
  migrate(sql);
  const id = (name: string): number => Number(sql.run("SELECT id FROM villagers WHERE name = ?", name)[0].id);
  const where = (name: string): unknown[] => {
    const row = sql.run("SELECT place_id, on_road_to, arrive_day FROM villagers WHERE name = ?", name)[0];
    return [row.place_id, row.on_road_to, row.arrive_day];
  };
  const snapshot = (): string =>
    JSON.stringify([
      sql.run("SELECT id, money, place_id, on_road_to, arrive_day FROM villagers ORDER BY id"),
      sql.run("SELECT * FROM holdings ORDER BY villager_id, good_id"),
      sql.run("SELECT * FROM trips ORDER BY id"),
      sql.run("SELECT * FROM offers ORDER BY id"),
      sql.run("SELECT value FROM meta WHERE key = 'outside_money'"),
    ]);
  return { sql, id, where, snapshot };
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

const never = (): number => 0.99;
const always = (): number => 0;

// Puts someone in a place at once, for tests that are not about the journey.
function put(sql: Sql, name: string, place: string): void {
  sql.run("UPDATE villagers SET place_id = ?, on_road_to = NULL, arrive_day = NULL WHERE name = ?", place, name);
}

test("the map has real roads, and every far market has stalls that cannot be milked on the spot", () => {
  const w = world();
  assert.deepEqual(routesFrom(w.sql, "village"), [{ to: "bodija", km: 100, days: 1 }]);
  assert.deepEqual(routesFrom(w.sql, "bodija").map((r) => r.to), ["village", "mile12", "zakibiam", "dawanau"]);
  assert.deepEqual(stalls(w.sql, "village"), []);
  for (const place of ["bodija", "mile12", "zakibiam", "dawanau"]) {
    const here = stalls(w.sql, place);
    assert.ok(here.length >= 4, place);
    for (const stall of here) assert.ok(stall.sellsAt === null || stall.buysAt === null || stall.buysAt <= stall.sellsAt, `${place} ${stall.good}`);
  }
  assert.throws(() => w.sql.run("UPDATE place_prices SET buys_at = sells_at + 1 WHERE place_id = 'bodija' AND good_id = 'yam'"));
});

test("a ride is asked for, the driver agrees, the fare and the road are paid, and both arrive days later", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [bisi, kunle] = [w.id("Bisi"), w.id("Kunle")];
  const trip = offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: 5_000 });
  assert.deepEqual(w.where("Bisi"), ["village", null, null]);
  const gone = startTrip(w.sql, 1, kunle, trip);
  assert.deepEqual([gone.status, gone.arriveDay], ["on_road", 2]);
  assert.deepEqual([purse(w.sql, bisi).money, purse(w.sql, kunle).money], [55_000, 30_000 + 5_000 - 100 * TRAVEL.roadCostPerKm]);
  assert.deepEqual([w.where("Bisi"), w.where("Kunle")], [["village", "bodija", 2], ["village", "bodija", 2]]);
  const report = nightOnRoad(w.sql, 1, never);
  assert.deepEqual(report.arrived, [{ id: bisi, place: "bodija" }, { id: kunle, place: "bodija" }]);
  assert.deepEqual(w.where("Bisi"), ["bodija", null, null]);
  assert.equal(liveTrips(w.sql).length, 0);
  assert.equal(allMoney(w.sql), total);
});

test("a long road takes its days, and nobody arrives early", () => {
  const w = world();
  put(w.sql, "Bisi", "bodija");
  put(w.sql, "Kunle", "bodija");
  startTrip(w.sql, 3, w.id("Kunle"), offerTrip(w.sql, 3, w.id("Bisi"), { driverId: w.id("Kunle"), to: "dawanau", fare: 20_000 }));
  assert.deepEqual(nightOnRoad(w.sql, 3, never).arrived, []);
  assert.deepEqual(w.where("Bisi"), ["bodija", "dawanau", 5]);
  assert.equal(nightOnRoad(w.sql, 4, never).arrived.length, 2);
  assert.deepEqual(w.where("Kunle"), ["dawanau", null, null]);
});

test("the keeper refuses every travel ask that breaks a rule, and a refusal changes nothing", () => {
  const w = world();
  const [ade, bisi, kunle, tola] = [w.id("Ade"), w.id("Bisi"), w.id("Kunle"), w.id("Mama Tola")];
  const trip = offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: 5_000 });
  const dear = offerTrip(w.sql, 1, ade, { driverId: kunle, to: "bodija", fare: 20_001 });
  w.sql.run("UPDATE holdings SET qty = ? WHERE villager_id = ? AND good_id = 'maize'", TRAVEL.load + 1, tola);
  const heavy = offerTrip(w.sql, 1, tola, { driverId: kunle, to: "bodija", fare: 1_000 });
  const before = w.snapshot();
  const asks: Array<[string, () => unknown]> = [
    ["not_a_driver", () => offerTrip(w.sql, 1, bisi, { driverId: ade, to: "bodija", fare: 100 })],
    ["not_a_driver", () => offerTrip(w.sql, 1, bisi, { driverId: bisi, to: "bodija", fare: 0 })],
    ["no_road", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "dawanau", fare: 100 })],
    ["no_road", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "village", fare: 100 })],
    ["no_road", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "atlantis", fare: 100 })],
    ["bad_fare", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: -1 })],
    ["bad_fare", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: 10.5 })],
    ["bad_fare", () => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: TRAVEL.maxFare + 1 })],
    ["bad_fare", () => offerTrip(w.sql, 1, kunle, { driverId: kunle, to: "bodija", fare: 500 })],
    ["bad_person", () => offerTrip(w.sql, 1, bisi, { driverId: 999, to: "bodija", fare: 100 })],
    ["not_for_you", () => startTrip(w.sql, 1, ade, trip)],
    ["no_such_trip", () => startTrip(w.sql, 1, kunle, 999)],
    ["passenger_cannot_pay", () => startTrip(w.sql, 1, kunle, dear)],
    ["too_much_load", () => startTrip(w.sql, 1, kunle, heavy)],
  ];
  for (const [code, ask] of asks) assert.equal(refusal(ask), code);
  assert.equal(w.snapshot(), before);

  w.sql.run("UPDATE villagers SET money = 1500 WHERE id = ?", kunle);
  const cheap = offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "bodija", fare: 400 });
  assert.equal(refusal(() => startTrip(w.sql, 1, kunle, cheap)), "not_enough_money");
});

test("a driver can take only one trip at a time, and a trip starts only once", async () => {
  const w = world();
  const total = allMoney(w.sql);
  const kunle = w.id("Kunle");
  const first = offerTrip(w.sql, 1, w.id("Bisi"), { driverId: kunle, to: "bodija", fare: 3_000 });
  const second = offerTrip(w.sql, 1, w.id("Ade"), { driverId: kunle, to: "bodija", fare: 3_000 });
  const results = await Promise.all([first, first, second, first].map(async (trip) => refusal(() => startTrip(w.sql, 1, kunle, trip))));
  assert.deepEqual(results, ["allowed", "no_such_trip", "on_the_road", "no_such_trip"]);
  assert.equal(purse(w.sql, kunle).money, 30_000 + 3_000 - 2_000);
  assert.deepEqual(w.where("Ade"), ["village", null, null]);
  assert.equal(refusal(() => offerTrip(w.sql, 1, w.id("Bisi"), { driverId: kunle, to: "bodija", fare: 1 })), "on_the_road");
  assert.equal(refusal(() => offerTrip(w.sql, 1, w.id("Iya Sade"), { driverId: kunle, to: "bodija", fare: 1 })), "driver_not_here");
  assert.equal(allMoney(w.sql), total);
});

test("leaving ends what a traveller left open at the market", () => {
  const w = world();
  const [ade, kunle] = [w.id("Ade"), w.id("Kunle")];
  w.sql.run("UPDATE holdings SET qty = 60 WHERE villager_id = ?", ade);
  postOffer(w.sql, 1, ade, { side: "sell", good: "yam", qty: 10, price: 2300, toId: null });
  takeJob(w.sql, kunle, offerJob(w.sql, 1, ade, { toId: kunle, wage: 500, days: 5, work: "carry yam" }));
  startTrip(w.sql, 1, kunle, offerTrip(w.sql, 1, ade, { driverId: kunle, to: "bodija", fare: 3_000 }));
  assert.equal(openOffers(w.sql).length, 0);
  assert.deepEqual(purse(w.sql, ade).holdings, [{ good: "yam", qty: 60, locked: 0 }]);
  assert.equal(liveJobs(w.sql).length, 0);
});

test("yam spoils on the road, a pledge is never spoiled away, and checkpoints take their fee", () => {
  const w = world();
  const total = allMoney(w.sql);
  const [ade, kunle, tola] = [w.id("Ade"), w.id("Kunle"), w.id("Mama Tola")];
  takeLoan(w.sql, 1, ade, offerLoan(w.sql, 1, tola, { toId: ade, amount: 1_000, repay: 1_000, days: 9, good: "yam", qty: 39 }));
  startTrip(w.sql, 1, kunle, offerTrip(w.sql, 1, ade, { driverId: kunle, to: "bodija", fare: 3_000 }));
  const report = nightOnRoad(w.sql, 1, always);
  assert.deepEqual(report.spoiled, [{ id: ade, good: "yam", qty: 1 }]);
  assert.deepEqual(report.stopped, [{ id: kunle, paid: TRAVEL.checkpointFee }]);
  assert.deepEqual(purse(w.sql, ade).holdings, [{ good: "yam", qty: 39, locked: 39 }]);
  assert.equal(purse(w.sql, kunle).money, 30_000 + 3_000 - 2_000 - TRAVEL.checkpointFee);
  assert.equal(allMoney(w.sql), total);

  const fresh = world();
  startTrip(fresh.sql, 1, fresh.id("Kunle"), offerTrip(fresh.sql, 1, fresh.id("Ade"), { driverId: fresh.id("Kunle"), to: "bodija", fare: 0 }));
  assert.deepEqual(nightOnRoad(fresh.sql, 1, never).spoiled, [{ id: fresh.id("Ade"), good: "yam", qty: 2 }]);
  assert.deepEqual(nightOnRoad(fresh.sql, 2, never).spoiled, []);
});

test("a far market buys and sells at the keeper's price, and the money is counted", () => {
  const w = world();
  const total = allMoney(w.sql);
  const bisi = w.id("Bisi");
  put(w.sql, "Bisi", "dawanau");
  const bought = marketTrade(w.sql, bisi, "buy", "beans", 40);
  assert.deepEqual(bought, { place: "dawanau", price: 1009, total: 40_360 });
  assert.equal(purse(w.sql, bisi).money, 60_000 - 40_360);
  w.sql.run("INSERT INTO holdings (villager_id, good_id, qty) VALUES (?, 'yam', 10)", bisi);
  assert.equal(marketTrade(w.sql, bisi, "sell", "yam", 10).total, 26_990);
  assert.equal(w.sql.run("SELECT value FROM meta WHERE key = 'outside_money'")[0].value, String(40_360 - 26_990));
  assert.equal(allMoney(w.sql), total);

  const before = w.snapshot();
  const asks: Array<[string, () => unknown]> = [
    ["not_sold_here", () => marketTrade(w.sql, bisi, "buy", "yam", 1)],
    ["not_sold_here", () => marketTrade(w.sql, bisi, "sell", "beans", 1)],
    ["not_sold_here", () => marketTrade(w.sql, w.id("Ade"), "sell", "yam", 1)],
    ["not_sold_here", () => marketTrade(w.sql, bisi, "buy", "gold", 1)],
    ["not_enough_money", () => marketTrade(w.sql, bisi, "buy", "beans", 50)],
    ["too_much_load", () => marketTrade(w.sql, bisi, "buy", "maize", 31)],
    ["not_enough_goods", () => marketTrade(w.sql, bisi, "sell", "garri", 5)],
    ["bad_quantity", () => marketTrade(w.sql, bisi, "buy", "maize", 0)],
    ["bad_quantity", () => marketTrade(w.sql, bisi, "buy", "maize", 2.5)],
    ["bad_quantity", () => marketTrade(w.sql, bisi, "buy", "maize", TRAVEL.load + 1)],
  ];
  for (const [code, ask] of asks) assert.equal(refusal(ask), code);
  assert.equal(w.snapshot(), before);
});

test("people in different places, or on the road, cannot deal with each other", () => {
  const w = world();
  const [ade, bisi, kunle, tola] = [w.id("Ade"), w.id("Bisi"), w.id("Kunle"), w.id("Mama Tola")];
  const offer = postOffer(w.sql, 1, ade, { side: "sell", good: "yam", qty: 2, price: 2000, toId: null });
  const loan = offerLoan(w.sql, 1, tola, { toId: bisi, amount: 1_000, repay: 1_100, days: 3, good: null, qty: 0 });
  const job = offerJob(w.sql, 1, ade, { toId: bisi, wage: 500, days: 1, work: "carry yam" });
  put(w.sql, "Bisi", "bodija");
  assert.equal(refusal(() => acceptOffer(w.sql, 1, bisi, offer)), "not_here");
  assert.equal(refusal(() => takeLoan(w.sql, 1, bisi, loan)), "not_here");
  assert.equal(refusal(() => takeJob(w.sql, bisi, job)), "not_here");
  assert.equal(refusal(() => postOffer(w.sql, 1, ade, { side: "sell", good: "yam", qty: 1, price: 10, toId: bisi })), "not_here");
  assert.equal(refusal(() => offerLoan(w.sql, 1, tola, { toId: bisi, amount: 1, repay: 1, days: 1, good: null, qty: 0 })), "not_here");
  assert.equal(refusal(() => offerJob(w.sql, 1, ade, { toId: bisi, wage: 1, days: 1, work: "work" })), "not_here");
  assert.equal(refusal(() => offerTrip(w.sql, 1, bisi, { driverId: kunle, to: "village", fare: 100 })), "driver_not_here");
  put(w.sql, "Bisi", "village");
  w.sql.run("UPDATE villagers SET on_road_to = 'bodija', arrive_day = 2 WHERE id = ?", bisi);
  assert.equal(refusal(() => acceptOffer(w.sql, 1, bisi, offer)), "not_here");
  assert.equal(refusal(() => marketTrade(w.sql, bisi, "buy", "rice", 1)), "on_the_road");
  put(w.sql, "Bisi", "village");
  assert.equal(acceptOffer(w.sql, 1, bisi, offer).qty, 2);
});

test("a farm yields nothing, and the lorry does not come, while the owner is away", () => {
  const w = world();
  put(w.sql, "Ade", "bodija");
  put(w.sql, "Alhaji Musa", "bodija");
  const report = night(w.sql, ECONOMY.restockEveryDays);
  assert.deepEqual(report.produced.map((p) => p.good), ["garri"]);
  assert.deepEqual(report.restocked, []);
  assert.equal(report.ate.length, 6);
});

// ---------- through the keeper ----------

async function turnOf(v: TestVillage, name: string, reply: ReturnType<typeof speech>): Promise<void> {
  for (let i = 0; i < 80; i++) {
    const next = String(v.sql.run("SELECT name FROM villagers WHERE alive = 1 AND on_road_to IS NULL AND turns_today < ? ORDER BY last_turn, id LIMIT 1", ECONOMY.turnsPerDay)[0]?.name ?? "");
    if (next === name) v.replies.push(reply);
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
    if (next === name) return;
  }
  assert.fail(name + " never had a turn");
}
const kinds = (v: TestVillage): string[] => v.keeper.galaxy(0).events.map((e) => e.kind).filter((k) => k !== "message");
const find = (v: TestVillage, name: string) => v.keeper.galaxy(0).villagers.find((x) => x.name === name)!;

test("travel asks are read strictly", () => {
  assert.deepEqual(parseAction('{"do":{"act":"travel","to":" Bodija ","driver":" Kunle ","fare":4000}}'), { act: "travel", to: "bodija", driver: "Kunle", fare: 4000 });
  assert.deepEqual(parseAction('{"do":{"act":"travel","to":"bodija","driver":"Kunle","fare":0}}'), { act: "travel", to: "bodija", driver: "Kunle", fare: 0 });
  assert.deepEqual(parseAction('{"do":{"act":"travel","to":"mile12"}}'), { act: "travel", to: "mile12", driver: null, fare: 0 });
  assert.deepEqual(parseAction('{"do":{"act":"drive","trip":2}}'), { act: "drive", trip: 2 });
  assert.deepEqual(parseAction('{"do":{"act":"market","side":"buy","good":" Beans ","qty":20}}'), { act: "market", side: "buy", good: "beans", qty: 20 });
  for (const bad of ['{"act":"travel"}', '{"act":"travel","to":"bodija","driver":"Kunle"}', '{"act":"travel","to":"bodija","driver":"Kunle","fare":-5}', '{"act":"travel","to":"bodija","driver":7,"fare":5}', '{"act":"travel","to":"bodija","fare":500}', '{"act":"drive"}', '{"act":"drive","trip":"1"}', '{"act":"market","side":"steal","good":"beans","qty":1}', '{"act":"market","side":"buy","good":"beans","qty":0}', '{"act":"market","side":"buy","qty":3}']) {
    assert.equal(parseAction(`{"do":${bad}}`), "bad", bad);
  }
});

test("a whole trading trip passes through the keeper: ride, road, far market, and home again", async () => {
  const v = testVillage();
  const total = v.keeper.status().money;
  await turnOf(v, "Bisi", asking("Kunle", "Kunle, carry me go Ibadan.", { act: "travel", to: "Bodija", driver: "Kunle", fare: 4000 }));
  await turnOf(v, "Kunle", asking("Bisi", "Oya, make we go.", { act: "drive", trip: 1 }));
  const prompt = v.calls.at(-1)!.prompt;
  assert.ok(prompt.includes("Trip #1: Bisi asks you for a ride to Bodija market, Ibadan (1 day), fare N4,000"));
  assert.ok(prompt.includes('Roads from here: Bodija market, Ibadan in Oyo (say "bodija"; 1 day, 100 km, the road costs the driver N2,000'));
  assert.ok(prompt.includes("Drivers here: you."));
  assert.deepEqual(kinds(v), ["trip_offer", "left"]);
  assert.deepEqual([find(v, "Bisi").onRoadTo, find(v, "Kunle").onRoadTo, find(v, "Bisi").arriveDay], ["bodija", "bodija", 2]);

  const before = v.calls.length;
  for (let i = 0; i < 30 && v.keeper.galaxy(0).day === 1; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
  }
  assert.equal(v.calls.slice(before).some((c) => c.prompt.includes("You are Bisi") || c.prompt.includes("You are Kunle")), false);
  assert.equal(v.calls.slice(before).some((c) => c.prompt.includes("Bisi (rice seller")), false);
  const arrived = v.keeper.galaxy(0).events.filter((e) => e.kind === "arrived");
  assert.deepEqual(arrived.map((e) => [e.actor, e.body.place, e.day]), [["Bisi", "bodija", 2], ["Kunle", "bodija", 2]]);

  await turnOf(v, "Bisi", asking("all", "I don reach Bodija.", { act: "market", side: "buy", good: "beans", qty: 20 }));
  const away = v.calls.at(-1)!.prompt;
  assert.ok(away.includes("You are Bisi, a rice seller from Abule Oja, a farming village in Nigeria. You have travelled to Bodija market, Ibadan in Oyo State"));
  assert.ok(away.includes("Stalls in this market (the keeper's prices):\nbeans: sells at N1,412, buys at N1,237"));
  assert.ok(away.includes("Others here: Kunle (lorry driver)"));
  assert.equal(away.includes("Ade (yam farmer"), false);
  const market = v.keeper.galaxy(0).events.find((e) => e.kind === "market")!;
  assert.deepEqual(market.body, { side: "buy", good: "beans", qty: 20, price: 1412, total: 28_240, place: "bodija" });

  await turnOf(v, "Bisi", asking("Kunle", "Make we go house.", { act: "travel", to: "home", driver: "Kunle", fare: 4000 }));
  await turnOf(v, "Kunle", asking("Bisi", "No wahala.", { act: "drive", trip: 2 }));
  for (let i = 0; i < 30 && v.keeper.galaxy(0).day === 2; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
  }
  assert.deepEqual([find(v, "Bisi").placeId, find(v, "Bisi").onRoadTo, find(v, "Kunle").placeId], ["village", null, "village"]);
  assert.equal(find(v, "Bisi").holdings.find((h) => h.good === "beans")?.qty, 20);
  assert.equal(find(v, "Bisi").money, 60_000 - 4_000 - 28_240 - 4_000);
  assert.equal(v.keeper.status().money, total);
});

test("a driver alone just goes, and a passenger who cannot pay the fare is named", async () => {
  const v = testVillage();
  await turnOf(v, "Ade", asking("Kunle", "Carry me go Ibadan.", { act: "travel", to: "bodija", driver: "Kunle", fare: 25000 }));
  await turnOf(v, "Kunle", asking("Ade", "Enter motor.", { act: "drive", trip: 1 }));
  assert.deepEqual(kinds(v), ["trip_offer", "action_refused", "promise_broken"]);
  assert.deepEqual([v.keeper.galaxy(0).events.at(-1)!.actor, v.keeper.galaxy(0).events.at(-1)!.body.what], ["Ade", "fare"]);
  assert.deepEqual(v.keeper.galaxy(0).trips, []);
  await turnOf(v, "Kunle", asking("all", "I dey go Ibadan alone.", { act: "travel", to: "bodija" }));
  const left = v.keeper.galaxy(0).events.at(-1)!;
  assert.deepEqual([left.kind, left.body.with, left.body.roadCost], ["left", null, 2000]);
  assert.equal(find(v, "Kunle").money, 28_000);
  await turnOf(v, "Bisi", asking("all", "I wan follow go.", { act: "travel", to: "bodija", driver: "Kunle", fare: 100 }));
  assert.deepEqual(v.keeper.galaxy(0).events.at(-1)!.body, { act: "travel", reason: "driver_not_here" });
});
