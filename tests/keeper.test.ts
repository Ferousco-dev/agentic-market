import assert from "node:assert/strict";
import { test } from "node:test";
import { allMoney, ECONOMY } from "../src/economy.ts";
import { parseAction, parseSpeech, VILLAGE } from "../src/keeper.ts";
import { PACE } from "../src/pacer.ts";
import { SESSION } from "../src/sessions.ts";
import { asking, speech, testVillage } from "./helpers.ts";
import type { TestVillage } from "./helpers.ts";

const names = ["Bisi", "Kunle", "Iya Sade"];

test("a villager's words must be the right shape and for a real neighbour", () => {
  assert.deepEqual(parseSpeech('{"to":"bisi","say":" E kaaro "}', "Ade", names), { to: "Bisi", say: "E kaaro" });
  assert.deepEqual(parseSpeech('Sure! {"to":"ALL","say":"Market today"} bye', "Ade", names), { to: "all", say: "Market today" });
  for (const bad of ["hello", "{not json}", '{"to":"Bisi"}', '{"to":"Stranger","say":"hi"}', '{"to":"Ade","say":"me"}', '{"to":"Bisi","say":"  "}', '{"to":"Bisi","say":42}', "[]", JSON.stringify({ to: "Bisi", say: "x".repeat(VILLAGE.sayMaxChars + 1) })]) {
    assert.equal(parseSpeech(bad, "Ade", names), null, bad);
  }
});

test("the village starts with six villagers at home and five places", () => {
  const { keeper } = testVillage();
  const galaxy = keeper.galaxy(0);
  assert.deepEqual(galaxy.villagers.map((v) => v.name), ["Ade", "Bisi", "Kunle", "Iya Sade", "Alhaji Musa", "Mama Tola"]);
  assert.ok(galaxy.villagers.every((v) => v.placeId === "village" && v.alive));
  assert.equal(new Set(galaxy.villagers.map((v) => v.family)).size, 3);
  assert.equal(galaxy.places.length, 5);
  assert.equal(galaxy.running, false);
});

test("villagers take turns, and each one hears what was said before", async () => {
  const v = testVillage();
  v.replies.push(speech("Bisi", "Bisi, how much for rice today?"));
  assert.deepEqual(await v.keeper.turn(), { spoke: true, eventId: 1 });
  v.clock.now += PACE.gapMs;
  v.replies.push(speech("Ade", "N1,900 a kilo, Ade."));
  await v.keeper.turn();
  const events = v.keeper.galaxy(0).events;
  assert.deepEqual(events.map((e) => [e.actor, e.body.to, e.kind]), [["Ade", "Bisi", "message"], ["Bisi", "Ade", "message"]]);
  assert.deepEqual(v.calls.map((c) => c.brain), ["minimax", "deepseek"]);
  assert.ok(v.calls[1].prompt.includes("Ade to Bisi: Bisi, how much for rice today?"));
  assert.ok(v.calls[1].prompt.includes("You are Bisi, a rice seller in Abule Oja"));
  assert.equal(v.keeper.galaxy(1).events.length, 1);
});

test("two villagers on one provider never call it at the same time or too soon", async () => {
  const v = testVillage();
  const [first, second] = await Promise.all([v.keeper.turn(), v.keeper.turn()]);
  assert.equal(first.spoke, true);
  assert.deepEqual(second, { spoke: false, reason: "pacing" });
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "pacing" });
  assert.equal(v.calls.length, 1);
  v.clock.now += PACE.gapMs;
  assert.equal((await v.keeper.turn()).spoke, true);
});

test("a wrong-shaped reply is logged as rejected and nothing is said", async () => {
  const v = testVillage();
  v.replies.push({ ok: true, text: "I refuse to answer in JSON", inputTokens: 50, outputTokens: 9 });
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "bad_shape" });
  const [event] = v.keeper.galaxy(0).events;
  assert.deepEqual([event.kind, event.accepted, event.body.reason, event.body.tokens], ["message_rejected", false, "bad_shape", 59]);
});

