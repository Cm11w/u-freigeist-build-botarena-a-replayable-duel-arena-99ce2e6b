// Replay log: canonical JSON, a short FNV-1a hash, and export/import with hash validation.
// Same seed + same bots always produce the identical log and the identical hash.

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function exportDuelLogJson(log) {
  return JSON.stringify({ ...log, hash: hashDuelLog(log) }, null, 2);
}

export function importDuelLogJson(text) {
  let log;
  try { log = JSON.parse(text); } catch { throw new Error('import failed: not valid JSON'); }
  if (!log || log.format !== 'botarena-duel-v1') throw new Error('import failed: not a botarena-duel-v1 log');
  if (!Array.isArray(log.orders) || log.orders.length !== 30) throw new Error('import failed: log must carry exactly 30 orders');
  if (!Array.isArray(log.playings) || log.playings.length !== 2) throw new Error('import failed: log must carry exactly 2 playings');
  for (const playing of log.playings) {
    if (!Array.isArray(playing.steps) || playing.steps.length !== 30) {
      throw new Error('import failed: each playing must carry exactly 30 steps');
    }
  }
  const expected = hashDuelLog(log);
  if (log.hash !== expected) throw new Error(`import failed: hash mismatch (log says ${log.hash}, content hashes to ${expected})`);
  return log;
}
