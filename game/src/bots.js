// The bot registry. Every bot is deterministic and sees only the visible state:
// { orderIndex, ordersLeft, size, ceiling, ownCapacity, ownScore, seat, playing }.
// A bot returns an integer bid (valid only above cost 3*size, at or below ceiling,
// with capacity >= size) or null to pass. Register your own with registerBot().
import { hashSeedString, mulberry32 } from './duel-engine.js';

export const BOT_INTERFACE = `// A BotArena bot: return an integer bid, or null to pass.
// Valid bid: integer, > cost (3*size), <= ceiling, ownCapacity >= size.
// Lowest valid bid wins; a tie goes to Seat 1. Winner earns bid - cost.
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
// Then register it (see the Developer screen):
// registerBot({ id: 'my-bot', name: 'MyBot', version: 'v1',
//   description: 'Bids cost + 2.', create: createMyBot });`;

const cost = (s) => 3 * s.size;
const canBid = (s, bid) => s.ownCapacity >= s.size && bid > cost(s) && bid <= s.ceiling;

// Sprint: volume first, bids cost + 1 on everything it can carry.
export function createSprintBot() {
  return { bid(s) { const b = cost(s) + 1; return canBid(s, b) ? b : null; } };
}
// Sprint v2: still fast, but charges more on big orders and skips fat orders
// whose ceiling leaves too little margin for the capacity they eat.
export function createSprintV2Bot() {
  return {
    bid(s) {
      if (s.size >= 4 && s.ceiling - cost(s) < 6) return null;
      const b = cost(s) + (s.size >= 3 ? 3 : 2);
      return canBid(s, b) ? b : null;
    },
  };
}
// Marge: margin first, asks a fat markup and accepts losing thin orders.
export function createMargeBot() {
  return {
    bid(s) {
      const b = Math.min(s.ceiling, cost(s) + Math.max(4, s.size * 2));
      return canBid(s, b) && b - cost(s) >= 3 ? b : null;
    },
  };
}
// Taktik: adaptive. Guards capacity when orders are plentiful, spends it late,
// and passes thin margins while capacity is scarce.
export function createTaktikBot() {
  return {
    bid(s) {
      const marginRoom = s.ceiling - cost(s);
      if (marginRoom < 1) return null;
      const scarce = s.ownCapacity < s.ordersLeft * 0.8;
      if (scarce && marginRoom < 4 && s.ordersLeft > 5) return null;
      let markup = 2;
      if (s.ordersLeft <= 5 || s.ownCapacity >= s.ordersLeft * 1.6) markup = 1;
      if (scarce && s.size >= 4) markup = 4;
      const b = cost(s) + markup;
      return canBid(s, b) ? b : null;
    },
  };
}
// Taktik v2: learned the exchange. Capacity is the scarce asset, so it passes
// thin ceilings early, charges a size-scaled markup, and only drops to cost + 1
// in the endgame when leftover capacity would otherwise expire worthless.
export function createTaktikV2Bot() {
  return {
    bid(s) {
      const marginRoom = s.ceiling - cost(s);
      if (marginRoom < 5 && s.ordersLeft > 8) return null;
      let markup = Math.max(3, s.size + 2);
      if (s.ordersLeft <= 5) markup = 1;
      else if (s.ownCapacity >= s.ordersLeft * 1.6) markup = 2;
      const b = Math.min(s.ceiling, cost(s) + markup);
      return canBid(s, b) ? b : null;
    },
  };
}
// Zufall-fix: seeded pseudo-random, fixed per seed + bot + playing + order.
// The same seed always replays the same "random" bids.
export function createZufallFixBot(seed = 'arena') {
  return {
    bid(s) {
      const rng = mulberry32(hashSeedString(`zufall-fix:${seed}:${s.playing}:${s.orderIndex}`));
      const roll = rng();
      if (roll < 0.15) return null;
      const room = s.ceiling - cost(s);
      if (room < 1) return null;
      const b = cost(s) + 1 + Math.floor(rng() * room);
      return canBid(s, b) ? b : null;
    },
  };
}
// Ledger: expected-value threshold. Only bids when the ceiling leaves real profit,
// then asks a fixed healthy markup; thin orders are left on the table.
export function createLedgerBot() {
  return {
    bid(s) {
      const needed = s.size >= 4 ? 6 : 4;
      if (s.ceiling - cost(s) < needed) return null;
      const b = cost(s) + needed - 1;
      return canBid(s, b) ? b : null;
    },
  };
}
// Konter: undercuts the ceiling hard (ceiling - 6) but never below a minimum margin.
export function createKonterBot() {
  return {
    bid(s) {
      if (s.ceiling - cost(s) < 2) return null;
      const b = Math.max(cost(s) + 2, s.ceiling - 6);
      return canBid(s, b) ? b : null;
    },
  };
}

const registry = new Map();
export function registerBot(definition) {
  if (!definition || !definition.id || typeof definition.create !== 'function') {
    throw new Error('registerBot needs { id, name, version, description, create(seed) }');
  }
  registry.set(definition.id, { version: 'v1', description: '', ...definition });
  return registry.get(definition.id);
}
export function listBots() { return [...registry.values()]; }
export function getBot(id) { return registry.get(id); }

registerBot({ id: 'sprint', name: 'Sprint', version: 'v1', description: 'Volume: bids cost + 1 on everything it can carry.', create: createSprintBot });
registerBot({ id: 'marge', name: 'Marge', version: 'v1', description: 'Margin first: fat markup, happily loses thin orders.', create: createMargeBot });
registerBot({ id: 'taktik', name: 'Taktik', version: 'v1', description: 'Adaptive: guards scarce capacity, spends it late, passes thin margins.', create: createTaktikBot });
registerBot({ id: 'zufall-fix', name: 'Zufall-fix', version: 'v1', description: 'Seeded pseudo-random bids, fixed per seed, playing and order.', create: createZufallFixBot });
registerBot({ id: 'ledger', name: 'Ledger', version: 'v1', description: 'Expected-value threshold: only bids when real profit is on the table.', create: createLedgerBot });
registerBot({ id: 'konter', name: 'Konter', version: 'v1', description: 'Undercuts the ceiling hard, never below a minimum margin.', create: createKonterBot });
// Version variants for the version-comparison screen (not in the 6-bot league).
registerBot({ id: 'taktik-v2', name: 'Taktik', version: 'v2', description: 'Passes thin ceilings early, size-scaled markup, cost + 1 endgame.', create: createTaktikV2Bot });
registerBot({ id: 'sprint-v2', name: 'Sprint', version: 'v2', description: 'Fast, but charges more on big orders and skips low-margin fat orders.', create: createSprintV2Bot });

export const LEAGUE_BOT_IDS = ['sprint', 'marge', 'taktik', 'zufall-fix', 'ledger', 'konter'];
export function leagueBots() { return LEAGUE_BOT_IDS.map(getBot); }
