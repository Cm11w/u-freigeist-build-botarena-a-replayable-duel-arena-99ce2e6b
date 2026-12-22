# BOTARENA — a sealed-bid exchange where autonomous bots duel over delivery orders: 6 bots · 15 pairs · 2 seat orders · 30 orders · 2 playings

[![make.fun](https://make.fun/badge.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Cm11w/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Cm11w/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Two bots face the same 30 delivery orders. Each order has a size (1–5) and a
ceiling (8–28). Fulfilling it costs 3 per unit. Both bots submit a sealed bid,
or pass. **The lowest valid bid wins** — a valid bid is an integer above cost,
at or below the ceiling, from a bot with enough capacity left (each bot starts
every playing with 24). A tie goes to **Seat 1** (fixed seat priority, shown on
every card). No valid bid, the order goes to nobody. The winner spends `size`
capacity and earns **bid − cost**. The same 30 orders are then played a second
time with the seats swapped, so seat priority can never decide a duel by
itself. Higher total across both playings wins; equal totals draw.

The twist the exchange teaches: winning cheap early burns the capacity you need
for fat orders later. Sprint (cost + 1 on everything) wins the first orders and
finishes last in the league; Marge, which happily loses thin orders, wins it.

## The five screens

1. **Arena live** — pick Bot A, Bot B and a seed; play, pause, step forward and
   back through both playings. Both sealed bids, the winner stamp, capacity
   pips, running scores, the 30-order ribbon per playing, and the seed + log
   hash are always on screen.
2. **Replay** — reopen any finished duel from its seed (or an imported log) and
   step order by order; every order states why it went the way it did: lowest
   valid bid, seat-priority tie, invalid bid with its reason
   (`at-or-below-cost`, `above-ceiling`, `insufficient-capacity`,
   `non-integer`), pass, or no valid bid. Seed and hash in 52px type.
3. **Leaderboard** — round-robin league: 6 bots, 15 pairs, each pair duels in
   both seat orders (30 duels, each 30 orders × 2 playings). W/D/L, league
   points (win 3, draw 1), average score. On league seed `league`: Marge 30 pts
   (10W, avg 98.9), Ledger 21, Konter 18, Zufall-fix 12, Taktik 9, Sprint 0 —
   all six score differently, because all six genuinely play differently.
4. **Version comparison** — version X vs version Y against the same 3 opponents
   on the same 5 seeds, with the score diff in giant type and the list of
   orders whose outcome changed. Default: Taktik v1 (641, 7W–0D–8L) vs
   Taktik v2 (1196, 13W–0D–2L), diff **+555**, 366 of 900 orders changed.
   Sprint v2 is included as a second version pair.
5. **Developer** — the bot interface, how to register a bot, export of the
   current duel log as JSON (textarea + download), and import (textarea or
   file) that validates the format and recomputes the hash before opening the
   log in Replay. A tampered log is rejected with the mismatch.

## Determinism and replay

Orders come from a seeded PRNG (mulberry32 over an FNV-1a hash of the seed
string). Zufall-fix derives each "random" bid from seed + playing + order, so
it replays exactly. Same seed + same bots = byte-identical log and identical
8-hex FNV-1a hash over the canonical JSON log. Example: Marge vs Konter on
seed `arena-7` ends 128–56 with hash `dddcfdfe`, every time, on every machine.

## The bots

| Bot | Strategy |
|---|---|
| Sprint v1 | Volume: bids cost + 1 on everything it can carry |
| Marge v1 | Margin first: fat markup, happily loses thin orders |
| Taktik v1 | Adaptive: guards scarce capacity, spends it late, passes thin margins |
| Zufall-fix v1 | Seeded pseudo-random bids, fixed per seed, playing and order |
| Ledger v1 | Expected-value threshold: only bids when real profit is on the table |
| Konter v1 | Undercuts the ceiling hard, never below a minimum margin |
| Taktik v2 | Passes thin ceilings early, size-scaled markup, cost + 1 endgame |
| Sprint v2 | Charges more on big orders, skips low-margin fat orders |

## Bot interface

A bot sees only the visible state — never the rival, never future orders:

```js
// state: { orderIndex, ordersLeft, size, ceiling,
//          ownCapacity, ownScore, seat, playing }
// Return an integer bid, or null to pass.
// Valid bid: integer, > cost (3*size), <= ceiling, ownCapacity >= size.
export function createMyBot(seed) {
  return {
    bid(state) {
      const cost = 3 * state.size;
      if (state.ownCapacity < state.size) return null;
      if (state.ceiling <= cost + 1) return null; // margin too thin
      return cost + 2;
    },
  };
}
```

## Adding a bot

Add a factory in `game/src/bots.js` and register it; it then appears on every
screen (arena, replay, version comparison) with no other wiring:

```js
registerBot({ id: 'my-bot', name: 'MyBot', version: 'v1',
  description: 'Bids cost + 2.', create: createMyBot });
```

Bots must be deterministic: derive any pseudo-randomness from the `seed`
passed to `create(seed)`, the way Zufall-fix does. No `eval`, no network.

## Run / build / test

- Play: `node serve.ts`, then open http://localhost:8080 (static, fully
  offline — no network requests, no external fonts or assets).
- Screenshot states: `?shot=arena`, `?shot=replay`, `?shot=leaderboard`,
  `?shot=compare` (see `shots.json`).
- Tests: `node --test "tests/*.test.mjs"` — 14 tests over bid validation,
  seat-priority ties, seat swap, capacity exhaustion, determinism, leaderboard
  points, version-compare changed orders, and export/import hash validation.
- Hand in: `MAKEFUN_OUTPUT_DIR=out node main.ts` writes `out/dossier.json`
  plus copies of `game/` and `screenshots/`.

## Layout

- `game/index.html` — the exchange floor (cream paper, ink, amber vs teal,
  red winner stamp)
- `game/src/duel-engine.js` — `runSealedBidDuel`, `validateBid`,
  `resolveOrderWinner`, `generateOrdersFromSeed`
- `game/src/bots.js` — `BOT_INTERFACE`, the bot factories, `registerBot`
- `game/src/replay-log.js` — `hashDuelLog`, `exportDuelLogJson`,
  `importDuelLogJson`
- `game/src/leaderboard.js` — `runRoundRobinLeaderboard`
- `game/src/version-compare.js` — `compareBotVersions`
- `game/src/app.js` — the five screens
- `tests/engine.test.mjs` — engine tests
