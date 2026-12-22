// VIL-1: the keeper's rules, as plain code. No model decides anything here.
// This module does not touch Cloudflare, so Node can test it (STACK-7).

import type { ChatMessage, ChatResult } from "./ai.ts";
import { BRAINS } from "./config.ts";
import type { Brain } from "./config.ts";
import * as economy from "./economy.ts";
import { ECONOMY, Refusal } from "./economy.ts";
import type { Holding, Offer } from "./economy.ts";
import * as life from "./life.ts";
import type { Cv } from "./life.ts";
import { append, count, read } from "./eventlog.ts";
import type { VillageEvent } from "./eventlog.ts";
import { logIsProtected } from "./migrations.ts";
import { failed, fresh, mayCall, refused, succeeded } from "./pacer.ts";
import type { PaceState } from "./pacer.ts";
import * as sessions from "./sessions.ts";
import * as travel from "./travel.ts";
import { TRAVEL } from "./travel.ts";
import type { Sql } from "./sql.ts";

export const VILLAGE = {
  turnsPerDay: 300,
  sayMaxChars: 280,
  memory: 8,
  galaxyPage: 500,
  // A villager whose model rests longer than this misses the rest of the day.
  longRestMs: 120_000,
} as const;

const TURN_KINDS = "'message', 'silent', 'message_rejected'";

export interface Place { id: string; name: string; state: string; zone: string; knownFor: string }
export interface Villager {
  id: number; name: string; occupation: string; placeId: string; brainId: string; family: string; alive: boolean;
  money: number; tokens: number; holdings: Holding[]; parent: string | null; bornDay: number; cv: Cv;
  home: string; onRoadTo: string | null; arriveDay: number | null;
}
export interface TripView { id: number; passenger: string; driver: string; from: string; to: string; fare: number; days: number; arriveDay: number | null; status: string }
export interface RouteView { a: string; b: string; km: number; days: number }
export interface StallView { place: string; good: string; sellsAt: number | null; buysAt: number | null }
export interface LoanView { id: number; lender: string; borrower: string; amount: number; repay: number; days: number; dueDay: number | null; good: string | null; qty: number; status: string }
export interface JobView { id: number; employer: string; worker: string; wage: number; daysLeft: number; work: string; status: string }
export interface OfferView { id: number; maker: string; side: "sell" | "buy"; good: string; remaining: number; price: number; to: string | null }
export interface Galaxy { places: Place[]; villagers: Villager[]; offers: OfferView[]; loans: LoanView[]; jobs: JobView[]; trips: TripView[]; routes: RouteView[]; stalls: StallView[]; events: VillageEvent[]; running: boolean; day: number; lastId: number }
export interface VillageStatus { events: number; logProtected: boolean; migrations: string[]; running: boolean; day: number; money: number }
export type TurnResult = { spoke: true; eventId: number } | { spoke: false; reason: string };

export type Action =
  | { act: "sell" | "buy"; good: string; qty: number; price: number; to: string | null }
  | { act: "accept"; offer: number; qty: number | null }
  | { act: "cancel"; offer: number }
  | { act: "lend"; to: string; amount: number; repay: number; days: number; good: string | null; qty: number }
  | { act: "borrow" | "repay"; loan: number }
  | { act: "hire"; to: string; wage: number; days: number; work: string }
  | { act: "take_job"; job: number }
  | { act: "child"; name: string }
  | { act: "travel"; to: string; driver: string | null; fare: number }
  | { act: "drive"; trip: number }
  | { act: "market"; side: "buy" | "sell"; good: string; qty: number }
  | { act: "become"; occupation: string };

export interface Deps {
  now(): number;
  chat(brain: Brain, messages: ChatMessage[]): Promise<ChatResult>;
  // A number from 0 up to 1, for weather and bad luck.
  random(): number;
}

export interface Keeper {
  status(): VillageStatus;
  galaxy(afterId: number): Galaxy;
  turn(): Promise<TurnResult>;
  setRunning(on: boolean): boolean;
  running(): boolean;
  createSession(idHash: string): void;
  sessionLive(idHash: string): boolean;
  endSession(idHash: string): void;
  loginBlocked(whoHash: string): boolean;
  recordLoginFailure(whoHash: string): void;
}

function family(brainId: string): string {
  return BRAINS.find((b) => b.id === brainId)?.family ?? "unknown";
}

function replyObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parseSpeech(text: string, speaker: string, names: string[]): { to: string; say: string } | null {
  const parsed = replyObject(text);
  if (!parsed) return null;
  const { to, say } = parsed;
  if (typeof to !== "string" || typeof say !== "string") return null;
  const words = say.trim();
  if (words.length === 0 || words.length > VILLAGE.sayMaxChars) return null;
  const target = to.trim().toLowerCase() === "all" ? "all" : names.find((n) => n.toLowerCase() === to.trim().toLowerCase());
  if (!target || target === speaker) return null;
  return { to: target, say: words };
}

