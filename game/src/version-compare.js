// Version comparison: version X and version Y face the same opponents on the
// same seeds. Reports score and W/D/L diffs plus every order whose outcome changed.
import { runSealedBidDuel } from './duel-engine.js';

function outcomeFor(log, versionBot, opponent) {
  // Per-order outcome from the version bot's point of view.
  const steps = [];
  for (const playing of log.playings) {
    for (const step of playing.steps) {
      const mine = step.bids.find((b) => b.botId === versionBot.id);
      const outcome = step.winnerBotId === versionBot.id ? 'won'
        : step.winnerBotId === opponent.id ? 'lost' : 'nobody';
      steps.push({
        playing: playing.playing, orderIndex: step.orderIndex,
        bid: mine ? mine.bid : null, outcome,
        profit: outcome === 'won' ? step.profit : 0,
      });
    }
  }
  return steps;
}

export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const side = (bot) => ({ id: bot.id, name: bot.name, version: bot.version || 'v1', totalScore: 0, wins: 0, draws: 0, losses: 0 });
  const x = side(versionX);
  const y = side(versionY);
  const changedOrders = [];
  const matches = [];
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runSealedBidDuel({ seed, botA: versionX, botB: opponent });
      const logY = runSealedBidDuel({ seed, botA: versionY, botB: opponent });
      for (const [tally, log, bot] of [[x, logX, versionX], [y, logY, versionY]]) {
        tally.totalScore += log.totals[bot.id];
        if (log.winnerBotId === null) tally.draws += 1;
        else if (log.winnerBotId === bot.id) tally.wins += 1;
        else tally.losses += 1;
      }
      matches.push({ opponentId: opponent.id, seed, xScore: logX.totals[versionX.id], yScore: logY.totals[versionY.id] });
      const stepsX = outcomeFor(logX, versionX, opponent);
      const stepsY = outcomeFor(logY, versionY, opponent);
      for (let k = 0; k < stepsX.length; k++) {
        if (stepsX[k].outcome !== stepsY[k].outcome || stepsX[k].profit !== stepsY[k].profit) {
          changedOrders.push({
            opponentId: opponent.id, opponentName: opponent.name, seed,
            playing: stepsX[k].playing, orderIndex: stepsX[k].orderIndex,
            x: stepsX[k], y: stepsY[k],
          });
        }
      }
    }
  }
  return {
    x, y,
    scoreDiff: y.totalScore - x.totalScore,
    opponents: opponents.map((o) => ({ id: o.id, name: o.name })),
    seeds: [...seeds], matches, changedOrders,
  };
}
