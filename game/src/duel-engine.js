// BotArena duel engine — sealed-bid delivery orders, fully deterministic.
// Rules: 30 orders (size 1-5, ceiling 8-28), each bot starts each leg with
// 24 capacity, cost is 3 points per capacity unit, a valid bid is an integer
// above cost and at or below the ceiling from a bot with capacity to spare.
// Lowest valid bid wins; Seat A wins ties (fixed seat priority, shown in UI).
// The winner spends the capacity and earns bid - cost. The same 30-order
// sequence is played twice with seats swapped; higher total wins, else draw.
// An order with no valid bid goes to nobody.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A";

export function hashSeedString(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seedNumber) {
  let a = seedNumber >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createOrderSequence(seed) {
  const rand = mulberry32(hashSeedString("botarena-orders:" + seed));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    const size = 1 + Math.floor(rand() * 5); // 1..5 capacity units
    // Ceiling 8..28. Bigger orders tend to pay more, but a large order can
    // still draw a low ceiling and leave no profitable bid — by design.
    const base = 6 + size * 3 + Math.floor(rand() * 9); // 9..30ish
    const ceiling = Math.max(8, Math.min(28, base));
    orders.push({ index: i + 1, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

function bidVerdict(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "not an integer bid" };
  if (capacityLeft < order.size)
    return { valid: false, reason: `only ${capacityLeft} capacity left, order needs ${order.size}` };
  if (bid <= order.cost)
    return { valid: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  if (bid > order.ceiling)
    return { valid: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, reason: "valid" };
}

// One leg: seatA/seatB are bot objects {id, name, bid(state)}.
export function runLeg({ seed, leg, orders, seatA, seatB }) {
  const seats = [
    { seat: "A", bot: seatA, capacity: START_CAPACITY, score: 0, won: 0 },
    { seat: "B", bot: seatB, capacity: START_CAPACITY, score: 0, won: 0 },
  ];
  // Each bot gets its own deterministic random stream for this leg.
  const streams = seats.map((s) =>
    mulberry32(hashSeedString(`botarena-rng:${seed}:${leg}:${s.bot.id}`)),
  );
  const entries = [];

  orders.forEach((order, i) => {
    const bids = seats.map((s, si) => {
      // A bot sees only what the rules allow: the order, the ceiling and
      // its own remaining capacity (plus leg/seat context and its rng).
      const state = Object.freeze({
        seed: String(seed),
        leg,
        seat: s.seat,
        orderIndex: i + 1,
        ordersLeft: ORDERS_PER_LEG - i,
        order: Object.freeze({ size: order.size, ceiling: order.ceiling }),
        cost: order.cost,
        myCapacity: s.capacity,
        myScore: s.score,
        random: streams[si],
      });
      let raw = null;
      try {
        raw = s.bot.bid(state);
      } catch {
        raw = null;
      }
      const verdict = bidVerdict(raw, order, s.capacity);
      return {
        seat: s.seat,
        botId: s.bot.id,
        bid: Number.isInteger(raw) ? raw : null,
        valid: verdict.valid,
        reason: verdict.reason,
      };
    });

    const valid = bids.filter((b) => b.valid);
    let winner = null;
    let why;
    if (valid.length === 0) {
      why = "No valid bid — the order goes to nobody and no capacity is spent.";
    } else if (valid.length === 1) {
      winner = valid[0];
      const other = bids.find((b) => b !== winner);
      why = `Only ${winner.seat === "A" ? seatA.name : seatB.name} bid validly (${winner.bid}); the other seat ${other.reason}.`;
    } else if (bids[0].bid === bids[1].bid) {
      winner = bids[0];
      why = `Equal bids at ${bids[0].bid} — fixed seat priority gives the order to Seat A (${seatA.name}).`;
    } else {
      winner = bids[0].bid < bids[1].bid ? bids[0] : bids[1];
      const loser = winner === bids[0] ? bids[1] : bids[0];
      why = `Lowest valid bid wins: ${winner.bid} beats ${loser.bid}.`;
    }

    let profit = 0;
    if (winner) {
      const w = seats[winner.seat === "A" ? 0 : 1];
      profit = winner.bid - order.cost;
      w.capacity -= order.size;
      w.score += profit;
      w.won += 1;
    }

    entries.push({
      leg,
      orderIndex: i + 1,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null,
      profit,
      why,
      capacityAfter: { A: seats[0].capacity, B: seats[1].capacity },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
    });
  });

  return {
    leg,
    seatA: seatA.id,
    seatB: seatB.id,
    entries,
    finalScore: { A: seats[0].score, B: seats[1].score },
    finalCapacity: { A: seats[0].capacity, B: seats[1].capacity },
    ordersWon: { A: seats[0].won, B: seats[1].won },
  };
}

// A full duel: same sequence twice, seats swapped in leg 2.
export function runDuel(botX, botY, seed) {
  const orders = createOrderSequence(seed);
  const leg1 = runLeg({ seed, leg: 1, orders, seatA: botX, seatB: botY });
  const leg2 = runLeg({ seed, leg: 2, orders, seatA: botY, seatB: botX });
  const totals = {
    [botX.id]: leg1.finalScore.A + leg2.finalScore.B,
    [botY.id]: leg1.finalScore.B + leg2.finalScore.A,
  };
  const winnerBotId =
    totals[botX.id] === totals[botY.id]
      ? null
      : totals[botX.id] > totals[botY.id]
        ? botX.id
        : botY.id;
  const duel = {
    format: "botarena-duel-log/v1",
    seed: String(seed),
    bots: [
      { id: botX.id, name: botX.name },
      { id: botY.id, name: botY.name },
    ],
    rules: {
      ordersPerLeg: ORDERS_PER_LEG,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      tiePrioritySeat: TIE_PRIORITY_SEAT,
      legs: "same 30 orders twice, seats swapped",
    },
    orders,
    legs: [leg1, leg2],
    totals,
    winnerBotId,
    result:
      winnerBotId === null
        ? "draw"
        : `${winnerBotId === botX.id ? botX.name : botY.name} wins ${totals[winnerBotId]}–${totals[winnerBotId === botX.id ? botY.id : botX.id]}`,
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

export function canonicalDuelLog(duel) {
  const { hash, ...rest } = duel;
  return JSON.stringify(rest);
}

// Short, stable log hash (cyrb53 pair, hex). Same seed + same bots => same hash.
export function hashDuelLog(duel) {
  const text = canonicalDuelLog(duel);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (
    (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")
  ).slice(0, 12);
}

export function flatEntries(duel) {
  return duel.legs.flatMap((leg) => leg.entries);
}
