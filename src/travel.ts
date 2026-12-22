// VIL-13 and VIL-14: real places, and travel that costs money and days.
// A trip needs a driver, who is a villager and must agree. Far markets are run by
// the keeper at fixed prices; their money comes from and goes to the outside world.

import { alive, closeOffer, free, give, openOffers, Refusal, whole } from "./economy.ts";
import type { Sql } from "./sql.ts";

export const TRAVEL = {
  // A share of a lorry, not a whole one: see docs/decisions/0006-travel.md.
  roadCostPerKm: 20,
  load: 100,
  maxFare: 200_000,
  offerLifeDays: 2,
  // "Task force" stops of about N1,000 each on south-west roads (research/places.md).
  checkpointFee: 1_000,
  checkpointChance: 0.2,
} as const;

export interface Route { to: string; km: number; days: number }
export interface Trip { id: number; day: number; passengerId: number; driverId: number; from: string; to: string; fare: number; km: number; days: number; arriveDay: number | null; status: string }
export interface Stall { good: string; sellsAt: number | null; buysAt: number | null }

function toTrip(r: Record<string, unknown>): Trip {
  return {
    id: Number(r.id), day: Number(r.day), passengerId: Number(r.passenger_id), driverId: Number(r.driver_id), from: String(r.from_place),
    to: String(r.to_place), fare: Number(r.fare), km: Number(r.km), days: Number(r.days),
    arriveDay: r.arrive_day === null ? null : Number(r.arrive_day), status: String(r.status),
  };
}

export function routesFrom(sql: Sql, place: string): Route[] {
  return sql
    .run("SELECT CASE WHEN a = ? THEN b ELSE a END AS other, km, days FROM routes WHERE a = ? OR b = ? ORDER BY km", place, place, place)
    .map((r) => ({ to: String(r.other), km: Number(r.km), days: Number(r.days) }));
}

export function stalls(sql: Sql, place: string): Stall[] {
  return sql.run("SELECT good_id, sells_at, buys_at FROM place_prices WHERE place_id = ? ORDER BY good_id", place).map((r) => ({
    good: String(r.good_id), sellsAt: r.sells_at === null ? null : Number(r.sells_at), buysAt: r.buys_at === null ? null : Number(r.buys_at),
  }));
}

export function liveTrips(sql: Sql): Trip[] {
  return sql.run("SELECT * FROM trips WHERE status IN ('offered', 'on_road') ORDER BY id").map(toTrip);
}

interface Traveller { place: string; onRoad: boolean; driver: boolean; money: number; load: number }

function traveller(sql: Sql, id: number): Traveller {
  const row = sql.run("SELECT place_id, on_road_to, occupation, money FROM villagers WHERE id = ?", id)[0];
  const load = Number(sql.run("SELECT COALESCE(SUM(qty), 0) AS n FROM holdings WHERE villager_id = ?", id)[0].n);
  return { place: String(row.place_id), onRoad: row.on_road_to !== null, driver: String(row.occupation).toLowerCase().includes("driver"), money: Number(row.money), load };
}

function outside(sql: Sql, amount: number): void {
  const now = Number(sql.run("SELECT value FROM meta WHERE key = 'outside_money'")[0].value);
  sql.run("UPDATE meta SET value = ? WHERE key = 'outside_money'", String(now + amount));
}

// A passenger asks a driver for a ride and names the fare. Nothing moves yet.
export function offerTrip(sql: Sql, day: number, passengerId: number, ask: { driverId: number; to: string; fare: number }): number {
  if (!alive(sql, passengerId)) throw new Refusal("not_alive");
  if (!alive(sql, ask.driverId)) throw new Refusal("bad_person");
  const passenger = traveller(sql, passengerId);
  const driver = traveller(sql, ask.driverId);
  if (passenger.onRoad) throw new Refusal("on_the_road");
  if (!driver.driver) throw new Refusal("not_a_driver");
  if (driver.onRoad || driver.place !== passenger.place) throw new Refusal("driver_not_here");
  const route = routesFrom(sql, passenger.place).find((r) => r.to === ask.to);
  if (!route) throw new Refusal("no_road");
  if (!whole(ask.fare, 0, TRAVEL.maxFare)) throw new Refusal("bad_fare");
  if (passengerId === ask.driverId && ask.fare !== 0) throw new Refusal("bad_fare");
  const row = sql.run(
    "INSERT INTO trips (day, passenger_id, driver_id, from_place, to_place, fare, km, days) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    day, passengerId, ask.driverId, passenger.place, ask.to, ask.fare, route.km, route.days,
  )[0];
  return Number(row.id);
}

function leave(sql: Sql, id: number, to: string, arriveDay: number): void {
  // Leaving the market ends what was left open there.
  openOffers(sql).filter((o) => o.makerId === id).forEach((offer) => closeOffer(sql, offer));
  sql.run("UPDATE jobs SET status = 'void' WHERE status IN ('offered', 'active') AND (employer_id = ? OR worker_id = ?)", id, id);
  sql.run("UPDATE villagers SET on_road_to = ?, arrive_day = ? WHERE id = ?", to, arriveDay, id);
}

