// Built-in deterministic bots. A bot is { id, name, blurb, bid(state) } where
// bid returns an integer bid or null to pass. state carries only what the
// rules let a bot see: the order (size, ceiling), its cost, its own
// remaining capacity and score, leg/seat context, and a seeded random()
// stream that is identical on every replay of the same seed.

function clampBid(state, wanted) {
  const { order, cost, myCapacity } = state;
  if (myCapacity < order.size) return null;
  if (order.ceiling <= cost) return null; // no bid can be both > cost and <= ceiling
  return Math.max(cost + 1, Math.min(order.ceiling, Math.round(wanted)));
}

export const sprintBot = {
  id: "sprint",
  name: "Sprint",
  blurb: "Bids low to win volume: cost + size + 1, skips only what it cannot carry.",
  bid(state) {
    return clampBid(state, state.cost + state.order.size + 1);
  },
};

export const margeBot = {
  id: "marge",
  name: "Marge",
  blurb: "Bids for margin: keeps over half the ceiling headroom, passes thin orders.",
  bid(state) {
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 3) return null; // not worth the capacity
    return clampBid(state, state.cost + Math.ceil(headroom * 0.55));
  },
};

export const taktikBot = {
  id: "taktik",
  name: "Taktik",
  blurb: "Adapts to remaining capacity and orders left; guards scarce capacity.",
  bid(state) {
    const { order, cost, myCapacity, ordersLeft } = state;
    const headroom = order.ceiling - cost;
    if (headroom < 1) return null;
    // Capacity pressure: units per remaining order. Below ~0.8 the bot is
    // capacity-poor and demands more profit per unit; late in the leg with
    // capacity to spare it bids to spend it before it expires worthless.
    const pressure = myCapacity / Math.max(1, ordersLeft);
    const lateBonus = ordersLeft <= 6 && myCapacity >= order.size * 2 ? -0.25 : 0;
    const share = Math.max(0.12, Math.min(0.85, 0.62 - pressure * 0.35 + lateBonus));
    const profit = Math.max(1, Math.round(headroom * share));
    if (pressure < 0.55 && profit < order.size * 2 && ordersLeft > 5) return null;
    return clampBid(state, cost + profit);
  },
};

export const zufallFixBot = {
  id: "zufall-fix",
  name: "Zufall-fix",
  blurb: "Seeded pseudo-random bids — wild, but identical on every replay.",
  bid(state) {
    const { order, cost, myCapacity } = state;
    if (myCapacity < order.size || order.ceiling <= cost) return null;
    if (state.random() < 0.15) return null;
    const span = order.ceiling - cost;
    return cost + 1 + Math.floor(state.random() * span);
  },
};

export const BUILT_IN_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot];

// Versioned variants for the version-comparison screen: v1 is the shipped
// bot, v2 is a tuned successor. Comparing X vs Y runs both against the same
// three opponents on the same seeds.
function variant(base, version, name, bid) {
  return { id: `${base.id}-${version}`, baseId: base.id, version, name, blurb: base.blurb, bid };
}

export const BOT_VERSIONS = [
  variant(sprintBot, "v1", "Sprint v1", sprintBot.bid),
  variant(sprintBot, "v2", "Sprint v2", (s) =>
    // v2 stops donating big orders at cost+1; prices size into the bid.
    clampBid(s, s.cost + s.order.size + (s.order.size <= 2 ? 2 : 1)),
  ),
  variant(margeBot, "v1", "Marge v1", margeBot.bid),
  variant(margeBot, "v2", "Marge v2", (s) => {
    const headroom = s.order.ceiling - s.cost;
    if (headroom < 2) return null;
    return clampBid(s, s.cost + Math.ceil(headroom * 0.62));
  }),
  variant(taktikBot, "v1", "Taktik v1", taktikBot.bid),
  variant(taktikBot, "v2", "Taktik v2", (s) => {
    const { order, cost, myCapacity, ordersLeft } = s;
    const headroom = order.ceiling - cost;
    if (headroom < 1) return null;
    const pressure = myCapacity / Math.max(1, ordersLeft);
    // v2 values profit per capacity unit and dumps capacity earlier.
    const share = Math.max(0.1, Math.min(0.85, 0.66 - pressure * 0.32 - (ordersLeft <= 8 ? 0.2 : 0)));
    const profit = Math.max(1, Math.round(headroom * share));
    if (pressure < 0.5 && profit / order.size < 1.6 && ordersLeft > 4) return null;
    return clampBid(s, cost + profit);
  }),
  variant(zufallFixBot, "v1", "Zufall-fix v1", zufallFixBot.bid),
  variant(zufallFixBot, "v2", "Zufall-fix v2", (s) => {
    const { order, cost, myCapacity } = s;
    if (myCapacity < order.size || order.ceiling <= cost) return null;
    if (s.random() < 0.08) return null;
    // v2 floors profit at 1 point per capacity unit, then draws above it.
    const r = s.random();
    return Math.min(order.ceiling, cost + order.size + Math.floor(r * Math.max(1,(order.ceiling - cost - order.size))));
  }),
];

// A tunable bot for the developer page: same interface, parameters instead
// of code, so a strategy can be tested without executing pasted scripts.
export function makeTunedBot({ marginShare = 0.4, minProfitPerUnit = 1, lateDump = true } = {}) {
  return {
    id: "my-bot",
    name: "My Bot (tuned)",
    blurb: "Your parameter-tuned strategy from the developer page.",
    bid(state) {
      const { order, cost, myCapacity, ordersLeft } = state;
      const headroom = order.ceiling - cost;
      if (headroom < 1 || myCapacity < order.size) return null;
      let share = marginShare;
      if (lateDump && ordersLeft <= 6) share *= 0.45;
      const profit = Math.max(1, Math.round(headroom * share));
      if (profit / order.size < minProfitPerUnit && ordersLeft > 4) return null;
      return clampBid(state, cost + profit);
    },
  };
}

export function botById(id) {
  return (
    BUILT_IN_BOTS.find((b) => b.id === id) ||
    BOT_VERSIONS.find((b) => b.id === id) ||
    BUILT_IN_BOTS[0]
  );
}