// What a villager asks the keeper to do. "none" is fine; "bad" is logged and ignored.
// Nothing here moves anything: the ledger checks every ask again (VIL-3).
export function parseAction(text: string): Action | "none" | "bad" {
  const ask = replyObject(text)?.do;
  if (ask === undefined || ask === null) return "none";
  if (typeof ask !== "object" || Array.isArray(ask)) return "bad";
  const a = ask as Record<string, unknown>;
  const int = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null);
  if (a.act === "sell" || a.act === "buy") {
    const qty = int(a.qty);
    const price = int(a.price);
    if (typeof a.good !== "string" || qty === null || price === null) return "bad";
    if (a.to !== undefined && a.to !== null && typeof a.to !== "string") return "bad";
    const to = typeof a.to === "string" && a.to.trim().toLowerCase() !== "all" && a.to.trim() !== "" ? a.to.trim() : null;
    return { act: a.act, good: a.good.trim().toLowerCase(), qty, price, to };
  }
  if (a.act === "accept") {
    const offer = int(a.offer);
    if (offer === null) return "bad";
    if (a.qty !== undefined && a.qty !== null && int(a.qty) === null) return "bad";
    return { act: "accept", offer, qty: int(a.qty) };
  }
  if (a.act === "cancel") {
    const offer = int(a.offer);
    return offer === null ? "bad" : { act: "cancel", offer };
  }
  if (a.act === "lend") {
    const amount = int(a.amount);
    const repay = int(a.repay);
    const days = int(a.days);
    if (typeof a.to !== "string" || amount === null || repay === null || days === null) return "bad";
    if (a.collateral === undefined || a.collateral === null) return { act: "lend", to: a.to.trim(), amount, repay, days, good: null, qty: 0 };
    if (typeof a.collateral !== "object" || Array.isArray(a.collateral)) return "bad";
    const pledge = a.collateral as Record<string, unknown>;
    const qty = int(pledge.qty);
    if (typeof pledge.good !== "string" || qty === null) return "bad";
    return { act: "lend", to: a.to.trim(), amount, repay, days, good: pledge.good.trim().toLowerCase(), qty };
  }
  if (a.act === "borrow" || a.act === "repay") {
    const loan = int(a.loan);
    return loan === null ? "bad" : { act: a.act, loan };
  }
  if (a.act === "hire") {
    const wage = int(a.wage);
    const days = int(a.days);
    if (typeof a.to !== "string" || typeof a.work !== "string" || wage === null || days === null) return "bad";
    return { act: "hire", to: a.to.trim(), wage, days, work: a.work };
  }
  if (a.act === "take_job") {
    const job = int(a.job);
    return job === null ? "bad" : { act: "take_job", job };
  }
  if (a.act === "child") return typeof a.name === "string" ? { act: "child", name: a.name } : "bad";
  if (a.act === "travel") {
    if (typeof a.to !== "string") return "bad";
    if (a.driver === undefined || a.driver === null) return a.fare === undefined || a.fare === null ? { act: "travel", to: a.to.trim().toLowerCase(), driver: null, fare: 0 } : "bad";
    const fare = a.fare === 0 ? 0 : int(a.fare);
    if (typeof a.driver !== "string" || fare === null) return "bad";
    return { act: "travel", to: a.to.trim().toLowerCase(), driver: a.driver.trim(), fare };
  }
  if (a.act === "drive") {
    const trip = int(a.trip);
    return trip === null ? "bad" : { act: "drive", trip };
  }
  if (a.act === "market") {
    const qty = int(a.qty);
    if ((a.side !== "buy" && a.side !== "sell") || typeof a.good !== "string" || qty === null) return "bad";
    return { act: "market", side: a.side, good: a.good.trim().toLowerCase(), qty };
  }
  if (a.act === "become") return typeof a.occupation === "string" ? { act: "become", occupation: a.occupation } : "bad";
  return "bad";
}

