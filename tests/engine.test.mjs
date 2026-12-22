import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateOrdersFromSeed, runSealedBidDuel, validateBid, resolveOrderWinner } from '../game/src/duel-engine.js';
import { getBot, leagueBots } from '../game/src/bots.js';
import { exportDuelLogJson, importDuelLogJson, hashDuelLog } from '../game/src/replay-log.js';
import { runRoundRobinLeaderboard } from '../game/src/leaderboard.js';
import { compareBotVersions } from '../game/src/version-compare.js';

const fixedBot = (id, bidFn) => ({ id, name: id, version: 'v1', create: () => ({ bid: bidFn }) });
const order = { size: 2, ceiling: 20, cost: 6 };

test('orders: exactly 30, size 1-5, ceiling 8-28, cost 3*size', () => {
  const orders = generateOrdersFromSeed('arena-7');
  assert.equal(orders.length, 30);
  for (const o of orders) {
    assert.ok(o.size >= 1 && o.size <= 5);
    assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
    assert.equal(o.cost, 3 * o.size);
  }
});

test('validateBid rejects at-or-below-cost, above-ceiling, insufficient-capacity, non-integer', () => {
  assert.deepEqual(validateBid(6, order, 24), { valid: false, reason: 'at-or-below-cost' });
  assert.deepEqual(validateBid(3, order, 24), { valid: false, reason: 'at-or-below-cost' });
  assert.deepEqual(validateBid(21, order, 24), { valid: false, reason: 'above-ceiling' });
  assert.deepEqual(validateBid(10, order, 1), { valid: false, reason: 'insufficient-capacity' });
  assert.deepEqual(validateBid(10.5, order, 24), { valid: false, reason: 'non-integer' });
  assert.deepEqual(validateBid('10', order, 24), { valid: false, reason: 'non-integer' });
  assert.deepEqual(validateBid(null, order, 24), { valid: false, reason: 'pass' });
  assert.deepEqual(validateBid(7, order, 24), { valid: true, reason: 'valid' });
  assert.deepEqual(validateBid(20, order, 2), { valid: true, reason: 'valid' });
});

test('resolveOrderWinner: lowest valid wins, tie goes to Seat 1, none valid goes to nobody', () => {
  const e = (botId, seat, bid, valid = true) => ({ botId, seat, bid, valid, cost: 6 });
  assert.equal(resolveOrderWinner([e('a', 1, 12), e('b', 2, 9)]).winnerBotId, 'b');
  const tie = resolveOrderWinner([e('a', 1, 9), e('b', 2, 9)]);
  assert.equal(tie.winnerBotId, 'a');
  assert.equal(tie.winReason, 'seat-priority-tie');
  assert.equal(tie.profit, 3);
  const none = resolveOrderWinner([e('a', 1, null, false), e('b', 2, 3, false)]);
  assert.equal(none.winnerBotId, null);
  assert.equal(none.winReason, 'no-valid-bid');
});

test('pass and no valid bid: order goes to nobody, capacity and score untouched', () => {
  const passer = fixedBot('passer', () => null);
  const log = runSealedBidDuel({ seed: 'x', botA: passer, botB: fixedBot('low', () => 1) });
  for (const playing of log.playings) {
    for (const step of playing.steps) {
      assert.equal(step.winnerBotId, null);
      assert.equal(step.winReason, 'no-valid-bid');
    }
    assert.equal(playing.capacities.passer, 24);
    assert.equal(playing.scores.passer, 0);
  }
  assert.equal(log.winnerBotId, null);
});

test('invalid bids are recorded with their reason and never win', () => {
  const cheat = fixedBot('cheat', (s) => Math.max(s.ceiling + 5, 3 * s.size + 10));
  const log = runSealedBidDuel({ seed: 'x', botA: cheat, botB: getBot('sprint') });
  for (const playing of log.playings) {
    for (const step of playing.steps) {
      const entry = step.bids.find((b) => b.botId === 'cheat');
      assert.equal(entry.valid, false);
      assert.equal(entry.reason, 'above-ceiling');
      assert.notEqual(step.winnerBotId, 'cheat');
    }
  }
});

