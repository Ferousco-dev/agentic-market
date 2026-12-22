// The watching page. Places are suns, villagers are planets, talk is the lines
// between them. Zoom in far enough and the messages sit inside the lines.

const canvas = document.getElementById("sky");
const ctx = canvas.getContext("2d");
const el = (id) => document.getElementById(id);
const css = getComputedStyle(document.documentElement);
const color = (name) => css.getPropertyValue(name).trim();
const C = {
  night: color("--night"), soil: color("--soil"), ridge: color("--ridge"), cream: color("--cream"),
  dust: color("--dust"), lantern: color("--lantern"), palm: color("--palm"), leaf: color("--leaf"), clay: color("--clay"),
};
const FAMILY_COLOURS = [C.lantern, C.leaf, C.clay, C.cream];
const FONT = '"Satoshi", "Avenir Next", "Segoe UI", sans-serif';
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const POLL_MS = 2500;
const PULSE_MS = 1800;
const MIN_SCALE = 0.06;
const MAX_SCALE = 40;
const DEPTHS = [[0.3, "Country"], [1.3, "Village"], [3, "Villagers"], [Infinity, "Messages"]];

const state = {
  places: [], villagers: [], events: [], links: new Map(), pulses: [], stumbles: [],
  families: [], lastId: 0, running: false, selected: null, day: 1, routes: [], trips: [], stalls: [],
  cam: { x: 0, y: 0, scale: 1.1 }, width: 0, height: 0, started: performance.now(),
};

// ---------- layout: where everything sits in the sky ----------