// The driver agrees and they set off. The fare is paid, and the road takes its cost.
export function startTrip(sql: Sql, day: number, driverId: number, tripId: number): Trip {
  const row = sql.run("SELECT * FROM trips WHERE id = ? AND status = 'offered'", tripId)[0];
  if (!row) throw new Refusal("no_such_trip");
  const trip = toTrip(row);
  if (trip.driverId !== driverId) throw new Refusal("not_for_you");
  if (!alive(sql, driverId)) throw new Refusal("not_alive");
  if (!alive(sql, trip.passengerId)) throw new Refusal("no_such_trip");
  const passenger = traveller(sql, trip.passengerId);
  const driver = traveller(sql, driverId);
  if (driver.onRoad) throw new Refusal("on_the_road");
  if (passenger.onRoad || passenger.place !== trip.from || driver.place !== trip.from) throw new Refusal("driver_not_here");
  if (passenger.load > TRAVEL.load || driver.load > TRAVEL.load) throw new Refusal("too_much_load");
  const alone = trip.passengerId === driverId;
  const roadCost = trip.km * TRAVEL.roadCostPerKm;
  if (!alone && passenger.money < trip.fare) throw new Refusal("passenger_cannot_pay", trip.passengerId);
  if (driver.money + (alone ? 0 : trip.fare) < roadCost) throw new Refusal("not_enough_money");

  return sql.atomic(() => {
    if (!alone) {
      sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", trip.fare, trip.passengerId);
      sql.run("UPDATE villagers SET money = money + ? WHERE id = ?", trip.fare, driverId);
    }
    sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", roadCost, driverId);
    outside(sql, roadCost);
    const arriveDay = day + trip.days;
    leave(sql, driverId, trip.to, arriveDay);
    if (!alone) leave(sql, trip.passengerId, trip.to, arriveDay);
    sql.run("UPDATE trips SET status = 'on_road', arrive_day = ? WHERE id = ?", arriveDay, trip.id);
    return { ...trip, status: "on_road", arriveDay };
  });
}

export interface RoadReport {
  spoiled: Array<{ id: number; good: string; qty: number }>;
  stopped: Array<{ id: number; paid: number }>;
  arrived: Array<{ id: number; place: string }>;
  expired: number;
}

// One night on the road: some goods spoil, a checkpoint may take its fee, and those
// whose journey is done wake up in the new place.
export function nightOnRoad(sql: Sql, day: number, random: () => number): RoadReport {
  return sql.atomic(() => {
    const report: RoadReport = { spoiled: [], stopped: [], arrived: [], expired: 0 };
    const onRoad = sql.run("SELECT id, on_road_to, arrive_day FROM villagers WHERE alive = 1 AND on_road_to IS NOT NULL ORDER BY id");
    for (const v of onRoad) {
      const id = Number(v.id);
      const loads = sql.run(
        "SELECT h.good_id, h.qty, h.locked, g.spoil_pct FROM holdings h JOIN goods g ON g.id = h.good_id WHERE h.villager_id = ? AND g.spoil_pct > 0 AND h.qty > 0 ORDER BY h.good_id",
        id,
      );
      for (const load of loads) {
        const lost = Math.min(Number(load.qty) - Number(load.locked), Math.ceil((Number(load.qty) * Number(load.spoil_pct)) / 100));
        if (lost <= 0) continue;
        sql.run("UPDATE holdings SET qty = qty - ? WHERE villager_id = ? AND good_id = ?", lost, id, load.good_id);
        report.spoiled.push({ id, good: String(load.good_id), qty: lost });
      }
    }
    for (const trip of liveTrips(sql).filter((t) => t.status === "on_road")) {
      if (alive(sql, trip.driverId) && random() < TRAVEL.checkpointChance) {
        const paid = Math.min(TRAVEL.checkpointFee, Number(sql.run("SELECT money FROM villagers WHERE id = ?", trip.driverId)[0].money));
        if (paid > 0) {
          sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", paid, trip.driverId);
          outside(sql, paid);
          report.stopped.push({ id: trip.driverId, paid });
        }
      }
      if (trip.arriveDay !== null && trip.arriveDay <= day + 1) sql.run("UPDATE trips SET status = 'done' WHERE id = ?", trip.id);
    }
    for (const v of onRoad) {
      if (Number(v.arrive_day) > day + 1) continue;
      sql.run("UPDATE villagers SET place_id = on_road_to, on_road_to = NULL, arrive_day = NULL WHERE id = ?", v.id);
      report.arrived.push({ id: Number(v.id), place: String(v.on_road_to) });
    }
    const old = liveTrips(sql).filter((t) => t.status === "offered" && day - t.day >= TRAVEL.offerLifeDays);
    old.forEach((trip) => sql.run("UPDATE trips SET status = 'expired' WHERE id = ?", trip.id));
    report.expired = old.length;
    return report;
  });
}

// Buying from or selling to a far market's stalls. The keeper sets the price.
export function marketTrade(sql: Sql, id: number, side: "buy" | "sell", good: string, qty: number): { place: string; price: number; total: number } {
  if (!alive(sql, id)) throw new Refusal("not_alive");
  const who = traveller(sql, id);
  if (who.onRoad) throw new Refusal("on_the_road");
  if (!whole(qty, 1, TRAVEL.load)) throw new Refusal("bad_quantity");
  const stall = stalls(sql, who.place).find((s) => s.good === good);
  const price = side === "buy" ? stall?.sellsAt : stall?.buysAt;
  if (price === undefined || price === null) throw new Refusal("not_sold_here");
  const total = price * qty;
  return sql.atomic(() => {
    if (side === "buy") {
      if (who.money < total) throw new Refusal("not_enough_money");
      if (who.load + qty > TRAVEL.load) throw new Refusal("too_much_load");
      sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", total, id);
      give(sql, id, good, qty);
      outside(sql, total);
    } else {
      if (free(sql, id, good) < qty) throw new Refusal("not_enough_goods");
      sql.run("UPDATE holdings SET qty = qty - ? WHERE villager_id = ? AND good_id = ?", qty, id, good);
      sql.run("UPDATE villagers SET money = money + ? WHERE id = ?", total, id);
      outside(sql, -total);
    }
    return { place: who.place, price, total };
  });
}
