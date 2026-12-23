// JSON export / import of a full duel log. Import re-validates the shape
// and recomputes the hash, so a tampered or truncated log is rejected
// instead of replayed.
import { hashDuelLog, ORDERS_PER_LEG } from "./duel-engine.js";

export function exportDuelLogJson(duel) {
  return JSON.stringify(duel, null, 2);
}

export function importDuelLogJson(text) {
  let duel;
  try {
    duel = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON." };
  }
  if (!duel || duel.format !== "botarena-duel-log/v1")
    return { ok: false, error: "Missing format \"botarena-duel-log/v1\"." };
  if (typeof duel.seed !== "string" || !Array.isArray(duel.bots) || duel.bots.length !== 2)
    return { ok: false, error: "Log must carry a seed string and exactly two bots." };
  if (!Array.isArray(duel.orders) || duel.orders.length !== ORDERS_PER_LEG)
    return { ok: false, error: `Log must carry exactly ${ORDERS_PER_LEG} orders.` };
  if (
    !Array.isArray(duel.legs) ||
    duel.legs.length !== 2 ||
    duel.legs.some((leg) => !Array.isArray(leg.entries) || leg.entries.length !== ORDERS_PER_LEG)
  )
    return { ok: false, error: "Log must carry two legs of 30 entries (seats swapped)." };
  const recomputed = hashDuelLog(duel);
  if (duel.hash !== recomputed)
    return {
      ok: false,
      error: `Hash mismatch: log says ${duel.hash}, contents hash to ${recomputed}. Refusing to replay.`,
    };
  return { ok: true, duel };
}

export function downloadDuelLog(duel) {
  const blob = new Blob([exportDuelLogJson(duel)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `botarena-duel-seed-${duel.seed}-${duel.hash}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
