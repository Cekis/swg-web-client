// HD files that arrive while the game runs: passes the client's requests to the gateway and marks finished files.
// The game thread never waits for this. A mark is only ever set, never taken back.
const URL_ = '/native/hd/files';
export function bindHdFiles(m, rows) {
  if (!Array.isArray(rows) || !rows.length || typeof m._swg_hd_add !== 'function') return null;
  // The 64-bit build wraps only some exports, so malloc may give a Number where these want a BigInt.
  const ring = m._swg_hd_wanted(), ptr = p => typeof ring === 'bigint' ? BigInt(p) : Number(p);
  const packs = [];
  for (const { name, files } of rows) {
    const p = m._malloc(name.length + 1), at = Number(p);
    for (let i = 0; i < name.length; i++) m.HEAPU8[at + i] = name.charCodeAt(i);
    m.HEAPU8[at + name.length] = 0;
    const n = m._swg_hd_add(ptr(p), files); m._free(p);
    if (n !== packs.length) throw Error('cannot register HD pack ' + name);
    packs.push(Number(m._swg_hd_ready(n)));
  }
  return { packs, ring: Number(ring), on: Number(m._swg_hd_on()) };
}
export function runHdFiles(m, bound, { every = 250, fetcher = (...a) => fetch(...a), onState } = {}) {
  let pending = [], seen = 0, serial = 0, busy = false, stopped = false; const stats = { asked: 0, marked: 0, lost: 0, errors: 0 };
  const words = () => new Uint32Array(m.HEAPU8.buffer);
  async function turn() {
    if (busy || stopped) return; busy = true;
    try {
      for (let more = true; more && !stopped;) {
        const w = words(), ring = bound.ring / 4, next = Atomics.load(w, ring), list = pending;
        if (((next - seen) >>> 0) > 65536) { stats.lost += ((next - seen) >>> 0) - 65536; seen = (next - 65536) >>> 0; }
        while (seen !== next && list.length < 8192) {
          const v = Atomics.exchange(w, ring + 1 + seen % 65536, 0);
          if (!v) break;                       // being written right now: next turn
          list.push(v - 1); seen = (seen + 1) >>> 0;
        }
        const r = await fetcher(URL_ + '?since=' + serial, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SWG-HD': '1' }, body: JSON.stringify(list) });
        if (!r.ok) throw Error('HD files');
        const j = await r.json(), now = words(); stats.asked += list.length;
        for (const k of j.files) { Atomics.or(now, bound.packs[k >>> 20] / 4 + ((k & 0xfffff) >>> 5), 1 << (k & 31)); stats.marked++; }
        pending = []; serial = j.serial; more = j.more || seen !== next; onState?.(j.state, stats);
      }
    } catch { stats.errors++; } finally { busy = false; }
  }
  const timer = setInterval(turn, every); turn();
  // HIDDEN-05: a hidden page's timer may come once a minute; the game thread's tick (library_swg_frame.js) asks as well.
  const ticks = m.swgPageTick ??= []; ticks.push(turn);
  return { stats, turn, stop() { stopped = true; clearInterval(timer); if (ticks.includes(turn)) ticks.splice(ticks.indexOf(turn), 1); } };
}
