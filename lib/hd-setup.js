// HD for players who have only their own game: the shipped file list, the download cache, our option rows, and the
// small effect pack that is built from its recipe and the player's own archives. All of it is optional: without the
// list the client simply starts on the original files.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from './hd-index.js';
import { createHdStream } from './hd-stream.js';
import { buildAside } from './hd-build-worker.js';

const recipeOf = name => name.replace(/\.tre$/, '.recipe');
export function createHd({ dir = fileURLToPath(new URL('../hd/', import.meta.url)), cacheDir, limit = Number.MAX_SAFE_INTEGER, warn = m => console.warn(m), build = buildAside, ...more }) {
  const optional = f => { try { return readFileSync(join(dir, f)); } catch (e) { if (e.code !== 'ENOENT') warn('HD: ' + f + ' could not be read'); return null; } };
  const optionRows = optional('options.inc'), list = optional('list.bin');
  if (!list) return { hdStream: null, optionRows };
  let index; try { index = readIndex(list); } catch { warn('HD: the file list is damaged; the game uses the original files'); return { hdStream: null, optionRows }; }
  const localPacks = index.packs.map(p => p.name).filter(n => existsSync(join(dir, recipeOf(n))));
  const hdStream = createHdStream({ index, cacheDir, localPacks, limit, ...more });
  // Built once into our cache folder, never into the game folder. The player's game files need not be the usual ones: what
  // cannot be built from them is left out and stays original, and the set is complete without it. left-out remembers
  // which packs were built as far as this list and this game allow; the next start of the server tries them again.
  const mark = join(cacheDir, 'left-out'), names = new Set();
  try { const m = JSON.parse(readFileSync(mark, 'utf8')); if (m.list === index.id) for (const n of localPacks) if (m.packs.includes(n)) names.add(n); } catch {}
  hdStream.leaveOut(names);
  const said = list => list.slice(0, 5).join(', ') + (list.length > 5 ? ' and ' + (list.length - 5) + ' more' : '');
  async function make(name, folder, again = true) {
    const out = join(cacheDir, 'built'); mkdirSync(out, { recursive: true });
    let lacking = [];
    try {
      const made = await build({ recipe: join(dir, recipeOf(name)), client: folder, out, enabled: true });
      lacking = [...(made.originals?.missing ?? []), ...(made.originals?.different ?? [])];
      await hdStream.addLocal(name, made.path);
    } catch (error) {
      if (error?.code === 'exists' && again) { rmSync(join(out, name), { force: true }); return make(name, folder, false); }
      if (!['missing', 'different'].includes(error?.code)) throw error;
      lacking = error.files ?? [];   // nothing in this pack can be built
    }
    const n = hdStream.localMissing(name);
    n ? names.add(name) : names.delete(name);
    // Names inside the game archives only, never the player's folder.
    if (n) warn('HD: ' + n + ' files of ' + name + ' are left out; missing or different in this game: ' + (said(lacking) || 'nothing, the recipe does not fit the list'));
  }
  let last = null, running = null;
  hdStream.prepare = folder => {
    if (folder === last || !localPacks.some(n => hdStream.localMissing(n))) return running;
    last = folder; hdStream.building(true);
    return running = (async () => {
      for (const name of localPacks) if (hdStream.localMissing(name)) try { await make(name, folder); } catch (error) {
        last = null; warn('HD: ' + name + ' could not be built now (' + (error?.code ?? 'error') + '); it is tried again at the next start');
      }
      try { names.size ? await writeFile(mark, JSON.stringify({ list: index.id, packs: [...names] })) : await rm(mark, { force: true }); } catch {}
      const n = hdStream.leaveOut(names); hdStream.building(false);
      if (n) warn('HD: with the files that need them, ' + n + ' files stay original');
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
  return { hdStream, optionRows };
}
