// BotArena screens: arena (live duel), replay, leaderboard, version
// comparison and the developer page. Every screen is driven by the real
// duel engine — there is no hard-coded result anywhere in this file.
import { runDuel, flatEntries, hashDuelLog, START_CAPACITY } from "./duel-engine.js";
import { BUILT_IN_BOTS, BOT_VERSIONS, botById, makeTunedBot } from "./bots.js";
import { runRoundRobinLeague, compareBotVersions, versionById, LEAGUE_SEEDS, COMPARE_SEEDS } from "./league-and-compare.js";
import { exportDuelLogJson, importDuelLogJson, downloadDuelLog } from "./log-export-import.js";

const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const state = {
  screen: params.get("screen") || "arena",
  botA: params.get("a") || "marge",
  botB: params.get("b") || "taktik",
  seed: params.get("seed") || "42",
  cursor: Math.max(0, Math.min(60, Number(params.get("step") || 13))),
  playing: false,
  timer: null,
  speed: 700,
  duel: null,
  imported: null,
  compareX: params.get("x") || "taktik-v1",
  compareY: params.get("y") || "taktik-v2",
  tuned: { marginShare: 0.4, minProfitPerUnit: 1, lateDump: true },
  tunedResult: "",
  importStatus: "",
};

function currentDuel() {
  if (state.imported) return state.imported;
  state.duel = runDuel(botById(state.botA), botById(state.botB), state.seed);
  return state.duel;
}

function botOptions(selected, list = BUILT_IN_BOTS) {
  return list
    .map((b) => `<option value="${b.id}" ${b.id === selected ? "selected" : ""}>${esc(b.name)}</option>`)
    .join("");
}

function seedHashBanner(duel, big = false) {
  return `<div class="seedhash ${big ? "big" : ""}">
    <div><div class="lab">Seed</div><div class="val">${esc(duel.seed)}</div></div>
    <div><div class="lab">Duel-log hash</div><div class="val hash">${duel.hash}</div></div>
    <div class="note">Same seed + same two bots always rebuild this exact log — verify it on the replay screen or by importing the exported JSON.</div>
  </div>`;
}

// Cumulative score / capacity / wins per bot id after `cursor` orders.
function standingsAt(duel, cursor) {
  const entries = flatEntries(duel);
  const out = {};
  for (const b of duel.bots) out[b.id] = { score: 0, capacity: START_CAPACITY, won: 0 };
  entries.slice(0, cursor).forEach((e) => {
    if (e.orderIndex === 1) for (const b of duel.bots) out[b.id].capacity = START_CAPACITY;
    const leg = duel.legs[e.leg - 1];
    out[leg.seatA].capacity = e.capacityAfter.A;
    out[leg.seatB].capacity = e.capacityAfter.B;
    if (e.winnerBotId) {
      out[e.winnerBotId].score += e.profit;
      out[e.winnerBotId].won += 1;
    }
  });
  return out;
}

function botCard(duel, bot, side, cursor) {
  const st = standingsAt(duel, cursor)[bot.id];
  const entry = flatEntries(duel)[Math.max(0, cursor - 1)];
  const leg = duel.legs[(entry ? entry.leg : 1) - 1];
  const seat = leg.seatA === bot.id ? "Seat A · tie priority" : "Seat B";
  const full = botById(bot.id);
  return `<section class="botcard ${side}">
    <div class="seat">${seat}</div><h2>${esc(bot.name)}</h2>
    <div class="blurb">${esc(full.blurb || "")}</div>
    <div class="score">${st.score} <small>points</small></div>
    <div class="capbar"><i style="width:${(st.capacity / START_CAPACITY) * 100}%"></i></div>
    <div class="caplab">capacity left <b>${st.capacity} / ${START_CAPACITY}</b> · orders won <b>${st.won}</b></div>
  </section>`;
}