function placePosition(index) {
  if (index === 0) return { x: 0, y: 0 };
  const angle = index * 2.4;
  const radius = 820 * Math.sqrt(index);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function seconds() {
  return still ? 0 : (performance.now() - state.started) / 1000;
}

function sunOf(placeId) {
  return placePosition(Math.max(0, state.places.findIndex((p) => p.id === placeId)));
}

function villagerPosition(villager) {
  const sun = sunOf(villager.placeId);
  if (villager.onRoadTo) {
    // On the road: somewhere along the straight line between the two places.
    const there = sunOf(villager.onRoadTo);
    const trip = state.trips.find((t) => t.status === "on_road" && (t.passenger === villager.name || t.driver === villager.name));
    const days = trip?.days ?? 1;
    const start = (villager.arriveDay ?? state.day + 1) - days;
    // Travellers on one road are spread along it so their names do not sit on each other.
    const fellows = state.villagers.filter((v) => v.onRoadTo === villager.onRoadTo && v.placeId === villager.placeId);
    const spread = (fellows.findIndex((v) => v.id === villager.id) - (fellows.length - 1) / 2) * 0.16;
    const done = Math.min(0.9, Math.max(0.1, (state.day - start + 0.5) / days + spread));
    const length = Math.hypot(there.x - sun.x, there.y - sun.y) || 1;
    const side = (villager.id % 2 === 0 ? 1 : -1) * 16;
    return {
      x: sun.x + (there.x - sun.x) * done + (-(there.y - sun.y) / length) * side,
      y: sun.y + (there.y - sun.y) * done + ((there.x - sun.x) / length) * side,
      orbit: 0, sun,
    };
  }
  // Four rings around each place. Everyone on a ring moves at the same pace, so nobody collides.
  const neighbours = state.villagers.filter((v) => v.placeId === villager.placeId && !v.onRoadTo);
  const slot = neighbours.findIndex((v) => v.id === villager.id);
  const ring = slot % 4;
  const orbit = 120 + 50 * ring;
  const angle = slot * 2.4 + seconds() * (0.035 / (1 + ring * 0.35));
  return { x: sun.x + Math.cos(angle) * orbit, y: sun.y + Math.sin(angle) * orbit, orbit, sun };
}

function endpoint(name, placeId) {
  if (name === "all") return placePosition(Math.max(0, state.places.findIndex((p) => p.id === placeId)));
  const villager = state.villagers.find((v) => v.name === name);
  return villager ? villagerPosition(villager) : null;
}

// The talk panel covers the right side on wide screens, so the sky centres in what is left.
function centreX() {
  return state.width > 760 ? (state.width - 360) / 2 : state.width / 2;
}

// On a phone the panel sits at the bottom, so the sky centres higher up.
function centreY() {
  return state.width > 760 ? state.height / 2 : state.height * 0.36;
}

function toScreen(point) {
  return {
    x: (point.x - state.cam.x) * state.cam.scale + centreX(),
    y: (point.y - state.cam.y) * state.cam.scale + centreY(),
  };
}

function linkKey(a, b) {
  return [a, b].sort().join("|");
}

function curve(link) {
  const a = endpoint(link.a, link.place);
  const b = endpoint(link.b, link.place);
  if (!a || !b) return null;
  const from = toScreen(a);
  const to = toScreen(b);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { from, to, mid: { x: (from.x + to.x) / 2 - dy * 0.18, y: (from.y + to.y) / 2 + dx * 0.18 } };
}

function along(c, t) {
  const u = 1 - t;
  return {
    x: u * u * c.from.x + 2 * u * t * c.mid.x + t * t * c.to.x,
    y: u * u * c.from.y + 2 * u * t * c.mid.y + t * t * c.to.y,
  };
}

// ---------- data ----------

function familyColour(family) {
  if (!state.families.includes(family)) state.families.push(family);
  return FAMILY_COLOURS[state.families.indexOf(family) % FAMILY_COLOURS.length];
}

function take(event, fresh) {
  state.events.push(event);
  if (event.kind === "message") {
    const key = linkKey(event.actor, event.body.to);
    let link = state.links.get(key);
    if (!link) {
      link = { key, a: event.actor, b: event.body.to, place: event.body.place, messages: [] };
      state.links.set(key, link);
    }
    link.messages.push(event);
    if (fresh && !still) state.pulses.push({ link, from: event.actor, text: event.body.text, born: performance.now() });
  } else if (parties(event)) {
    // Goods, money and work travel along the line between two people, and stay in it like talk.
    const [from, to] = parties(event);
    const key = linkKey(from, to);
    let link = state.links.get(key);
    if (!link) {
      link = { key, a: from, b: to, place: "village", messages: [] };
      state.links.set(key, link);
    }
    const words = describe(event).text;
    link.messages.push({ ...event, actor: from, body: { ...event.body, to, text: words } });
    if (fresh && !still) state.pulses.push({ link, from, text: words, born: performance.now() });
  } else if (fresh && !still && (event.accepted === false || event.kind === "death")) {
    state.stumbles.push({ name: event.actor, born: performance.now() });
  }
}

async function load() {
  let more = true;
  while (more) {
    const reply = await fetch("/api/galaxy?after=" + state.lastId);
    if (reply.status === 401) {
      location.replace("/login");
      return;
    }
    if (!reply.ok) throw new Error("load");
    const data = await reply.json();
    const first = state.places.length === 0;
    state.places = data.places;
    state.villagers = data.villagers;
    state.running = data.running;
    state.day = data.day;
    state.routes = data.routes;
    state.trips = data.trips;
    state.stalls = data.stalls;
    for (const event of data.events) take(event, !first);
    state.lastId = data.lastId;
    more = data.events.length >= 500;
    if (data.events.length || first) renderTalk();
  }
  renderChrome();
}

async function poll() {
  if (!document.hidden) {
    try {
      await load();
      notice("");
    } catch {
      notice("We lost touch with the village. Trying again.");
    }
  }
  setTimeout(poll, POLL_MS);
}

// ---------- drawing ----------

function text(value, x, y, size, fill, weight = 500, align = "left") {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
}

function wrap(value, maxWidth, maxLines) {
  const lines = [];
  let line = "";
  for (const word of value.split(/\s+/)) {
    const trial = line ? line + " " + word : word;
    if (ctx.measureText(trial).width <= maxWidth || !line) line = trial;
    else {
      lines.push(line);
      line = word;
    }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  else if (line && lines.length === maxLines) lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "") + "...";
  return lines;
}

function drawSky() {
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, state.width, state.height);
}

