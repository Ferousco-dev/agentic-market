import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSpeech, VILLAGE } from "../src/keeper.ts";
import { PACE } from "../src/pacer.ts";
import { SESSION } from "../src/sessions.ts";
import { speech, testVillage } from "./helpers.ts";

const names = ["Bisi", "Kunle", "Iya Sade"];

test("a villager's words must be the right shape and for a real neighbour", () => {
  assert.deepEqual(parseSpeech('{"to":"bisi","say":" E kaaro "}', "Ade", names), { to: "Bisi", say: "E kaaro" });
  assert.deepEqual(parseSpeech('Sure! {"to":"ALL","say":"Market today"} bye', "Ade", names), { to: "all", say: "Market today" });
  for (const bad of ["hello", "{not json}", '{"to":"Bisi"}', '{"to":"Stranger","say":"hi"}', '{"to":"Ade","say":"me"}', '{"to":"Bisi","say":"  "}', '{"to":"Bisi","say":42}', "[]", JSON.stringify({ to: "Bisi", say: "x".repeat(VILLAGE.sayMaxChars + 1) })]) {
    assert.equal(parseSpeech(bad, "Ade", names), null, bad);
  }
});

test("the village starts with four villagers at home and five places", () => {
  const { keeper } = testVillage();
  const galaxy = keeper.galaxy(0);
  assert.deepEqual(galaxy.villagers.map((v) => v.name), ["Ade", "Bisi", "Kunle", "Iya Sade"]);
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
