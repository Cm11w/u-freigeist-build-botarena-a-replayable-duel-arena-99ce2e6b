// Round-robin leaderboard: every pair duels twice, once in each seat order
// (each duel itself plays the 30 orders twice with seats swapped).
// League points: win 3, draw 1, loss 0. Rows sort by points, then average score.
import { runSealedBidDuel } from './duel-engine.js';

export function runRoundRobinLeaderboard(bots, baseSeed = 'league') {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, version: bot.version || 'v1',
    played: 0, wins: 0, draws: 0, losses: 0, points: 0, totalScore: 0, avgScore: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const pairings = [
        { botA: bots[i], botB: bots[j], seed: `${baseSeed}-${bots[i].id}-vs-${bots[j].id}` },
        { botA: bots[j], botB: bots[i], seed: `${baseSeed}-${bots[j].id}-vs-${bots[i].id}-return` },
      ];
      for (const pairing of pairings) {
        const log = runSealedBidDuel(pairing);
        duels.push(log);
        for (const bot of [pairing.botA, pairing.botB]) {
          const row = table.get(bot.id);
          row.played += 1;
          row.totalScore += log.totals[bot.id];
          if (log.winnerBotId === null) { row.draws += 1; row.points += 1; }
          else if (log.winnerBotId === bot.id) { row.wins += 1; row.points += 3; }
          else row.losses += 1;
        }
      }
    }
  }
  const rows = [...table.values()];
  for (const row of rows) row.avgScore = row.played ? row.totalScore / row.played : 0;
  rows.sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || y.wins - x.wins || x.name.localeCompare(y.name));
  rows.forEach((row, index) => { row.rank = index + 1; });
  return { rows, duels, baseSeed };
}
