// Our HD rows for the options window, added in memory to the player's own ui/ui_options.inc. Their file is never
// written, and only runtime/hd-options/hd-rows.inc is ours to publish. All or nothing: a file that does not look as
// expected is served unchanged.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

export const OPTIONS_FILE = 'ui/ui_options.inc';
const stop = what => { throw Error('options window: ' + what); };

export function mergeOptions(installed, rowsFile) {
  const text = Buffer.from(installed).toString('latin1'), eol = text.includes('\r\n') ? '\r\n' : '\n', lines = text.replaceAll('\r\n', '\n').split('\n');
  const parts = Buffer.from(rowsFile).toString('latin1').split('\n===\n').map(p => p.replace(/^\n+|\n+$/g, '').split('\n'));
  if (parts.length !== 2) stop('our rows are damaged');
  if (lines.some(l => l.includes("Name='hdPreset'"))) stop('already merged');
  const where = f => lines.flatMap((l, i) => f(l) ? [i] : []);
  let at = where(l => l.includes("comboNextGenPreset='main.comp"));
  if (at.length > 1) stop('preset line found ' + at.length + ' times');
  if (!at.length) at = where(l => l.includes("localPageName='[@ui_opt:page_graphics]'"));
  if (at.length !== 1) stop('graphics page data found ' + at.length + ' times');
  lines.splice(at[0], 0, ...parts[0]);
  const title = where(l => l.includes(':page_graphics</Text>'));
  if (title.length !== 1) stop('graphics title found ' + title.length + ' times');
  let end = title[0]; while (end < title[0] + 40 && lines[end]?.trim() !== '>') end++;
  if (lines[end]?.trim() !== '>') stop('no end of the graphics title');
  const tall = where(l => /ScrollExtent='493,\d+'/.test(l)).filter(i => i >= title[0] && i < end);
  if (tall.length !== 1) stop('list height found ' + tall.length + ' times');
  lines[tall[0]] = lines[tall[0]].replace(/ScrollExtent='493,(\d+)'/, (_, n) => `ScrollExtent='493,${+n + 636}'`);
  lines.splice(end + 1, 0, ...parts[1]);
  return Buffer.from(lines.join(eol), 'latin1');
}

// The copy the client uses when there is no loose file: sku0_client.toc says which archive holds it, and where.
export function readFromToc(folder, name = OPTIONS_FILE, toc = 'sku0_client.toc') {
  const open = file => {
    const fd = openSync(join(folder, file), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)), size = fstatSync(fd).size;
    return { size, close: () => closeSync(fd), read(at, n) {
      if (!(at >= 0 && n >= 0 && at + n <= size && n <= 2 ** 28)) stop('the archive list does not fit');
      const b = Buffer.alloc(n); for (let i = 0; i < n;) { const g = readSync(fd, b, i, n - i, at + i); if (!g) stop('short read'); i += g; } return b; } };
  };
  const unpack = (how, b, n) => { const out = how === 2 ? inflateSync(b, { maxOutputLength: Math.max(n, 1) }) : how === 0 ? b : stop('unknown packing'); if (out.length !== n) stop('wrong size'); return out; };
  const list = open(toc);
  try {
    const h = list.read(0, 36), u = i => h.readUInt32LE(i);
    if (h.toString('latin1', 0, 8) !== ' COT1000') stop('not an archive list');
    const files = u(12), tocSize = u(16), namesSize = u(20), namesFull = u(24), archives = u(28), archivesSize = u(32);
    const trees = list.read(36, archivesSize).toString('latin1').split('\0').slice(0, archives);
    const rows = unpack(h[8], list.read(36 + archivesSize, tocSize), files * 24), names = unpack(h[9], list.read(36 + archivesSize + tocSize, namesSize), namesFull);
    for (let i = 0, at = 0; i < files; i++) {
      const n = rows.readUInt32LE(i * 24 + 8);   // on disk this field is the name's length
      if (n === name.length && names.toString('latin1', at, at + n).toLowerCase() === name) {
        const archive = trees[rows.readUInt16LE(i * 24 + 2)], [offset, length, packed] = [12, 16, 20].map(x => rows.readUInt32LE(i * 24 + x)), how = rows[i * 24];
        if (!/^[A-Za-z0-9_]{1,60}\.tre$/.test(archive ?? '') || !length || length > 4194304) stop('unexpected entry');
        const tre = open(archive); try { return unpack(how, tre.read(offset, how ? packed : length), length); } finally { tre.close(); }
      }
      at += n + 1;
    }
    return null;
  } finally { list.close(); }
}
