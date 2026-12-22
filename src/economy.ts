// VIL-2 and VIL-3: the ledger. Money and goods move only through these functions,
// each one checked first and applied all at once. A villager can only ask.

import type { Sql } from "./sql.ts";

export const ECONOMY = {
  turnsPerDay: 3,
  tokensPerMeal: 6_000,
  tokensMax: 80_000,
  offerLifeDays: 2,
  restockEveryDays: 4,
  restockCostShare: 0.7,
  maxQty: 1_000,
  maxPrice: 1_000_000,
} as const;

const RESTOCK: ReadonlyArray<[string, number]> = [["rice", 40], ["beans", 30], ["palm_oil", 15]];

// A rule the keeper will not bend. The code is logged; it is never an error to hide.
export class Refusal extends Error {
  readonly code: string;
  readonly brokenBy: number | null;
  constructor(code: string, brokenBy: number | null = null) {
    super(code);
    this.name = "Refusal";
    this.code = code;
    this.brokenBy = brokenBy;
  }
}

export interface Holding { good: string; qty: number; locked: number }
export interface Purse { money: number; tokens: number; holdings: Holding[] }
export interface Offer { id: number; day: number; makerId: number; side: "sell" | "buy"; good: string; qty: number; remaining: number; price: number; toId: number | null }
export interface Trade { offerId: number; sellerId: number; buyerId: number; good: string; qty: number; price: number }

export function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function alive(sql: Sql, id: number): boolean {
  return sql.run("SELECT 1 AS ok FROM villagers WHERE id = ? AND alive = 1", id).length === 1;
}

// Two people can deal only when they stand in the same place and neither is on the road.
export function together(sql: Sql, a: number, b: number): boolean {
  const rows = sql.run("SELECT place_id FROM villagers WHERE id IN (?, ?) AND on_road_to IS NULL", a, b);
  return rows.length === 2 && rows[0].place_id === rows[1].place_id;
}

export function free(sql: Sql, id: number, good: string): number {
  const row = sql.run("SELECT qty - locked AS free FROM holdings WHERE villager_id = ? AND good_id = ?", id, good)[0];
  return row ? Number(row.free) : 0;
}

export function give(sql: Sql, id: number, good: string, qty: number): void {
  sql.run(
    "INSERT INTO holdings (villager_id, good_id, qty) VALUES (?, ?, ?) ON CONFLICT (villager_id, good_id) DO UPDATE SET qty = qty + excluded.qty",
    id, good, qty,
  );
}

export function purse(sql: Sql, id: number): Purse {
  const row = sql.run("SELECT money, tokens_left FROM villagers WHERE id = ?", id)[0];
  const holdings = sql
    .run("SELECT good_id, qty, locked FROM holdings WHERE villager_id = ? AND qty > 0 ORDER BY good_id", id)
    .map((r) => ({ good: String(r.good_id), qty: Number(r.qty), locked: Number(r.locked) }));
  return { money: Number(row?.money ?? 0), tokens: Number(row?.tokens_left ?? 0), holdings };
}

function toOffer(r: Record<string, unknown>): Offer {
  return {
    id: Number(r.id), day: Number(r.day), makerId: Number(r.maker_id), side: r.side === "buy" ? "buy" : "sell",
    good: String(r.good_id), qty: Number(r.qty), remaining: Number(r.remaining), price: Number(r.price_each),
    toId: r.to_id === null ? null : Number(r.to_id),
  };
}

export function openOffers(sql: Sql): Offer[] {
  return sql.run("SELECT * FROM offers WHERE status = 'open' ORDER BY id").map(toOffer);
}

export function postOffer(
  sql: Sql, day: number, makerId: number,
  ask: { side: "sell" | "buy"; good: string; qty: number; price: number; toId: number | null },
): number {
  if (!alive(sql, makerId)) throw new Refusal("not_alive");
  if (sql.run("SELECT 1 AS ok FROM goods WHERE id = ?", ask.good).length === 0) throw new Refusal("unknown_good");
  if (!whole(ask.qty, 1, ECONOMY.maxQty)) throw new Refusal("bad_quantity");
  if (!whole(ask.price, 1, ECONOMY.maxPrice)) throw new Refusal("bad_price");
  if (ask.toId !== null && (ask.toId === makerId || !alive(sql, ask.toId))) throw new Refusal("bad_person");
  if (ask.toId !== null && !together(sql, makerId, ask.toId)) throw new Refusal("not_here");
  return sql.atomic(() => {
    if (ask.side === "sell") {
      if (free(sql, makerId, ask.good) < ask.qty) throw new Refusal("not_enough_goods");
      sql.run("UPDATE holdings SET locked = locked + ? WHERE villager_id = ? AND good_id = ?", ask.qty, makerId, ask.good);
    }
    const row = sql.run(
      "INSERT INTO offers (day, maker_id, side, good_id, qty, remaining, price_each, to_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      day, makerId, ask.side, ask.good, ask.qty, ask.qty, ask.price, ask.toId,
    )[0];
    return Number(row.id);
  });
}