function drawRoads() {
  ctx.lineWidth = 1;
  for (const route of state.routes) {
    const from = toScreen(sunOf(route.a));
    const to = toScreen(sunOf(route.b));
    const busy = state.villagers.some((v) => v.onRoadTo && [route.a, route.b].includes(v.placeId) && [route.a, route.b].includes(v.onRoadTo));
    ctx.strokeStyle = busy ? C.dust : C.ridge;
    ctx.setLineDash([3, 7]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (state.cam.scale < 0.6 && Math.hypot(to.x - from.x, to.y - from.y) > 160) {
      text(`${route.days} ${route.days === 1 ? "day" : "days"} · ${route.km} km`, (from.x + to.x) / 2, (from.y + to.y) / 2 - 8, 11, C.dust, 500, "center");
    }
  }
}

// A thin green thread ties a child to its parent.
function drawFamilies() {
  if (state.cam.scale < 0.4) return;
  ctx.strokeStyle = C.leaf;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 5]);
  for (const child of state.villagers) {
    const parent = child.parent && state.villagers.find((v) => v.name === child.parent);
    if (!parent) continue;
    const a = toScreen(villagerPosition(parent));
    const b = toScreen(villagerPosition(child));
    ctx.globalAlpha = child.alive && parent.alive ? 0.7 : 0.25;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

function drawPlaces() {
  const scale = state.cam.scale;
  state.places.forEach((place, index) => {
    const at = toScreen(placePosition(index));
    const lived = state.villagers.some((v) => v.placeId === place.id && v.alive && !v.onRoadTo);
    const radius = Math.max(4, 22 * Math.min(scale, 2.2));
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = lived ? C.lantern : C.soil;
    ctx.fill();
    ctx.strokeStyle = lived ? C.lantern : C.dust;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const size = Math.max(12, Math.min(18, 13 * Math.sqrt(scale)));
    text(place.name, at.x, at.y + radius + size + 4, size, C.cream, 700, "center");
    text(`${place.state} · ${place.zone}`, at.x, at.y + radius + size * 2 + 8, 12, C.dust, 500, "center");
    if (scale > 1.6) text("Known for " + place.knownFor, at.x, at.y + radius + size * 2 + 26, 12, C.dust, 400, "center");
    const here = state.stalls.filter((s) => s.place === place.id);
    if (here.length && scale > 0.12) {
      const sells = here.filter((s) => s.sellsAt).map((s) => `${s.good.replace("_", " ")} ${naira(s.sellsAt)}`).join(" · ");
      const buys = here.filter((s) => s.buysAt).map((s) => `${s.good.replace("_", " ")} ${naira(s.buysAt)}`).join(" · ");
      const top = at.y + radius + size * 2 + (scale > 1.6 ? 44 : 26);
      if (scale > 0.6) {
        if (sells) text("Sells " + sells, at.x, top, 11, C.leaf, 500, "center");
        if (buys) text("Buys " + buys, at.x, top + 16, 11, C.clay, 500, "center");
      }
    }
  });
}

function drawOrbits() {
  if (state.cam.scale < 0.4) return;
  ctx.strokeStyle = C.ridge;
  ctx.lineWidth = 1;
  const drawn = new Set();
  for (const villager of state.villagers) {
    const p = villagerPosition(villager);
    const key = villager.placeId + ":" + p.orbit;
    if (p.orbit === 0 || drawn.has(key)) continue;
    drawn.add(key);
    const sun = toScreen(p.sun);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, p.orbit * state.cam.scale, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawLinks() {
  const scale = state.cam.scale;
  for (const link of state.links.values()) {
    const c = curve(link);
    if (!c) continue;
    const chosen = state.selected?.type === "link" && state.selected.key === link.key;
    ctx.beginPath();
    ctx.moveTo(c.from.x, c.from.y);
    ctx.quadraticCurveTo(c.mid.x, c.mid.y, c.to.x, c.to.y);
    ctx.strokeStyle = chosen ? C.lantern : C.cream;
    ctx.globalAlpha = chosen ? 0.95 : Math.min(0.75, 0.22 + link.messages.length * 0.04);
    ctx.lineWidth = Math.min(7, 1 + Math.log2(link.messages.length + 1)) * Math.min(2.2, Math.max(1, scale / 2.5));
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (scale >= 3) drawMessagesInside(link, c, scale);
    else if (scale >= 1.2) {
      const shown = link.messages.slice(-12);
      shown.forEach((_, i) => {
        const p = along(c, (i + 1) / (shown.length + 1));
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = C.cream;
        ctx.fill();
      });
    }
  }
}

function drawMessagesInside(link, c, scale) {
  const shown = link.messages.slice(-5);
  const size = Math.max(11, Math.min(15, 9 + scale * 0.7));
  const width = Math.min(260, 120 + scale * 14);
  shown.forEach((event, i) => {
    const p = along(c, (i + 1) / (shown.length + 1));
    if (p.x < -width || p.x > state.width + width || p.y < -120 || p.y > state.height + 120) return;
    ctx.font = `400 ${size}px ${FONT}`;
    const lines = wrap(event.body.text, width - 20, 5);
    const height = 12 + size * 1.25 + lines.length * size * 1.35 + 8;
    const x = p.x - width / 2;
    const y = p.y - height / 2;
    ctx.fillStyle = C.soil;
    ctx.strokeStyle = C.ridge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 6);
    ctx.fill();
    ctx.stroke();
    text(`${event.actor} to ${event.body.to === "all" ? "everyone" : event.body.to}`, x + 10, y + 10 + size, size, C.lantern, 700);
    lines.forEach((line, n) => text(line, x + 10, y + 12 + size * 1.25 + (n + 1) * size * 1.35, size, C.cream, 400));
  });
}

function drawVillagers() {
  const scale = state.cam.scale;
  for (const villager of state.villagers) {
    const at = toScreen(villagerPosition(villager));
    const radius = Math.max(3, 8 * Math.min(scale, 2.5));
    const tint = familyColour(villager.family);
    const chosen = state.selected?.type === "villager" && state.selected.id === villager.id;
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = villager.alive ? tint : C.night;
    ctx.fill();
    ctx.strokeStyle = chosen ? C.cream : villager.alive ? tint : C.dust;
    ctx.lineWidth = chosen ? 3 : 1.5;
    ctx.stroke();
    // Strength: a thin arc that empties as compute runs down.
    if (villager.alive && scale > 0.7) {
      const share = Math.min(1, villager.tokens / 40000);
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share);
      ctx.strokeStyle = share < 0.25 ? C.palm : C.dust;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    const near = scale > 0.5 || villager.onRoadTo;
    if (near) text(villager.name, at.x, at.y - radius - 10, 13, villager.alive ? C.cream : C.dust, 700, "center");
    if (villager.onRoadTo) {
      const there = state.places.find((p) => p.id === villager.onRoadTo);
      if (scale > 0.5) text(`on the road to ${there ? there.name : villager.onRoadTo}`, at.x, at.y + radius + 16, 11, C.dust, 500, "center");
      continue;
    }
    if (scale > 1.6) text(villager.alive ? villager.occupation : "gone", at.x, at.y + radius + 18, 12, C.dust, 500, "center");
    if (scale > 2.5 && villager.alive) {
      const goods = villager.holdings.map((h) => `${h.qty} ${h.good.replace("_", " ")}`).join(", ");
      text(`${naira(villager.money)}${goods ? " · " + goods : ""}`, at.x, at.y + radius + 34, 12, C.cream, 500, "center");
      text(`thinks with ${villager.family}`, at.x, at.y + radius + 50, 12, C.dust, 400, "center");
    }
  }
}

function drawPulses(now) {
  state.pulses = state.pulses.filter((pulse) => now - pulse.born < PULSE_MS);
  for (const pulse of state.pulses) {
    const c = curve(pulse.link);
    if (!c) continue;
    const progress = (now - pulse.born) / PULSE_MS;
    const eased = 1 - (1 - progress) ** 3;
    const p = along(c, pulse.from === pulse.link.a ? eased : 1 - eased);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = C.lantern;
    ctx.fill();
    if (state.cam.scale > 0.9 && state.cam.scale < 3) {
      text(pulse.text.length > 28 ? pulse.text.slice(0, 26) + "..." : pulse.text, p.x + 10, p.y - 8, 12, C.cream, 500);
    }
  }
  state.stumbles = state.stumbles.filter((s) => now - s.born < 1200);
  for (const stumble of state.stumbles) {
    const villager = state.villagers.find((v) => v.name === stumble.name);
    if (!villager) continue;
    const at = toScreen(villagerPosition(villager));
    const progress = (now - stumble.born) / 1200;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 10 + progress * 18, 0, Math.PI * 2);
    ctx.strokeStyle = C.palm;
    ctx.globalAlpha = 1 - progress;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function frame(now) {
  drawSky();
  drawRoads();
  drawOrbits();
  drawFamilies();
  drawLinks();
  drawPlaces();
  drawVillagers();
  drawPulses(now);
  if (!document.hidden) requestAnimationFrame(frame);
}

// ---------- the words around the sky ----------

function notice(message) {
  el("notice").textContent = message;
  el("notice").hidden = message === "";
}

function renderChrome() {
  const alive = state.villagers.filter((v) => v.alive).length;
  const said = state.events.filter((e) => e.kind === "message").length;
  const trades = state.events.filter((e) => e.kind === "trade").length;
  el("counts").textContent = `Day ${state.day ?? 1} · ${alive} ${alive === 1 ? "villager" : "villagers"} · ${said} ${said === 1 ? "message" : "messages"} · ${trades} ${trades === 1 ? "trade" : "trades"}`;
  el("run").textContent = state.running ? "Rest village" : "Wake village";
  el("run").setAttribute("aria-pressed", String(state.running));
  el("depth").textContent = DEPTHS.find(([limit]) => state.cam.scale < limit)[1];
}

const QUIET_REASONS = {
  slow_down: "could not think: the model was busy",
  provider_down: "could not think: the model was down",
  out_of_tokens: "could not think: out of compute",
  bad_shape: "said something the keeper could not accept",
  timeout: "could not think: the model took too long",
  bad_reply: "could not think: the model sent nothing usable",
  unreachable: "could not think: the model could not be reached",
  provider_error: "could not think: the model had a fault",
  key_refused: "could not think: the model refused our key",
  no_brain: "has no model to think with",
};

const REFUSALS = {
  not_enough_goods: "they do not have the goods",
  not_enough_money: "they do not have the money",
  buyer_cannot_pay: "the buyer could not pay",
  no_such_offer: "that offer is gone",
  own_offer: "it was their own offer",
  not_for_you: "that offer was for someone else",
  not_your_offer: "the offer was not theirs",
  no_such_loan: "that loan is gone",
  not_your_loan: "the loan was not theirs",
  lender_cannot_pay: "the lender did not have the money",
  bad_amount: "the amount made no sense",
  bad_repayment: "the repayment was unfair or made no sense",
  bad_days: "the number of days made no sense",
  no_such_job: "that job is gone",
  already_working: "they already have a job",
  bad_wage: "the wage made no sense",
  bad_words: "the words were not plain",
  bad_name: "the name was not a plain name",
  name_taken: "someone already has that name",
  village_full: "the village is full",
  too_young: "they are too young",
  too_soon: "it is too soon",
  too_weak: "they are too weak",
  not_enough_food: "they do not have the food",
  not_alive: "they have died",
  not_here: "the other person is not here",
  on_the_road: "they are on the road",
  not_a_driver: "that person is not a driver",
  driver_not_here: "the driver is not here",
  no_road: "no road goes there from here",
  bad_fare: "the fare made no sense",
  no_such_trip: "that ride is gone",
  passenger_cannot_pay: "the passenger could not pay",
  too_much_load: "the load was too heavy for the road",
  not_sold_here: "this market does not deal in that",
  unknown_good: "nobody here trades that",
  bad_person: "there is no such person here",
  bad_quantity: "the amount made no sense",
  bad_price: "the price made no sense",
  bad_shape: "the keeper could not read it",
};

function placeName(id) {
  return state.places.find((p) => p.id === id)?.name ?? id;
}

function naira(amount) {
  return "N" + Number(amount).toLocaleString("en-NG");
}

function involves(event, name) {
  const body = event.body;
  return [event.actor, body.to, body.seller, body.buyer, body.lender, body.employer, body.child].includes(name);
}

// Who something passed between, giver first. Null when it was not between two people.
function parties(event) {
  const body = event.body;
  switch (event.kind) {
    case "trade": return [body.seller, body.buyer];
    case "loan": return [body.lender, event.actor];
    case "repaid": return [event.actor, body.lender];
    case "default": return body.qty ? [event.actor, body.lender] : null;
    case "hired": return [event.actor, body.employer];
    case "wage": return [event.actor, body.to];
    case "birth": return [event.actor, body.child];
    case "left": return body.with ? [body.with, event.actor] : null;
    default: return null;
  }
}

// One plain line for everything that is not talk.
function describe(event) {
  const body = event.body;
  switch (event.kind) {
    case "offer":
      return { tone: "deal", who: event.actor, text: `${body.side === "sell" ? "offers" : "wants to buy"} ${body.qty} ${body.good} at ${naira(body.price)} each${body.to === "all" ? "" : `, for ${body.to} only`}` };
    case "trade":
      return { tone: "deal", who: `${body.seller} to ${body.buyer}`, text: `sold ${body.qty} ${body.good} for ${naira(body.total)}` };
    case "offer_cancelled":
      return { tone: "keeper", who: event.actor, text: "withdrew an offer" };
    case "action_refused":
      return { tone: "quiet", who: event.actor, text: `asked the keeper and was refused: ${REFUSALS[body.reason] ?? "it broke a rule"}` };
    case "promise_broken":
      if (body.what === "fare") return { tone: "quiet", who: event.actor, text: `asked ${body.to} for a ride and could not pay the fare` };
      if (body.what === "loan") return { tone: "quiet", who: event.actor, text: `offered ${body.to} a loan and did not have the money` };
      if (body.what === "wage") return { tone: "quiet", who: event.actor, text: `could not pay ${body.to}'s wage, and lost the worker` };
      return { tone: "quiet", who: event.actor, text: `promised to buy from ${body.to} and could not pay` };
    case "loan_offer":
      return { tone: "deal", who: event.actor, text: `offers ${body.to} a loan of ${naira(body.amount)}, to repay ${naira(body.repay)} in ${body.days} ${body.days === 1 ? "day" : "days"}${body.good ? `, against ${body.qty} ${body.good}` : ""}` };
    case "loan":
      return { tone: "deal", who: `${body.lender} to ${event.actor}`, text: `lent ${naira(body.amount)}, due back as ${naira(body.repay)} by night ${body.dueDay}` };
    case "repaid":
      return { tone: "deal", who: `${event.actor} to ${body.lender}`, text: `repaid a loan with ${naira(body.amount)}` };
    case "default":
      return { tone: "quiet", who: event.actor, text: `did not repay ${body.lender}${body.qty ? `, who keeps the ${body.qty} ${body.good} pledged` : ""}` };
    case "job_offer":
      return { tone: "deal", who: event.actor, text: `offers ${body.to} work: ${body.work}, ${naira(body.wage)} a day for ${body.days} ${body.days === 1 ? "day" : "days"}` };
    case "hired":
      return { tone: "deal", who: event.actor, text: `now works for ${body.employer}: ${body.work}` };
    case "wage":
      return { tone: "deal", who: `${event.actor} to ${body.to}`, text: `paid a wage of ${naira(body.wage)}` };
    case "birth":
      return { tone: "deal", who: event.actor, text: `has a child, ${body.child}` };
    case "new_trade":
      return { tone: "keeper", who: event.actor, text: `is now a ${body.occupation}` };
    case "weather":
      return { tone: "keeper", who: `Day ${event.day}`, text: body.what === "poor_rain" ? "poor rain: farms yield half" : "good rain: farms yield more" };
    case "loss":
      if (body.what === "checkpoint") return { tone: "quiet", who: event.actor, text: `paid ${naira(body.paid)} at a checkpoint on the road` };
      if (body.what === "road") return { tone: "quiet", who: event.actor, text: `lost ${body.qty} ${body.good} that spoiled on the road` };
      return { tone: "quiet", who: event.actor, text: `lost ${body.qty} ${body.good} to rats` };
    case "trip_offer":
      return { tone: "deal", who: event.actor, text: `asks ${body.to} for a ride to ${placeName(body.place)}, fare ${naira(body.fare)}` };
    case "left":
      return { tone: "deal", who: body.with ? `${body.with} with ${event.actor}` : event.actor, text: `set off for ${placeName(body.to)}${body.with ? `, fare ${naira(body.fare)}` : ""}. The road cost ${naira(body.roadCost)}` };
    case "arrived":
      return { tone: "keeper", who: event.actor, text: `reached ${placeName(body.place)}` };
    case "market":
      return { tone: "deal", who: event.actor, text: `${body.side === "buy" ? "bought" : "sold"} ${body.qty} ${body.good} at ${placeName(body.place)} for ${naira(body.total)}` };
    case "missed_day":
      return { tone: "quiet", who: event.actor, text: "missed the day: the model was resting" };
    case "death":
      return { tone: "quiet", who: event.actor, text: "has died, with no strength left" };
    case "night": {
      const hungry = body.hungry ?? [];
      return { tone: "keeper", who: `Night ${event.day}`, text: `${(body.ate ?? []).length} ate${hungry.length ? `. ${hungry.join(", ")} went hungry` : ""}` };
    }
    default:
      return { tone: "quiet", who: event.actor, text: QUIET_REASONS[body.reason] ?? "stayed quiet" };
  }
}

function belongings(villager) {
  const cv = villager.cv;
  const record = [
    cv.trades ? `${cv.trades} ${cv.trades === 1 ? "trade" : "trades"}` : "", cv.loansRepaid ? `repaid ${cv.loansRepaid}` : "",
    cv.loansDefaulted ? `defaulted on ${cv.loansDefaulted}` : "", cv.promisesBroken ? `broke ${cv.promisesBroken} ${cv.promisesBroken === 1 ? "promise" : "promises"}` : "",
    cv.jobsDone ? `finished ${cv.jobsDone} ${cv.jobsDone === 1 ? "job" : "jobs"}` : "", cv.children ? `${cv.children} ${cv.children === 1 ? "child" : "children"}` : "",
  ].filter(Boolean).join(", ");
  const story = `${villager.parent ? `Child of ${villager.parent}. ` : ""}${cv.age} ${cv.age === 1 ? "day" : "days"} old${record ? `: ${record}` : ""}.`;
  if (!villager.alive) return `Has died. ${story}`;
  const where = villager.onRoadTo ? ` On the road to ${placeName(villager.onRoadTo)}.` : villager.placeId !== villager.home ? ` Now at ${placeName(villager.placeId)}.` : "";
  const goods = villager.holdings.map((h) => `${h.qty} ${h.good.replace("_", " ")}`).join(", ");
  const days = Math.floor(villager.tokens / 4200);
  return `${story} Has ${naira(villager.money)}${goods ? ` and ${goods}` : ""}. Strength for about ${days} ${days === 1 ? "day" : "days"} without food.${where}`;
}

function renderTalk() {
  const list = el("talk-list");
  const selected = state.selected;
  let events = state.events;
  let about = "";
  if (selected?.type === "villager") {
    const villager = state.villagers.find((v) => v.id === selected.id);
    events = events.filter((e) => involves(e, villager.name));
    about = `${villager.name}, ${villager.occupation}. Thinks with ${villager.family}. ${belongings(villager)}`;
  } else if (selected?.type === "link") {
    const link = state.links.get(selected.key);
    events = link.messages;
    about = `Between ${link.a} and ${link.b === "all" ? "everyone" : link.b}.`;
  }
  el("talk-title").textContent = selected ? "Talk here" : "Talk";
  el("talk-about").textContent = about || (state.events.length ? "" : "Nobody has spoken yet. Wake the village to begin.");
  el("talk-clear").hidden = !selected;
  list.replaceChildren(
    ...events.slice(-40).reverse().map((event) => {
      const item = document.createElement("li");
      const who = document.createElement("span");
      who.className = "who";
      if (event.kind === "message") {
        who.textContent = `${event.actor} to ${event.body.to === "all" ? "everyone" : event.body.to}`;
        item.append(who, event.body.text);
      } else {
        const line = describe(event);
        item.className = line.tone;
        who.textContent = line.who;
        item.append(who, line.text);
      }
      return item;
    }),
  );
}

function select(next) {
  state.selected = next;
  renderTalk();
}

// ---------- moving around ----------

function zoomAt(x, y, factor) {
  const cam = state.cam;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, cam.scale * factor));
  const worldX = (x - centreX()) / cam.scale + cam.x;
  const worldY = (y - centreY()) / cam.scale + cam.y;
  cam.x = worldX - (x - centreX()) / scale;
  cam.y = worldY - (y - centreY()) / scale;
  cam.scale = scale;
  renderChrome();
}

function resetView() {
  state.cam = { x: 0, y: 0, scale: Math.min(1.1, Math.min(state.width, state.height) / 560) };
  renderChrome();
}

function hit(x, y) {
  let best = null;
  for (const villager of state.villagers) {
    const at = toScreen(villagerPosition(villager));
    const distance = Math.hypot(at.x - x, at.y - y);
    if (distance < 22 && (!best || distance < best.distance)) best = { distance, pick: { type: "villager", id: villager.id } };
  }
  if (best) return best.pick;
  for (const link of state.links.values()) {
    const c = curve(link);
    if (!c) continue;
    for (let t = 0.05; t < 1; t += 0.05) {
      const p = along(c, t);
      if (Math.hypot(p.x - x, p.y - y) < 12) return { type: "link", key: link.key };
    }
  }
  return null;
}

const pointers = new Map();
let moved = 0;
let pinch = 0;

canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  moved = 0;
  pinch = 0;
  canvas.classList.add("dragging");
});

