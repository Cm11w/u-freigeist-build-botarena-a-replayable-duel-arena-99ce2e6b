// BotArena screens: Arena live, Replay, Leaderboard, Version comparison, Developer.
// Every number on every screen comes from the real engine in duel-engine.js;
// the same seed + bots always replay the identical log and hash. No network, no eval.
import { runSealedBidDuel, START_CAPACITY } from './duel-engine.js';
import { BOT_INTERFACE, getBot, leagueBots, listBots } from './bots.js';
import { exportDuelLogJson, importDuelLogJson } from './replay-log.js';
import { runRoundRobinLeaderboard } from './leaderboard.js';
import { compareBotVersions } from './version-compare.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const state = {
  screen: ['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(shot) ? shot : 'arena',
  arena: { botA: 'marge', botB: 'konter', seed: 'arena-7', cursor: shot === 'arena' ? 16 : 0, playing: false, timer: null },
  replay: { botA: 'taktik', botB: 'konter', seed: 'arena-7', cursor: shot === 'replay' ? 34 : 0, importedLog: null },
  compare: { x: 'taktik', y: 'taktik-v2' },
  devStatus: '', devError: false,
};
state.arena.log = duelFor(state.arena);
state.replay.log = duelFor(state.replay);

function duelFor(cfg) {
  return runSealedBidDuel({ seed: cfg.seed || 'arena-7', botA: getBot(cfg.botA), botB: getBot(cfg.botB) });
}
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function botOptions(selected, bots = listBots()) {
  return bots.map((b) => `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${esc(b.name)} ${esc(b.version)}</option>`).join('');
}
function header() {
  const tabs = [['arena', 'ARENA'], ['replay', 'REPLAY'], ['leaderboard', 'LEADERBOARD'], ['compare', 'VERSIONS'], ['developer', 'DEVELOPER']];
  return `<header>
    <div><h1>BOTARENA</h1><div class="subtitle">SEALED-BID EXCHANGE</div></div>
    <div class="counts">6 BOTS x 15 PAIRS x 2 SEAT ORDERS<br>x 30 ORDERS x 2 PLAYINGS</div>
  </header>
  <nav>${tabs.map(([id, label]) => `<button data-screen="${id}" class="${state.screen === id ? 'active' : ''}">${label}</button>`).join('')}</nav>`;
}
function footer() {
  return `<footer>Deterministic: same seed + same bots = identical log and hash. Seat priority on a tie: Seat 1, always. Fully offline, no network requests.</footer>`;
}
function stepAt(log, cursor) {
  const playing = Math.floor(cursor / 30) + 1;
  return { playing, step: log.playings[playing - 1].steps[cursor % 30] };
}
function whyText(log, step) {
  const name = (id) => (log.botA.id === id ? log.botA.name : log.botB.name);
  const parts = step.bids.map((b) => {
    if (b.reason === 'pass') return `${name(b.botId)} passed`;
    if (!b.valid) return `${name(b.botId)} bid ${b.bid} invalid (${b.reason})`;
    return `${name(b.botId)} bid ${b.bid}`;
  });
  let verdict;
  if (step.winReason === 'lowest-valid-bid') verdict = `${name(step.winnerBotId)} wins: lowest valid bid, earns ${step.profit}`;
  else if (step.winReason === 'seat-priority-tie') verdict = `Tie at ${step.bids.find((b) => b.botId === step.winnerBotId).bid}: Seat 1 priority, ${name(step.winnerBotId)} wins, earns ${step.profit}`;
  else verdict = 'No valid bid: the order goes to nobody';
  return `${parts.join(' · ')}. ${verdict}.`;
}
// Sides, not bot ids: in a self-duel both cards carry the same bot id, and the
// log records that duel under `<id>#A` / `<id>#B` keys (see duel-engine.js).
function sideKey(log, side) {
  const bot = side === 'A' ? log.botA : log.botB;
  return log.botA.id === log.botB.id ? `${bot.id}#${side}` : bot.id;
}
function seatSides(playing) {
  // Card descriptors in seat order for a playing (seats swap in playing 2).
  return playing === 1
    ? [{ side: 'A', seat: 1 }, { side: 'B', seat: 2 }]
    : [{ side: 'B', seat: 1 }, { side: 'A', seat: 2 }];
}
function bidCard(log, step, { side, seat }, colour) {
  const meta = side === 'A' ? log.botA : log.botB;
  const def = getBot(meta.id);
  const entry = step.bids.find((b) => b.seat === seat);
  const capacity = step.capacityAfter[sideKey(log, side)];
  const pips = Array.from({ length: START_CAPACITY }, (_, i) => `<span class="pip${i < capacity ? ' full' : ''}"></span>`).join('');
  const bidHtml = entry.bid === null ? 'PASS' : entry.bid;
  const metaLine = entry.bid === null
    ? 'no bid this order'
    : entry.valid
      ? `cost ${step.cost} · margin +${entry.bid - step.cost}`
      : `<span class="invalid">INVALID: ${esc(entry.reason)}</span>`;
  return `<section class="bid-card ${colour}">
    ${step.winnerSeat === seat ? '<div class="stamp">WINNER</div>' : ''}
    <div class="seat">SEAT ${entry.seat}${entry.seat === 1 ? ' · TIE PRIORITY' : ''}</div>
    <div class="bot-name">${esc(meta.name)} <small>${esc(meta.version)}</small></div>
    <div class="bot-desc">${esc(def ? def.description : '')}</div>
    <div class="bid-label">SEALED BID</div>
    <div class="bid-value">${bidHtml}</div>
    <div class="bid-meta">${metaLine}</div>
    <div class="pips">${pips}</div>
    <div class="score-row"><span>CAPACITY ${capacity}/${START_CAPACITY}</span><span>SCORE <span class="score">${step.scoreAfter[sideKey(log, side)]}</span></span></div>
  </section>`;
}
function ticket(log, playing, step) {
  return `<section class="ticket">
    <div class="order-no">ORDER ${step.orderIndex + 1}/30</div>
    <div class="size-boxes">${'▦'.repeat(step.size)}</div>
    <div class="nums">SIZE ${step.size} · CEILING ${step.ceiling}<br>COST ${step.cost} (3/unit)</div>
    <div class="nums">PLAYING ${playing}/2${playing === 2 ? ' · SEATS SWAPPED' : ''}</div>
    <div class="why">WHY: ${esc(whyText(log, step))}</div>
  </section>`;
}
function ribbons(log, cursor) {
  return log.playings.map((playing) => {
    const cells = playing.steps.map((step) => {
      // Winner by side (seat + playing), so a self-duel still colours both sides.
      const aSeat = playing.playing === 1 ? 1 : 2;
      const cls = step.winnerSeat === null ? 'win-none' : step.winnerSeat === aSeat ? 'win-a' : 'win-b';
      const globalIndex = (playing.playing - 1) * 30 + step.orderIndex;
      const revealed = globalIndex <= cursor;
      return `<span class="cell ${revealed ? cls : ''}${globalIndex === cursor ? ' current' : ''}">${step.orderIndex + 1}</span>`;
    }).join('');
    return `<div class="ribbon-row"><span class="ribbon-label">PLAYING ${playing.playing}</span><div class="ribbon">${cells}</div></div>`;
  }).join('');
}
const RULE_LINE = 'LOWEST VALID BID WINS · TIE: SEAT 1 · WINNER EARNS BID − COST (3/UNIT) · NO VALID BID = NOBODY';

