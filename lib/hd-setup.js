// HD for players who have only their own game: the shipped file list, the download cache, our option rows, and the
// packs that are built from a recipe and the player's own archives: a small one ships with us, large ones are downloaded. All of it is optional: without the
// list the client simply starts on the original files.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from './hd-index.js';
import { createHdStream } from './hd-stream.js';
import { buildAside } from './hd-build-worker.js';
import { recipes as recipeCatalog } from './hd-release.js';

const recipeOf = name => name.replace(/\.tre$/, '.recipe');
export function createHd({ dir = fileURLToPath(new URL('../hd/', import.meta.url)), cacheDir, limit = Number.MAX_SAFE_INTEGER, warn = m => console.warn(m), build = buildAside, recipes = recipeCatalog, ...more }) {
  const optional = f => { try { return readFileSync(join(dir, f)); } catch (e) { if (e.code !== 'ENOENT') warn('HD: ' + f + ' could not be read'); return null; } };
  const optionRows = optional('options.inc'), hdSettings = optional('remaster_gfx.cfg'), list = (recipes.published ? optional('list-recipes.bin') : null) ?? optional('list.bin');
  if (!list) return { hdStream: null, optionRows, hdSettings };
  let index; try { index = readIndex(list); } catch { warn('HD: the file list is damaged; the game uses the original files'); return { hdStream: null, optionRows, hdSettings }; }
  const fetched = new Set(index.recipes.map(r => index.packs[r.builds].name));   // packs whose recipe is downloaded first
  const localPacks = index.packs.map(p => p.name).filter(n => fetched.has(n) || existsSync(join(dir, recipeOf(n))));
  const hdStream = createHdStream({ index, cacheDir, localPacks, limit, recipeReady: () => { if (last) hdStream.prepare(last); }, ...more });
  // Built once into our cache folder, never into the game folder. The player's game files need not be the usual ones: what
  // cannot be built from them is left out and stays original, and the set is complete without it. left-out remembers
  // which packs were built as far as this list and this game allow; the next start of the server tries them again.
  const mark = join(cacheDir, 'left-out'), names = new Map();   // pack -> the game it was built from
  try { const m = JSON.parse(readFileSync(mark, 'utf8')); if (m.list === index.id) for (const n of localPacks) if (typeof m.packs[n] === 'string') names.set(n, m.packs[n]); } catch {}
  hdStream.leaveOut(names);
  const said = list => list.slice(0, 5).join(', ') + (list.length > 5 ? ' and ' + (list.length - 5) + ' more' : '');
  // The game's archives as they are now. A large pack that lacks files is built again only after these changed.
  const archives = folder => {
    try {
      const rows = readdirSync(folder).filter(n => /\.(tre|toc)$/i.test(n)).sort().map(n => { const st = statSync(join(folder, n)); return [n, st.size, st.mtimeMs]; });
      return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    } catch { return ''; }
  };
  async function make(name, folder, game, again = true) {
    const out = join(cacheDir, 'built'); mkdirSync(out, { recursive: true });
    let lacking = [];
    try {
      const made = await build({ recipe: hdStream.recipePieces(name) ?? join(dir, recipeOf(name)), client: folder, out, enabled: true });
      lacking = [...(made.originals?.missing ?? []), ...(made.originals?.different ?? [])];
      await hdStream.addLocal(name, made.path);
    } catch (error) {
      if (error?.code === 'exists' && again) { rmSync(join(out, name), { force: true }); return make(name, folder, game, false); }
      if (!['missing', 'different'].includes(error?.code)) throw error;
      lacking = error.files ?? [];   // nothing in this pack can be built
    }
    const n = hdStream.localMissing(name);
    if (fetched.has(name)) {   // large: only the checked files stay, and the recipe while something is left out
      for (const f of [name, name + '.partial.json']) await rm(join(out, f), { force: true });
      if (!n) await hdStream.recipeUsed(name);
    }
    n ? names.set(name, game) : names.delete(name);
    // Names inside the game archives only, never the player's folder.
    if (n) warn('HD: ' + n + ' files of ' + name + ' are left out; missing or different in this game: ' + (said(lacking) || 'nothing, the recipe does not fit the list'));
  }
  // Builds what can be built now, one pack after the other: those with their recipe here, and the large ones as soon as
  // their recipe is downloaded, unless the player paused. Each once per folder; after an error the next start tries again.
  let last = null, running = null, busy = false; const tried = new Set();
  hdStream.prepare = folder => {
    if (folder !== last) { last = folder; tried.clear(); }
    const now = archives(folder), next = () => localPacks.find(n => !tried.has(n) && hdStream.localMissing(n) &&
      (!fetched.has(n) || hdStream.choice() === 'on' && hdStream.recipePieces(n) && !(now && names.get(n) === now)));
    if (busy || !next()) return running;
    busy = true; hdStream.building(true);
    return running = (async () => {
      const failed = [];
      for (let name; folder === last && (name = next());) { tried.add(name); try { await make(name, folder, now); } catch (error) {
        failed.push(name); warn('HD: ' + name + ' could not be built now (' + (error?.code ?? 'error') + '); it is tried again at the next start');
      } }
      for (const name of failed) tried.delete(name);
      try { names.size ? await writeFile(mark, JSON.stringify({ list: index.id, packs: Object.fromEntries(names) })) : await rm(mark, { force: true }); } catch {}
      const n = hdStream.leaveOut(names); busy = false; hdStream.building(false);
      if (n) warn('HD: with the files that need them, ' + n + ' files stay original');
      if (folder !== last || !failed.length && next()) return hdStream.prepare(last);   // another folder, or a recipe that arrived meanwhile
    })();
  };
  // The player's choice is kept beside the files: '' (not chosen), 'on' or 'paused'. An interrupted download goes on
  // at the next start, a paused one when the player resumes it.
  const chosen = join(cacheDir, 'chosen');
  let choice = ''; try { choice = readFileSync(chosen, 'utf8') === 'paused' ? 'paused' : 'on'; } catch {}
  hdStream.choice = value => {
    if (value === undefined || value === choice) return choice;
    if (value) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(chosen, value); } else rmSync(chosen, { force: true });
    return choice = value;
  };
  return { hdStream, optionRows, hdSettings };
}