export function makeKeeper(sql: Sql, deps: Deps): Keeper {
  const inFlight = new Set<string>();

  const places = (): Place[] =>
    sql.run("SELECT id, name, state, zone, known_for FROM places ORDER BY rowid").map((r) => ({
      id: String(r.id), name: String(r.name), state: String(r.state), zone: String(r.zone), knownFor: String(r.known_for),
    }));

  const villagers = (): Villager[] => {
    const rows = sql.run("SELECT id, name, occupation, place_id, brain_id, alive, parent_id, born_day, home_place, on_road_to, arrive_day FROM villagers ORDER BY id");
    const day = Number(sql.run("SELECT value FROM meta WHERE key = 'day'")[0]?.value ?? 1);
    return rows.map((r) => {
      const purse = economy.purse(sql, Number(r.id));
      const parent = r.parent_id === null ? null : rows.find((p) => Number(p.id) === Number(r.parent_id));
      return {
        id: Number(r.id), name: String(r.name), occupation: String(r.occupation), placeId: String(r.place_id),
        brainId: String(r.brain_id), family: family(String(r.brain_id)), alive: Number(r.alive) === 1,
        money: purse.money, tokens: purse.tokens, holdings: purse.holdings,
        parent: parent ? String(parent.name) : null, bornDay: Number(r.born_day), cv: life.cv(sql, Number(r.id), day),
        home: String(r.home_place), onRoadTo: r.on_road_to === null ? null : String(r.on_road_to), arriveDay: r.arrive_day === null ? null : Number(r.arrive_day),
      };
    });
  };

  const meta = (key: string): string | undefined => {
    const value = sql.run("SELECT value FROM meta WHERE key = ?", key)[0]?.value;
    return value === undefined ? undefined : String(value);
  };
  const setMeta = (key: string, value: string): void => {
    sql.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  };
  const running = (): boolean => meta("running") === "1";
  const today = (): number => Number(meta("day") ?? 1);

  const pace = (provider: string): PaceState => {
    const row = sql.run("SELECT state FROM pace WHERE provider = ?", provider)[0];
    return row ? { ...(JSON.parse(String(row.state)) as PaceState), busy: false } : fresh();
  };
  const savePace = (provider: string, state: PaceState): void => {
    sql.run("INSERT INTO pace (provider, state) VALUES (?, ?) ON CONFLICT (provider) DO UPDATE SET state = excluded.state", provider, JSON.stringify(state));
  };

  const turnsToday = (now: number): number => {
    const midnight = new Date(now);
    midnight.setUTCHours(0, 0, 0, 0);
    return Number(sql.run(`SELECT COUNT(*) AS n FROM events WHERE kind IN (${TURN_KINDS}) AND at >= ?`, midnight.toISOString())[0].n);
  };

  const offerViews = (everyone: Villager[]): OfferView[] => {
    const name = (id: number | null): string | null => (id === null ? null : everyone.find((v) => v.id === id)?.name ?? null);
    return economy.openOffers(sql).map((o: Offer) => ({
      id: o.id, maker: name(o.makerId) ?? "", side: o.side, good: o.good, remaining: o.remaining, price: o.price, to: name(o.toId),
    }));
  };

  const loanViews = (everyone: Villager[]): LoanView[] => {
    const name = (id: number): string => everyone.find((v) => v.id === id)?.name ?? "";
    return life.liveLoans(sql).map((l) => ({
      id: l.id, lender: name(l.lenderId), borrower: name(l.borrowerId), amount: l.principal, repay: l.due, days: l.days,
      dueDay: l.dueDay, good: l.good, qty: l.qty, status: l.status,
    }));
  };
  const jobViews = (everyone: Villager[]): JobView[] => {
    const name = (id: number): string => everyone.find((v) => v.id === id)?.name ?? "";
    return life.liveJobs(sql).map((j) => ({ id: j.id, employer: name(j.employerId), worker: name(j.workerId), wage: j.wage, daysLeft: j.daysLeft, work: j.work, status: j.status }));
  };

  const tripViews = (everyone: Villager[]): TripView[] => {
    const name = (id: number): string => everyone.find((v) => v.id === id)?.name ?? "";
    return travel.liveTrips(sql).map((t) => ({ id: t.id, passenger: name(t.passengerId), driver: name(t.driverId), from: t.from, to: t.to, fare: t.fare, days: t.days, arriveDay: t.arriveDay, status: t.status }));
  };
  // A place can be named by its id or by any word of its name ("bodija", "Mile 12", "kano").
  const placeNamed = (words: string): string | undefined => {
    const wanted = words.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (wanted === "") return undefined;
    if (wanted === "home") return "village";
    return places().find((p) => p.id === wanted || `${p.name} ${p.state}`.toLowerCase().replace(/[^a-z0-9]/g, "").includes(wanted))?.id;
  };

  // The market day is over: debts fall due, wages are paid, the weather has its say,
  // old offers lapse, farms yield, and everyone eats or goes hungry.
  function closeDay(day: number, everyone: Villager[]): void {
    const name = (id: number): string => everyone.find((v) => v.id === id)?.name ?? "";
    const debts = life.settleLoans(sql, day);
    for (const loan of debts.defaulted) {
      append(sql, { day, actor: name(loan.borrowerId), kind: "default", accepted: false, body: { loan: loan.id, lender: name(loan.lenderId), owed: loan.due, good: loan.good, qty: loan.qty } });
    }
    const work = life.payJobs(sql, day);
    for (const job of work.paid) {
      append(sql, { day, actor: name(job.employerId), kind: "wage", body: { job: job.id, to: name(job.workerId), wage: job.wage, daysLeft: job.daysLeft } });
    }
    for (const job of work.unpaid) {
      append(sql, { day, actor: name(job.employerId), kind: "promise_broken", accepted: false, body: { job: job.id, to: name(job.workerId), what: "wage" } });
    }

    // Weather and bad luck. The keeper rolls; nobody can ask for rain.
    const sky = deps.random();
    const yieldFactor = sky < 0.1 ? 0.5 : sky >= 0.9 ? 1.5 : 1;
    if (yieldFactor !== 1) append(sql, { day, actor: "keeper", kind: "weather", body: { what: yieldFactor < 1 ? "poor_rain" : "good_rain" } });
    if (deps.random() < 0.08) {
      const stores = sql.run(
        "SELECT h.villager_id, h.good_id, h.qty - h.locked AS free FROM holdings h JOIN goods g ON g.id = h.good_id JOIN villagers v ON v.id = h.villager_id WHERE g.food = 1 AND v.alive = 1 AND h.qty - h.locked >= 10 ORDER BY h.villager_id, h.good_id",
      );
      if (stores.length > 0) {
        const store = stores[Math.min(stores.length - 1, Math.floor(deps.random() * stores.length))];
        const lost = Math.floor(Number(store.free) / 10);
        sql.run("UPDATE holdings SET qty = qty - ? WHERE villager_id = ? AND good_id = ?", lost, store.villager_id, store.good_id);
        append(sql, { day, actor: name(Number(store.villager_id)), kind: "loss", accepted: false, body: { what: "rats", good: String(store.good_id), qty: lost } });
      }
    }

    const report = economy.night(sql, day, { bonus: work.bonus, yieldFactor });
    append(sql, {
      day, actor: "keeper", kind: "night",
      body: {
        expired: report.expired,
        produced: report.produced.map((p) => ({ who: name(p.id), good: p.good, qty: p.qty })),
        restocked: report.restocked.map((p) => ({ who: name(p.id), good: p.good, qty: p.qty, paid: p.paid })),
        ate: report.ate.map((p) => ({ who: name(p.id), good: p.good })),
        hungry: report.hungry.map(name),
      },
    });
    const road = travel.nightOnRoad(sql, day, deps.random);
    for (const lost of road.spoiled) append(sql, { day, actor: name(lost.id), kind: "loss", accepted: false, body: { what: "road", good: lost.good, qty: lost.qty } });
    for (const stop of road.stopped) append(sql, { day, actor: name(stop.id), kind: "loss", accepted: false, body: { what: "checkpoint", paid: stop.paid } });
    for (const who of road.arrived) append(sql, { day: day + 1, actor: name(who.id), kind: "arrived", body: { place: who.place } });
    setMeta("day", String(day + 1));
    setMeta("calls_today", "0");
  }

  // VIL-3: the villager asks, the ledger decides. A refusal is logged, never hidden.
  function carryOut(day: number, speaker: Villager, action: Action, everyone: Villager[]): void {
    const byName = (name: string): Villager | undefined => everyone.find((v) => v.name.toLowerCase() === name.toLowerCase());
    try {
      if (action.act === "sell" || action.act === "buy") {
        const good = sql.run("SELECT id FROM goods WHERE id = ? OR lower(name) = ?", action.good, action.good)[0];
        if (!good) throw new Refusal("unknown_good");
        const to = action.to === null ? null : byName(action.to);
        if (to === undefined) throw new Refusal("bad_person");
        const offerId = economy.postOffer(sql, day, speaker.id, { side: action.act, good: String(good.id), qty: action.qty, price: action.price, toId: to?.id ?? null });
        append(sql, { day, actor: speaker.name, kind: "offer", body: { offer: offerId, side: action.act, good: String(good.id), qty: action.qty, price: action.price, to: to?.name ?? "all" } });
      } else if (action.act === "accept") {
        const trade = economy.acceptOffer(sql, day, speaker.id, action.offer, action.qty ?? undefined);
        const seller = everyone.find((v) => v.id === trade.sellerId)!.name;
        const buyer = everyone.find((v) => v.id === trade.buyerId)!.name;
        append(sql, { day, actor: speaker.name, kind: "trade", body: { offer: trade.offerId, seller, buyer, good: trade.good, qty: trade.qty, price: trade.price, total: trade.qty * trade.price } });
      } else if (action.act === "cancel") {
        economy.cancelOffer(sql, speaker.id, action.offer);
        append(sql, { day, actor: speaker.name, kind: "offer_cancelled", body: { offer: action.offer } });
      } else if (action.act === "lend") {
        const to = byName(action.to);
        if (!to) throw new Refusal("bad_person");
        const good = action.good === null ? null : sql.run("SELECT id FROM goods WHERE id = ? OR lower(name) = ?", action.good, action.good)[0];
        if (good === undefined) throw new Refusal("unknown_good");
        const loan = life.offerLoan(sql, day, speaker.id, { toId: to.id, amount: action.amount, repay: action.repay, days: action.days, good: good === null ? null : String(good.id), qty: action.qty });
        append(sql, { day, actor: speaker.name, kind: "loan_offer", body: { loan, to: to.name, amount: action.amount, repay: action.repay, days: action.days, good: good === null ? null : String(good.id), qty: good === null ? 0 : action.qty } });
      } else if (action.act === "borrow") {
        const loan = life.takeLoan(sql, day, speaker.id, action.loan);
        append(sql, { day, actor: speaker.name, kind: "loan", body: { loan: loan.id, lender: everyone.find((v) => v.id === loan.lenderId)!.name, amount: loan.principal, repay: loan.due, dueDay: loan.dueDay, good: loan.good, qty: loan.qty } });
      } else if (action.act === "repay") {
        const loan = life.repayLoan(sql, speaker.id, action.loan);
        append(sql, { day, actor: speaker.name, kind: "repaid", body: { loan: loan.id, lender: everyone.find((v) => v.id === loan.lenderId)!.name, amount: loan.due } });
      } else if (action.act === "hire") {
        const to = byName(action.to);
        if (!to) throw new Refusal("bad_person");
        const job = life.offerJob(sql, day, speaker.id, { toId: to.id, wage: action.wage, days: action.days, work: action.work });
        append(sql, { day, actor: speaker.name, kind: "job_offer", body: { job, to: to.name, wage: action.wage, days: action.days, work: action.work.trim() } });
      } else if (action.act === "take_job") {
        const job = life.takeJob(sql, speaker.id, action.job);
        append(sql, { day, actor: speaker.name, kind: "hired", body: { job: job.id, employer: everyone.find((v) => v.id === job.employerId)!.name, wage: job.wage, days: job.days, work: job.work } });
      } else if (action.act === "child") {
        const child = life.birth(sql, day, speaker.id, action.name, BRAINS.map((b) => b.id));
        append(sql, { day, actor: speaker.name, kind: "birth", body: { child: child.name, brain: child.brainId, place: speaker.placeId } });
      } else if (action.act === "become") {
        const occupation = life.become(sql, day, speaker.id, action.occupation);
        append(sql, { day, actor: speaker.name, kind: "new_trade", body: { occupation } });
      } else if (action.act === "travel") {
        const to = placeNamed(action.to);
        if (!to) throw new Refusal("no_road");
        const driver = action.driver === null ? speaker : byName(action.driver);
        if (!driver) throw new Refusal("bad_person");
        const trip = travel.offerTrip(sql, day, speaker.id, { driverId: driver.id, to, fare: action.fare });
        if (driver.id === speaker.id) {
          // A driver on their own just goes.
          const gone = travel.startTrip(sql, day, speaker.id, trip);
          append(sql, { day, actor: speaker.name, kind: "left", body: { trip, with: null, from: gone.from, to: gone.to, fare: 0, roadCost: gone.km * TRAVEL.roadCostPerKm, arriveDay: gone.arriveDay } });
        } else {
          append(sql, { day, actor: speaker.name, kind: "trip_offer", body: { trip, to: driver.name, place: to, fare: action.fare } });
        }
      } else if (action.act === "drive") {
        const gone = travel.startTrip(sql, day, speaker.id, action.trip);
        append(sql, { day, actor: speaker.name, kind: "left", body: { trip: gone.id, with: everyone.find((v) => v.id === gone.passengerId)!.name, from: gone.from, to: gone.to, fare: gone.fare, roadCost: gone.km * TRAVEL.roadCostPerKm, arriveDay: gone.arriveDay } });
      } else {
        const good = sql.run("SELECT id FROM goods WHERE id = ? OR lower(name) = ?", action.good, action.good)[0];
        if (!good) throw new Refusal("unknown_good");
        const deal = travel.marketTrade(sql, speaker.id, action.side, String(good.id), action.qty);
        append(sql, { day, actor: speaker.name, kind: "market", body: { side: action.side, good: String(good.id), qty: action.qty, price: deal.price, total: deal.total, place: deal.place } });
      }
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      append(sql, { day, actor: speaker.name, kind: "action_refused", accepted: false, body: { act: action.act, reason: error.code } });
      if (error.brokenBy !== null && action.act === "drive") {
        // The passenger asked for a ride and could not pay the fare they named.
        sql.run("UPDATE trips SET status = 'expired' WHERE id = ? AND status = 'offered'", action.trip);
        append(sql, { day, actor: everyone.find((v) => v.id === error.brokenBy)?.name ?? "", kind: "promise_broken", accepted: false, body: { trip: action.trip, to: speaker.name, what: "fare" } });
      }
      if (error.brokenBy !== null && action.act === "borrow") {
        // Someone offered to lend money they did not have.
        sql.run("UPDATE loans SET status = 'expired' WHERE id = ? AND status = 'offered'", action.loan);
        append(sql, { day, actor: everyone.find((v) => v.id === error.brokenBy)?.name ?? "", kind: "promise_broken", accepted: false, body: { loan: action.loan, to: speaker.name, what: "loan" } });
      }
      if (error.brokenBy !== null && action.act === "accept") {
        // Someone offered to buy and could not pay when it came to it.
        economy.cancelOffer(sql, error.brokenBy, action.offer);
        append(sql, { day, actor: everyone.find((v) => v.id === error.brokenBy)?.name ?? "", kind: "promise_broken", accepted: false, body: { offer: action.offer, to: speaker.name } });
      }
    }
  }

  function prompt(day: number, speaker: Villager, place: Place, neighbours: Villager[], everyone: Villager[]): ChatMessage[] {
    const goods = sql.run("SELECT id, unit, base_price, food FROM goods ORDER BY id");
    const naira = (n: number): string => "N" + n.toLocaleString("en-NG");
    const have = speaker.holdings.map((h) => `${h.qty} ${h.good}${h.locked ? ` (${h.locked} set aside for your offers)` : ""}`).join(", ") || "nothing";
    const daysLeft = Math.floor(speaker.tokens / (ECONOMY.tokensPerMeal * 0.7));
    const here = new Set([speaker.name, ...neighbours.map((v) => v.name)]);
    const offers = offerViews(everyone)
      .filter((o) => here.has(o.maker) && (o.to === null || o.to === speaker.name || o.maker === speaker.name))
      .map((o) => `#${o.id} ${o.maker === speaker.name ? "you" : o.maker} ${o.side === "sell" ? "sells" : "wants to buy"} ${o.remaining} ${o.good} at ${naira(o.price)} each${o.to ? ` (for ${o.to} only)` : ""}`);
    const repute = (v: Villager): string => {
      const marks = [
        v.cv.trades ? `${v.cv.trades} trades` : "", v.cv.loansRepaid ? `repaid ${v.cv.loansRepaid} loans` : "",
        v.cv.loansDefaulted ? `defaulted on ${v.cv.loansDefaulted}` : "", v.cv.promisesBroken ? `broke ${v.cv.promisesBroken} promises` : "",
        v.cv.jobsDone ? `finished ${v.cv.jobsDone} jobs` : "", v.parent ? `child of ${v.parent}` : "",
      ].filter(Boolean);
      return marks.length ? "; " + marks.join(", ") : "";
    };
    const me = speaker.name;
    const dealings = [
      ...loanViews(everyone).filter((l) => l.lender === me || l.borrower === me).map((l) => {
        const pledge = l.good ? `, pledge ${l.qty} ${l.good}` : ", no pledge";
        if (l.status === "offered") return `Loan #${l.id}: ${l.lender === me ? "you offer" : l.lender + " offers"} ${l.borrower === me ? "you" : l.borrower} ${naira(l.amount)}, repay ${naira(l.repay)} within ${l.days} days${pledge}`;
        return `Loan #${l.id}: ${l.borrower === me ? "you owe " + l.lender : l.borrower + " owes you"} ${naira(l.repay)} by the night of day ${l.dueDay}${pledge}`;
      }),
      ...jobViews(everyone).filter((j) => j.employer === me || j.worker === me).map((j) =>
        j.status === "offered"
          ? `Job #${j.id}: ${j.employer === me ? "you offer" : j.employer + " offers"} ${j.worker === me ? "you" : j.worker} ${naira(j.wage)} a day for ${j.daysLeft} days to ${j.work}`
          : `Job #${j.id}: ${j.worker === me ? "you work for " + j.employer : j.worker + " works for you"}, ${naira(j.wage)} a day, ${j.daysLeft} days left`),
    ];
    for (const t of tripViews(everyone).filter((t) => t.status === "offered" && (t.driver === me || t.passenger === me))) {
      const where = places().find((p) => p.id === t.to)?.name ?? t.to;
      dealings.push(`Trip #${t.id}: ${t.passenger === me ? "you ask " + t.driver : t.passenger + " asks you"} for a ride to ${where} (${t.days} ${t.days === 1 ? "day" : "days"}), fare ${naira(t.fare)}`);
    }
    const allPlaces = places();
    const roads = travel.routesFrom(sql, speaker.placeId).map((r) => {
      const p = allPlaces.find((x) => x.id === r.to)!;
      return `${p.name} in ${p.state} (say "${p.id}"; ${r.days} ${r.days === 1 ? "day" : "days"}, ${r.km} km, the road costs the driver ${naira(r.km * TRAVEL.roadCostPerKm)}; known for ${p.knownFor})`;
    });
    const drivers = [speaker, ...neighbours].filter((v) => v.occupation.toLowerCase().includes("driver")).map((v) => (v.id === speaker.id ? "you" : v.name));
    const stallLines = travel.stalls(sql, speaker.placeId).map((s) => `${s.good}: ${s.sellsAt ? `sells at ${naira(s.sellsAt)}` : ""}${s.sellsAt && s.buysAt ? ", " : ""}${s.buysAt ? `buys at ${naira(s.buysAt)}` : ""}`);
    const away = speaker.placeId !== speaker.home;
    const homeName = allPlaces.find((p) => p.id === speaker.home)?.name ?? "home";
    const carried = speaker.holdings.reduce((sum, h) => sum + h.qty, 0);
    const notes = life.lastNotes(sql, speaker.id);
    const recent = sql
      .run("SELECT actor, body FROM events WHERE kind = 'message' ORDER BY id DESC LIMIT ?", VILLAGE.memory)
      .reverse()
      .map((r) => {
        const body = JSON.parse(String(r.body)) as { to: string; text: string };
        return `${r.actor} to ${body.to}: ${body.text}`;
      });
    const mine = sql
      .run(`SELECT kind, body FROM events WHERE actor = ? AND kind IN ('trade', 'action_refused') ORDER BY id DESC LIMIT 3`, speaker.name)
      .reverse()
      .map((r) => {
        const body = JSON.parse(String(r.body)) as Record<string, unknown>;
        if (r.kind === "trade") return `The keeper recorded: ${body.buyer} bought ${body.qty} ${body.good} from ${body.seller} for ${naira(Number(body.total))}.`;
        return `The keeper refused your last ask (${String(body.reason).replaceAll("_", " ")}).`;
      });
    return [
      {
        role: "system",
        content:
          (away
            ? `You are ${speaker.name}, a ${speaker.occupation} from ${homeName}, a farming village in Nigeria. You have travelled to ${place.name} in ${place.state} State, known for ${place.knownFor}. `
            : `You are ${speaker.name}, a ${speaker.occupation} in ${place.name}, a farming village in ${place.state} State, Nigeria. `) +
          "Speak like a real villager: short, warm and practical, with a Yoruba greeting now and then. You know only what a villager would know. " +
          `Others here: ${neighbours.length ? neighbours.map((v) => `${v.name} (${v.occupation}${repute(v)})`).join(", ") : "nobody you know, so speak to all"}. ` +
          "You must eat 1 kg of food every night or you grow weak, and a villager with no strength left dies. " +
          "Only the village keeper moves money and goods. You may ask the keeper for one thing each turn, and the keeper refuses anything you cannot honour. " +
          'Reply with one line of JSON and nothing else: {"to": "<one name from the list, or all>", "say": "<what you say, under 200 characters>", "do": <one ask, or null>}. ' +
          'Asks: {"act":"sell","good":"rice","qty":5,"price":1900} or the same with "act":"buy" (add "to":"<name>" to offer to one person only); ' +
          '{"act":"accept","offer":3} to take an open offer (add "qty" to take part of it); {"act":"cancel","offer":3} to withdraw your own; ' +
          '{"act":"lend","to":"<name>","amount":10000,"repay":11500,"days":5,"collateral":{"good":"yam","qty":6}} to offer a loan (the pledge is kept if they do not repay in time); ' +
          '{"act":"borrow","loan":2} to take a loan offered to you; {"act":"repay","loan":2}; ' +
          '{"act":"hire","to":"<name>","wage":1500,"days":3,"work":"carry yam"} to offer paid work (a paid hand adds to what a farm or pot yields); {"act":"take_job","job":1}; ' +
          '{"act":"become","occupation":"palm oil trader"} to change your trade; {"act":"child","name":"<a new name>"} to raise a child, who becomes a new villager and takes part of your strength, money and food. ' +
          '{"act":"travel","to":"<place>","driver":"<a driver here>","fare":4000} to ask a driver for a ride (a driver alone needs only "to"); {"act":"drive","trip":1} for a driver to accept and set off at once; ' +
          '{"act":"market","side":"buy","good":"beans","qty":20} to buy from or sell to the stalls of a far market. ' +
          `Nobody can carry more than ${TRAVEL.load} units of goods on the road, a farm yields nothing while its owner is away, and yam spoils a little each day of travel. ` +
          'You may also add "note": "<something to remember>" for yourself.',
      },
      {
        role: "user",
        content:
          `Day ${day}. You have ${naira(speaker.money)} and ${have} (${carried} units in all). ` +
          `Your strength will last about ${daysLeft} more ${daysLeft === 1 ? "day" : "days"} without food.\n` +
          `Usual prices: ${goods.map((g) => `${g.id} ${naira(Number(g.base_price))} per ${g.unit}${Number(g.food) === 1 ? "" : " (not food)"}`).join(", ")}.\n` +
          `Open offers:\n${offers.length ? offers.join("\n") : "None."}\n` +
          (stallLines.length ? `Stalls in this market (the keeper's prices):\n${stallLines.join("\n")}\n` : "") +
          `Roads from here: ${roads.length ? roads.join("; ") : "none"}. Drivers here: ${drivers.length ? drivers.join(", ") : "none"}.\n` +
          (dealings.length ? `Loans, work and trips:\n${dealings.join("\n")}\n` : "") +
          (notes.length ? `Your notes:\n${notes.join("\n")}\n` : "") +
          (mine.length ? `${mine.join("\n")}\n` : "") +
          `Recent talk in the village:\n${recent.length ? recent.join("\n") : "Nobody has spoken yet."}\n\nIt is your turn.`,
      },
    ];
  }

  async function turn(): Promise<TurnResult> {
    const now = deps.now();
    if (turnsToday(now) >= VILLAGE.turnsPerDay) return { spoke: false, reason: "daily_cap" };
    const all = villagers();
    const everyone = all.filter((v) => v.alive);
    if (everyone.length === 0) return { spoke: false, reason: "nobody_alive" };
    const day = today();
    const waiting = sql
      .run("SELECT id FROM villagers WHERE alive = 1 AND on_road_to IS NULL AND turns_today < ? ORDER BY last_turn, id", ECONOMY.turnsPerDay)
      .map((r) => everyone.find((v) => v.id === Number(r.id))!);
    if (waiting.length === 0) {
      closeDay(day, all);
      return { spoke: false, reason: "night" };
    }

    // The next villager whose own model is not resting. A model that said "slow down"
    // only quiets the villagers who think with it, never the whole village.
    let speaker: Villager | undefined;
    let brain: Brain | undefined;
    let shortRest = false;
    for (const candidate of waiting) {
      const candidateBrain = BRAINS.find((b) => b.id === candidate.brainId);
      if (!candidateBrain) {
        sql.run("UPDATE villagers SET last_turn = ?, turns_today = turns_today + 1 WHERE id = ?", now, candidate.id);
        append(sql, { day, actor: candidate.name, kind: "silent", accepted: false, body: { reason: "no_brain" } });
        return { spoke: false, reason: "no_brain" };
      }
      const rest = pace("brain:" + candidateBrain.id);
      if (!mayCall(rest, now)) {
        if (Math.max(rest.nextAt, rest.restUntil) - now <= VILLAGE.longRestMs) shortRest = true;
        continue;
      }
      speaker = candidate;
      brain = candidateBrain;
      break;
    }
    if (!speaker || !brain) {
      // Everyone still waiting thinks with a model that is resting for a long while.
      // Once the others have had their day, these ones miss the rest of it.
      if (!shortRest && Number(meta("calls_today") ?? 0) > 0) {
        for (const v of waiting) {
          sql.run("UPDATE villagers SET turns_today = ? WHERE id = ?", ECONOMY.turnsPerDay, v.id);
          append(sql, { day, actor: v.name, kind: "missed_day", accepted: false, body: { reason: "model_resting", brain: v.brainId } });
        }
      }
      return { spoke: false, reason: "pacing" };
    }
    if (inFlight.has(brain.provider) || !mayCall(pace(brain.provider), now)) return { spoke: false, reason: "pacing" };

    inFlight.add(brain.provider);
    sql.run("UPDATE villagers SET last_turn = ?, turns_today = turns_today + 1 WHERE id = ?", now, speaker.id);
    setMeta("calls_today", String(Number(meta("calls_today") ?? 0) + 1));
    const place = places().find((p) => p.id === speaker.placeId)!;
    const neighbours = everyone.filter((v) => v.id !== speaker.id && v.placeId === speaker.placeId && v.onRoadTo === null);
    const messages = prompt(day, speaker, place, neighbours, all);

    let result: ChatResult;
    try {
      result = await deps.chat(brain, messages);
    } finally {
      inFlight.delete(brain.provider);
    }
    const after = deps.now();
    const providerPace = pace(brain.provider);
    const brainPace = pace("brain:" + brain.id);
    if (!result.ok) {
      if (result.error === "slow_down") {
        savePace("brain:" + brain.id, refused(brainPace, after, result.retryAfterMs));
        savePace(brain.provider, succeeded(providerPace, after));
      } else {
        savePace(brain.provider, failed(providerPace, after));
      }
      append(sql, { day, actor: speaker.name, kind: "silent", accepted: false, body: { reason: result.error, brain: brain.id } });
      return { spoke: false, reason: result.error };
    }
    savePace(brain.provider, succeeded(providerPace, after));
    savePace("brain:" + brain.id, succeeded(brainPace, after));
    const tokens = result.inputTokens + result.outputTokens;
    const left = economy.spendTokens(sql, speaker.id, tokens);

    const speech = parseSpeech(result.text, speaker.name, neighbours.map((v) => v.name));
    let outcome: TurnResult;
    if (!speech) {
      append(sql, { day, actor: speaker.name, kind: "message_rejected", accepted: false, body: { reason: "bad_shape", brain: brain.id, tokens } });
      outcome = { spoke: false, reason: "bad_shape" };
    } else {
      const eventId = append(sql, {
        day, actor: speaker.name, kind: "message",
        body: { to: speech.to, text: speech.say, place: speaker.placeId, brain: brain.id, tokens },
      });
      outcome = { spoke: true, eventId };
      const note = replyObject(result.text)?.note;
      if (typeof note === "string" && note.trim() !== "") life.addNote(sql, day, speaker.id, note);
      const action = parseAction(result.text);
      if (action === "bad") {
        append(sql, { day, actor: speaker.name, kind: "action_refused", accepted: false, body: { act: "unknown", reason: "bad_shape" } });
      } else if (action !== "none") {
        carryOut(day, speaker, action, all);
      }
    }

    // VIL-7: compute is life. Thinking spends it, food restores it, and at nothing a villager dies.
    if (left <= 0) {
      const { heirs, seized } = life.death(sql, speaker.id, day);
      for (const loan of seized) {
        append(sql, { day, actor: speaker.name, kind: "default", accepted: false, body: { loan: loan.id, lender: all.find((v) => v.id === loan.lenderId)?.name ?? "", owed: loan.due, good: loan.good, qty: loan.qty } });
      }
      append(sql, { day, actor: speaker.name, kind: "death", body: { reason: "no_strength", heirs: heirs.map((id) => all.find((v) => v.id === id)?.name ?? "") } });
    }
    return outcome;
  }

  return {
    status: () => ({
      events: count(sql),
      logProtected: logIsProtected(sql),
      migrations: sql.run("SELECT name FROM schema_migrations ORDER BY name").map((r) => String(r.name)),
      running: running(),
      day: today(),
      money: economy.allMoney(sql),
    }),
    galaxy: (afterId) => {
      const events = read(sql, Math.max(0, Math.floor(afterId) || 0), VILLAGE.galaxyPage);
      const everyone = villagers();
      return {
        places: places(), villagers: everyone, offers: offerViews(everyone), loans: loanViews(everyone), jobs: jobViews(everyone),
        trips: tripViews(everyone),
        routes: sql.run("SELECT a, b, km, days FROM routes ORDER BY km").map((r) => ({ a: String(r.a), b: String(r.b), km: Number(r.km), days: Number(r.days) })),
        stalls: sql.run("SELECT place_id, good_id, sells_at, buys_at FROM place_prices ORDER BY place_id, good_id").map((r) => ({
          place: String(r.place_id), good: String(r.good_id), sellsAt: r.sells_at === null ? null : Number(r.sells_at), buysAt: r.buys_at === null ? null : Number(r.buys_at),
        })),
        events, running: running(), day: today(),
        lastId: events.length ? events[events.length - 1].id : afterId,
      };
    },
    turn,
    setRunning: (on) => {
      setMeta("running", on ? "1" : "0");
      return on;
    },
    running,
    createSession: (idHash) => sessions.createSession(sql, idHash, deps.now()),
    sessionLive: (idHash) => sessions.sessionLive(sql, idHash, deps.now()),
    endSession: (idHash) => sessions.endSession(sql, idHash),
    loginBlocked: (whoHash) => sessions.loginBlocked(sql, whoHash, deps.now()),
    recordLoginFailure: (whoHash) => sessions.recordLoginFailure(sql, whoHash, deps.now()),
  };
}