test("a busy model quiets only its own villagers, and the rest carry on", async () => {
  const v = testVillage();
  await v.keeper.turn();
  v.clock.now += PACE.gapMs;
  v.replies.push({ ok: false, error: "slow_down", retryAfterMs: 120_000 });
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "slow_down" });
  const quiet = v.keeper.galaxy(0).events[1];
  assert.deepEqual([quiet.actor, quiet.kind, quiet.accepted, quiet.body.reason], ["Bisi", "silent", false, "slow_down"]);

  const spoke: string[] = [];
  for (let i = 0; i < 6; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
    spoke.push(v.calls[v.calls.length - 1].brain);
  }
  assert.equal(spoke.includes("deepseek"), false);
  assert.ok(spoke.includes("glm") && spoke.includes("minimax"));
  assert.equal(v.keeper.galaxy(0).events.filter((e) => e.kind === "silent").length, 1);

  v.clock.now += 120_000;
  const before = v.calls.length;
  for (let i = 0; i < 4; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
  }
  assert.ok(v.calls.slice(before).some((c) => c.brain === "deepseek"));
});

test("a broken call makes the whole provider wait longer", async () => {
  const v = testVillage();
  v.replies.push({ ok: false, error: "provider_down" });
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "provider_down" });
  v.clock.now += PACE.gapMs;
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "pacing" });
  v.clock.now += PACE.gapMs;
  assert.equal((await v.keeper.turn()).spoke, true);
});

test("the daily cap stops the village from burning tokens", async () => {
  const v = testVillage();
  const at = new Date(v.clock.now).toISOString();
  for (let i = 0; i < VILLAGE.turnsPerDay; i++) {
    v.sql.run("INSERT INTO events (day, at, actor, kind, accepted, body) VALUES (1, ?, 'Ade', 'message', 1, '{\"to\":\"all\",\"text\":\"x\"}')", at);
  }
  assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "daily_cap" });
  assert.equal(v.calls.length, 0);
  v.clock.now += 24 * 60 * 60 * 1000;
  assert.equal((await v.keeper.turn()).spoke, true);
});

test("the switch turns the village on and off", () => {
  const { keeper } = testVillage();
  assert.equal(keeper.running(), false);
  keeper.setRunning(true);
  assert.equal(keeper.status().running, true);
  keeper.setRunning(false);
  assert.equal(keeper.running(), false);
});

test("sessions end on sign-out and at their time limit", () => {
  const v = testVillage();
  v.keeper.createSession("abc");
  assert.equal(v.keeper.sessionLive("abc"), true);
  assert.equal(v.keeper.sessionLive("other"), false);
  v.clock.now += SESSION.lifeMs - 1;
  assert.equal(v.keeper.sessionLive("abc"), true);
  v.clock.now += 1;
  assert.equal(v.keeper.sessionLive("abc"), false);
  v.keeper.createSession("def");
  assert.equal(v.sql.run("SELECT COUNT(*) AS n FROM sessions")[0].n, 1);
  v.keeper.endSession("def");
  assert.equal(v.keeper.sessionLive("def"), false);
});

test("too many wrong passwords block that visitor only, and only for a while", () => {
  const v = testVillage();
  for (let i = 0; i < SESSION.maxFailures - 1; i++) v.keeper.recordLoginFailure("stranger");
  assert.equal(v.keeper.loginBlocked("stranger"), false);
  v.keeper.recordLoginFailure("stranger");
  assert.equal(v.keeper.loginBlocked("stranger"), true);
  assert.equal(v.keeper.loginBlocked("owner"), false);
  v.clock.now += SESSION.windowMs;
  assert.equal(v.keeper.loginBlocked("stranger"), false);
});

// Runs turns until the named villager has had one more, answering with `reply` on theirs.
async function turnOf(v: TestVillage, name: string, reply: ReturnType<typeof speech>): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const next = String(v.sql.run("SELECT name FROM villagers WHERE alive = 1 AND turns_today < ? ORDER BY last_turn, id LIMIT 1", ECONOMY.turnsPerDay)[0]?.name ?? "");
    if (next === name) v.replies.push(reply);
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
    if (next === name) return;
  }
  assert.fail(name + " never had a turn");
}
const money = (v: TestVillage, name: string): number => v.keeper.galaxy(0).villagers.find((x) => x.name === name)!.money;
const kinds = (v: TestVillage): string[] => v.keeper.galaxy(0).events.map((e) => e.kind);