test('seat swap: playing 2 swaps seats, each playing starts at 24 capacity', () => {
  const log = runSealedBidDuel({ seed: 'arena-7', botA: getBot('marge'), botB: getBot('konter') });
  assert.deepEqual(log.playings[0].seats, { 1: 'marge', 2: 'konter' });
  assert.deepEqual(log.playings[1].seats, { 1: 'konter', 2: 'marge' });
  for (const playing of log.playings) {
    const first = playing.steps[0];
    const winnerSize = first.winnerBotId ? first.size : 0;
    const totalCapacity = first.capacityAfter.marge + first.capacityAfter.konter;
    assert.equal(totalCapacity, 48 - winnerSize);
  }
});

test('tie in a duel goes to whoever holds Seat 1 that playing', () => {
  const twin1 = fixedBot('twin1', (s) => 3 * s.size + 2);
  const twin2 = fixedBot('twin2', (s) => 3 * s.size + 2);
  const log = runSealedBidDuel({ seed: 'tie-seed', botA: twin1, botB: twin2 });
  const firstTieP1 = log.playings[0].steps.find((s) => s.winReason === 'seat-priority-tie');
  const firstTieP2 = log.playings[1].steps.find((s) => s.winReason === 'seat-priority-tie');
  assert.equal(firstTieP1.winnerBotId, 'twin1');
  assert.equal(firstTieP2.winnerBotId, 'twin2');
});

test('capacity exhaustion: capacity never goes negative, winner pays size', () => {
  const log = runSealedBidDuel({ seed: 'arena-7', botA: getBot('sprint'), botB: getBot('marge') });
  for (const playing of log.playings) {
    let prev = { sprint: 24, marge: 24 };
    for (const step of playing.steps) {
      for (const id of ['sprint', 'marge']) assert.ok(step.capacityAfter[id] >= 0);
      if (step.winnerBotId) {
        assert.equal(step.capacityAfter[step.winnerBotId], prev[step.winnerBotId] - step.size);
      }
      prev = step.capacityAfter;
    }
  }
});

test('total score equals sum of profits; winner is the higher total', () => {
  const log = runSealedBidDuel({ seed: 'arena-7', botA: getBot('taktik'), botB: getBot('konter') });
  for (const id of ['taktik', 'konter']) {
    let sum = 0;
    for (const playing of log.playings) {
      for (const step of playing.steps) if (step.winnerBotId === id) sum += step.profit;
    }
    assert.equal(log.totals[id], sum);
  }
  assert.equal(log.winnerBotId, log.totals.taktik > log.totals.konter ? 'taktik' : 'konter');
});

test('self-duel: Marge vs Marge finishes, both totals recorded separately, capacity never negative', () => {
  const log = runSealedBidDuel({ seed: 'arena-7', botA: getBot('marge'), botB: getBot('marge') });
  assert.equal(log.playings.length, 2);
  for (const playing of log.playings) assert.equal(playing.steps.length, 30);
  // One bot id, two sides: the totals must not collapse into a single key.
  assert.deepEqual(Object.keys(log.totals).sort(), ['marge#A', 'marge#B']);
  for (const playing of log.playings) {
    assert.deepEqual(Object.keys(playing.scores).sort(), ['marge#A', 'marge#B']);
    assert.deepEqual(Object.keys(playing.capacities).sort(), ['marge#A', 'marge#B']);
    for (const step of playing.steps) {
      for (const key of ['marge#A', 'marge#B']) assert.ok(step.capacityAfter[key] >= 0, `${key} capacity negative`);
    }
  }
  // Each side's total is the sum of its own playing scores, counted once.
  for (const key of ['marge#A', 'marge#B']) {
    assert.equal(log.totals[key], log.playings[0].scores[key] + log.playings[1].scores[key]);
  }
  // Same bot, same orders, seats swapped: the two sides mirror each other.
  assert.equal(log.playings[0].scores['marge#A'], log.playings[1].scores['marge#B']);
  assert.equal(log.playings[0].scores['marge#B'], log.playings[1].scores['marge#A']);
  assert.equal(log.totals['marge#A'], log.totals['marge#B']);
  assert.equal(log.winnerBotId, null);
  // Asymmetric twins sharing one id: the cheaper side really outscores the other,
  // proving the sides keep separate capacity and score instead of sharing one map.
  const cheap = fixedBot('twin', (s) => 3 * s.size + 4);
  const dear = fixedBot('twin', (s) => 3 * s.size + 5);
  const twins = runSealedBidDuel({ seed: 'arena-7', botA: cheap, botB: dear });
  assert.ok(twins.totals['twin#A'] > twins.totals['twin#B']);
  assert.equal(twins.winnerBotId, 'twin');
  for (const playing of twins.playings) {
    for (const step of playing.steps) {
      assert.ok(step.capacityAfter['twin#A'] >= 0 && step.capacityAfter['twin#B'] >= 0);
    }
  }
});

