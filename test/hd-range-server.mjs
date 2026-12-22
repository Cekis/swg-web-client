// A stand-in for the release host on this machine: serves a folder with range requests, a delay per answer and one
// shared speed cap. `node range-server.mjs DIR TAG PORT MBIT DELAY_MS [LOG]`, or serve({...}) from a test.
import { createServer } from 'node:http';
import { createReadStream, statSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
export function serve({ dir, tag, port = 0, mbit = 0, delay = 0, log, hook }) {
  const stats = { requests: 0, bytes: 0, status: {} }; let free = 0; const rate = mbit * 1e6 / 8 / 1000;
  const server = createServer(async (req, res) => {
    const done = (s, h = {}, b) => { stats.status[s] = (stats.status[s] ?? 0) + 1; res.writeHead(s, h); res.end(b); };
    stats.requests++; const m = /^\/([\w.-]+)\/(akilleez_hd_\w+\.(?:tre|recipe))$/.exec(req.url), r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    if (hook && await hook(req, res, stats, done)) return;
    if (!m || ![tag].flat().includes(m[1])) return done(404);
    let size; try { size = statSync(join(dir, m[2])).size; } catch { return done(404); }
    if (!r || +r[1] > +r[2] || +r[1] >= size) return done(416);
    const a = +r[1], b = Math.min(+r[2], size - 1);
    if (delay) await new Promise(f => setTimeout(f, delay));
    stats.status[206] = (stats.status[206] ?? 0) + 1; if (log) appendFileSync(log, `${Date.now()}\t${m[2]}\t${a}\t${b}\n`);
    res.writeHead(206, { 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' });
    for await (const c of createReadStream(join(dir, m[2]), { start: a, end: b, highWaterMark: 16384 })) {
      if (res.destroyed) return;
      if (rate) { const now = performance.now(); free = Math.max(free, now) + c.length / rate; if (free - now > 2) await new Promise(f => setTimeout(f, free - now)); }
      stats.bytes += c.length; if (!res.write(c)) await new Promise(f => { res.once('drain', f); res.once('close', f); });
    }
    res.end();
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ server, stats, port: server.address().port, base: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); return new Promise(f => server.close(f)); } })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, tag, port, mbit, delay, log] = process.argv.slice(2);
  const s = await serve({ dir, tag, port: +port, mbit: +mbit, delay: +delay, log }); console.log('serving', s.base, mbit, 'Mbit/s', delay, 'ms');
  setInterval(() => console.log(JSON.stringify(s.stats)), 30000).unref();
}