canvas.addEventListener("pointermove", (event) => {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  const here = { x: event.clientX, y: event.clientY };
  if (pointers.size === 1) {
    state.cam.x -= (here.x - last.x) / state.cam.scale;
    state.cam.y -= (here.y - last.y) / state.cam.scale;
    moved += Math.abs(here.x - last.x) + Math.abs(here.y - last.y);
  }
  pointers.set(event.pointerId, here);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const spread = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, spread / pinch);
    pinch = spread;
    moved += 10;
  }
});

function release(event) {
  if (pointers.size === 1 && moved < 6) select(hit(event.clientX, event.clientY));
  pointers.delete(event.pointerId);
  pinch = 0;
  if (pointers.size === 0) canvas.classList.remove("dragging");
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0018)));
}, { passive: false });

canvas.addEventListener("keydown", (event) => {
  const step = 60 / state.cam.scale;
  const centre = [centreX(), centreY()];
  const keys = {
    ArrowLeft: () => (state.cam.x -= step), ArrowRight: () => (state.cam.x += step),
    ArrowUp: () => (state.cam.y -= step), ArrowDown: () => (state.cam.y += step),
    "+": () => zoomAt(...centre, 1.3), "=": () => zoomAt(...centre, 1.3), "-": () => zoomAt(...centre, 1 / 1.3),
    "0": resetView, Escape: () => select(null),
  };
  if (keys[event.key]) {
    event.preventDefault();
    keys[event.key]();
  }
});

