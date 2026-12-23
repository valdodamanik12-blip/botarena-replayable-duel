# botarena-replayable-duel

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/valdodamanik12-blip/botarena-replayable-duel/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/valdodamanik12-blip/botarena-replayable-duel/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies bid in secret on
delivery orders; every duel rebuilds exactly from its seed, so a loss can be replayed order by
order, and two versions of your bot can be compared on identical tasks.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Any static file server pointed at `game/` works too — the app is plain HTML/CSS/ES modules with
no build step and no network requests. Deep links: `?screen=replay&seed=42&step=43`.

## The duel (sealed-bid delivery orders)

- Exactly **30 delivery orders** per leg; each needs **1–5 capacity units** and pays at most
  **8–28 points** (its price ceiling).
- Each bot starts each leg with **24 capacity units**. Cost is **3 points per capacity unit**.
- On every order both bots see the order size, the ceiling and their own remaining capacity, and
  submit one hidden integer bid, or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and the bot has enough
  capacity left. The **lowest valid bid wins**; on equal bids **Seat A** has fixed priority
  (shown on screen). An order with no valid bid goes to nobody.
- The winner spends the capacity and earns **bid − cost**.
- The same 30-order sequence is played **twice with the seats swapped**. Higher total score wins
  the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step forward/back and scrub
   through all 60 orders with both bids, the winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed and step through every order with a plain
   "why this was won/lost" line; the seed and duel-log hash are shown large, and a button
   recomputes the duel from the seed to verify the hash.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat orders via the
   swapped second leg) with wins, draws, losses, league points (3 per win, 1 per draw), average
   score and average margin, plus head-to-head records.
4. **Version comparison** — run version X and version Y against the same three opponents on the
   same seeds; see the total difference, per-opponent deltas, and the list of orders whose
   result changed.
5. **Developer page** — the bot interface, a parameter tuner to test your own strategy against
   all built-ins, and JSON export/import of a full duel log (import validates the log hash).

## Built-in bots (deterministic)

- **Sprint** — bids low (cost + size + 1) to win volume.
- **Marge** — bids for margin, keeps over half the ceiling headroom, passes thin orders.
- **Taktik** — adapts to remaining capacity and orders left; guards scarce capacity, dumps it late.
- **Zufall-fix** — seeded pseudo-random bids; wild, but identical on every replay.

Each also ships a tuned **v2** for the version-comparison screen.

## Bot interface — add your own bot

A bot is a JavaScript object with a `bid(state)` function returning an integer bid or `null`
(pass). It receives only what the rules let it see:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it does, in one line.",
  bid(state) {
    // state: { seed, leg, seat, orderIndex, ordersLeft,
    //          order: { size, ceiling }, cost,
    //          myCapacity, myScore, random }
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 2) return null;
    if (state.myCapacity < state.order.size) return null;
    return state.cost + Math.ceil(headroom * 0.4);
  },
};
```

Add it to `BUILT_IN_BOTS` in `game/src/bots.js` and reload — it appears in every screen. Use
`state.random()` (a seeded stream, identical per seed) instead of `Math.random()` so replays
stay deterministic.

## Determinism & duel logs

The same seed and the same two bots always produce exactly the same duel log. The log
(`botarena-duel-log/v1`) carries the seed, both bots, the rules, all 30 orders, both legs with
every bid/winner/profit/explanation, totals and a short hash. Export it from the Developer page;
importing re-validates the shape and recomputes the hash, so a tampered log is refused instead
of replayed.

## Layout

- `game/index.html`, `game/src/app.js` — the five screens
- `game/src/duel-engine.js` — order generation, sealed-bid resolution, log hashing
- `game/src/bots.js` — built-in bots, v1/v2 versions, the tunable bot
- `game/src/league-and-compare.js` — round-robin leaderboard and version comparison
- `game/src/log-export-import.js` — JSON duel-log export/import with hash validation
- `main.ts` — writes `game/`, `screenshots/` and `dossier.json` to `/output` (make.fun kit)
- `screenshots/` — real captures of the running app (states listed in `shots.json`)

No real money, tokens, wallets, payments or sign-in anywhere — points only. MIT licensed.

---

<sub>Entered on [make.fun](https://make.fun/?ref=f1z3jcpa&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