export function acceptOffer(sql: Sql, day: number, takerId: number, offerId: number, wanted?: number): Trade {
  if (!alive(sql, takerId)) throw new Refusal("not_alive");
  const row = sql.run("SELECT * FROM offers WHERE id = ? AND status = 'open'", offerId)[0];
  if (!row) throw new Refusal("no_such_offer");
  const offer = toOffer(row);
  if (offer.makerId === takerId) throw new Refusal("own_offer");
  if (offer.toId !== null && offer.toId !== takerId) throw new Refusal("not_for_you");
  if (!together(sql, offer.makerId, takerId)) throw new Refusal("not_here");
  const qty = wanted ?? offer.remaining;
  if (!whole(qty, 1, offer.remaining)) throw new Refusal("bad_quantity");
  const sellerId = offer.side === "sell" ? offer.makerId : takerId;
  const buyerId = offer.side === "sell" ? takerId : offer.makerId;
  const cost = qty * offer.price;

  return sql.atomic(() => {
    const buyerMoney = Number(sql.run("SELECT money FROM villagers WHERE id = ?", buyerId)[0].money);
    if (buyerMoney < cost) {
      throw offer.side === "buy" ? new Refusal("buyer_cannot_pay", offer.makerId) : new Refusal("not_enough_money");
    }
    if (offer.side === "sell") {
      sql.run("UPDATE holdings SET qty = qty - ?, locked = locked - ? WHERE villager_id = ? AND good_id = ?", qty, qty, sellerId, offer.good);
    } else {
      if (free(sql, sellerId, offer.good) < qty) throw new Refusal("not_enough_goods");
      sql.run("UPDATE holdings SET qty = qty - ? WHERE villager_id = ? AND good_id = ?", qty, sellerId, offer.good);
    }
    give(sql, buyerId, offer.good, qty);
    sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", cost, buyerId);
    sql.run("UPDATE villagers SET money = money + ? WHERE id = ?", cost, sellerId);
    sql.run(
      "UPDATE offers SET remaining = remaining - ?, status = CASE WHEN remaining - ? = 0 THEN 'done' ELSE 'open' END WHERE id = ?",
      qty, qty, offer.id,
    );
    sql.run(
      "INSERT INTO trades (day, offer_id, seller_id, buyer_id, good_id, qty, price_each) VALUES (?, ?, ?, ?, ?, ?, ?)",
      day, offer.id, sellerId, buyerId, offer.good, qty, offer.price,
    );
    return { offerId: offer.id, sellerId, buyerId, good: offer.good, qty, price: offer.price };
  });
}

export function closeOffer(sql: Sql, offer: Offer): void {
  close(sql, offer, "cancelled");
}

function close(sql: Sql, offer: Offer, status: "cancelled" | "expired"): void {
  if (offer.side === "sell" && offer.remaining > 0) {
    sql.run("UPDATE holdings SET locked = locked - ? WHERE villager_id = ? AND good_id = ?", offer.remaining, offer.makerId, offer.good);
  }
  sql.run("UPDATE offers SET status = ? WHERE id = ?", status, offer.id);
}

export function cancelOffer(sql: Sql, makerId: number, offerId: number): void {
  const row = sql.run("SELECT * FROM offers WHERE id = ? AND status = 'open'", offerId)[0];
  if (!row) throw new Refusal("no_such_offer");
  const offer = toOffer(row);
  if (offer.makerId !== makerId) throw new Refusal("not_your_offer");
  sql.atomic(() => close(sql, offer, "cancelled"));
}

export function expireOffers(sql: Sql, day: number): number {
  const old = openOffers(sql).filter((o) => day - o.day >= ECONOMY.offerLifeDays);
  sql.atomic(() => old.forEach((offer) => close(sql, offer, "expired")));
  return old.length;
}

export function spendTokens(sql: Sql, id: number, tokens: number): number {
  sql.run("UPDATE villagers SET tokens_left = MAX(0, tokens_left - ?) WHERE id = ?", Math.max(0, Math.floor(tokens)), id);
  return Number(sql.run("SELECT tokens_left FROM villagers WHERE id = ?", id)[0].tokens_left);
}

// VIL-7: a villager with no compute left dies and stays dead. What they owned goes to
// their living children in equal parts, or to the village commons if they have none.
export function die(sql: Sql, id: number, day: number): { heirs: number[] } {
  return sql.atomic(() => estate(sql, id, day));
}

