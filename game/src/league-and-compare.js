// Leaderboard (round-robin) and version comparison, both driven by the
// real duel engine on fixed seed sets so results are reproducible.
import { runDuel, flatEntries } from "./duel-engine.js";
import { BUILT_IN_BOTS, BOT_VERSIONS } from "./bots.js";

export const LEAGUE_SEEDS = ["11", "42", "137", "2026", "7"];

// Every pair meets on every league seed; each duel already plays both seat
// orders (leg 2 swaps seats), so seat priority cancels out over a duel.
export function runRoundRobinLeague(bots = BUILT_IN_BOTS, seeds = LEAGUE_SEEDS) {
  const table = new Map(
    bots.map((b) => [
      b.id,
      { bot: b, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0 },
    ]),
  );
  const matrix = {};
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i];
      const b = bots[j];
      matrix[`${a.id}|${b.id}`] = { aWins: 0, draws: 0, bWins: 0 };
      for (const seed of seeds) {
        const duel = runDuel(a, b, seed);
        const ra = table.get(a.id);
        const rb = table.get(b.id);
        ra.played++; rb.played++;
        ra.scoreFor += duel.totals[a.id];
        ra.scoreAgainst += duel.totals[b.id];
        rb.scoreFor += duel.totals[b.id];
        rb.scoreAgainst += duel.totals[a.id];
        if (duel.winnerBotId === null) {
          ra.draws++; rb.draws++; ra.points += 1; rb.points += 1;
          matrix[`${a.id}|${b.id}`].draws++;
        } else if (duel.winnerBotId === a.id) {
          ra.wins++; rb.losses++; ra.points += 3;
          matrix[`${a.id}|${b.id}`].aWins++;
        } else {
          rb.wins++; ra.losses++; rb.points += 3;
          matrix[`${a.id}|${b.id}`].bWins++;
        }
      }
    }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.scoreFor / r.played, avgMargin: (r.scoreFor - r.scoreAgainst) / r.played }))
    .sort((x, y) => y.points - x.points || y.avgMargin - x.avgMargin || y.avgScore - x.avgScore);
  return { rows, matrix, seeds };
}

export const COMPARE_SEEDS = ["101", "202", "303"];

// Run version X and version Y against the same three opponents (the other
// built-in families) on the same seeds, then diff order by order.
export function compareBotVersions(versionX, versionY, seeds = COMPARE_SEEDS) {
  const opponents = BUILT_IN_BOTS.filter(
    (b) => b.id !== versionX.baseId && b.id !== versionY.baseId,
  ).slice(0, 3);
  // If X and Y are different families only two families remain; top up with
  // the X family base bot so there are always three opponents.
  while (opponents.length < 3) {
    const extra = BUILT_IN_BOTS.find((b) => !opponents.includes(b) && b.id !== versionY.baseId);
    if (!extra) break;
    opponents.push(extra);
  }

  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;

  for (const opp of opponents) {
    let scoreX = 0, scoreY = 0, oppVsX = 0, oppVsY = 0;
    for (const seed of seeds) {
      const duelX = runDuel(versionX, opp, seed);
      const duelY = runDuel(versionY, opp, seed);
      scoreX += duelX.totals[versionX.id];
      scoreY += duelY.totals[versionY.id];
      oppVsX += duelX.totals[opp.id];
      oppVsY += duelY.totals[opp.id];
      if (duelX.winnerBotId === versionX.id) winsX++;
      if (duelY.winnerBotId === versionY.id) winsY++;

      const ex = flatEntries(duelX);
      const ey = flatEntries(duelY);
      ex.forEach((entryX, i) => {
        const entryY = ey[i];
        const outcome = (e, selfId) =>
          e.winnerBotId === selfId
            ? `won +${e.profit}`
            : e.winnerBotId === null
              ? "nobody"
              : `lost to ${opp.name}`;
        const ox = outcome(entryX, versionX.id);
        const oy = outcome(entryY, versionY.id);
        if (ox !== oy) {
          changedOrders.push({
            opponent: opp.name,
            seed,
            leg: entryX.leg,
            orderIndex: entryX.orderIndex,
            size: entryX.size,
            ceiling: entryX.ceiling,
            x: ox,
            y: oy,
          });
        }
      });
    }
    totalX += scoreX;
    totalY += scoreY;
    perOpponent.push({ opponent: opp, scoreX, scoreY, oppVsX, oppVsY, delta: scoreY - scoreX });
  }

  return {
    versionX, versionY, opponents, seeds, perOpponent, changedOrders,
    totalX, totalY, delta: totalY - totalX, winsX, winsY,
    duelsEach: opponents.length * seeds.length,
  };
}

export function versionById(id) {
  return BOT_VERSIONS.find((v) => v.id === id) || BOT_VERSIONS[0];
}