export function renderArenaScreen() {
  const cfg = state.arena;
  const { playing, step } = stepAt(cfg.log, cfg.cursor);
  const seatOrder = seatSides(playing);
  app.innerHTML = `${header()}
  <div class="controls">
    <label>BOT A <select id="arena-a">${botOptions(cfg.botA)}</select></label>
    <label>BOT B <select id="arena-b">${botOptions(cfg.botB)}</select></label>
    <label>SEED <input type="text" id="arena-seed" value="${esc(cfg.seed)}" size="12"></label>
    <button class="btn" id="arena-open">OPEN DUEL</button>
    <button class="btn" id="arena-back">◀ STEP BACK</button>
    <button class="btn" id="arena-play">${cfg.playing ? '❚❚ PAUSE' : '▶ PLAY'}</button>
    <button class="btn" id="arena-fwd">STEP ▶</button>
    <span>PLAYING ${playing}/2 · ORDER ${step.orderIndex + 1}/30</span>
  </div>
  <div class="arena-grid">
    ${bidCard(cfg.log, step, seatOrder[0], 'amber')}
    ${ticket(cfg.log, playing, step)}
    ${bidCard(cfg.log, step, seatOrder[1], 'teal')}
  </div>
  <div class="rule">${RULE_LINE}</div>
  ${ribbons(cfg.log, cfg.cursor)}
  <div class="seedhash long">SEED ${esc(cfg.log.seed)} · HASH <span class="hash">${cfg.log.hash}</span> · FINAL TOTAL (BOTH PLAYINGS) ${esc(cfg.log.botA.name)} ${cfg.log.totals[sideKey(cfg.log, 'A')]} - ${cfg.log.totals[sideKey(cfg.log, 'B')]} ${esc(cfg.log.botB.name)}</div>
  ${footer()}`;
  wireNav();
  const reopen = () => {
    cfg.botA = document.getElementById('arena-a').value;
    cfg.botB = document.getElementById('arena-b').value;
    cfg.seed = document.getElementById('arena-seed').value.trim() || 'arena-7';
    cfg.log = duelFor(cfg); cfg.cursor = 0; stopArena(); renderArenaScreen();
  };
  document.getElementById('arena-open').onclick = reopen;
  document.getElementById('arena-back').onclick = () => { stopArena(); cfg.cursor = Math.max(0, cfg.cursor - 1); renderArenaScreen(); };
  document.getElementById('arena-fwd').onclick = () => { stopArena(); cfg.cursor = Math.min(59, cfg.cursor + 1); renderArenaScreen(); };
  document.getElementById('arena-play').onclick = () => {
    if (cfg.playing) { stopArena(); renderArenaScreen(); return; }
    if (cfg.cursor >= 59) cfg.cursor = 0;
    cfg.playing = true;
    cfg.timer = setInterval(() => {
      if (cfg.cursor >= 59) { stopArena(); renderArenaScreen(); return; }
      cfg.cursor += 1; renderArenaScreen();
    }, 900);
    renderArenaScreen();
  };
}
function stopArena() {
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null; state.arena.playing = false;
}