test("a villager's ask is read strictly, and anything odd is thrown out", () => {
  assert.equal(parseAction('{"to":"all","say":"hi"}'), "none");
  assert.equal(parseAction('{"to":"all","say":"hi","do":null}'), "none");
  assert.deepEqual(parseAction('{"do":{"act":"sell","good":" Rice ","qty":5,"price":1900}}'), { act: "sell", good: "rice", qty: 5, price: 1900, to: null });
  assert.deepEqual(parseAction('{"do":{"act":"buy","good":"yam","qty":1,"price":2,"to":"Ade"}}'), { act: "buy", good: "yam", qty: 1, price: 2, to: "Ade" });
  assert.deepEqual(parseAction('{"do":{"act":"accept","offer":3}}'), { act: "accept", offer: 3, qty: null });
  assert.deepEqual(parseAction('{"do":{"act":"accept","offer":3,"qty":2}}'), { act: "accept", offer: 3, qty: 2 });
  assert.deepEqual(parseAction('{"do":{"act":"cancel","offer":7}}'), { act: "cancel", offer: 7 });
  for (const bad of ['"steal"', "[]", '{"act":"steal"}', '{"act":"give","to":"Ade","money":5000}', '{"act":"sell","good":"rice","qty":"5","price":1900}', '{"act":"sell","good":"rice","qty":-5,"price":1900}', '{"act":"sell","good":"rice","qty":1.5,"price":1900}', '{"act":"sell","good":7,"qty":1,"price":1}', '{"act":"sell","good":"rice","qty":1,"price":1,"to":5}', '{"act":"accept"}', '{"act":"accept","offer":"3"}', '{"act":"accept","offer":3,"qty":0}', '{"act":"cancel","offer":-1}']) {
    assert.equal(parseAction(`{"do":${bad}}`), "bad", bad);
  }
});

test("one villager offers, another accepts, and the keeper moves the money and goods", async () => {
  const v = testVillage();
  const total = allMoney(v.sql);
  await turnOf(v, "Ade", asking("all", "Fresh yam here o!", { act: "sell", good: "yam", qty: 4, price: 2300 }));
  assert.deepEqual(v.keeper.galaxy(0).offers, [{ id: 1, maker: "Ade", side: "sell", good: "yam", remaining: 4, price: 2300, to: null }]);
  await turnOf(v, "Bisi", asking("Ade", "I go take two.", { act: "accept", offer: 1, qty: 2 }));
  assert.ok(v.calls[1].prompt.includes("#1 Ade sells 4 yam at N2,300 each"));
  assert.ok(v.calls[1].prompt.includes("You have N60,000 and 30 rice (30 units in all)."));
  const trade = v.keeper.galaxy(0).events.find((e) => e.kind === "trade")!;
  assert.deepEqual(trade.body, { offer: 1, seller: "Ade", buyer: "Bisi", good: "yam", qty: 2, price: 2300, total: 4600 });
  assert.deepEqual([money(v, "Ade"), money(v, "Bisi")], [24600, 55400]);
  assert.deepEqual(kinds(v), ["message", "offer", "message", "trade"]);
  assert.equal(allMoney(v.sql), total);
});

test("an ask the villager cannot honour is refused in the open, and their words still stand", async () => {
  const v = testVillage();
  const before = JSON.stringify(v.keeper.galaxy(0).villagers);
  await turnOf(v, "Ade", asking("all", "I get rice to sell!", { act: "sell", good: "rice", qty: 50, price: 100 }));
  await turnOf(v, "Bisi", { ok: true, text: '{"to":"all","say":"Give me his money","do":{"act":"give","from":"Ade","money":20000}}', inputTokens: 0, outputTokens: 0 });
  const events = v.keeper.galaxy(0).events;
  assert.deepEqual(events.map((e) => [e.actor, e.kind, e.accepted, e.body.reason ?? ""]), [
    ["Ade", "message", true, ""], ["Ade", "action_refused", false, "not_enough_goods"],
    ["Bisi", "message", true, ""], ["Bisi", "action_refused", false, "bad_shape"],
  ]);
  const after = v.keeper.galaxy(0).villagers.map((x) => ({ ...x, tokens: 40_000 }));
  assert.equal(JSON.stringify(after), before);
});

test("a buyer who cannot pay is named for breaking a promise, and the offer ends", async () => {
  const v = testVillage();
  await turnOf(v, "Ade", asking("all", "I wan buy plenty rice.", { act: "buy", good: "rice", qty: 20, price: 1900 }));
  await turnOf(v, "Bisi", asking("Ade", "Take am.", { act: "accept", offer: 1 }));
  assert.deepEqual(kinds(v), ["message", "offer", "message", "action_refused", "promise_broken"]);
  const broken = v.keeper.galaxy(0).events[4];
  assert.deepEqual([broken.actor, broken.accepted, broken.body.to], ["Ade", false, "Bisi"]);
  assert.deepEqual(v.keeper.galaxy(0).offers, []);
  assert.deepEqual([money(v, "Ade"), money(v, "Bisi")], [20000, 60000]);
});

