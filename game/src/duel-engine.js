// BotArena sealed-bid duel engine: 30 seeded delivery orders, played twice with seats swapped.
// Rules: cost is 3 per unit; a valid bid is an integer above cost, at or below the ceiling,
// with enough remaining capacity (each bot starts every playing with 24). The lowest valid
// bid wins; ties go to Seat 1 (fixed seat priority, shown in the UI). No valid bid, nobody
// gets the order. The winner spends `size` capacity and earns bid minus cost.
import { hashDuelLog } from './replay-log.js';

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 1;

export function hashSeedString(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mulberry32(seedNumber) {
  let a = seedNumber >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrdersFromSeed(seed) {
  const rng = mulberry32(hashSeedString(`botarena-orders:${seed}`));
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = 1 + Math.floor(rng() * 5);            // 1..5
    const ceiling = 8 + Math.floor(rng() * 21);        // 8..28
    orders.push({ orderIndex: i, size, ceiling, cost: COST_PER_UNIT * size });
  }
  return orders;
}

export function validateBid(bid, order, capacity) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'non-integer' };
  if (bid <= order.cost) return { valid: false, reason: 'at-or-below-cost' };
  if (bid > order.ceiling) return { valid: false, reason: 'above-ceiling' };
  if (capacity < order.size) return { valid: false, reason: 'insufficient-capacity' };
  return { valid: true, reason: 'valid' };
}

export function resolveOrderWinner(entries) {
  const valid = entries.filter((e) => e.valid);
  if (valid.length === 0) return { winnerBotId: null, winnerSeat: null, winnerSide: null, winReason: 'no-valid-bid', profit: 0 };
  const lowest = Math.min(...valid.map((e) => e.bid));
  const tied = valid.filter((e) => e.bid === lowest);
  const winner = tied.find((e) => e.seat === SEAT_PRIORITY) || tied[0];
  return {
    winnerBotId: winner.botId,
    winnerSeat: winner.seat,
    // Internal side ('A'/'B') of the winner: in a self-duel both entries carry the
    // same botId, so only the side tells the two apart. Not written into the log.
    winnerSide: winner.side ?? null,
    winReason: tied.length > 1 ? 'seat-priority-tie' : 'lowest-valid-bid',
    profit: winner.bid - winner.cost,
  };
}

function instantiate(botDef, seed) {
  const bot = typeof botDef.create === 'function' ? botDef.create(seed) : botDef;
  return { id: botDef.id, name: botDef.name, version: botDef.version || 'v1', bid: bot.bid.bind(bot) };
}

export function runSealedBidDuel({ seed, botA, botB }) {
  const a = instantiate(botA, seed);
  const b = instantiate(botB, seed);
  const orders = generateOrdersFromSeed(seed);
  // All bookkeeping is keyed by SIDE ('A'/'B'), never by bot id: in a self-duel
  // both sides share one bot id, and id-keyed maps made them overwrite each
  // other (one shared capacity/score, totals double-counted). The public log
  // maps each side back to its bot id, so a duel between two different bots
  // produces the identical log and hash as before; only a self-duel needs
  // disambiguated public keys (`<id>#A` / `<id>#B`) to record both totals.
  const sides = [{ side: 'A', bot: a }, { side: 'B', bot: b }];
  const publicKey = ({ side, bot }) => (a.id === b.id ? `${bot.id}#${side}` : bot.id);
  const bySide = (values) => Object.fromEntries(sides.map((s) => [publicKey(s), values[s.side]]));
  const totalsBySide = { A: 0, B: 0 };
  const playings = [];
  for (let playing = 1; playing <= 2; playing++) {
    const seat1 = playing === 1 ? sides[0] : sides[1];   // seats swap for the second playing
    const seat2 = playing === 1 ? sides[1] : sides[0];
    const capacity = { A: START_CAPACITY, B: START_CAPACITY };
    const score = { A: 0, B: 0 };
    const steps = [];
    for (const order of orders) {
      const entries = [seat1, seat2].map(({ side, bot }, idx) => {
        const seat = idx + 1;
        // A bot sees only this visible state: never the rival, never future orders.
        const visibleState = {
          orderIndex: order.orderIndex,
          ordersLeft: ORDER_COUNT - order.orderIndex,
          size: order.size,
          ceiling: order.ceiling,
          ownCapacity: capacity[side],
          ownScore: score[side],
          seat,
          playing,
        };
        let bid;
        try { bid = bot.bid(visibleState); } catch { bid = null; }
        if (bid === undefined) bid = null;
        const check = validateBid(bid, order, capacity[side]);
        return { botId: bot.id, side, seat, bid, valid: check.valid, reason: check.reason, cost: order.cost };
      });
      const result = resolveOrderWinner(entries);
      if (result.winnerSide) {
        capacity[result.winnerSide] -= order.size;
        score[result.winnerSide] += result.profit;
      }
      steps.push({
        orderIndex: order.orderIndex, size: order.size, ceiling: order.ceiling, cost: order.cost,
        bids: entries.map(({ botId, seat, bid, valid, reason }) => ({ botId, seat, bid, valid, reason })),
        winnerBotId: result.winnerBotId, winnerSeat: result.winnerSeat,
        winReason: result.winReason, profit: result.profit,
        capacityAfter: bySide(capacity), scoreAfter: bySide(score),
      });
    }
    totalsBySide.A += score.A;
    totalsBySide.B += score.B;
    playings.push({
      playing, seats: { 1: seat1.bot.id, 2: seat2.bot.id }, steps,
      scores: bySide(score), capacities: bySide(capacity),
    });
  }
  const totals = bySide(totalsBySide);
  const winnerBotId = totalsBySide.A === totalsBySide.B ? null : (totalsBySide.A > totalsBySide.B ? a.id : b.id);
  const log = {
    format: 'botarena-duel-v1', seed: String(seed),
    botA: { id: a.id, name: a.name, version: a.version },
    botB: { id: b.id, name: b.name, version: b.version },
    seatPriority: SEAT_PRIORITY, orders, playings, totals, winnerBotId,
  };
  log.hash = hashDuelLog(log);
  return log;
}