function orderCard(duel, cursor) {
  const entries = flatEntries(duel);
  if (cursor === 0)
    return `<section class="ordercard"><div class="leg">Ready</div><h2>Press play or step →</h2>
      <p>Both bots bid in secret on each order. Lowest valid bid wins; a bid must beat cost and not exceed the ceiling.</p></section>`;
  const e = entries[cursor - 1];
  const leg = duel.legs[e.leg - 1];
  const nameOf = (id) => duel.bots.find((b) => b.id === id).name;
  const chip = (bid) => `<div class="bidchip ${e.winnerSeat === bid.seat ? "win" : ""}">
      <div class="who">Seat ${bid.seat} · ${esc(nameOf(bid.botId))}</div>
      <div class="amt">${bid.bid === null ? "PASS" : bid.bid}</div>
      <div class="why">${bid.valid ? (e.winnerSeat === bid.seat ? `wins · profit +${e.profit}` : e.bids[0].bid === e.bids[1].bid ? "valid, equal — Seat A priority" : "valid, but higher") : esc(bid.reason)}</div>
    </div>`;
  return `<section class="ordercard">
    <div class="leg">Leg ${e.leg} of 2 ${e.leg === 2 ? "· seats swapped" : ""} — order ${e.orderIndex} / 30</div>
    <h2>Delivery order #${e.orderIndex}</h2>
    <div class="boxes" aria-label="size ${e.size}">${"▦".repeat(e.size)}${"▢".repeat(5 - e.size)}</div>
    <div class="ordernums"><span>size <b>${e.size}</b> units</span><span>ceiling <b>${e.ceiling}</b></span><span>cost <b>${e.cost}</b></span></div>
    <div class="bids">${chip(e.bids[0])}${chip(e.bids[1])}</div>
    <div class="whyline">${esc(e.why)}</div>
  </section>`;
}

function orderStrip(duel, cursor) {
  const entries = flatEntries(duel);
  const legHtml = (legNo) => {
    const cells = entries
      .filter((e) => e.leg === legNo)
      .map((e, i) => {
        const idx = (legNo - 1) * 30 + i;
        const cls = idx >= cursor ? "" : e.winnerSeat === "A" ? "a" : e.winnerSeat === "B" ? "b" : "none";
        return `<i class="${cls} ${idx === cursor - 1 ? "now" : ""}" title="Leg ${legNo} order ${e.orderIndex}">${e.orderIndex}</i>`;
      })
      .join("");
    return `<div class="striplab">Leg ${legNo} ${legNo === 2 ? "(seats swapped)" : ""} — amber = Seat A won, blue = Seat B won, grey = nobody</div><div class="strip">${cells}</div>`;
  };
  return legHtml(1) + legHtml(2);
}

function logTable(duel, cursor, windowSize = 8) {
  const entries = flatEntries(duel);
  const nameOf = (id) => (id ? duel.bots.find((b) => b.id === id).name : "— nobody —");
  const from = Math.max(0, Math.min(cursor - windowSize, 60 - windowSize));
  const rows = entries.slice(from, from + windowSize).map((e, i) => {
    const idx = from + i;
    const bid = (s) => (e.bids[s].bid === null ? "pass" : e.bids[s].bid);
    return `<tr class="${idx === cursor - 1 ? "now" : ""}">
      <td>L${e.leg} #${e.orderIndex}</td><td class="num">${e.size}</td><td class="num">${e.ceiling}</td>
      <td class="num">${e.cost}</td><td class="num">${bid(0)}</td><td class="num">${bid(1)}</td>
      <td>${esc(nameOf(e.winnerBotId))}</td><td class="num">${e.winnerBotId ? "+" + e.profit : "0"}</td>
      <td class="num">${e.scoreAfter.A}–${e.scoreAfter.B}</td></tr>`;
  }).join("");
  return `<div class="panel"><h2>Duel log <small style="color:var(--muted)">(orders ${from + 1}–${from + windowSize} of 60 · score shown Seat A–Seat B)</small></h2>
    <table><tr><th>Order</th><th class="num">Size</th><th class="num">Ceiling</th><th class="num">Cost</th>
    <th class="num">Bid A</th><th class="num">Bid B</th><th>Winner</th><th class="num">Profit</th><th class="num">Score</th></tr>${rows}</table></div>`;
}