el("zoom-in").addEventListener("click", () => zoomAt(centreX(), centreY(), 1.5));
el("zoom-out").addEventListener("click", () => zoomAt(centreX(), centreY(), 1 / 1.5));
el("zoom-reset").addEventListener("click", resetView);
el("talk-clear").addEventListener("click", () => select(null));

async function post(path, body) {
  const reply = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  if (reply.status === 401) location.replace("/login");
  return reply;
}

el("run").addEventListener("click", async () => {
  el("run").disabled = true;
  try {
    const reply = await post("/api/village/run", { on: !state.running });
    if (reply.ok) state.running = (await reply.json()).running;
    else notice("The village did not hear that. Please try again.");
  } catch {
    notice("We could not reach the village. Check your connection and try again.");
  }
  el("run").disabled = false;
  renderChrome();
});

el("out").addEventListener("click", async () => {
  try {
    await post("/api/logout");
  } finally {
    location.replace("/login");
  }
});

function resize() {
  const ratio = window.devicePixelRatio || 1;
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  canvas.width = Math.round(state.width * ratio);
  canvas.height = Math.round(state.height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

window.addEventListener("resize", resize);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) requestAnimationFrame(frame);
});

resize();
resetView();
renderTalk();
requestAnimationFrame(frame);
(document.fonts?.ready ?? Promise.resolve()).then(poll);