export function renderReplayScreen() {
  const cfg = state.replay;
  const log = cfg.importedLog || cfg.log;
  const { playing, step } = stepAt(log, cfg.cursor);
  const seatOrder = seatSides(playing);
  app.innerHTML = `${header()}
  <div class="controls">
    <label>BOT A <select id="replay-a">${botOptions(cfg.botA)}</select></label>
    <label>BOT B <select id="replay-b">${botOptions(cfg.botB)}</select></label>
    <label>SEED <input type="text" id="replay-seed" value="${esc(cfg.seed)}" size="12"></label>
    <button class="btn" id="replay-open">OPEN REPLAY</button>
    <button class="btn" id="replay-back">◀ STEP BACK</button>
    <button class="btn" id="replay-fwd">STEP ▶</button>
    <span>PLAYING ${playing}/2 · ORDER ${step.orderIndex + 1}/30${cfg.importedLog ? ' · IMPORTED LOG' : ''}</span>
  </div>
  <div class="arena-grid">
    ${bidCard(log, step, seatOrder[0], 'amber')}
    ${ticket(log, playing, step)}
    ${bidCard(log, step, seatOrder[1], 'teal')}
  </div>
  <div class="rule">${RULE_LINE}</div>
  ${ribbons(log, cfg.cursor)}
  <div class="seedhash big">SEED ${esc(log.seed)} · HASH <span class="hash">${log.hash}</span></div>
  ${footer()}`;
  wireNav();
  document.getElementById('replay-open').onclick = () => {
    cfg.botA = document.getElementById('replay-a').value;
    cfg.botB = document.getElementById('replay-b').value;
    cfg.seed = document.getElementById('replay-seed').value.trim() || 'arena-7';
    cfg.importedLog = null; cfg.log = duelFor(cfg); cfg.cursor = 0; renderReplayScreen();
  };
  document.getElementById('replay-back').onclick = () => { cfg.cursor = Math.max(0, cfg.cursor - 1); renderReplayScreen(); };
  document.getElementById('replay-fwd').onclick = () => { cfg.cursor = Math.min(59, cfg.cursor + 1); renderReplayScreen(); };
}