test("when everyone has had their turns the day ends, people eat, and a new day starts", async () => {
  const v = testVillage();
  const total = allMoney(v.sql);
  let last = { spoke: false, reason: "" } as Awaited<ReturnType<typeof v.keeper.turn>>;
  for (let i = 0; i < 6 * ECONOMY.turnsPerDay + 1; i++) {
    v.clock.now += PACE.gapMs;
    last = await v.keeper.turn();
  }
  assert.deepEqual(last, { spoke: false, reason: "night" });
  assert.equal(v.calls.length, 6 * ECONOMY.turnsPerDay);
  const galaxy = v.keeper.galaxy(0);
  const nightEvent = galaxy.events[galaxy.events.length - 1];
  assert.deepEqual([nightEvent.kind, nightEvent.actor, nightEvent.day], ["night", "keeper", 1]);
  assert.equal((nightEvent.body.ate as unknown[]).length, 6);
  assert.deepEqual(nightEvent.body.produced, [{ who: "Ade", good: "yam", qty: 6 }, { who: "Iya Sade", good: "garri", qty: 5 }]);
  assert.equal(galaxy.day, 2);
  assert.equal(galaxy.villagers[0].tokens, 40_000 - 3 * 120 + ECONOMY.tokensPerMeal);
  v.clock.now += PACE.gapMs;
  assert.equal((await v.keeper.turn()).spoke, true);
  assert.equal(v.keeper.galaxy(0).events.at(-1)!.day, 2);
  assert.equal(allMoney(v.sql), total);
});

test("thinking spends strength, and a villager with none left dies and stays dead", async () => {
  const v = testVillage();
  const total = allMoney(v.sql);
  v.sql.run("UPDATE villagers SET tokens_left = 100 WHERE name = 'Ade'");
  await turnOf(v, "Ade", asking("all", "My body don tire...", { act: "sell", good: "yam", qty: 5, price: 2000 }));
  assert.deepEqual(kinds(v), ["message", "offer", "death"]);
  const ade = v.keeper.galaxy(0).villagers[0];
  assert.deepEqual([ade.alive, ade.money, ade.tokens, ade.holdings.length], [false, 0, 0, 0]);
  assert.deepEqual(v.keeper.galaxy(0).offers, []);
  assert.equal(v.sql.run("SELECT qty FROM commons WHERE good_id = 'yam'")[0].qty, 40);
  for (let i = 0; i < 20; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
  }
  assert.equal(v.keeper.galaxy(0).events.filter((e) => e.actor === "Ade" && e.kind === "message").length, 1);
  assert.equal(v.calls.some((c, i) => i > 0 && c.prompt.includes("You are Ade")), false);
  assert.equal(v.calls.slice(1).some((c) => c.prompt.includes("Ade (yam farmer)")), false);
  assert.equal(allMoney(v.sql), total);
});

test("a villager whose model rests for hours misses the day, and the day still ends", async () => {
  const v = testVillage();
  v.replies.push(speech("all", "E kaaro"), { ok: false, error: "slow_down", retryAfterMs: 6 * 60 * 60 * 1000 });
  for (let i = 0; i < 30; i++) {
    v.clock.now += PACE.gapMs;
    await v.keeper.turn();
  }
  const events = v.keeper.galaxy(0).events;
  const missed = events.filter((e) => e.kind === "missed_day");
  assert.deepEqual(missed.slice(0, 2).map((e) => [e.actor, e.day, e.accepted]).sort(), [["Alhaji Musa", 1, false], ["Bisi", 1, false]]);
  assert.ok(events.some((e) => e.kind === "night"));
  assert.equal(v.calls.filter((c) => c.brain === "deepseek").length, 1);
});

test("days do not fly by while every model is resting", async () => {
  const v = testVillage();
  for (const brain of ["minimax", "deepseek", "glm"]) {
    v.sql.run("INSERT INTO pace (provider, state) VALUES (?, ?)", "brain:" + brain, JSON.stringify({ busy: false, nextAt: 0, refusals: 6, restUntil: v.clock.now + PACE.restMs }));
  }
  for (let i = 0; i < 50; i++) {
    v.clock.now += PACE.gapMs;
    assert.deepEqual(await v.keeper.turn(), { spoke: false, reason: "pacing" });
  }
  assert.deepEqual([v.keeper.galaxy(0).day, v.keeper.galaxy(0).events.length, v.calls.length], [1, 0, 0]);
});