// The same, for callers already inside an all-or-nothing change.
export function estate(sql: Sql, id: number, day: number): { heirs: number[] } {
  {
    openOffers(sql).filter((o) => o.makerId === id).forEach((offer) => close(sql, offer, "cancelled"));
    sql.run("UPDATE villagers SET alive = 0, died_day = ?, tokens_left = 0 WHERE id = ?", day, id);
    const heirs = sql.run("SELECT id FROM villagers WHERE parent_id = ? AND alive = 1 ORDER BY id", id).map((r) => Number(r.id));
    const estate = purse(sql, id);
    if (heirs.length === 0) {
      const pot = Number(sql.run("SELECT value FROM meta WHERE key = 'commons_money'")[0].value);
      sql.run("UPDATE meta SET value = ? WHERE key = 'commons_money'", String(pot + estate.money));
      for (const h of estate.holdings) {
        sql.run("INSERT INTO commons (good_id, qty) VALUES (?, ?) ON CONFLICT (good_id) DO UPDATE SET qty = qty + excluded.qty", h.good, h.qty);
      }
    } else {
      const share = Math.floor(estate.money / heirs.length);
      heirs.forEach((heir, i) => {
        const extra = i === 0 ? estate.money - share * heirs.length : 0;
        sql.run("UPDATE villagers SET money = money + ? WHERE id = ?", share + extra, heir);
      });
      for (const h of estate.holdings) {
        const each = Math.floor(h.qty / heirs.length);
        heirs.forEach((heir, i) => {
          const qty = each + (i === 0 ? h.qty - each * heirs.length : 0);
          if (qty > 0) give(sql, heir, h.good, qty);
        });
      }
    }
    sql.run("UPDATE villagers SET money = 0 WHERE id = ?", id);
    sql.run("DELETE FROM holdings WHERE villager_id = ?", id);
    return { heirs };
  }
}

export interface NightReport {
  expired: number;
  produced: Array<{ id: number; good: string; qty: number }>;
  restocked: Array<{ id: number; good: string; qty: number; paid: number }>;
  ate: Array<{ id: number; good: string }>;
  hungry: number[];
}

// What happens when the market day closes: old offers lapse, farms and pots yield,
// the supplier's lorry comes on its day, and everyone eats or goes hungry.
export interface NightMods {
  // Extra yield for an employer whose hired hands were paid today.
  bonus?: Record<number, number>;
  // Weather: 1 is a normal day.
  yieldFactor?: number;
}

export function night(sql: Sql, day: number, mods: NightMods = {}): NightReport {
  return sql.atomic(() => {
    const report: NightReport = { expired: expireOffers(sql, day), produced: [], restocked: [], ate: [], hungry: [] };
    const living = sql.run("SELECT id, occupation, produces, output_per_day, money, place_id = home_place AND on_road_to IS NULL AS home FROM villagers WHERE alive = 1 ORDER BY id");

    for (const v of living) {
      // A farm or a pot yields nothing while its owner is away.
      if (!v.produces || Number(v.output_per_day) <= 0 || Number(v.home) !== 1) continue;
      const qty = Math.floor(Number(v.output_per_day) * (mods.yieldFactor ?? 1)) + (mods.bonus?.[Number(v.id)] ?? 0);
      if (qty <= 0) continue;
      give(sql, Number(v.id), String(v.produces), qty);
      report.produced.push({ id: Number(v.id), good: String(v.produces), qty });
    }

    if (day % ECONOMY.restockEveryDays === 0) {
      for (const v of living.filter((row) => row.occupation === "supplier" && Number(row.home) === 1)) {
        let money = Number(sql.run("SELECT money FROM villagers WHERE id = ?", v.id)[0].money);
        for (const [good, qty] of RESTOCK) {
          const base = Number(sql.run("SELECT base_price FROM goods WHERE id = ?", good)[0].base_price);
          const each = Math.max(1, Math.round(base * ECONOMY.restockCostShare));
          const bought = Math.min(qty, Math.floor(money / each));
          if (bought <= 0) continue;
          const paid = bought * each;
          money -= paid;
          give(sql, Number(v.id), good, bought);
          sql.run("UPDATE villagers SET money = money - ? WHERE id = ?", paid, v.id);
          const outside = Number(sql.run("SELECT value FROM meta WHERE key = 'outside_money'")[0].value);
          sql.run("UPDATE meta SET value = ? WHERE key = 'outside_money'", String(outside + paid));
          report.restocked.push({ id: Number(v.id), good, qty: bought, paid });
        }
      }
    }

    for (const v of living) {
      const id = Number(v.id);
      const meal = sql.run(
        "SELECT h.good_id FROM holdings h JOIN goods g ON g.id = h.good_id WHERE h.villager_id = ? AND g.food = 1 AND h.qty - h.locked >= 1 ORDER BY h.qty - h.locked DESC, h.good_id LIMIT 1",
        id,
      )[0];
      if (!meal) {
        report.hungry.push(id);
        continue;
      }
      sql.run("UPDATE holdings SET qty = qty - 1 WHERE villager_id = ? AND good_id = ?", id, meal.good_id);
      sql.run("UPDATE villagers SET tokens_left = MIN(?, tokens_left + ?) WHERE id = ?", ECONOMY.tokensMax, ECONOMY.tokensPerMeal, id);
      report.ate.push({ id, good: String(meal.good_id) });
    }

    sql.run("UPDATE villagers SET turns_today = 0");
    return report;
  });
}

// Every naira that exists: in purses, in the commons, or paid to the outside world.
export function allMoney(sql: Sql): number {
  const held = Number(sql.run("SELECT COALESCE(SUM(money), 0) AS n FROM villagers")[0].n);
  const meta = sql.run("SELECT COALESCE(SUM(CAST(value AS INTEGER)), 0) AS n FROM meta WHERE key IN ('commons_money', 'outside_money')")[0];
  return held + Number(meta.n);
}
