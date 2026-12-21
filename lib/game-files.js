import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isAbsolute, join, resolve, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { VisualAssets } from './visual-assets.js';
import { LoginError } from './login.js';

const settings = fileURLToPath(new URL('../game-folders.json', import.meta.url));
const script = fileURLToPath(new URL('../ChooseGameFolder.ps1', import.meta.url));

async function runWindows(args, signal, timeout) {
  if (process.platform !== 'win32') throw new Error('Windows required');
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await promisify(execFile)(shell, ['-NoProfile', ...args],
    { windowsHide: true, signal, timeout, encoding: 'utf8' });
  return stdout.trim();
}

function pickFolder(signal) {
  return runWindows(['-STA', '-File', script], signal, 300000);
}

// Explorer's Copy as path can include quotes or the index filename. Only
// drive-rooted installation directories are accepted by the local setup form.
export function installationFolder(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\x00-\x1f]/.test(value)) return;
  const path = value.trim().replace(/^"(.*)"$/, '$1').replaceAll('/', '\\');
  if (!/^[a-z]:\\/i.test(path)) return;
  const parts = path.slice(3).split('\\').filter(Boolean);
  if (parts.some(part => /[<>:"|?*]|[ .]$/.test(part) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))) return;
  if (parts.at(-1)?.toLowerCase() === 'sku0_client.toc') parts.pop();
  return win32.join(path.slice(0, 3), ...parts);
}

// Only enumerate one level at a time. The web client gets directory names
// and a hint about the index, never file listings or archive contents here.
export async function listFolders(folder, signal) {
  try {
    if (!folder) {
      // Ask Windows for assigned letters without touching disconnected drives.
      // Only this constant expression goes to PowerShell, never a supplied path.
      const drives = await runWindows(['-NonInteractive', '-Command', '[Environment]::GetLogicalDrives()'], signal, 4500);
      return { folder: '', folders: drives.split(/\r?\n/).filter(name => /^[A-Z]:\\$/i.test(name)) };
    }
    const entries = await readdir(folder, { withFileTypes: true });
    const folders = entries.filter(entry => entry.isDirectory() && !entry.isSymbolicLink() &&
      !/^[.$]/.test(entry.name) && entry.name !== 'System Volume Information')
      .map(entry => entry.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const index = entries.some(entry => entry.isFile() && entry.name.toLowerCase() === 'sku0_client.toc');
    const parent = win32.dirname(folder);
    return { folder, parent: parent === folder ? '' : parent, folders, index };
  } catch { return { issue: folder ? 'folder' : 'drives' }; }
}

function save(file, config) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' });
    renameSync(temp, file);
  } catch (error) {
    try { unlinkSync(temp); } catch {}
    throw error;
  }
}

// A new selection is tested before it replaces the saved folder or the running
// asset worker. File names inside an installation come from the asset reader.
export class GameFiles {
  #file;
  #pick;
  #config = {};
  #state;
  #fallback;
  #assets;
  #loading;
  #retry;

  constructor({ file = settings, pick = pickFolder, client = process.env.SWG_CLIENT } = {}) {
    this.#file = file;
    this.#pick = pick;
    this.#fallback = client ?? '';
  }

  get assets() { return this.#assets; }

  #failed(issue, detail, folder = '') {
    if (this.#assets) return { ...this.#state, issue, detail };
    return this.#state = { ready: false, issue, detail, folder };
  }

  async #open(folder, persist, signal, edition = this.#config.edition ?? 'historical', explicit = false) {
    if (!folder) return this.#failed('missing');
    if (!isAbsolute(folder)) return this.#failed('folder');
    folder = resolve(folder);
    try {
      if (!statSync(folder).isDirectory()) return this.#failed('folder', undefined, folder);
    } catch { return this.#failed('folder', undefined, folder); }

    let candidate, report, fallback;
    try {
      // Verify a new reader and its real decoding worker before replacing the
      // old one. If a saved HD installation changed, try an unmodified mount.
      while (true) {
        try {
          candidate = new VisualAssets(this.#config.clientdata || undefined, folder, edition);
          report = edition === 'hd' && !candidate.overlay?.visuals && !candidate.overlay?.loose
            ? { issue:'noRemaster' } : await candidate.prepare();
        } catch { report = { issue:'unreadable' }; }
        if (signal?.aborted) return this.#state;
        if (!report.issue) break;
        if (edition !== 'hd') return this.#failed(report.issue, report.detail, folder);
        fallback = report.issue === 'noRemaster' ? report.issue : 'invalidRemaster';
        if (explicit) return this.#failed(fallback, undefined, folder);
        candidate?.close();
        candidate = undefined;
        edition = 'historical';
      }
      if (persist) {
        const config = { ...this.#config };
        if (!explicit) config.client = folder;
        if (explicit || config.edition) config.edition = edition;
        try { save(this.#file, config); }
        catch { return this.#failed('save', undefined, folder); }
        this.#config = config;
      }
      this.#assets?.close();
      this.#assets = candidate;
      const presentation = edition === 'hd' ? { edition, overlay:candidate.overlay } : {};
      this.#retry = undefined;
      this.#state = { ready: true, folder, ...report, ...presentation, ...(fallback ? {issue:fallback} : {}) };
      return this.#state;
    } catch { return this.#failed('unreadable', undefined, folder); }
    finally { if (candidate !== this.#assets) candidate?.close(); }
  }

  reload() {
    if (this.#loading) return this.#loading;
    this.close();
    this.#retry = undefined;
    this.#config = {};
    try {
      const data = JSON.parse(readFileSync(this.#file, 'utf8').replace(/^\uFEFF/, ''));
      if (!data || (data.edition != null && !['historical','hd'].includes(data.edition)) || typeof data !== 'object' || Array.isArray(data) ||
          ['client', 'clientdata'].some(key => data[key] != null && typeof data[key] !== 'string')) {
        return this.#failed('settings');
      }
      this.#config = data;
    } catch (error) {
      if (error.code !== 'ENOENT') return this.#failed('settings');
    }
    this.#loading = this.#open(this.#config.client || this.#fallback, false)
      .finally(() => { this.#loading = undefined; });
    return this.#loading;
  }

  status(recheck = false) {
    if (!this.#state) return this.reload();
    if (recheck && this.#assets) {
      const error = this.#assets.checkFiles();
      if (error) {
        const { folder } = this.#state;
        this.close();
        return this.#failed(error.issue, error.detail, folder);
      }
    }
    return this.#state;
  }

  async selectEdition(edition, signal) {
    if (!['historical','hd'].includes(edition)) throw new LoginError('invalid');
    const state = await this.status();
    if (!state.ready || signal?.aborted) return state;
    if (this.#assets?.edition === edition && !this.#assets.checkFiles() &&
        (this.#config.edition ?? 'historical') === edition) return state;
    return this.#open(state.folder, true, signal, edition, true);
  }

  async choose(signal, path) {
    await this.status(true);
    let folder;
    try { folder = path ?? await this.#pick(signal); }
    catch { return this.#failed('picker'); }
    if (!folder || signal?.aborted) return this.status();
    const result = await this.#open(folder, true, signal);
    this.#retry = !result?.ready && !signal?.aborted ? folder : undefined;
    return result;
  }

  recheck(signal) {
    return this.#retry ? this.choose(signal, this.#retry) : this.reload();
  }

  async requireAssets() {
    await this.status(true);
    if (!this.#assets) throw new LoginError('gameFiles');
    return this.#assets;
  }

  close() {
    this.#assets?.close();
    this.#assets = undefined;
    this.#state = undefined;
  }
}

// The Windows launcher uses the same validation and persistence as the browser.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = new GameFiles();
  const previous = await files.status();
  const result = await files.choose(undefined, process.argv[2]);
  if (result === previous) console.log('Folder selection cancelled.');
  else if (result.issue) {
    console.error('Cannot use that SWG installation (%s). Check the game folder, sku0_client.toc and TRE archives.',
      result.detail || result.issue);
    process.exitCode = 1;
  } else console.log('Verified %d assets in %d archives. Saved %s', result.count, result.archives, result.folder);
  files.close();
}