export function renderLeaderboardScreen() {
  const { rows, duels } = runRoundRobinLeaderboard(leagueBots(), 'league');
  app.innerHTML = `${header()}
  <div class="note">ROUND-ROBIN LEAGUE · 6 BOTS · 15 PAIRS x 2 SEAT ORDERS = ${duels.length} DUELS · EACH DUEL: 30 ORDERS x 2 PLAYINGS · WIN 3 PTS · DRAW 1 PT</div>
  <table class="league">
    <tr><th>#</th><th style="text-align:left">BOT</th><th>W</th><th>D</th><th>L</th><th>POINTS</th><th>AVG SCORE</th></tr>
    ${rows.map((r) => `<tr><td>${r.rank}</td><td class="bot">${esc(r.name)} <small>${esc(r.version)}</small></td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.points}</td><td>${r.avgScore.toFixed(1)}</td></tr>`).join('')}
  </table>
  <div class="sort-note">sorted by league points, then avg score</div>
  <div class="rule">${RULE_LINE}</div>
  <div class="seedhash">LEAGUE SEED league · EVERY DUEL REPLAYABLE FROM ITS SEED + HASH</div>
  ${footer()}`;
  wireNav();
}

export function renderVersionCompareScreen() {
  const cfg = state.compare;
  const opponents = ['sprint', 'marge', 'konter'].map(getBot);
  const seeds = ['cmp-1', 'cmp-2', 'cmp-3', 'cmp-4', 'cmp-5'];
  const result = compareBotVersions(getBot(cfg.x), getBot(cfg.y), opponents, seeds);
  const card = (side, cls, label) => `<section class="version-card ${cls}">
    <div class="seat">${label}</div>
    <div class="bot-name">${esc(side.name)} ${esc(side.version)}</div>
    <div class="total">${side.totalScore}</div>
    <div class="bid-meta">TOTAL SCORE · W ${side.wins} · D ${side.draws} · L ${side.losses}</div>
  </section>`;
  const outcomePhrase = (side, o) =>
    `${esc(side.name)} ${esc(side.version)}: ${o.outcome === 'nobody' ? 'nobody won' : o.outcome} (bid ${o.bid === null ? 'PASS' : o.bid}, +${o.profit})`;
  const changed = result.changedOrders.slice(0, 10).map((c) =>
    `${esc(c.opponentName)} · seed ${esc(c.seed)} · playing ${c.playing} order ${c.orderIndex + 1}: ${outcomePhrase(result.x, c.x)} → ${outcomePhrase(result.y, c.y)}`
  ).join('<br>');
  app.innerHTML = `${header()}
  <div class="controls">
    <label>VERSION X <select id="cmp-x">${botOptions(cfg.x)}</select></label>
    <label>VERSION Y <select id="cmp-y">${botOptions(cfg.y)}</select></label>
    <span>SAME 3 OPPONENTS (Sprint · Marge · Konter) · SAME 5 SEEDS (cmp-1…cmp-5) · 15 DUELS EACH</span>
  </div>
  <div class="compare-grid">
    ${card(result.x, 'x', 'VERSION X')}
    <section class="diff-box">
      <div class="seat">SCORE DIFF Y − X</div>
      <div class="diff">${result.scoreDiff >= 0 ? '+' : ''}${result.scoreDiff}</div>
      <div class="bid-meta">${result.changedOrders.length} ORDERS CHANGED OUTCOME<br>OF ${opponents.length * seeds.length * 60} ORDERS PLAYED</div>
    </section>
    ${card(result.y, 'y', 'VERSION Y')}
  </div>
  <div class="changed">CHANGED ORDERS (first ${Math.min(10, result.changedOrders.length)} of ${result.changedOrders.length}):<br>${changed || 'none — the two versions play identically'}</div>
  ${footer()}`;
  wireNav();
  document.getElementById('cmp-x').onchange = (e) => { cfg.x = e.target.value; renderVersionCompareScreen(); };
  document.getElementById('cmp-y').onchange = (e) => { cfg.y = e.target.value; renderVersionCompareScreen(); };
}