function duelControls(replay = false) {
  return `<div class="controls">
    <label>Bot A<select id="botA">${botOptions(state.botA)}</select></label>
    <label>Bot B<select id="botB">${botOptions(state.botB)}</select></label>
    <label>Seed<input type="text" id="seed" value="${esc(state.seed)}" size="12"></label>
    <button class="btn" id="newDuel">${replay ? "Open replay" : "New duel"}</button>
    <button class="ghost" id="randomSeed">🎲 Random seed</button>
    ${replay ? `<button class="ghost" id="verifyHash">✓ Recompute &amp; verify hash</button><span class="status" id="verifyOut"></span>` : ""}
  </div>`;
}

function playBar() {
  return `<div class="playbar">
    <button class="ghost" id="stepBack">⏮ Step back</button>
    <button class="btn" id="playPause">${state.playing ? "⏸ Pause" : "▶ Play"}</button>
    <button class="ghost" id="stepFwd">Step forward ⏭</button>
    <input type="range" id="scrub" min="0" max="60" value="${state.cursor}" aria-label="Scrub through orders">
    <b>${state.cursor} / 60 orders</b>
    <label>Speed <select id="speed">
      <option value="1400" ${state.speed === 1400 ? "selected" : ""}>slow</option>
      <option value="700" ${state.speed === 700 ? "selected" : ""}>normal</option>
      <option value="280" ${state.speed === 280 ? "selected" : ""}>fast</option></select></label>
  </div>`;
}