test('determinism: same seed + bots = identical log and hash; different seed differs', () => {
  const a = runSealedBidDuel({ seed: 'arena-7', botA: getBot('zufall-fix'), botB: getBot('taktik') });
  const b = runSealedBidDuel({ seed: 'arena-7', botA: getBot('zufall-fix'), botB: getBot('taktik') });
  assert.deepEqual(a, b);
  assert.equal(a.hash, b.hash);
  assert.match(a.hash, /^[0-9a-f]{8}$/);
  const c = runSealedBidDuel({ seed: 'arena-8', botA: getBot('zufall-fix'), botB: getBot('taktik') });
  assert.notEqual(c.hash, a.hash);
  assert.notDeepEqual(c.orders, a.orders);
});

test('bot sees only the visible state fields', () => {
  let seen = null;
  const spy = fixedBot('spy', (s) => { seen = Object.keys(s).sort(); return null; });
  runSealedBidDuel({ seed: 'x', botA: spy, botB: getBot('sprint') });
  assert.deepEqual(seen, ['ceiling', 'orderIndex', 'ordersLeft', 'ownCapacity', 'ownScore', 'playing', 'seat', 'size']);
});

test('leaderboard: 6 bots, 15 pairs x 2 seat orders, points 3/1/0, distinct scores', () => {
  const { rows, duels } = runRoundRobinLeaderboard(leagueBots(), 'league');
  assert.equal(rows.length, 6);
  assert.equal(duels.length, 30);
  for (const row of rows) {
    assert.equal(row.played, 10);
    assert.equal(row.wins + row.draws + row.losses, 10);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(row.avgScore > 0);
  }
  const totals = new Set(rows.map((r) => r.totalScore));
  assert.equal(totals.size, 6, 'all six bots score differently');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].points >= rows[i].points);
});

test('version compare: same opponents and seeds, diff and changed orders reported', () => {
  const opponents = ['sprint', 'marge', 'konter'].map(getBot);
  const seeds = ['cmp-1', 'cmp-2', 'cmp-3', 'cmp-4', 'cmp-5'];
  const result = compareBotVersions(getBot('taktik'), getBot('taktik-v2'), opponents, seeds);
  assert.equal(result.matches.length, 15);
  assert.equal(result.scoreDiff, result.y.totalScore - result.x.totalScore);
  assert.ok(result.scoreDiff > 0, 'taktik v2 beats v1 on the fixed compare set');
  assert.ok(result.changedOrders.length > 0);
  for (const changed of result.changedOrders) {
    assert.ok(opponents.some((o) => o.id === changed.opponentId));
    assert.ok(seeds.includes(changed.seed));
    assert.ok(changed.playing === 1 || changed.playing === 2);
    assert.ok(changed.x.outcome !== changed.y.outcome || changed.x.profit !== changed.y.profit);
  }
  const identical = compareBotVersions(getBot('taktik'), getBot('taktik'), opponents, seeds);
  assert.equal(identical.scoreDiff, 0);
  assert.equal(identical.changedOrders.length, 0);
});

test('export/import roundtrip; tampered hash is rejected', () => {
  const log = runSealedBidDuel({ seed: 'arena-7', botA: getBot('marge'), botB: getBot('konter') });
  const text = exportDuelLogJson(log);
  const imported = importDuelLogJson(text);
  assert.deepEqual(imported, log);
  assert.equal(hashDuelLog(imported), log.hash);
  const tampered = JSON.parse(text);
  tampered.totals.marge += 1;
  assert.throws(() => importDuelLogJson(JSON.stringify(tampered)), /hash mismatch/);
  assert.throws(() => importDuelLogJson('{"format":"nope"}'), /not a botarena-duel-v1/);
  assert.throws(() => importDuelLogJson('not json'), /not valid JSON/);
});