export function renderDeveloperScreen() {
  const log = state.arena.log;
  app.innerHTML = `${header()}
  <div class="dev-grid">
    <section>
      <h2>BOT INTERFACE</h2>
      <pre class="code">${esc(BOT_INTERFACE)}</pre>
      <p>Visible state only: <code>orderIndex, ordersLeft, size, ceiling, ownCapacity, ownScore, seat, playing</code>.
      A bot never sees the rival bid or future orders. Bots must be deterministic: derive any
      pseudo-randomness from the seed passed to <code>create(seed)</code>, like Zufall-fix does.
      Register with <code>registerBot({ id, name, version, description, create })</code> in
      <code>game/src/bots.js</code> and it joins every screen. No eval, no network.</p>
      <h2>REGISTERED BOTS</h2>
      <div class="changed">${listBots().map((b) => `${esc(b.name)} ${esc(b.version)} — ${esc(b.description)}`).join('<br>')}</div>
    </section>
    <section>
      <h2>EXPORT DUEL LOG (JSON)</h2>
      <p>Current arena duel: seed <b>${esc(log.seed)}</b> · hash <b>${log.hash}</b></p>
      <textarea id="dev-export" readonly>${esc(exportDuelLogJson(log))}</textarea>
      <div class="controls"><button class="btn" id="dev-download">DOWNLOAD JSON</button></div>
      <h2>IMPORT DUEL LOG</h2>
      <textarea id="dev-import" placeholder="Paste an exported botarena-duel-v1 JSON log here"></textarea>
      <div class="controls">
        <input type="file" id="dev-file" accept=".json,application/json">
        <button class="btn" id="dev-import-btn">IMPORT + OPEN IN REPLAY</button>
      </div>
      <div class="status${state.devError ? ' err' : ''}">${esc(state.devStatus)}</div>
      <p>Import validates the format and recomputes the FNV-1a hash; a tampered or
      truncated log is rejected with the mismatch shown.</p>
    </section>
  </div>
  ${footer()}`;
  wireNav();
  document.getElementById('dev-download').onclick = () => {
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-${log.seed}-${log.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const doImport = (text) => {
    try {
      const imported = importDuelLogJson(text);
      state.replay.importedLog = imported;
      state.replay.cursor = 0;
      state.devStatus = `Imported seed ${imported.seed} · hash ${imported.hash} verified. Opening in Replay.`;
      state.devError = false;
      state.screen = 'replay';
      renderReplayScreen();
    } catch (err) {
      state.devStatus = err.message;
      state.devError = true;
      renderDeveloperScreen();
    }
  };
  document.getElementById('dev-import-btn').onclick = () => doImport(document.getElementById('dev-import').value);
  document.getElementById('dev-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (file) doImport(await file.text());
  };
}

function wireNav() {
  app.querySelectorAll('nav button').forEach((button) => {
    button.onclick = () => {
      stopArena();
      state.screen = button.dataset.screen;
      render();
    };
  });
}
function render() {
  ({ arena: renderArenaScreen, replay: renderReplayScreen, leaderboard: renderLeaderboardScreen,
     compare: renderVersionCompareScreen, developer: renderDeveloperScreen })[state.screen]();
}
render();