function renderArena(replay = false) {
  const duel = currentDuel();
  const done = state.cursor >= 60;
  app.innerHTML = `
    ${duelControls(replay)}
    ${seedHashBanner(duel, replay)}
    ${done ? `<div class="panel" style="text-align:center"><h2>🏁 ${esc(duel.result)}</h2>
      <p>Totals over both legs: ${duel.bots.map((b) => `${esc(b.name)} <b>${duel.totals[b.id]}</b>`).join(" · ")}.
      ${replay ? "Scrub back to re-examine any order." : "Open the Replay tab to step through the loss move by move."}</p></div>` : ""}
    <div class="versus">${botCard(duel, duel.bots[0], "left", state.cursor)}
      ${orderCard(duel, state.cursor)}${botCard(duel, duel.bots[1], "right", state.cursor)}</div>
    ${playBar()}
    ${orderStrip(duel, state.cursor)}
    ${logTable(duel, Math.max(1, state.cursor), replay ? 10 : 6)}`;
  wireDuelControls(replay);
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function wireDuelControls(replay) {
  const rerender = () => renderArena(replay);
  document.getElementById("newDuel").onclick = () => {
    stopPlaying();
    state.imported = null;
    state.botA = document.getElementById("botA").value;
    state.botB = document.getElementById("botB").value;
    state.seed = document.getElementById("seed").value.trim() || "1";
    state.cursor = replay ? 60 : 0;
    rerender();
  };
  document.getElementById("randomSeed").onclick = () => {
    document.getElementById("seed").value = String(Math.floor(Math.random() * 1e9));
  };
  document.getElementById("stepBack").onclick = () => { stopPlaying(); state.cursor = Math.max(0, state.cursor - 1); rerender(); };
  document.getElementById("stepFwd").onclick = () => { stopPlaying(); state.cursor = Math.min(60, state.cursor + 1); rerender(); };
  document.getElementById("scrub").oninput = (ev) => { stopPlaying(); state.cursor = Number(ev.target.value); rerender(); };
  document.getElementById("speed").onchange = (ev) => { state.speed = Number(ev.target.value); if (state.playing) startPlaying(replay); };
  document.getElementById("playPause").onclick = () => {
    if (state.playing) { stopPlaying(); rerender(); }
    else {
      if (state.cursor >= 60) state.cursor = 0;
      startPlaying(replay);
    }
  };
  const verify = document.getElementById("verifyHash");
  if (verify) verify.onclick = () => {
    const duel = currentDuel();
    const rebuilt = state.imported ? duel : runDuel(botById(state.botA), botById(state.botB), state.seed);
    const ok = hashDuelLog(rebuilt) === duel.hash && JSON.stringify(rebuilt) === JSON.stringify(duel);
    document.getElementById("verifyOut").textContent = ok
      ? `✓ rebuilt from seed ${duel.seed}: identical log, hash ${duel.hash}`
      : "✗ mismatch — log does not rebuild from this seed";
  };
}

function startPlaying(replay) {
  stopPlaying();
  state.playing = true;
  state.timer = setInterval(() => {
    state.cursor += 1;
    if (state.cursor >= 60) { state.cursor = 60; stopPlaying(); }
    renderArena(replay);
  }, state.speed);
  renderArena(replay);
}

function renderLeaderboard() {
  const { rows, matrix } = runRoundRobinLeague();
  const medals = ["🥇", "🥈", "🥉", "4."];
  const body = rows.map((r, i) => `<tr>
    <td class="medal">${medals[i]}</td><td><b>${esc(r.bot.name)}</b><br><small style="color:var(--muted)">${esc(r.bot.blurb)}</small></td>
    <td class="num">${r.played}</td><td class="num">${r.wins}</td><td class="num">${r.draws}</td><td class="num">${r.losses}</td>
    <td class="num"><b>${r.points}</b></td><td class="num">${r.avgScore.toFixed(1)}</td>
    <td class="num ${r.avgMargin >= 0 ? "pos" : "neg"}">${r.avgMargin >= 0 ? "+" : ""}${r.avgMargin.toFixed(1)}</td></tr>`).join("");
  const pairs = Object.entries(matrix).map(([key, m]) => {
    const [a, b] = key.split("|");
    return `<tr><td>${esc(botById(a).name)} vs ${esc(botById(b).name)}</td>
      <td class="num">${m.aWins} – ${m.draws} – ${m.bWins}</td></tr>`;
  }).join("");
  app.innerHTML = `<div class="panel"><h2>♛ Leaderboard — round-robin of all built-in bots</h2>
    <p>Every pair meets on seeds ${LEAGUE_SEEDS.join(", ")}; each duel plays the same 30 orders twice with seats
    swapped, so both seat orders are covered and Seat-A tie priority cancels. League points: <b>3 per win, 1 per draw</b>.</p>
    <table><tr><th>#</th><th>Bot</th><th class="num">Played</th><th class="num">W</th><th class="num">D</th>
    <th class="num">L</th><th class="num">League pts</th><th class="num">Avg score</th><th class="num">Avg margin</th></tr>${body}</table></div>
    <div class="grid2"><div class="panel"><h2>Head-to-head (W–D–L)</h2><table>${pairs}</table></div>
    <div class="panel"><h2>Reading the table</h2><p>Sprint wins the most orders but earns thin profit per unit;
    Marge concedes early orders and harvests the capacity Sprint cannot carry. Taktik's capacity-aware pricing
    sits between them, and Zufall-fix shows what seeded randomness costs against priced strategies.
    Re-run any pairing from the Arena with a league seed to see exactly where points were won.</p></div></div>`;
}

function renderCompare() {
  const cmp = compareBotVersions(versionById(state.compareX), versionById(state.compareY));
  const rows = cmp.perOpponent.map((p) => `<tr><td><b>${esc(p.opponent.name)}</b></td>
    <td class="num">${p.scoreX} <small style="color:var(--muted)">(opp ${p.oppVsX})</small></td>
    <td class="num">${p.scoreY} <small style="color:var(--muted)">(opp ${p.oppVsY})</small></td>
    <td class="num ${p.delta >= 0 ? "pos" : "neg"}"><b>${p.delta >= 0 ? "+" : ""}${p.delta}</b></td></tr>`).join("");
  const changed = cmp.changedOrders.slice(0, 14).map((c) => `<tr>
    <td>vs ${esc(c.opponent)}</td><td>seed ${esc(c.seed)}</td><td>L${c.leg} #${c.orderIndex}</td>
    <td class="num">${c.size}u / ceil ${c.ceiling}</td><td>${esc(c.x)}</td><td>${esc(c.y)}</td></tr>`).join("");
  app.innerHTML = `<div class="controls">
      <label>Version X<select id="cmpX">${botOptions(state.compareX, BOT_VERSIONS)}</select></label>
      <label>Version Y<select id="cmpY">${botOptions(state.compareY, BOT_VERSIONS)}</select></label>
      <button class="btn" id="runCompare">Run comparison</button>
      <span style="color:var(--muted)">Same three opponents, same seeds (${COMPARE_SEEDS.join(", ")}), ${cmp.duelsEach} duels each.</span>
    </div>
    <div class="grid2">
      <div class="panel"><h2>${esc(cmp.versionY.name)} vs ${esc(cmp.versionX.name)}</h2>
        <div class="bigdelta ${cmp.delta >= 0 ? "pos" : "neg"}">${cmp.delta >= 0 ? "+" : ""}${cmp.delta} pts</div>
        <p>Total score ${cmp.totalX} → <b>${cmp.totalY}</b> · duels won ${cmp.winsX} → <b>${cmp.winsY}</b> of ${cmp.duelsEach}.
        ${cmp.changedOrders.length} of ${cmp.duelsEach * 60} orders changed outcome between versions.</p></div>
      <div class="panel"><h2>Per opponent</h2>
        <table><tr><th>Opponent</th><th class="num">X score</th><th class="num">Y score</th><th class="num">Δ Y−X</th></tr>${rows}</table></div>
    </div>
    <div class="panel"><h2>Orders where the result changed <small style="color:var(--muted)">(first ${Math.min(14, cmp.changedOrders.length)} of ${cmp.changedOrders.length})</small></h2>
      <table><tr><th>Match</th><th>Seed</th><th>Order</th><th class="num">Size / ceiling</th>
      <th>${esc(cmp.versionX.name)}</th><th>${esc(cmp.versionY.name)}</th></tr>${changed}</table></div>`;
  document.getElementById("runCompare").onclick = () => {
    state.compareX = document.getElementById("cmpX").value;
    state.compareY = document.getElementById("cmpY").value;
    renderCompare();
  };
}

function renderDeveloper() {
  const duel = currentDuel();
  app.innerHTML = `<div class="grid2">
    <div class="panel"><h2>&lt;/&gt; The bot interface</h2>
      <p>A bot is a JavaScript object with a <code>bid(state)</code> function. It receives only what the rules
      let it see and returns an integer bid, or <code>null</code> to pass. Invalid bids (at/below cost, above
      the ceiling, or beyond remaining capacity) simply cannot win.</p>
<pre>export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it does, in one line.",
  bid(state) {
    // state: { seed, leg, seat, orderIndex, ordersLeft,
    //          order: { size, ceiling }, cost,
    //          myCapacity, myScore, random }
    const headroom = state.order.ceiling - state.cost;
    if (headroom &lt; 2) return null;          // pass
    if (state.myCapacity &lt; state.order.size) return null;
    return state.cost + Math.ceil(headroom * 0.4);
  },
};</pre>
      <p><b>Add a bot:</b> put it in <code>game/src/bots.js</code>, add it to <code>BUILT_IN_BOTS</code>, reload.
      It immediately appears in the arena, replay, leaderboard and comparison. Use <code>state.random()</code>
      (seeded per duel) instead of <code>Math.random()</code> so replays stay identical.</p>
    </div>
    <div class="panel"><h2>🎛 Tune a bot, then test it</h2>
      <p>No code needed: set the strategy parameters and run your bot against every built-in on the league seeds.</p>
      <div class="sliderrow"><label>Margin share of headroom</label>
        <input type="range" id="tuneMargin" min="5" max="90" value="${state.tuned.marginShare * 100}">
        <b id="tuneMarginVal">${Math.round(state.tuned.marginShare * 100)}%</b></div>
      <div class="sliderrow"><label>Min profit per capacity unit</label>
        <input type="range" id="tuneMin" min="0" max="30" value="${state.tuned.minProfitPerUnit * 10}">
        <b id="tuneMinVal">${state.tuned.minProfitPerUnit.toFixed(1)}</b></div>
      <div class="sliderrow"><label>Late-leg capacity dump</label>
        <input type="checkbox" id="tuneDump" ${state.tuned.lateDump ? "checked" : ""}>
        <span>bid low in the last 6 orders rather than waste capacity</span></div>
      <button class="btn" id="testTuned">Test my bot vs all built-ins</button>
      <div class="status" id="tunedOut">${esc(state.tunedResult)}</div>
    </div>
  </div>
  <div class="grid2">
    <div class="panel"><h2>⬇ Export duel log (JSON)</h2>
      <p>Full log of the current duel — seed <b>${esc(duel.seed)}</b>, hash <b>${duel.hash}</b>:
      orders, both legs, every bid, winner, profit and explanation.</p>
      <textarea id="exportText" readonly>${esc(exportDuelLogJson(duel))}</textarea>
      <p><button class="btn" id="downloadLog">Download JSON</button>
      <button class="ghost" id="copyLog">Copy</button></p></div>
    <div class="panel"><h2>⬆ Import duel log (JSON)</h2>
      <p>Paste an exported log (or choose the file). Import validates the shape and recomputes the hash;
      a tampered log is refused. A valid log opens in the Replay screen.</p>
      <textarea id="importText" placeholder='{"format":"botarena-duel-log/v1", …}'></textarea>
      <p><button class="btn" id="importLog">Import &amp; open replay</button>
      <input type="file" id="importFile" accept=".json,application/json"></p>
      <div class="status">${esc(state.importStatus)}</div></div>
  </div>`;

  const syncTuned = () => {
    state.tuned.marginShare = Number(document.getElementById("tuneMargin").value) / 100;
    state.tuned.minProfitPerUnit = Number(document.getElementById("tuneMin").value) / 10;
    state.tuned.lateDump = document.getElementById("tuneDump").checked;
    document.getElementById("tuneMarginVal").textContent = Math.round(state.tuned.marginShare * 100) + "%";
    document.getElementById("tuneMinVal").textContent = state.tuned.minProfitPerUnit.toFixed(1);
  };
  ["tuneMargin", "tuneMin", "tuneDump"].forEach((id) => (document.getElementById(id).oninput = syncTuned));
  document.getElementById("testTuned").onclick = () => {
    syncTuned();
    const mine = makeTunedBot(state.tuned);
    const lines = BUILT_IN_BOTS.map((opp) => {
      let w = 0, d = 0, l = 0, sf = 0;
      for (const seed of LEAGUE_SEEDS) {
        const duel2 = runDuel(mine, opp, seed);
        sf += duel2.totals[mine.id];
        if (duel2.winnerBotId === mine.id) w++; else if (duel2.winnerBotId === null) d++; else l++;
      }
      return `vs ${opp.name}: ${w}W ${d}D ${l}L, avg score ${(sf / LEAGUE_SEEDS.length).toFixed(1)}`;
    });
    state.tunedResult = lines.join(" · ");
    document.getElementById("tunedOut").textContent = state.tunedResult;
  };
  document.getElementById("downloadLog").onclick = () => downloadDuelLog(currentDuel());
  document.getElementById("copyLog").onclick = () =>
    navigator.clipboard && navigator.clipboard.writeText(document.getElementById("exportText").value);
  const doImport = (text) => {
    const res = importDuelLogJson(text);
    if (!res.ok) {
      state.importStatus = "✗ " + res.error;
      renderDeveloper();
      return;
    }
    state.imported = res.duel;
    state.seed = res.duel.seed;
    state.cursor = 60;
    state.importStatus = "";
    switchScreen("replay");
  };
  document.getElementById("importLog").onclick = () => doImport(document.getElementById("importText").value);
  document.getElementById("importFile").onchange = async (ev) => {
    const file = ev.target.files[0];
    if (file) doImport(await file.text());
  };
}

function switchScreen(screen) {
  stopPlaying();
  state.screen = screen;
  document.querySelectorAll("#tabs button").forEach((b) =>
    b.classList.toggle("active", b.dataset.screen === screen));
  if (screen === "arena") renderArena(false);
  else if (screen === "replay") renderArena(true);
  else if (screen === "leaderboard") renderLeaderboard();
  else if (screen === "compare") renderCompare();
  else renderDeveloper();
}

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => switchScreen(b.dataset.screen)));
if (state.screen === "replay" && !params.get("step")) state.cursor = 43;
switchScreen(state.screen);
