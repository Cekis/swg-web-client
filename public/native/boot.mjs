// Page side of the native SwgClient (WebAssembly) boot, served at /native/native-boot.mjs.
// Mirrors the boot harness: lays out the loose cfgs in /swg (the client reads
// them from the current directory), mounts the per-account profile at /profile
// (IDBFS), binds the sealed archive catalog, then runs the launcher's command line
// SwgClient_r.exe -- @custom.cfg @remaster_gfx.cfg. Archive bytes are read later by
// the native OsFile over /native/archive/<id>; nothing is staged in the virtual FS.
const BASE = '/native/';

// HD installs may supply an additional, locally pinned loose resource list.
// The native absolute file layer resolves these before the TRE/TOC tree.
const looseTypes = [
  /^ui\/[a-z0-9_-]+\.(?:ui|inc)$/,
  /^(?:object|datatables)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.iff$/,
  /^string\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.stf$/,
  /^appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:apt|flr|lod|msh|swh)$/,
  /^clientdata\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.cdf$/,
  /^(?:customization|misc)\/[a-z0-9_-]+\.iff$/,
  /^shader\/[a-z0-9_-]+\.sht$/,
  /^texture\/[a-z0-9_-]+\.dds$/,
];
// Root files have fixed names and lengths in this HD profile. Only the
// reviewed sidecar supplies the full digest. Preserve native filename case.
const looseRootSizes = new Map([
  ['defaultLights.iff', 24],
  ['footstep_surface_map.json', 22926],
  ['pbr_materials.json', 27316],
  ['reverb_zones.json', 2733894],
]);
// Optional native post-processing programs. Only these named shader binaries
// are admitted, independently of the four top-level HD resources.
const looseProgramSizes = new Map([
  ['shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso', 8992],
  ['shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso', 344],
  ['shaders_nextgen/gl07_parity/ssao_fast_ps30.cso', 8540],
]);
const looseProgramAltSizes = new Map([
  ['shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso', [5660]],
]);
// Mirrors lib/native-loose.js UNTRANSLATED_LOOSE_SIZES: such rows validate but are never served.
const untranslated = (name, bytes) => bytes === 4840 && name === 'shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso';
const fixedLooseSizes = new Map([...looseRootSizes, ...looseProgramSizes]);
function validateLoose(rows, edition) {
  if (rows === undefined) return [];
  if (edition !== 'hd' || !Array.isArray(rows) || !rows.length || rows.length > 1024)
    throw Error('invalid loose file selection');
  let last = '', total = 0;
  for (const row of rows) {
    const { name, bytes } = row ?? {};
    if (typeof name !== 'string' || name.length >= 260 || name <= last || !Number.isInteger(bytes) ||
        (fixedLooseSizes.has(name)
          ? bytes !== fixedLooseSizes.get(name) && !looseProgramAltSizes.get(name)?.includes(bytes) && !untranslated(name, bytes)
          : !looseTypes.some(type => type.test(name)) || bytes < 36 || bytes > 4194304) ||
        (total += bytes) > 33554432)
      throw Error('invalid loose file row');
    last = name;
  }
  return rows;
}
// The player's own separate game files (lib/player-archives.js LOOSE_NAME).
const PLAYER_FILE_RE = /^(?:[a-z0-9_-][a-z0-9_.-]*\/)+[a-z0-9_-][a-z0-9_.-]*\.(?:iff|dds|msh|sht|mgn|stf|ans|wav|snd|lod|cdf|apt|flr|lmg|sat|prt|cef|spr|psh|qst|vsh|eft|pal|mp3|tga|pob|inc|skt|ilf|lat|cmp|sfp|swh|trn|lay|ltn|ssa|lsb|pst|ffe|pln|mkr|ws|ash|trt|ui)$/;
function validatePlayerFiles(rows, edition) {
  if (rows === undefined) return [];
  if (edition === 'historical' || !Array.isArray(rows) || !rows.length || rows.length > 3584) throw Error('invalid game file list');
  for (const { name, bytes } of rows)
    if (typeof name !== 'string' || name.length >= 260 || name.includes('..') || !Number.isInteger(bytes) || bytes < 1 || bytes > 2147483647 ||
        (fixedLooseSizes.has(name) ? bytes !== fixedLooseSizes.get(name) && !looseProgramAltSizes.get(name)?.includes(bytes) : !PLAYER_FILE_RE.test(name)))
      throw Error('invalid game file');
  return rows;
}
const ARCHIVE_NAME_RE = /^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/;
const HEX32_RE = /^[0-9a-f]{32}$/;
const PROFILE_NS_HD_RE = /^swg-v1-hd-[0-9a-f]{12}$/;
const PROFILE_NS_HISTORICAL_RE = /^swg-v1-historical-[0-9a-f]{12}$/;
const PLAYER_CFG_RE = /^[a-z0-9_][a-z0-9_.-]{0,60}\.(cfg|inc)$/;
const PAGE_CFGS = new Set(['historical.cfg', 'hd_packs.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg']);

// Same checks as the archive adapter's install.mjs: one sealed, immutable table
// per module. Returns the mount summary sorted by priority.
export function bindArchives(m, catalog, onTelemetry) {
  if (!catalog || catalog.version !== 1 || !Array.isArray(catalog.files) ||
      !['historical', 'source', 'hd'].includes(catalog.edition) ||
      !catalog.files.length || catalog.files.length > 512 || m._swg_archive_count() !== 0)
    throw Error('invalid native archive catalog');
  const paths = new Set(), ids = new Set(), mounts = [];
  for (const row of catalog.files) {
    const { name, id, bytes, priority } = row ?? {};
    if (typeof name !== 'string' || !ARCHIVE_NAME_RE.test(name) || name.includes('..') ||
        typeof id !== 'string' || !HEX32_RE.test(id) || !Number.isInteger(bytes) || bytes < 36 || bytes > 2147483647 ||
        paths.has(name) || ids.has(id)) throw Error('invalid native archive record');
    paths.add(name); ids.add(id);
    if (priority !== null) {
      if (!Number.isInteger(priority) || priority < 0 || priority > 99) throw Error('invalid mount priority');
      mounts.push({ name, priority });
    }
  }
  const loose = [...validateLoose(catalog.loose, catalog.edition), ...validatePlayerFiles(catalog.playerFiles, catalog.edition)];
  for (const { name, id } of loose) {
    if (typeof id !== 'string' || !HEX32_RE.test(id) || paths.has(name) || ids.has(id))
      throw Error('invalid loose resource identity');
    paths.add(name);
    ids.add(id);
  }
  const nameBytes = loose.length ? 260 : 96;
  const stagingBytes = nameBytes + 36;
  const p = m._malloc(stagingBytes);
  if (!p) throw Error('cannot stage native archive catalog');
  const isMemory64 = typeof p === 'bigint';
  try {
    if (typeof p !== 'number' && typeof p !== 'bigint') throw Error('invalid native archive staging range');
    // Native calls retain their pointer type. Only the typed array needs a
    // Number offset, which must represent the entire allocation exactly.
    const base = Number(p);
    const end = base + stagingBytes;
    if (base < 1 || !Number.isSafeInteger(end)) throw Error('invalid native archive staging range');
    const idPtr = typeof p === 'bigint' ? p + BigInt(nameBytes) : p + nameBytes;
    const staging = new Uint8Array(stagingBytes);
    const idStaging = staging.subarray(nameBytes, nameBytes + 33);
    const register = list => {
      for (let i = 0; i < list.length; i++) {
        const { name, id, bytes } = list[i];
        // A registration may grow memory and replace the exported heap view.
        const heap = m.HEAPU8;
        if (!(heap?.byteLength >= end)) throw Error('native archive staging exceeds the current heap');
        const nameLen = name.length;
        for (let j = 0; j < nameLen; j++) staging[j] = name.charCodeAt(j);
        staging[nameLen] = 0;
        for (let j = 0; j < 32; j++) idStaging[j] = id.charCodeAt(j);
        heap.set(staging.subarray(0, nameLen + 1), base);
        heap.set(idStaging, base + nameBytes);
        if (m._swg_archive_add(p, idPtr, bytes) !== 1) throw Error('cannot register archive');
      }
    };
    register(catalog.files);
    if (loose.length) register(loose);
    if (m._swg_archive_seal() !== paths.size) throw Error('cannot seal archive catalog');
  } finally { m._free(p); }
  if (typeof onTelemetry === 'function') onTelemetry({ memory64: isMemory64, archiveCount: paths.size });
  return mounts.sort((a, b) => a.priority - b.priority);
}

export const hasArchiveExports = m => Boolean(m) && ['_swg_archive_add', '_swg_archive_seal', '_swg_archive_count', '_malloc', '_free']
  .every(k => typeof m[k] === 'function');

const FETCH_TIMEOUT_MS = 15000;

function hasUnexpectedMime(response, expected) {
  const raw = response?.headers?.get?.('content-type');
  if (typeof raw !== 'string') return false;
  return raw.split(';', 1)[0].trim().toLowerCase() !== expected;
}

async function cancelBody(response) {
  try { await response?.body?.cancel?.(); } catch {}
}

async function withTimeout(fn, timeoutMs = FETCH_TIMEOUT_MS, outerSignal = null) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  let onOuterAbort;
  if (controller) {
    if (outerSignal) {
      if (outerSignal.aborted) {
        controller.abort(outerSignal.reason);
      } else if (typeof outerSignal.addEventListener === 'function') {
        onOuterAbort = () => controller.abort(outerSignal.reason);
        outerSignal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    if (!controller.signal.aborted && timeoutMs > 0) {
      timer = setTimeout(() => {
        const err = typeof DOMException === 'function'
          ? new DOMException('Request timed out', 'TimeoutError')
          : Error('Request timed out');
        controller.abort(err);
      }, timeoutMs);
      timer?.unref?.();
    }
  }
  try {
    return await fn(controller?.signal);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onOuterAbort && typeof outerSignal?.removeEventListener === 'function') {
      outerSignal.removeEventListener('abort', onOuterAbort);
    }
  }
}

async function getJson(url, headers = {}, inspect, outerSignal = null) {
  return withTimeout(async signal => {
    const init = { mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error', headers };
    if (signal) init.signal = signal;
    const r = await fetch(url, init);
    if (r.status !== 200) {
      if (hasUnexpectedMime(r, 'application/json')) {
        await cancelBody(r);
        throw Error(String(r.status));
      }
      const body = await r.json().catch(() => null);
      const error = Error((body && typeof body === 'object' && typeof body.error === 'string' && body.error) || String(r.status));
      // Missing archive names (file names only) for the player-facing message.
      if (Array.isArray(body?.missing)) error.missing = body.missing.filter(n => typeof n === 'string' && ARCHIVE_NAME_RE.test(n)).slice(0, 20);
      throw error;
    }
    if (hasUnexpectedMime(r, 'application/json')) {
      await cancelBody(r);
      throw Error('Invalid native response.');
    }
    const body = await r.json();
    inspect?.(r.headers);
    return body;
  }, FETCH_TIMEOUT_MS, outerSignal);
}

// config.json answers 409 {error:'selection'} when the game folder or its files could
// not be read; say so in a sentence instead of the bare code.
function configError(error) {
  const code = safeErrorText(error);
  if (code === 'selection' || code === '409')
    return Error('The game folder could not be read, or it changed while the page was starting. Check the folder in the web client, then reload the page.');
  return error;
}

// Player-friendly diagnostics for known /native/archive/manifest pin errors.
// Unknown error strings pass through untouched for sanitization and contract tests.
function manifestError(error, edition) {
  const code = safeErrorText(error);
  if (code === 'archives' && error?.missing?.length) {
    const one = error.missing.length === 1;
    const names = error.missing.slice(0, 5).join(', ') + (error.missing.length > 5 ? ` and ${error.missing.length - 5} more` : '');
    return Error(`Your game folder is missing ${one ? 'this file' : 'these files'}: ${names}. Add ${one ? 'it' : 'them'}, or choose the folder that has ${one ? 'it' : 'them'}.`);
  }
  if (code === 'archives') {
    return edition === 'hd'
      ? Error('The HD game archives could not be verified. Check that the selected folder contains the unmodified HD pack files matching indices.json and loose.json (no symlinks).')
      : Error('The game archives could not be verified. Check that the selected folder contains the unmodified .tre/.toc files matching indices.json (no symlinks).');
  }
  if (code === 'damaged' && error?.missing?.length)
    return Error(`This game file cannot be read: ${error.missing[0]}. It may be damaged or a link. Copy it again from your installation, then reload the page.`);
  if (code === 'noMounts')
    return Error('Your game folder has no client.cfg, or it names no game archives, so the game would not find its files. Choose the folder your game starts from.');
  if (code === 'noCatalog') {
    return Error('The native client folder is missing indices.json, the list of game archives. Use a package that includes it.');
  }
  if (code === 'gameFiles') return Error('Choose a game folder in the web client first.');
  if (code === 'selection' || code === '409') return Error('The game selection changed. Reload the page.');
  if (code === 'artwork') return Error('Could not verify the optional HD artwork selection. Reload the page.');
  return error;
}

// Module options for the two display contracts. present=draw: canvas #draw (offscreen,
// moved to the pthread at link time), no mainScriptUrlOrBlob (assertion builds
// reject it). present=canvas: as the boot harness. SWG_FULLSCREEN: the client's fullscreen takes the
// whole page, which #canvas already fills, so the status line and dialogs stay visible in it.
export function displayOptions(config, input, draw) {
  if (config.present === 'draw') return { canvas: draw, SWG_CANVAS: '#canvas', SWG_FULLSCREEN: ':root' };
  return { canvas: input, SWG_CANVAS: '#canvas', SWG_FULLSCREEN: ':root', mainScriptUrlOrBlob: BASE + config.entry };
}

/**
 * Attach per-edition persistent user filesystems.
 * Uses SWGUSERFS at /swg when available with a namespace, and mounts IDBFS
 * at /profile (namespaced via symlink when FS.symlink and profileNamespace are
 * available) so Win32Registry's /profile/registry.dat persists across reloads.
 */
const profileDetach = new WeakMap();

function stopUserFs(userFs, mountpoint = '/swg') {
  if (!userFs || typeof userFs !== 'object') return;
  try {
    if (typeof userFs.detach === 'function') {
      userFs.detach(mountpoint);
      return;
    }
    const mounts = userFs.mounts;
    if (!Array.isArray(mounts)) return;
    for (const m of mounts) {
      if (!m || typeof m !== 'object' || m.mountpoint !== mountpoint) continue;
      try { m.tracking = false; } catch {}
      try {
        if (m.timer) {
          clearTimeout?.(m.timer);
          m.timer = 0;
        }
      } catch {}
      try {
        if (Array.isArray(m.ops)) m.ops.length = 0;
      } catch {}
    }
  } catch (error) {
    console.warn('native client: userfs detach failed:', safeErrorText(error));
  }
}

function hasRootInput(inputs, name) {
  if (!inputs || typeof inputs !== 'object') return false;
  const lower = name.toLowerCase();
  const entries = inputs instanceof Map ? inputs : Array.isArray(inputs) ? inputs : Object.entries(inputs);
  for (const entry of entries) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || entry[0].includes('\0') || entry[1] == null) continue;
    const parts = entry[0].split(/[\\/]/).filter(p => p && p !== '.');
    if (parts.length === 1 && parts[0].toLowerCase() === lower) return true;
  }
  return false;
}

function loadStockModule() {
  return import(import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-stock.mjs' : './stock.mjs');
}

export async function attachUserProfile(Module, config, inputs, { screenshots, stockPromise } = {}) {
  const ns = config?.profileNamespace;
  const hasUserFs = Boolean(Module.SWGUSERFS && typeof Module.SWGUSERFS.attach === 'function' && ns);
  let detachScreenshots = null;
  if (hasUserFs) {
    const options = { mountpoint: '/swg', namespace: ns, inputs };
    // Reserved names may be staged this launch, but never replace those
    // inputs with a prior save from the profile. Keep HD options writable.
    if (config.edition === 'historical') {
      options.ignoredRootNames = ['historical.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg', TERRAIN_CFG, DISPLAY_CFG, ACCOUNT_CFG];
      const { mapStockRestore } = await (stockPromise ?? loadStockModule());
      options.mapRestoredFile = mapStockRestore;
    }
    // nextgen.cfg holds the player's graphics options.
    if (config.edition === 'source')
      options.ignoredRootNames = ['historical.cfg', TERRAIN_CFG, DISPLAY_CFG, ACCOUNT_CFG,
        ...['custom.cfg', 'remaster_gfx.cfg'].filter(name => !config.cfgs?.includes(name))];
    if (config.edition === 'hd') {
      options.ignoredRootNames = ['historical.cfg', TERRAIN_CFG, DISPLAY_CFG, ACCOUNT_CFG];
      // Both @files are in the HD command line even when removed from the
      // selected install. A previous mount must not silently put them back.
      // Matching input edits and client-created nextgen.cfg stay writable.
      if (Array.isArray(config.cfgs)) {
        for (const name of ['custom.cfg', 'remaster_gfx.cfg']) {
          if (!config.cfgs.includes(name) || !hasRootInput(inputs, name)) options.ignoredRootNames.push(name);
        }
      }
    }
    if (hasSelectedServer(config)) {
      if (Array.isArray(options.ignoredRootNames)) {
        for (const name of [LOGIN_CFG, CLIENT_CFG]) {
          if (!options.ignoredRootNames.includes(name)) options.ignoredRootNames.push(name);
        }
      } else {
        options.ignoredRootNames = [LOGIN_CFG, CLIENT_CFG];
      }
    }
    await Module.SWGUSERFS.attach(options);
    if (typeof screenshots?.attachToUserFs === 'function') {
      detachScreenshots = screenshots.attachToUserFs(Module.SWGUSERFS);
    }
  }
  const FS = Module.FS;
  const hasIdbfs = Boolean(FS && Module.IDBFS);
  if (hasIdbfs) {
    const useSymlink = Boolean(ns && typeof FS.symlink === 'function');
    const mountDir = useSymlink ? '/profile-' + ns : '/profile';
    let dirCreated = false;
    let mounted = false;
    let symlinkCreated = false;
    try {
      FS.mkdir(mountDir);
      dirCreated = true;
      FS.mount(Module.IDBFS, {}, mountDir);
      mounted = true;
      if (useSymlink) {
        FS.symlink(mountDir, '/profile');
        symlinkCreated = true;
      }
      await new Promise((ok, bad) => FS.syncfs(true, e => e ? bad(e) : ok()));
    } catch (error) {
      if (symlinkCreated && typeof FS.unlink === 'function') {
        try { FS.unlink('/profile'); } catch {}
      }
      if (mounted && typeof FS.unmount === 'function') {
        try { FS.unmount(mountDir); } catch {}
      }
      if (dirCreated && typeof FS.rmdir === 'function') {
        try { FS.rmdir(mountDir); } catch {}
      }
      if (typeof detachScreenshots === 'function') {
        try { detachScreenshots(); } catch (err) { console.warn('native client: screenshot detach failed:', safeErrorText(err)); }
      }
      if (hasUserFs) stopUserFs(Module.SWGUSERFS, '/swg');
      throw error;
    }
  }
  const profile = {
    mode: hasUserFs ? (hasIdbfs ? 'userfs+idbfs' : 'userfs') : 'idbfs',
    ...(screenshots ? { screenshots } : {}),
    flush: () => {
      // An abort can leave one storage backend unavailable. Still attempt the
      // other save and let the original exit or error reach the status bar.
      const failed = () => console.warn('native client: profile save did not complete');
      if (hasUserFs) {
        try { Module.SWGUSERFS.flush?.()?.catch?.(failed); }
        catch { failed(); }
      }
      if (hasIdbfs) {
        try { Module.FS.syncfs(false, error => { if (error) failed(); }); }
        catch { failed(); }
      }
    },
  };
  if (typeof detachScreenshots === 'function' || hasUserFs) {
    let detached = false;
    profileDetach.set(profile, () => {
      if (detached) return;
      detached = true;
      if (typeof detachScreenshots === 'function') {
        try { detachScreenshots(); } catch (err) { console.warn('native client: screenshot detach failed:', safeErrorText(err)); }
      }
      if (hasUserFs) stopUserFs(Module.SWGUSERFS, '/swg');
    });
  }
  return profile;
}

const SAFE_ENTRY = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(?:mjs|js)$/;
const LOGIN_CFG = 'login.cfg';
const CLIENT_CFG = 'client.cfg';
const SERVER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SERVER_HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/;
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

function hasSelectedServer(config) {
  return config?.selectedServer !== undefined && config?.selectedServer !== null;
}

const isIpv4 = host => IPV4_RE.test(host) && host.split('.').every(o => /^(?:0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255);

function validSelectedServer(value) {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const host = Object.hasOwn(value, 'host') ? value.host : undefined;
  const port = Object.hasOwn(value, 'port') ? value.port : undefined;
  const id = Object.hasOwn(value, 'id') ? value.id : undefined;
  const name = Object.hasOwn(value, 'name') ? value.name : undefined;
  if (typeof host !== 'string' || !host.length || host.length > 253 ||
      !(isIpv4(host) || SERVER_HOST_RE.test(host.toLowerCase())))
    return false;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (id !== undefined && (typeof id !== 'string' || !SERVER_ID_RE.test(id))) return false;
  if (name !== undefined && (typeof name !== 'string' || !name.length || name.length > 128 || CONTROL_CHARS_RE.test(name)))
    return false;
  return true;
}

function sameSelectedServer(a, b) {
  const hasA = a !== undefined && a !== null;
  const hasB = b !== undefined && b !== null;
  if (!hasA && !hasB) return true;
  if (!hasA || !hasB) return false;
  return validSelectedServer(a) && validSelectedServer(b) &&
    a.host === b.host && a.port === b.port && a.id === b.id && a.name === b.name;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function validUdpUrl(value) {
  if (value === undefined) return true;
  if (typeof value !== 'string' || !value.length || value.length > 2048 ||
      CONTROL_CHARS_RE.test(value) || /\s/.test(value) || value.includes('#') ||
      !/^wss?:\/\//i.test(value))
    return false;
  const rest = value.slice(value.indexOf('://') + 3);
  const authEnd = rest.search(/[/?]/);
  const authority = authEnd === -1 ? rest : rest.slice(0, authEnd);
  if (!authority || authority.includes('@') || authority.includes('\\')) return false;
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if ((parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') ||
      !parsed.hostname || parsed.username || parsed.password || parsed.hash)
    return false;
  if (parsed.protocol === 'ws:' && !LOOPBACK_HOSTS.has(parsed.hostname)) return false;
  return true;
}

// The first cause in the client's own words, from its FATAL line. The handler's second FATAL says nothing new.
function fatalLine(text) {
  const m = /\bFATAL [0-9a-f]{8}: ([^\r\n]{1,300})/.exec(typeof text === 'string' ? text : '');
  return m && !/^ExceptionHandler invoked/.test(m[1]) ? safeErrorText(m[1]).trim() : '';
}
function stopReason(what, fatal) {
  const told = what == null ? '' : safeErrorText(what).trim();
  const generic = !told || /^(unreachable|(Uncaught )?(RuntimeError|ErrorEvent)\b.*|\[object \w+\])$/.test(told);
  if (fatal) return fatal + (generic || fatal.includes(told) ? '' : ' (' + told + ')');
  return generic ? 'no reason was given' + (told ? ' (' + told + ')' : '') + '. The browser console has the details.' : told;
}

// A server picked on the start page may send players on to a second address. The relay refuses it until the player
// allows it, and a private one always; without this line the game only says that it is connecting.
function blockedServerText(state) {
  const at = row => typeof row?.ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(row.ip)
    ? row.ip + (Number.isInteger(row.port) && row.port > 0 ? ':' + row.port : '') : '';
  if (!state?.selected) return '';
  if (at(state.blocked))
    return `This server sends players on to ${at(state.blocked)}, which is blocked until you allow it. Open the start page in another tab, allow the address there, then connect again.`;
  if (at(state.refused))
    return `This server sends players on to ${at(state.refused)}. That address is blocked: ` + (state.refused.reason === 'not-in-allow-list'
      ? 'it is not in SWG_UDP_ALLOW.' : `it is a ${/^[a-z-]{1,20}$/.test(state.refused.reason) ? state.refused.reason : 'private'} address.`) +
      ' If it is your own server, start the web client with both addresses in SWG_UDP_ALLOW.';
  return '';
}

// Asks the gateway every few seconds while the game runs, and says each new blocked address once.
async function watchBlockedServer(alive, tell, { every = 4000, get = () => getJson('/api/select-server') } = {}) {
  let last = '';
  while (alive()) {
    const text = blockedServerText(await get().catch(() => null));
    if (text && text !== last && alive()) tell(text);
    last = text || last;
    await new Promise(done => setTimeout(done, every)?.unref?.());
  }
}

export const launchText = Object.freeze({ fatalLine, stopReason, blockedServerText, watchBlockedServer, signInCfg });

// The profile namespace selects both persistent filesystems. A missing or
// mismatched value must never silently mount the shared fallback profile.
export function checkLaunch(config) {
  const { edition, profileNamespace, cfgs, args, entry, present, selectedServer, udp } = config ?? {};
  const hd = edition === 'hd';
  const allowed = ['client.cfg', 'login.cfg', 'live.cfg', 'preload.cfg', 'options.cfg', 'user.cfg'];
  const both = hd && Array.isArray(args) && args[1] === '@edition_live.cfg';   // the game can change between Classic and HD
  if (hd) allowed.push('custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg', ...(both ? ['edition_live.cfg'] : []));
  else if (edition !== 'source') allowed.push('historical.cfg');
  // The player's own settings files may include others.
  const mayServe = n => allowed.includes(n) || (edition !== 'historical' && PLAYER_CFG_RE.test(n) && !PAGE_CFGS.has(n));
  const expected = hd ? ['--', ...(both ? ['@edition_live.cfg'] : []), '@custom.cfg', '@remaster_gfx.cfg'] : ['--'];
  if (!hd && Array.isArray(cfgs) && cfgs.includes('historical.cfg')) expected.push('@historical.cfg');
  const denseStrings = (list, ok) => {
    if (!Array.isArray(list)) return false;
    for (let i = 0; i < list.length; i++) {
      if (!Object.hasOwn(list, i) || typeof list[i] !== 'string' || (ok && !ok(list[i]))) return false;
    }
    return true;
  };
  if (!config?.ready || typeof config.bootId !== 'string' || !HEX32_RE.test(config.bootId) ||
      (!hd && edition !== 'historical' && edition !== 'source') || typeof profileNamespace !== 'string' ||
      !(edition === 'historical' ? PROFILE_NS_HISTORICAL_RE : PROFILE_NS_HD_RE).test(profileNamespace) ||
      (entry !== undefined && (typeof entry !== 'string' || !SAFE_ENTRY.test(entry) || entry.includes('..'))) ||
      (present !== undefined && !SAFE_PRESENT.has(present)) ||
      !validUdpUrl(udp) ||
      !validSelectedServer(selectedServer) ||
      !denseStrings(cfgs, mayServe) || cfgs.length !== new Set(cfgs).size ||
      (selectedServer !== undefined && selectedServer !== null && !cfgs.includes(LOGIN_CFG)) ||
      (both && !cfgs.includes('edition_live.cfg')) ||
      !denseStrings(args) || !sameStringList(args, expected))
    throw Error('Invalid native selection. Reload the page.');
}

// SWG_UDP_ALLOW entries from the gateway (dotted IPv4 or CIDR /16..32). Anything
// malformed is dropped here; the shim and the relay each enforce the same bounds again.
const ALLOW_ENTRY_RE = /^(?:\d{1,3}\.){3}\d{1,3}\/(?:1[6-9]|2\d|3[0-2])$/;
function udpAllowList(config) {
  const list = config?.udpAllow;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (let i = 0; i < list.length && out.length < 32; i++) {
    if (Object.hasOwn(list, i) && typeof list[i] === 'string' && ALLOW_ENTRY_RE.test(list[i])) out.push(list[i]);
  }
  return out;
}

// The shim's SWG_UDP_RESOLVE hook. Answers "a.b.c.d" strings or null; never throws.
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
async function resolveHostName(name) {
  if (typeof name !== 'string' || !name || name.length > 253) return null;
  try {
    const list = await withTimeout(async signal => {
      const init = { redirect: 'error', mode: 'same-origin', credentials: 'omit', cache: 'no-store' };
      if (signal) init.signal = signal;
      const r = await fetch(BASE + 'resolve?name=' + encodeURIComponent(name), init);
      if (r.status !== 200 || hasUnexpectedMime(r, 'application/json')) { await cancelBody(r); return null; }
      return r.json();
    });
    const ok = Array.isArray(list) ? list.filter(ip => typeof ip === 'string' && isIpv4(ip)).slice(0, 8) : [];
    return ok.length ? ok : null;
  } catch { return null; }
}

function sameStringList(x, y) {
  if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (!Object.hasOwn(x, i) || !Object.hasOwn(y, i) || typeof x[i] !== 'string' || x[i] !== y[i]) return false;
  }
  return true;
}

export function sameLaunch(a, b) {
  return !!a?.ready && !!b?.ready && a.bootId === b.bootId && a.edition === b.edition && a.profileNamespace === b.profileNamespace &&
    a.entry === b.entry && a.present === b.present && a.udp === b.udp && a.archives === b.archives &&
    sameStringList(udpAllowList(a), udpAllowList(b)) &&
    (a.memory64 === true) === (b.memory64 === true) &&
    sameSelectedServer(a.selectedServer, b.selectedServer) &&
    sameStringList(a.args, b.args) && sameStringList(a.cfgs, b.cfgs);
}

const BOOT_STAGE_KEYS = [
  'configMs',
  'manifestMs',
  'wasmImportMs',
  'moduleInitMs',
  'cfgsMs',
  'profileMs',
  'archiveBindMs',
];
const BOOT_STAGE_SET = new Set(BOOT_STAGE_KEYS);
const SAFE_EDITIONS = new Set(['historical', 'source', 'hd']);
const SAFE_PRESENT = new Set(['canvas', 'draw']);
const SAFE_PROFILE_MODES = new Set(['userfs+idbfs', 'userfs', 'idbfs']);

const MAX_SAFE_TELEMETRY_MS = Number.MAX_VALUE / 1000;

function roundTelemetryMs(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value > MAX_SAFE_TELEMETRY_MS) return value;
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

function safeTelemetryCount(value) {
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function defaultTelemetryNow() {
  try {
    if (typeof globalThis.performance?.now === 'function') return globalThis.performance.now();
  } catch {}
  return Date.now();
}

function detectMemory64(m) {
  try {
    if (m?.memory64 === true) return true;
  } catch {}
  try {
    const type = m?.wasmMemory?.type?.();
    return type?.index === 'i64' || type?.address === 'i64';
  } catch {
    return false;
  }
}

// Structured boot stage timing telemetry. Only allow-listed enum values,
// booleans, counts, and millisecond timings are stored—never paths or tokens.
export function createBootTelemetry(now = defaultTelemetryNow) {
  const clock = typeof now === 'function' ? now : defaultTelemetryNow;
  function readClock() {
    try {
      const value = Number(clock());
      return Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  }
  const startedAt = readClock();
  const stages = {
    configMs: null,
    manifestMs: null,
    wasmImportMs: null,
    moduleInitMs: null,
    cfgsMs: null,
    profileMs: null,
    archiveBindMs: null,
    totalMs: 0,
  };
  let edition = null;
  let present = null;
  let memory64 = false;
  let profileMode = null;
  let archiveCount = 0;
  let cfgCount = 0;

  function snapshot() {
    return {
      edition,
      present,
      memory64,
      stages: { ...stages },
      profileMode,
      archiveCount,
      cfgCount,
    };
  }

  function record(stage, ms) {
    if (!BOOT_STAGE_SET.has(stage)) return snapshot();
    stages[stage] = roundTelemetryMs(ms);
    return snapshot();
  }

  async function measure(stage, fn) {
    const t0 = readClock();
    try {
      return await fn();
    } finally {
      record(stage, readClock() - t0);
    }
  }

  function setConfig(config) {
    edition = SAFE_EDITIONS.has(config?.edition) ? config.edition : null;
    present = SAFE_PRESENT.has(config?.present) ? config.present : null;
    cfgCount = safeTelemetryCount(Array.isArray(config?.cfgs) ? config.cfgs.length : 0);
    return snapshot();
  }

  function setMemory64(value) {
    memory64 = value === true;
    return snapshot();
  }

  function setProfileMode(mode) {
    profileMode = SAFE_PROFILE_MODES.has(mode) ? mode : null;
    return snapshot();
  }

  function setArchiveCount(count) {
    archiveCount = safeTelemetryCount(count);
    return snapshot();
  }

  function finalize() {
    stages.totalMs = roundTelemetryMs(readClock() - startedAt);
    return snapshot();
  }

  return {
    measure,
    record,
    setConfig,
    setMemory64,
    setProfileMode,
    setArchiveCount,
    finalize,
    snapshot,
  };
}

// The status row must leave the layout before the client measures its window.
function setNativeStatus(status, text, state) {
  status.textContent = text;
  status.classList.toggle('error', state === 'error');
  status.setAttribute?.('role', state === 'error' ? 'alert' : 'status');
  status.hidden = state === 'running';
}

// Keep update messages out of the canvas. The headers carry no asset paths,
// publisher URLs, raw errors or game-provided text.
// The artwork notice, followed by what is missing of the HD model packs (if anything).
export function artworkNotice(config, headers) {
  return artworkUpdateNotice(config, headers) + modelsNotice(config, headers) + builtNotice(config, headers);
}
// What differs from the usual game, from the gateway's X-SWG-Game-Files. start: said while the game runs.
// stop: said after it stopped, since it may be the cause.
function gameFileNotes(headers) {
  let notes;
  try { notes = JSON.parse(decodeURIComponent(headers?.get?.('X-SWG-Game-Files') ?? '')); } catch { return { start: '', stop: '' }; }
  const names = list => Array.isArray(list) ? list.filter(n => typeof n === 'string' && n.length <= 90 && /^[\w .()+&\\/-]+$/.test(n)) : [];
  const list = (all, of = all.length) => all.slice(0, 3).join(', ') + (of > 3 ? ` and ${of - 3} more` : '');
  const start = [], stop = [];
  const clash = names(notes?.clash), skipped = names(notes?.skipped), altered = names(notes?.altered);
  if (clash.length) start.push(`Your game folder has files whose names differ only in upper and lower case: ${list(clash)}. Only one of each is used; remove the other.`);
  if (skipped.length) start.push(`Your settings files name files this page cannot use: ${list(skipped)}. The game starts without them.`);
  if (Number.isInteger(notes?.looseMore)) start.push(`Your game folder has more separate game files than this page can use. ${notes.looseMore} of them are left out.`);
  if (notes?.serverTable === 'datatables/commodity/advanced_search_attribute.iff')
    stop.push('None of your server archives has ' + notes.serverTable + '. The usual one with it is swgsource_3.0.tre.');
  if (altered.length) stop.push('Your game files differ from the ones this client was tested with: ' + list(altered, Number.isInteger(notes.of) ? notes.of : altered.length) + '.');
  return { start: start.join(' '), stop: [...start, ...stop].join(' ') };
}
// HD packs built from recipes that could not be used: the game starts without them.
const BUILT_NAME_RE = /^akilleez_hd_[a-z0-9_]{1,48}\.tre$/;
function builtNotice(config, headers) {
  if (config?.edition !== 'hd') return '';
  const value = headers?.get?.('X-SWG-HD-Built');
  const m = typeof value === 'string' ? /^missing=([^;]*);changed=(.*)$/.exec(value) : null;
  if (!m) return '';
  const names = t => (t ? t.split(',') : []);
  const missing = names(m[1]), changed = names(m[2]);
  if (!missing.length && !changed.length || [...missing, ...changed].some(n => !BUILT_NAME_RE.test(n)) || missing.length + changed.length > 64) return '';
  const list = l => l.slice(0, 5).join(', ') + (l.length > 5 ? ' and ' + (l.length - 5) + ' more' : '');
  const parts = [];
  if (missing.length) parts.push('Built HD pack' + (missing.length > 1 ? 's' : '') + ' not found: ' + list(missing) + '.');
  if (changed.length) parts.push('Built HD pack' + (changed.length > 1 ? 's' : '') + ' changed since it was built: ' + list(changed) + '.');
  return ' ' + parts.join(' ') + ' The game starts without ' + (missing.length + changed.length > 1 ? 'them' : 'it') +
    '; open the HD packs page (/native/?hd=packs) to build ' + (missing.length + changed.length > 1 ? 'them' : 'it') + ' again.';
}
// The search entries for built HD packs with new names (manifest.mount); the game's own cfgs do not name them.
// Without a custom.cfg in the game folder (a new player) the gateway lists every HD pack here, with
// maxSearchPriority 99 so the game searches them at their pinned priorities.
const PACKS_CFG = 'hd_packs.cfg';
function packsCfg(mount, maxSearchPriority) {
  if (!Array.isArray(mount) || !mount.length || mount.length > 128) return null;
  if (maxSearchPriority !== undefined && maxSearchPriority !== 99) return null;
  let text = '[SharedFile]\n' + (maxSearchPriority === 99 ? '\tmaxSearchPriority=99\n' : '');
  for (const row of mount) {
    if (!BUILT_NAME_RE.test(row?.name) || !Number.isInteger(row?.priority) || row.priority < 0 || row.priority > 99) return null;
    text += '\tsearchTree_00_' + row.priority + '=' + row.name + '\n';
  }
  return new TextEncoder().encode(text);
}
function artworkUpdateNotice(config, headers) {
  if (config?.edition !== 'hd' || config?.memory64 !== true) return '';
  const source = headers?.get?.('X-SWG-Artwork');
  const count = headers?.get?.('X-SWG-Artwork-Count');
  if (typeof count !== 'string' || !/^(0|[1-9][0-9]{0,3})$/.test(count) || Number(count) > 1024) return '';
  if (source === 'offline') return count === '0'
    ? ' Artwork update unavailable. Using installed files.'
    : ' Artwork update unavailable. Using the last verified selection.';
  if (source !== 'current' && source !== 'local') return '';
  if (count === '0') return ' Using installed artwork.';
  const label = source === 'local' ? 'local' : 'verified';
  return ' Selected ' + count + ' ' + label + ' artwork file' + (count === '1' ? '' : 's') + '.';
}

// HD model packs (wave2_geom 01-06, the pinned set): the gateway mounts all of them or none. Say plainly which
// are missing or changed; the game still runs with HD textures on the original models. `of` is the size of the
// set (an older gateway leaves it out: four packs).
function modelsNotice(config, headers) {
  if (config?.edition !== 'hd') return '';
  const value = headers?.get?.('X-SWG-HD-Models');
  if (typeof value !== 'string' || value === 'complete') return '';
  const m = /^missing=((?:0[1-6](?:,0[1-6]){0,5})?);changed=((?:0[1-6](?:,0[1-6]){0,5})?)(?:;of=([1-6]))?$/.exec(value);
  if (!m || (!m[1] && !m[2])) return '';
  const of = Number(m[3] ?? 4), nums = s => (s ? s.split(',') : []);
  if (nums(m[1]).length + nums(m[2]).length > of || new Set([...nums(m[1]), ...nums(m[2])]).size !== nums(m[1]).length + nums(m[2]).length) return '';
  const name = n => 'akilleez_hd_wave2_geom_' + n + '.tre';
  const list = s => s.split(',').map(name).join(', ');
  const none = nums(m[1]).length === of;
  const parts = [];
  if (m[1]) parts.push((none ? 'The HD model packs are not installed (' : 'Missing HD model pack' +
    (m[1].includes(',') ? 's: ' : ': ')) + list(m[1]) + (none ? ').' : '.'));
  if (m[2]) parts.push('Not the released file' + (m[2].includes(',') ? 's' : '') + ': ' + list(m[2]) + '.');
  return ' ' + parts.join(' ') + ' Using HD textures on the original models.';
}

const TERRAIN_CFG = 'hd_environment.cfg';
// The HD install's remaster_gfx.cfg fixes the mode at 3840x2160 ("match the display")
// whatever the window. By default the page draws at the window's real pixels (stage CSS size x
// devicePixelRatio, so page zoom and display scale count), at most the installed size: a 1080p
// screen no longer computes four times the pixels it shows. Saved window layouts are brought to
// that size (carryLayouts). ?render=WxH picks a size explicitly and wins;
// ?render=install keeps the installed size. The size is chosen once per start: resizing the window
// later scales the picture, and the next start uses the new size. Historical keeps options.cfg.
// Loaded last, so it overrides the earlier @files (ConfigFile reads a key's last value).
const DISPLAY_CFG = 'display_fit.cfg';
// The sign-in typed on the start page. The game connects with it once, and shows its own
// sign-in screen if that fails. The file exists in memory only and is never saved with the profile.
const ACCOUNT_CFG = 'start_page_sign_in.cfg';
async function takeStartPageSignIn(signal) {
  if (globalThis.location?.hash !== '#sign-in') return null;
  try { globalThis.history.replaceState(null, '', globalThis.location.pathname + globalThis.location.search); } catch {}
  try {
    const response = await fetch('/api/native-sign-in', { method: 'POST', mode: 'same-origin', credentials: 'same-origin',
      cache: 'no-store', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: '{"take":true}',
      signal: signal ?? undefined });
    return response.ok ? signInCfg(await response.json()) : null;
  } catch { return null; }
}
function signInCfg({ username, password } = {}) {
  // ConfigFile reads a quoted value up to the next quote and has no escape for one.
  const plain = v => typeof v === 'string' && /^[ !#-~]*$/.test(v);
  if (!username || !plain(username)) return null;
  return '[ClientGame]\n\tloginClientID="' + username + '"\n' +
    (plain(password) ? '\tloginClientPassword="' + password + '"\n\tautoConnectToLoginServer=true\n' : '');
}
const RENDER_MIN = [640, 480], RENDER_MAX = [7680, 4320];
export function renderSize(config, stage, { devicePixelRatio = globalThis.devicePixelRatio, search = globalThis.location?.search } = {}) {
  if (config?.edition !== 'hd') return null;
  const clamp = (v, i) => Math.min(RENDER_MAX[i], Math.max(RENDER_MIN[i], v));
  let choice = null;
  try { choice = new URLSearchParams(typeof search === 'string' ? search : '').get('render'); } catch {}
  // Layout guard: CuiSettings (load_form_0006) and CuiChatHistory (load_0003) drop every saved
  // window position and size when the stored screen size differs from the current one by even a
  // pixel, and the next save overwrites the layout. So the window size measured here is only a
  // first guess: after the profile is attached, a saved layout's size replaces it (fitDisplay).
  const explicit = typeof choice === 'string' ? /^([1-9]\d{2,4})x([1-9]\d{2,4})$/.exec(choice) : null;
  if (explicit) return { width: clamp(Number(explicit[1]), 0), height: clamp(Number(explicit[2]), 1), source: 'choice' };
  if (choice === 'install') return null;
  if (typeof stage?.getBoundingClientRect !== 'function') return null;
  const rect = stage.getBoundingClientRect();
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const w = Math.round(Number(rect?.width) * dpr), h = Math.round(Number(rect?.height) * dpr);
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1) return null;
  return { width: clamp(w, 0), height: clamp(h, 1), source: choice === 'window' ? 'window' : 'screen' };
}

// "HD models and textures" in the game's graphics options (SwgCuiOptGraphics.cpp, HdFiles). The game reads the plain
// values here, sets `wanted`, and calls save() on OK, pause() at a click, ask() every 2 s while the options are open.
// The gateway keeps the choice, downloads, and decides the edition at the next start; this run keeps its files.
// state: 0 no such choice here (the rows stay hidden), 1 not installed, 2 downloading, 3 paused, 4 complete.
const HD_STATES = { none: 1, downloading: 2, paused: 3, complete: 4 };
async function askHd(post, load = fetch) {
  const response = await load(BASE + 'hd-choice.json', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(5000),
    ...(post && { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(post) }) });
  const now = await response.json();
  if (!response.ok || typeof now?.hd !== 'boolean' || !HD_STATES[now.state]) throw Error('hd choice');
  return now;
}
async function hdChoice(inUse, load = fetch) {
  const call = post => askHd(post, load);
  let saved = inUse, failed = false, busy = false, last = Promise.resolve();
  const choice = { state: 0, percent: 0, gigabytes: 0, gigabytesFree: 0, enoughSpace: false, paused: false, failed: false, leftOut: 0, inUse, wanted: inUse,
    get notSaved() { return failed && choice.wanted === saved; }, save() {}, pause() {}, ask() {} };
  const show = now => {
    saved = now.hd; choice.state = HD_STATES[now.state]; choice.paused = now.state === 'paused'; choice.leftOut = Number(now.leftOut) || 0; choice.failed = choice.paused && Boolean(now.reasonCode); choice.enoughSpace = now.enoughSpace === true;
    const total = Number(now.bytesTotal) || 0;
    choice.percent = total > 0 ? Math.min(99, Math.floor(100 * (Number(now.bytesDone) || 0) / total)) : 0;
    choice.gigabytes = Math.ceil(total / 1e9); choice.gigabytesFree = Math.floor((Number(now.freeBytes) || 0) / 1e9);
  };
  try { show(await call()); choice.wanted = saved; } catch { return choice; }
  choice.save = () => last = last.then(async () => {
    const wanted = choice.wanted;
    if (wanted === saved) return;
    try { show(await call({ hd: wanted })); failed = false; } catch { failed = true; if (choice.wanted === wanted) choice.wanted = saved; }
  });
  choice.pause = paused => {
    if (paused === choice.paused) return last;
    choice.paused = paused;
    return last = last.then(async () => { try { show(await call({ paused })); } catch { choice.paused = choice.state === 3; } });
  };
  // Never touches `wanted`: the player may have clicked and not pressed OK yet.
  choice.ask = () => {
    if (busy) return last;
    busy = true;
    return last = last.then(async () => { try { show(await call()); } catch {} finally { busy = false; } });
  };
  return choice;
}

// The display keys the HD start reads from its @files, last value wins (ConfigFile).
const DISPLAY_KEYS = { clientgraphics: { screenwidth: 'width', screenheight: 'height' }, clientuserinterface: { uiscalingfactor: 'uiScale' } };
function installedDisplay(texts) {
  const out = {};
  for (const bytes of texts) {
    if (!(bytes instanceof Uint8Array)) continue;
    let section = '';
    for (const raw of new TextDecoder().decode(bytes).split(/\r?\n/)) {
      const line = raw.trim();
      const head = /^\[([^\]]+)\]$/.exec(line);
      if (head) { section = head[1].trim().toLowerCase(); continue; }
      const kv = /^([A-Za-z0-9_]+)\s*=\s*([0-9.]+)\s*$/.exec(line);
      const key = kv && DISPLAY_KEYS[section]?.[kv[1].toLowerCase()];
      if (key && Number.isFinite(Number(kv[2])) && Number(kv[2]) > 0) out[key] = Number(kv[2]);
    }
  }
  return out;
}

// The interface factor follows the drawing height (2.0 at 2160, 1.0 at 1080 for the installed 2.0
// at 2160) but never drops below 1.0 while the screen has at least MIN_LAYOUT_HEIGHT pixels: text keeps
// its original size there. Below that the layout stays MIN_LAYOUT_HEIGHT units tall (factor = height /
// MIN_LAYOUT_HEIGHT), the smallest height at which the login, galaxy and character screens are complete
// at factor 1.0 (measured on the live server: the galaxy name and Change Galaxy collapse at 720 units,
// complete at 768). Never so large that the options window (651x622 units, top at 22) leaves the
// screen, within the engine's 0.5 to 4 (ConfigClientUserInterface). Rounded down to 0.001 so it still fits.
const OPTIONS_WINDOW = Object.freeze({ width: 651, height: 622, top: 22, minWidth: 630, minHeight: 490 });
function uiFactor(width, height, installed = {}) {
  const MIN_LAYOUT_HEIGHT = 768;
  const base = installed.uiScale > 0 && installed.height > 0 ? installed.uiScale / installed.height : 1 / 1080;
  const byHeight = height >= MIN_LAYOUT_HEIGHT ? Math.max(1, height * base) : height / MIN_LAYOUT_HEIGHT;
  const f = Math.min(byHeight, width / OPTIONS_WINDOW.width, height / (OPTIONS_WINDOW.top + OPTIONS_WINDOW.height));
  return Math.min(4, Math.max(0.5, Math.floor(f * 1000 + 1e-6) / 1000));
}

// Final size for this start, once the installed cfgs and the profile's saved layouts are known.
// At the installed size the file is exactly what it was before the interface factor existed: no
// file for the default, only the mode keys for a layout or a ?render= choice.
// Without installed values (a player with no remaster_gfx.cfg, or one without display keys) the remaster's own
// 3840x2160 at 2.0 is the cap and the reference for the factor; the config is then always written. An installed
// size without a factor draws at the engine's default factor, 1.0.
const DISPLAY_REFERENCE = Object.freeze({ width: 3840, height: 2160, uiScale: 2 });
const displayReference = installed => {
  const size = installed.width > 0 && installed.height > 0;
  return { width: size ? installed.width : DISPLAY_REFERENCE.width, height: size ? installed.height : DISPLAY_REFERENCE.height,
    uiScale: installed.uiScale > 0 ? installed.uiScale : size ? 1 : DISPLAY_REFERENCE.uiScale };
};
function fitDisplay(fit, installed = {}, layout = null) {
  if (!fit && !layout) return null;
  const ref = displayReference(installed);
  let size = fit?.source === 'choice' ? fit : layout ?? fit;
  if (size.source === 'screen' || size.source === 'window') {
    const k = Math.min(1, ref.width / size.width, ref.height / size.height);
    size = { width: Math.max(RENDER_MIN[0], Math.round(size.width * k)), height: Math.max(RENDER_MIN[1], Math.round(size.height * k)), source: size.source };
  }
  if (size.width === installed.width && size.height === installed.height)
    return size.source === 'screen' ? null : { width: size.width, height: size.height, source: size.source };
  return { width: size.width, height: size.height, source: size.source, uiScale: uiFactor(size.width, size.height, ref) };
}
// Layout size. The engine saves the screen size with each character's window layout
// (profiles/<login>/<cluster>/<id>.uis, CuiSettings; .cht, CuiChatHistory: FORM UIST|... >
// FORM 0006|0003 > RESO int32 width, int32 height) and discards every saved window size and
// position on load unless the current size matches exactly. So an HD start must use the size the
// saved layouts were made at; only a profile without layouts may take the window size. Each
// layout file is copied once to <name>.pre-fit.bak before the first start that reads it here.
const LAYOUT_RE = /\.(?:uis|cht)$/, LAYOUT_BACKUP = '.pre-fit.bak', LAYOUT_MAX_FILES = 4096, LAYOUT_MAX_BYTES = 16 << 20;
function layoutReso(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 40) return null;
  if (bytes[0] !== 0x46 || bytes[1] !== 0x4f || bytes[2] !== 0x52 || bytes[3] !== 0x4d ||
      bytes[12] !== 0x46 || bytes[13] !== 0x4f || bytes[14] !== 0x52 || bytes[15] !== 0x4d ||
      bytes[24] !== 0x52 || bytes[25] !== 0x45 || bytes[26] !== 0x53 || bytes[27] !== 0x4f ||
      bytes[28] !== 0 || bytes[29] !== 0 || bytes[30] !== 0 || bytes[31] !== 8) return null;
  for (let i = 8; i < 12; i++) if (bytes[i] < 0x41 || bytes[i] > 0x5a) return null;
  for (let i = 20; i < 24; i++) if (bytes[i] < 0x30 || bytes[i] > 0x39) return null;
  const width = bytes[32] | (bytes[33] << 8) | (bytes[34] << 16) | (bytes[35] << 24);
  const height = bytes[36] | (bytes[37] << 8) | (bytes[38] << 16) | (bytes[39] << 24);
  if (width < 64 || height < 64 || width > 16384 || height > 16384) return null;
  return { width, height };
}
// Layouts follow the drawing size. The engine keeps window sizes and positions only when the RESO in a layout file
// equals the current size, so before each HD start every layout file is brought to the size of this start:
//  - one copy per size group is kept beside it (<file>.<W>x<H>.fit, at that size; sizes within LAYOUT_NEAR of a kept
//    one share its group, so a toolbar or bookmark bar does not start a new one), and the original once as .pre-fit.bak;
//  - windows keep their interface units (the factor follows the height), each axis anchored to the nearer edge or the
//    centre, and every window is kept on the screen;
//  - a group's own copy gives the places and sizes of the windows it knows, and nothing else (layoutMerge). Toolbar slots,
//    chat and everything else in these files always come from the live file, which is the newest;
//  - a window that an earlier version left short or pushed inside is put right (layoutHeal);
//  - the live file is kept as .before-start.bak before it is replaced, and what replaces it as .start.bak: while the live
//    file is still exactly that, the game has not saved, and the next start begins from the kept file again.
// A file that cannot be read as a layout is left exactly as it is.
// The toolbar and the pet bar save their place as plain numbers (SwgCuiToolbar::saveSettings), which the engine applies at any
// picture size without a look at the edges. So they are brought along like a window, also before a start in Classic, where
// the engine puts the other windows back itself. Sizes from ui_ground_hud_toolbar_skinned.inc.
const LAYOUT_BARS = { toolbarLocation: [569, 84], petBarLocation: [358, 55] }, LAYOUT_BEFORE = '.before-start.bak', LAYOUT_START = '.start.bak';
const LAYOUT_EDGE = 10;   // a window with at most this many units free at both edges fills the screen
const LAYOUT_NEAR = 0.15, LAYOUT_KEEP_RE = /\.(\d{3,5})x(\d{3,5})\.fit$/;
function layoutParse(bytes) {
  const be = o => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const le = o => bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
  const tag = o => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (!layoutReso(bytes) || be(4) + 8 > bytes.length || be(16) + 20 > be(4) + 8) return null;
  const windows = [];
  const end = 20 + be(16);
  let at = 24;
  while (at < end) {
    if (at + 8 > end) return null;
    const len = be(at + 4), next = at + 8 + len;
    if (next > end) return null;
    if (tag(at) === 'FORM' && len >= 4 && tag(at + 8) === 'OWNE') {
      const w = { at, next, name: null, size: null, loca: null, bars: [] };
      for (let c = at + 12; c < next;) {
        if (c + 8 > next) return null;
        const n = be(c + 4);
        if (c + 8 + n > next) return null;
        if (tag(c) === 'NAME') [w.nameEnd, w.name] = [c + 8 + n, String.fromCharCode(...bytes.subarray(c + 8, c + 8 + Math.min(n, 1024)))];
        if (tag(c) === 'SIZE' && n === 8) w.size = c + 8;
        if (tag(c) === 'LOCA' && n === 8) w.loca = c + 8;
        if (tag(c) === 'FORM' && n >= 4 && tag(c + 8) === 'INTS')
          for (let d = c + 12, stop = c + 8 + n; d + 8 <= stop; d += 8 + be(d + 4)) {   // DATA: name, 0, int32
            const m = be(d + 4), at = d + 4 + m;
            if (tag(d) !== 'DATA' || m < 6 || m > 32 || at + 4 > stop || bytes[at - 1] !== 0) continue;
            const key = String.fromCharCode(...bytes.subarray(d + 8, at - 1)), size = LAYOUT_BARS[key.slice(0, -1)], axis = 'XY'.indexOf(key.slice(-1));
            if (size && axis >= 0) w.bars.push({ at, axis, key, size: size[axis] });
          }
        c += 8 + n;
      }
      windows.push(w);
    }
    at = next;
  }
  return { reso: layoutReso(bytes), windows, le };
}
// The engine's interface size for a drawing size (CuiManager computeVirtualDimension, in float).
function layoutUnits(width, height, installed) {
  const f = width === installed.width && height === installed.height && installed.uiScale > 0 ? installed.uiScale : uiFactor(width, height, installed);
  const fs = Math.fround(f), v = n => (fs === 1 ? n : Math.max(1, Math.trunc(Math.fround(Math.fround(Math.fround(n) / fs) + 0.5))));
  return [v(width), v(height)];
}
const layoutPut = (out, o, v) => { out[o] = v & 255; out[o + 1] = (v >>> 8) & 255; out[o + 2] = (v >>> 16) & 255; out[o + 3] = (v >>> 24) & 255; };
// A place in a screen of `to` units for one of `from` units: the nearer edge or the centre stays; trunc keeps a move and its
// reverse exact. The whole window is kept on the screen, but for the `over` units that already stood out at the far edge.
function layoutPlace(pos, size, from, to, over = 0) {
  const d = to - from, mid = pos + size / 2;
  const moved = mid < from / 3 ? pos : mid > (2 * from) / 3 ? pos + d : pos + Math.trunc(d / 2);
  return Math.max(0, Math.min(moved, over ? to - size + over : to - Math.min(size, to)));
}
// The toolbar and the pet bar alone. Without `from` they are only kept on the screen. The same bytes if nothing moves.
function layoutBars(bytes, to, from = to) {
  const parsed = layoutParse(bytes);
  let out = bytes;
  for (const w of parsed?.windows ?? []) for (const b of w.bars) {
    const pos = parsed.le(b.at), over = pos + b.size - from[b.axis];     // a few units over the edge are the player's own
    const next = layoutPlace(pos, b.size, from[b.axis], to[b.axis], over > 0 && over <= LAYOUT_EDGE ? over : 0);
    if (next === pos) continue;
    if (out === bytes) out = bytes.slice();
    layoutPut(out, b.at, next);
  }
  return out;
}
// `plain`: as versions up to 27 did it, without the two rules for windows at the edges (for layoutHeal).
function layoutCarry(bytes, target, installed, plain = false) {
  const parsed = layoutParse(bytes);
  if (!parsed) return null;
  const from = layoutUnits(parsed.reso.width, parsed.reso.height, installed), to = layoutUnits(target.width, target.height, installed);
  const bars = layoutBars(bytes, to, from), out = bars === bytes ? bytes.slice() : bars;
  const put = (o, v) => layoutPut(out, o, v), at = (o, axis) => parsed.le(o + 4 * axis);
  // A window that begins outside: this screen was larger than its factor says, so what stands out here is no guide.
  const larger = parsed.windows.some(w => w.loca !== null && (at(w.loca, 0) >= from[0] || at(w.loca, 1) >= from[1]));
  for (const w of parsed.windows) {
    for (let axis = 0; axis < 2; axis++) {
      const size = w.size === null ? 0 : at(w.size, axis), pos = w.loca === null ? null : at(w.loca, axis);
      const rest = pos === null || w.size === null ? null : from[axis] - pos - size;     // free units at the far edge
      // From edge to edge before (the experience bar leaves 6 and 4 units free): from edge to edge again.
      if (!plain && rest !== null && pos >= 0 && pos <= LAYOUT_EDGE && rest >= 0 && rest <= LAYOUT_EDGE) {
        put(w.size + 4 * axis, Math.max(1, size + to[axis] - from[axis]));
        continue;
      }
      // The button bar's page stands out by 104 units; its round button is in the part that shows.
      const over = rest !== null && rest < 0 && !larger && !plain ? -rest : 0;
      if (w.size !== null) put(w.size + 4 * axis, over ? size : Math.max(0, Math.min(size, to[axis])));
      if (pos !== null) put(w.loca + 4 * axis, layoutPlace(pos, size, from[axis], to[axis], over));
    }
  }
  put(32, target.width); put(36, target.height);
  return out;
}
// Versions up to 27 left the experience bar short, and pushed the button bar with the round menu button inside, on the way
// from one size to another. The kept copies prove it: if this window is to the unit where those versions put it, starting
// from a copy, nobody has touched it since, and it goes where layoutCarry puts it now. One that was moved stays.
const LAYOUT_HEAL = /^(?:space_)?SwgCui(?:ExpMonitor|ButtonBar)\0?$/;
function layoutHeal(bytes, copies, installed) {
  const parsed = layoutParse(bytes), out = bytes.slice();
  let healed = false;
  const find = (b, name) => layoutParse(b)?.windows.find(w => w.name === name && w.size !== null && w.loca !== null);
  const place = (b, w) => [...b.subarray(w.size, w.size + 8), ...b.subarray(w.loca, w.loca + 8)].join();
  for (const w of parsed?.windows ?? []) {
    if (!LAYOUT_HEAL.test(w.name ?? '') || w.size === null || w.loca === null) continue;
    const now = place(bytes, w);
    const made = copy => {
      const at = find(copy, w.name) && [null, ...copies.map(c => layoutParse(c)?.reso)];
      if (!at) return false;
      return at.some(via => {                                // straight here, or by way of another size
        const carried = layoutCarry(via ? layoutCarry(copy, via, installed, true) : copy, parsed.reso, installed, true);
        return place(carried, find(carried, w.name)) === now;
      });
    };
    for (const copy of copies) {
      if (!made(copy)) continue;
      const right = layoutCarry(copy, parsed.reso, installed), r = find(right, w.name);
      if (place(right, r) === now) continue;
      out.set(right.subarray(r.size, r.size + 8), w.size); out.set(right.subarray(r.loca, r.loca + 8), w.loca);
      healed = true;
      break;
    }
  }
  return healed ? out : bytes;
}
// `content` with the places and sizes of the same windows in `places`, both for the same screen; all other bytes as they are.
// `only`: just the places of the two toolbars, for Classic, where the engine places the windows itself.
function layoutMerge(content, places, only = false) {
  const c = layoutParse(content), p = layoutParse(places);
  if (!c || !p) return content;
  const known = new Map(p.windows.map(w => [w.name, w])), parts = [], pairs = c.windows.map(w => [w, known.get(w.name)]);
  const bars = content.slice();
  for (const [w, k] of pairs) for (const b of w.bars) {
    const from = k?.bars.find(x => x.key === b.key);
    if (from) bars.set(places.subarray(from.at, from.at + 4), b.at);
  }
  const lengthOf = (o, v) => { bars[o] = v >>> 24; bars[o + 1] = v >>> 16; bars[o + 2] = v >>> 8; bars[o + 3] = v; };
  const length = o => ((bars[o] << 24) | (bars[o + 1] << 16) | (bars[o + 2] << 8) | bars[o + 3]) >>> 0;
  if (only) return bars;
  let done = 0, grown = 0;
  for (const [w, k] of pairs) {
    if (!k || w.name === null) continue;
    // NAME, SIZE, LOCA in this order (CuiSettings save_owner_0006); a chunk is its 8 byte head and 8 bytes
    let more = 0, at = w.nameEnd;
    for (const key of ['size', 'loca']) {
      if (w[key] !== null) at = w[key] + 8;
      if (k[key] === null) continue;
      if (w[key] !== null) { bars.set(places.subarray(k[key], k[key] + 8), w[key]); continue; }
      parts.push([at, places.subarray(k[key] - 8, k[key] + 8)]);
      more += 16;
    }
    if (more) { lengthOf(w.at + 4, length(w.at + 4) + more); grown += more; }
  }
  if (!grown) return bars;
  lengthOf(4, length(4) + grown); lengthOf(16, length(16) + grown);
  const out = new Uint8Array(bars.length + grown);
  let to = 0;
  for (const [at, chunk] of parts) {
    out.set(bars.subarray(done, at), to); to += at - done; done = at;
    out.set(chunk, to); to += chunk.length;
  }
  out.set(bars.subarray(done), to);
  return out;
}
function layoutNear(sizes, target) {
  let best = null, score = Infinity;
  for (const s of sizes) {
    const dw = Math.abs(s.width - target.width) / s.width, dh = Math.abs(s.height - target.height) / s.height;
    if (dw <= LAYOUT_NEAR && dh <= LAYOUT_NEAR && dw + dh < score) { best = s; score = dw + dh; }
  }
  return best;
}
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
// `classic`: the interface size [width, height] of a start in Classic; then only the two bars are brought along.
function carryLayouts(FS, target, installed, root = '/swg/profiles', classic = null) {
  const changed = [], units = classic ?? layoutUnits(target.width, target.height, installed);
  const walk = (dir, depth) => {
    let names;
    try { names = FS.readdir(dir); } catch { return; }
    const set = new Set(names);
    for (const name of names) {
      if (name === '.' || name === '..') continue;
      const path = dir + '/' + name;
      let st;
      try { st = FS.lstat ? FS.lstat(path) : FS.stat(path); } catch { continue; }
      if (FS.isDir?.(st.mode)) { if (depth < 3) walk(path, depth + 1); continue; }
      if (!FS.isFile?.(st.mode) || !LAYOUT_RE.test(name) || st.size < 40 || st.size > LAYOUT_MAX_BYTES) continue;
      const write = (p, data) => {
        FS.writeFile(p, data);
        if (!sameBytes(FS.readFile(p), data)) throw Error('layout copy not confirmed');
      };
      try {
        const disk = FS.readFile(path);
        if (!layoutParse(disk)) continue;                    // not a layout we can read: leave it alone
        const last = set.has(name + LAYOUT_BEFORE) && set.has(name + LAYOUT_START) && sameBytes(disk, FS.readFile(path + LAYOUT_START)) ? FS.readFile(path + LAYOUT_BEFORE) : null;
        const saved = last && layoutParse(last) ? last : disk;                               // the newest that the game itself saved
        const copies = !name.endsWith('.uis') ? [] : names.filter(n => n.startsWith(name + '.') && /\.(?:fit|fit\.bak|pre-fit\.bak)$/.test(n)).flatMap(n => {
          const st = FS.stat(dir + '/' + n);
          return st.size <= LAYOUT_MAX_BYTES ? [FS.readFile(dir + '/' + n)] : [];
        }).filter(b => layoutParse(b));
        const live = layoutHeal(saved, copies, installed);
        const { reso } = layoutParse(live), same = reso.width === target.width && reso.height === target.height;
        const backup = () => { if (!set.has(name + LAYOUT_BACKUP)) { write(path + LAYOUT_BACKUP, saved); set.add(name + LAYOUT_BACKUP); } };
        // The live file is replaced only when what the game saved is kept, and it comes back if the new one cannot be written.
        const replace = next => {
          if (sameBytes(next, disk)) return;
          backup();
          write(path + LAYOUT_BEFORE, saved);
          write(path + LAYOUT_START, next);
          try { write(path, next); } catch (error) { try { FS.writeFile(path, disk); } catch {} throw error; }
          changed.push(path);
        };
        const kept = names.flatMap(n => {
          const m = n.startsWith(name + '.') && LAYOUT_KEEP_RE.exec(n.slice(name.length));
          return m && n === name + '.' + m[1] + 'x' + m[2] + '.fit' ? [{ width: Number(m[1]), height: Number(m[2]), name: n }] : [];
        });
        const liveGroup = layoutNear(kept, reso);
        // Same size, no other known: nothing to do, but for a bar outside the screen.
        if (same && (classic || !liveGroup)) { replace(layoutBars(live, units)); continue; }
        backup();
        // keep the places of the live layout as its group's copy, at the group's own size, so every size of a group is
        // carried from the same copy and moving between them never drifts. Also before Classic, which saves its own places
        const group = liveGroup ?? { width: reso.width, height: reso.height, name: name + '.' + reso.width + 'x' + reso.height + '.fit' };
        const own = group.width === reso.width && group.height === reso.height ? live : layoutCarry(live, group, installed);
        // Earlier versions brought a whole copy back: it may hold the only toolbar or chat the player still misses.
        if (liveGroup && !set.has(group.name + '.bak')) write(dir + '/' + group.name + '.bak', FS.readFile(dir + '/' + group.name));
        write(dir + '/' + group.name, own);
        if (!liveGroup) kept.push(group);
        if (same) { replace(layoutBars(live, units)); continue; }
        if (classic) {
          const mine = kept.find(k => k.width === target.width && k.height === target.height);
          const bars = layoutBars(live, units, layoutUnits(reso.width, reso.height, installed));
          replace(mine ? layoutBars(layoutMerge(bars, FS.readFile(dir + '/' + mine.name), true), units) : bars);
          continue;
        }
        const source = layoutNear(kept, target), carried = layoutCarry(live, target, installed);
        const places = source && layoutCarry(layoutHeal(FS.readFile(dir + '/' + source.name), copies, installed), target, installed);
        replace(layoutBars(places ? layoutMerge(carried, places) : carried, units));
      } catch (error) {
        console.warn('native client: layout carry-over skipped:', safeErrorText(error));
      }
    }
  };
  walk(root, 0);
  return changed;
}
// Classic and HD use one saved options file, and each keeps its own graphics and detail options in it. Classic has no
// settings file for them and saves every value it has, which HD would then take for choices of the player.
// Before the game starts the page puts the values of this edition into the file. Those of the other one wait beside it,
// with a note of whose values are in the file. An option that is not named here (sound, keys, camera view) stays common.
const OPTIONS_FILE = '/swg/local_machine_options.iff', OPTIONS_OTHER = '/swg/local_machine_options.other.iff', OPTIONS_BACKUP = OPTIONS_FILE + '.bak';
// Section, name and what Classic saves without being asked, where HD ships another value (null: the same in both).
const OPTIONS_OWN = new Map([
  ['SharedUtility/WorldSnapshot', { detailLevelBias: 0 }],
  ['ClientObject', { forceLowDetailLevels: null, forceHighDetailLevels: 0, detailLevelBias: 1, crossFadeEnabled: 0, fadeInEnabled: null,
    renderShadows: 0, meshShadows: null, skeletalShadows: 0, shadowDetailLevel: 0, volumetricShadowDistanceLevel: 0 }],
  ['ClientSkeletalAnimation', { lodBias: 1 }],
  ['ClientTerrain', { staticNonCollidableFloraEnabled: null, staticNonCollidableFloraDistance: 64, dynamicNearFloraEnabled: null, dynamicNearFloraDistance: 32,
    dynamicFarFloraEnabled: null, specularTerrainEnabled: null, deferredSpecularTerrainEnabled: null }],
  ['RemasterFlora', { staticNonCollidableFloraDistance: 64, dynamicNearFloraDistance: 32 }],   // HD's second copy of the two distances
  ['ClientProceduralTerrainAppearance_LevelOfDetail', { threshold: 4, forceHighThreshold: 4.5, useHeightBias: null }],
  ['ClientGraphics/Antialias', { enable: 0 }],
  ['ClientGraphics/PostProcessingEffectsManager', { enable: 1 }],
  ['ClientGame/Bloom', { enable: 1 }],
  ['ClientGraphics', { brightness: null, contrast: null, gamma: null }],
  ['Game', { groundBrightness: null, groundContrast: null, groundGamma: null }],
  ['ClientGame', { cameraFarPlane: null }],
].flatMap(([section, names]) => Object.entries(names).map(([name, value]) => [section + '\0' + name, value])));
// No row in the options changes this one: at 0 it stands in the file only when Classic has written it.
const byClassic = row => row.key === 'SharedUtility/WorldSnapshot\0detailLevelBias' && row.value === 0;
// Only HD saves these, and Classic is never given them.
const byHd = row => row.key.startsWith('RemasterFlora\0');

// FORM OPTN > FORM 0003 > one BOOL, FLT, INT, STDS or UNIS per option: value, section, name, version (0002 has no version).
function optionRows(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 24 || bytes.length > 1048576) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), tag = at => String.fromCharCode(...bytes.subarray(at, at + 4));
  const kind = tag(20);
  if (tag(0) !== 'FORM' || tag(8) !== 'OPTN' || tag(12) !== 'FORM' || (kind !== '0003' && kind !== '0002') ||
      v.getUint32(4) !== bytes.length - 8 || v.getUint32(16) !== bytes.length - 20) return null;
  const rows = [];
  for (let at = 24; at < bytes.length;) {
    const end = at + 8 <= bytes.length ? at + 8 + v.getUint32(at + 4) : Infinity;
    if (end > bytes.length) return null;
    const type = tag(at), size = { 'BOOL': 1, 'FLT ': 4, 'INT ': 4 }[type];
    let raw = bytes.slice(at, end), key = '', value;
    if (kind === '0002') {
      raw = new Uint8Array(end - at + 4);
      raw.set(bytes.subarray(at, end));
      new DataView(raw.buffer).setUint32(4, raw.length - 8);
    }
    if (size) {
      const first = at + 8 + size, mid = bytes.indexOf(0, first), last = mid < 0 ? -1 : bytes.indexOf(0, mid + 1);
      if (last < 0 || last >= end) return null;
      key = String.fromCharCode(...bytes.subarray(first, last));
      value = size === 1 ? bytes[at + 8] : type === 'FLT ' ? v.getFloat32(at + 8, true) : v.getInt32(at + 8, true);
    }
    rows.push({ key, value, raw });
    at = end;
  }
  return rows;
}

function optionBytes(rows) {
  const size = rows.reduce((sum, row) => sum + row.raw.length, 24), out = new Uint8Array(size), v = new DataView(out.buffer);
  const tag = (at, text) => { for (let i = 0; i < 4; i++) out[at + i] = text.charCodeAt(i); };
  tag(0, 'FORM'); v.setUint32(4, size - 8); tag(8, 'OPTN'); tag(12, 'FORM'); v.setUint32(16, size - 20); tag(20, '0003');
  let at = 24;
  for (const row of rows) { out.set(row.raw, at); at += row.raw.length; }
  return out;
}

function optionNote(name, value) {
  const text = 'PageOptions\0' + name + '\0', raw = new Uint8Array(16 + text.length), v = new DataView(raw.buffer);
  for (let i = 0; i < 4; i++) raw[i] = 'INT '.charCodeAt(i);
  v.setUint32(4, raw.length - 8);
  v.setInt32(8, value, true);
  for (let i = 0; i < text.length; i++) raw[12 + i] = text.charCodeAt(i);
  return { raw };
}

const savedOptions = FS => [OPTIONS_FILE, OPTIONS_OTHER].map(path => { try { return FS.readFile(path); } catch { return null; } });

// before: the two files as they were before the player could import others. hdCfgs: HD's settings files.
// beginClassic: the run has HD at hand and begins in Classic. Classic's values belong in the options file, and HD's beside it as
// a start in HD would find them, because the game takes them from there when the player changes to HD.
// All writes happen in one turn, and the browser's store takes the changes of one turn together or not at all.
function editionOptions(FS, edition, before, hdCfgs = [], beginClassic = false) {
  if (edition !== 'hd' && edition !== 'source') return;   // Historical Preservation has a store of its own
  const steps = edition === 'hd' ? beginClassic ? [true, false] : [true] : [false];   // for HD?
  const now = savedOptions(FS), same = (a, b) => a === b || Boolean(a && b && sameBytes(a, b));
  if (!steps[0] && !now[1]) return;   // HD was never here
  const written = [];
  try {
    const write = (path, data, old) => {
      written.push([path, old]);
      FS.writeFile(path, data);
      if (!sameBytes(FS.readFile(path), data)) throw Error('saved options not confirmed');
    };
    let [disk, side] = now;
    if (before && !(same(disk, before[0]) && same(side, before[1]))) {
      if (same(disk, before[0])) side = before[1];        // the note came without the options file it belongs to
      else if (same(side, before[1])) side = null;        // an options file from elsewhere: nobody knows whose values it has
    }
    const named = hdCfgs.some(cfg => cfg && /^[ \t]*\[SharedUtility\/WorldSnapshot\][^[]*^[ \t]*detailLevelBias[ \t]*=/im.test(new TextDecoder().decode(cfg)));
    const canonical = bytes => { const rows = optionRows(bytes) ?? []; return optionBytes([...rows.filter(row => !OPTIONS_OWN.has(row.key)), ...rows.filter(row => OPTIONS_OWN.has(row.key))]); };
    for (const [step, hd] of steps.entries()) {
      const rows = optionRows(disk), note = optionRows(side), noted = name => note?.find(row => row.key === 'PageOptions\0' + name)?.value;
      const common = (rows ?? []).filter(row => !OPTIONS_OWN.has(row.key)), old = (rows ?? []).filter(row => OPTIONS_OWN.has(row.key));
      let own = old, other = (note ?? []).filter(row => OPTIONS_OWN.has(row.key)), live = noted('live'), cleaned = noted('cleaned') === 1;
      if (live !== 0 && live !== 1) { live = rows ? 0 : +hd; other = own; cleaned = false; }   // both begin with what is there
      else if (step) {}   // the first step wrote it
      // Another window, or an earlier version of this page, saved last: the file has the values of the edition that wrote it.
      else if (live === 0 && old.some(byHd)) { live = 1; other = old.some(byClassic) ? own : []; }
      else if (live === 1 && (!hd || named) && old.some(byClassic) && !old.some(byHd)) { live = 0; other = own; }
      const changes = live !== +hd;
      if (changes) [own, other] = [other, own];
      if (!hd) own = own.filter(row => !byHd(row));
      // Not only once: an earlier version of this page may have run in between.
      if (hd && own.some(byClassic) && (!cleaned || named)) {
        if (!changes) other = own;
        own = own.filter(row => OPTIONS_OWN.get(row.key) !== row.value);
      }
      // A damaged file is left to the game, unless this edition's values wait beside it.
      if (!sameBytes(optionBytes(own), optionBytes(old))) disk = optionBytes([...common, ...own]);
      side = optionBytes([optionNote('live', +hd), optionNote('cleaned', +(hd || cleaned)), ...other]);
    }
    if (steps.length > 1 && same(disk, canonical(now[0]))) disk = now[0];   // there and back
    if (!same(disk, now[0])) {
      if (now[0]) { try { FS.readFile(OPTIONS_BACKUP); } catch { write(OPTIONS_BACKUP, now[0], null); } }
      write(OPTIONS_FILE, disk, now[0]);
    }
    if (!same(side, now[1])) write(OPTIONS_OTHER, side, now[1]);
  } catch (error) {
    for (const [path, data] of written) { try { if (data) FS.writeFile(path, data); else FS.unlink(path); } catch {} }
    console.warn('native client: the graphics options of this edition were not prepared:', safeErrorText(error));
  }
}

export function savedLayoutSize(FS, root = '/swg/profiles', { backup = true } = {}) {
  const found = new Map();
  const canReadHead = typeof FS.open === 'function' && typeof FS.read === 'function' && typeof FS.close === 'function';
  const head = canReadHead ? new Uint8Array(40) : null;
  let files = 0;
  const walk = (dir, depth) => {
    let names;
    try { names = FS.readdir(dir); } catch { return; }
    const nameSet = backup ? new Set(names) : null;
    for (const name of names) {
      if (files >= LAYOUT_MAX_FILES) return;
      if (name === '.' || name === '..' || (depth >= 3 && !LAYOUT_RE.test(name))) continue;
      const path = dir + '/' + name;
      let st;
      try { st = FS.lstat ? FS.lstat(path) : FS.stat(path); } catch { continue; }
      if (FS.isDir?.(st.mode)) { if (depth < 3) walk(path, depth + 1); continue; }
      if (!FS.isFile?.(st.mode) || !LAYOUT_RE.test(name) || st.size < 40 || st.size > LAYOUT_MAX_BYTES) continue;
      files++;
      const backupExists = backup && nameSet.has(name + LAYOUT_BACKUP);
      let bytes = null;
      let reso = null;
      if ((!backup || backupExists) && canReadHead) {
        let stream;
        let got = 0;
        try {
          stream = FS.open(path, 'r');
          while (got < 40) {
            const n = FS.read(stream, head, got, 40 - got, got);
            if (!(n > 0)) break;
            got += n;
          }
        } catch { continue; }
        finally { if (stream !== undefined) try { FS.close(stream); } catch {} }
        if (got < 40) continue;
        reso = layoutReso(head);
      } else {
        try { bytes = FS.readFile(path); } catch { continue; }
        reso = layoutReso(bytes);
      }
      if (!reso) continue;
      if (backup && !backupExists) {
        try { FS.stat(path + LAYOUT_BACKUP); } catch {
          try { FS.writeFile(path + LAYOUT_BACKUP, bytes); } catch (error) { console.warn('native client: layout backup failed:', safeErrorText(error)); }
        }
      }
      const key = reso.width + 'x' + reso.height;
      const at = Number(st.mtime?.getTime?.() ?? st.mtime) || 0;
      const seen = found.get(key) ?? { ...reso, count: 0, at: 0 };
      seen.count++;
      seen.at = Math.max(seen.at, at);
      found.set(key, seen);
    }
  };
  walk(root, 0);
  // Several sizes (characters last played at different sizes): the most common, then the newest.
  const best = [...found.values()].sort((a, b) => b.count - a.count || b.at - a.at)[0];
  return best ? { width: best.width, height: best.height, source: 'layout' } : null;
}
export function displayFitCfg(size) {
  // gameResolutionTier 1-4 replaces screenWidth/screenHeight with a fixed 1280x720 to 3840x2160 (Graphics::install),
  // and settings files from earlier HD releases have tier 4. 0 means "use the configured size"; a size saved in the options menu still wins.
  return new TextEncoder().encode('[ClientGraphics]\n\tscreenWidth=' + size.width + '\n\tscreenHeight=' + size.height + '\n' +
    '[NextGen/PostProcessing]\n\tgameResolutionTier=0\n' +
    (size.uiScale === undefined ? '' : '[ClientUserInterface]\n\tuiScalingFactor=' + size.uiScale.toFixed(3) + '\n'));
}
const MAX_CFG = 1024 * 1024;

async function readProfileBytes(response, maxBytes, message, signal) {
  const lengthHeader = response.headers?.get?.('content-length');
  const encoding = response.headers?.get?.('content-encoding');
  let expectedLength = null;
  if (lengthHeader !== null && lengthHeader !== undefined) {
    if (!/^[0-9]+$/.test(lengthHeader) || Number(lengthHeader) > maxBytes) {
      try { await response.body?.cancel?.(); } catch {}
      throw Error(message);
    }
    if (!encoding) expectedLength = Number(lengthHeader);
  }
  const reader = response.body?.getReader?.();
  if (!reader) {
    signal?.throwIfAborted?.();
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length > maxBytes || (expectedLength !== null && data.length !== expectedLength)) throw Error(message);
    return data.slice();
  }
  const out = expectedLength !== null ? new Uint8Array(expectedLength) : null;
  const limit = out ? expectedLength : maxBytes;
  const chunks = out ? null : [];
  let total = 0;
  let completed = false;
  try {
    for (;;) {
      signal?.throwIfAborted?.();
      const step = await reader.read();
      signal?.throwIfAborted?.();
      if (!step || typeof step !== 'object') throw Error(message);
      const { done, value } = step;
      if (done) { completed = true; break; }
      if (!(value instanceof Uint8Array) || value.buffer?.detached ||
          !Number.isSafeInteger(value.byteLength) || value.byteLength < 0 || value.byteLength > limit - total)
        throw Error(message);
      if (out) {
        out.set(value, total);
        total += value.byteLength;
      } else {
        const copy = value.slice();
        total += copy.byteLength;
        chunks.push(copy);
      }
    }
  } finally {
    if (!completed) {
      try { await reader.cancel(); } catch {}
    }
    try { reader.releaseLock(); } catch {}
  }
  if (expectedLength !== null && total !== expectedLength) throw Error(message);
  if (out) return out;
  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

// Only the explicit graphics page pauses startup. No query string, saved
// preference, or game-folder cfg can silently enable this launch override.
async function chooseEnvironment(doc, config, catalog, notice, outerSignal = null) {
  if (doc.location?.hash !== '#graphics') return null;
  const panel = doc.getElementById('graphics');
  const current = doc.getElementById('terrain-current');
  const enhanced = doc.getElementById('terrain-hd');
  const note = doc.getElementById('graphics-note');
  const materials = doc.getElementById('materials-hd');
  if (!panel || !current || !enhanced || !materials || !note) return null;
  let preset = null, supported = false;
  const request = (name, signal) => {
    const init = { mode: 'same-origin', credentials: 'omit',
      cache: 'no-store', redirect: 'error', headers: { 'X-SWG-Boot': config.bootId } };
    if (signal) init.signal = signal;
    return fetch(BASE + name, init);
  };
  if (config.edition === 'hd' && config.memory64 === true && catalog?.edition === 'hd') {
    await withTimeout(async signal => {
      const r = await request('terrain.cfg', signal);
      if (r.status === 200) {
        if (hasUnexpectedMime(r, 'text/plain')) {
          await cancelBody(r);
          throw Error('Invalid native terrain profile. Reload the page.');
        }
        preset = await readProfileBytes(r, 1024, 'Invalid native terrain profile. Reload the page.', signal);
        if (!preset.length || preset.length > 1024 || preset.includes(0))
          throw Error('Invalid native terrain profile. Reload the page.');
        supported = r.headers?.get?.('X-SWG-Materials') === '1';
      } else {
        await cancelBody(r);
        if (r.status !== 404) throw Error('Cannot confirm the current terrain profile. Reload the page.');
      }
    }, FETCH_TIMEOUT_MS, outerSignal);
  }
  enhanced.disabled = !preset;
  materials.disabled = !supported;
  if (preset && supported) note.textContent = 'Choose a profile for this launch. Your saved settings stay in place.';
  else if (preset) note.textContent = 'This HD build supports remastered terrain only. Your saved settings stay in place.';
  else note.textContent = config.edition === 'historical'
    ? 'Historical Preservation keeps the original graphics. Switch to HD Remaster to use enhanced profiles.'
    : 'Enhanced terrain needs a compatible 64-bit client and mounted HD archives.';
  if (notice) note.textContent = (note.textContent ?? '') + notice;
  panel.returnValue = '';
  current.onclick = () => panel.close('installed');
  enhanced.onclick = () => panel.close('terrain');
  materials.onclick = () => panel.close('materials');
  const choice = await new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      current.onclick = enhanced.onclick = materials.onclick = null;
      panel.removeEventListener?.('close', onClose);
      outerSignal?.removeEventListener?.('abort', onAbort);
    };
    const onClose = () => {
      if (settled || panel.open) return;
      settled = true;
      cleanup();
      resolve(panel.returnValue);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try { panel.close?.(''); } catch {}
      reject(outerSignal?.reason ?? Error('Native boot was superseded.'));
    };
    if (outerSignal?.aborted) {
      cleanup();
      reject(outerSignal.reason ?? Error('Native boot was superseded.'));
      return;
    }
    try {
      outerSignal?.addEventListener?.('abort', onAbort, { once: true });
      if (panel.open) {
        try { panel.close?.(''); } catch {}
      }
      panel.addEventListener('close', onClose);
      if (!panel.open) panel.showModal();
    } catch (error) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(error);
      }
    }
  });
  if (choice === 'terrain') return preset;
  if (choice !== 'materials' || !supported) return null;

  // Only retrieve the extended profile on explicit selection. Verify it
  // extends the same terrain bytes and contains only the approved switches.
  const full = await withTimeout(async signal => {
    const r = await request('materials.cfg', signal);
    if (r.status !== 200 || r.headers?.get?.('X-SWG-Materials') !== '1') {
      await cancelBody(r);
      throw Error('Cannot confirm the current HD materials profile. Reload the page.');
    }
    if (hasUnexpectedMime(r, 'text/plain')) {
      await cancelBody(r);
      throw Error('Invalid native materials profile. Reload the page.');
    }
    return readProfileBytes(r, 1024, 'Invalid native materials profile. Reload the page.', signal);
  }, FETCH_TIMEOUT_MS, outerSignal);
  const suffix = new TextEncoder().encode([
    'remasterBump', 'remasterBrdf', 'remasterLighting', 'sceneRadiance',
    'farProgramLighting', 'leafTransmission', 'leafContinuity', 'surfaceResponse',
    'canopyLighting', 'leafProjectedLobe', 'stockMaterialFeatures', 'mipRoughness',
    'surfaceMaskFiltering', 'masonryIrradiance', 'masonryFilter', 'masonryInteriors',
    'windowIrradiance', 'signedMasonrySky', 'masonryRelief', 'masonryLedgeGuard',
    'masonryDistrictTrim', 'masonryDistricts', 'lampEmissionShoulder',
  ].map(key => key + '=1\n').join(''));
  if (full.length > 1024 || full.length !== preset.length + suffix.length ||
      preset.some((b, i) => b !== full[i]) || suffix.some((b, i) => b !== full[preset.length + i]))
    throw Error('Invalid native materials profile. Reload the page.');
  return full;
}

// Only the explicit #files page pauses startup to import a profile folder
// or browse/download persisted /swg user files. Closed <dialog> adds no
// overlay over #canvas during play.
async function openFilesPanel(doc, module, config, outerSignal = null) {
  if (doc.location?.hash !== '#files') return false;
  const panel = doc.getElementById('files');
  const fileInput = doc.getElementById('profile-import-input');
  const importBtn = doc.getElementById('profile-import-apply');
  const note = doc.getElementById('files-note');
  const host = doc.getElementById('user-files-host');
  const doneBtn = doc.getElementById('files-continue');
  if (!panel || !fileInput || !importBtn || !note || !host || !doneBtn) return false;
  const hasUserFs = Boolean(module.SWGUSERFS && typeof module.SWGUSERFS.attach === 'function' && config.profileNamespace);
  fileInput.value = '';
  fileInput.disabled = false;
  importBtn.disabled = true;
  doneBtn.disabled = false;
  note.textContent = 'Import an existing profile folder into this browser or inspect saved files before launching.';
  if (!hasUserFs) {
    fileInput.disabled = true;
    importBtn.disabled = true;
    note.textContent = 'Persistent user storage is unavailable in this build. File import and browsing are disabled.';
  }
  let view = null;
  let pendingPlan = null;
  let importAbort = null;
  let importing = false;
  // A running import always finishes before the game starts (Chromium closes a modal
  // dialog on a second Escape even when cancel is prevented). It is never aborted half-way.
  let importRun = null;
  let closed = false;
  if (hasUserFs) {
    const [{ planProfileImport, applyProfileImport }, { createUserFilesView }] = await Promise.all([
      import(import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-profile-import.mjs' : './profile-import.mjs'),
      import(import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-user-files.mjs' : './user-files.mjs'),
    ]);
    if (outerSignal?.aborted) throw outerSignal.reason ?? Error('Native boot was superseded.');
    view = createUserFilesView({ userFs: module.SWGUSERFS, document: doc, container: host });
    fileInput.disabled = false;
    importBtn.disabled = true;
    fileInput.onchange = () => {
      if (closed || importing) return;
      const files = fileInput.files;
      if (!files?.length) {
        pendingPlan = null;
        importBtn.disabled = true;
        note.textContent = '';
        return;
      }
      try {
        pendingPlan = planProfileImport(files, {
          mountPoint: '/swg',
          targetFs: module.FS,
          stripTopDirectory: true,
          conflictPolicy: 'skip-newer',
        });
      } catch (error) {
        pendingPlan = null;
        importBtn.disabled = true;
        note.textContent = 'Profile import failed: ' + safeErrorText(error);
        return;
      }
      note.textContent = `Ready to import ${pendingPlan.toImport.length} file(s) (${pendingPlan.totalBytes} B); ` +
        `${pendingPlan.skipped.length} skipped, ${pendingPlan.rejected.length} rejected.`;
      importBtn.disabled = pendingPlan.toImport.length === 0;
    };
    importBtn.onclick = () => {
      if (closed || !pendingPlan || importing) return importRun ?? undefined;
      importRun = runImport();
      return importRun;
    };
    const runImport = async () => {
      importing = true;
      importBtn.disabled = true;
      fileInput.disabled = true;
      doneBtn.disabled = true;
      importAbort = typeof AbortController === 'function' ? new AbortController() : null;
      const plan = pendingPlan;
      pendingPlan = null;
      try {
        const res = await applyProfileImport(plan, module.FS, {
          mountPoint: '/swg',
          conflictPolicy: 'skip-newer',
          signal: importAbort?.signal,
          flush: () => module.SWGUSERFS.flush?.(),
        });
        if (closed) return;
        view?.refresh();
        const flushNote = res.flushError ? ` (flush error: ${safeErrorText(res.flushError)})` : '';
        note.textContent = `Imported ${res.imported.length} file(s) (${res.writtenBytes} B); ` +
          `${res.skipped.length} skipped, ${res.rejected.length} rejected, ${res.failed.length} failed.` + flushNote;
      } catch (error) {
        if (!closed && error?.name !== 'AbortError') note.textContent = 'Profile import failed: ' + safeErrorText(error);
      } finally {
        importing = false;
        importAbort = null;
        if (!closed) {
          fileInput.value = '';
          fileInput.disabled = false;
          doneBtn.disabled = false;
        }
      }
    };
  }
  panel.returnValue = '';
  doneBtn.onclick = () => { if (!importing) panel.close('done'); };
  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        doneBtn.onclick = null;
        panel.removeEventListener?.('close', onClose);
        panel.removeEventListener?.('cancel', onCancel);
        outerSignal?.removeEventListener?.('abort', onAbort);
      };
      const onCancel = event => {
        if (importing) event?.preventDefault?.();
      };
      const afterImport = fn => {
        if (!importing || !importRun) return fn();
        note.textContent = 'Finishing the profile import before the game starts…';
        importRun.then(fn, fn);
      };
      const onClose = () => {
        if (settled || panel.open) return;
        settled = true;
        cleanup();
        afterImport(resolve);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try { panel.close?.(''); } catch {}
        afterImport(() => reject(outerSignal?.reason ?? Error('Native boot was superseded.')));
      };
      if (outerSignal?.aborted) {
        cleanup();
        reject(outerSignal.reason ?? Error('Native boot was superseded.'));
        return;
      }
      try {
        outerSignal?.addEventListener?.('abort', onAbort, { once: true });
        if (panel.open) {
          try { panel.close?.(''); } catch {}
        }
        panel.addEventListener('close', onClose);
        panel.addEventListener('cancel', onCancel);
        if (!panel.open) panel.showModal();
        doneBtn.focus?.({ preventScroll: true });
      } catch (error) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(error);
        }
      }
    });
  } finally {
    if (importRun) await importRun.catch(() => {});
    closed = true;
    doneBtn.disabled = false;
    fileInput.onchange = importBtn.onclick = doneBtn.onclick = null;
    view?.destroy();
  }
  return true;
}

// The boot timings end before the renderer attaches. Read presentation
// counters only on demand, without keeping the game alive, reading pixels,
// scheduling a timer or entering the worker debugger.
export function screenSnapshot(module) {
  try {
    const own = (obj, key) => {
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      return desc && Object.hasOwn(desc, 'value') ? desc.value : undefined;
    };
    if (!module || (typeof module !== 'object' && typeof module !== 'function')) return null;
    const state = own(module, 'swgScreen');
    if (!state || (typeof state !== 'object' && typeof state !== 'function')) return null;
    const active = own(state, 'active');
    const rawDisplayMs = own(state, 'displayMs');
    if (typeof active !== 'boolean' || !Number.isFinite(rawDisplayMs) || rawDisplayMs < 0) return null;
    const roundedMs = Math.round(rawDisplayMs);
    if (!Number.isSafeInteger(roundedMs) || roundedMs < 0) return null;
    const displayMs = roundedMs === 0 ? 0 : roundedMs;
    const readCount = key => {
      const value = own(state, key);
      if (!Number.isSafeInteger(value) || value < 0) return null;
      return value === 0 ? 0 : value;
    };
    const id = readCount('id');
    const shown = readCount('shown');
    const failed = readCount('failed');
    const width = readCount('width');
    const height = readCount('height');
    if (id === null || shown === null || failed === null || width === null || height === null) return null;
    return Object.freeze({ active, displayMs, id, shown, failed, width, height });
  } catch { return null; }
}

let screenReaderEpoch = 0;

function installScreenReader(module, epoch = ++screenReaderEpoch) {
  if (epoch !== screenReaderEpoch) return;
  try {
    const ref = module && new WeakRef(module);
    Object.defineProperty(globalThis, '__swgScreenSnapshot', {
      __proto__: null,
      configurable: true,
      writable: false,
      enumerable: false,
      value: () => ref ? screenSnapshot(ref.deref()) : null,
    });
  } catch {} // Optional diagnostics cannot prevent a launch.
}

const DEFAULT_TITLE = 'SWG native client';
const bootSetTitles = new WeakMap();
// The native mouse code measures the rectangle of #canvas. Size that element
// itself to the backbuffer ratio. object-fit alone would leave the letterbox
// inside the hit region. Observe buffer changes only, never the CSS layout.
function fitNativeFrame(canvas) {
  const empty = () => {};
  if (typeof MutationObserver !== 'function' || !canvas?.style?.setProperty || !canvas.classList) return empty;
  let last = 0, active = true;
  const update = () => {
    if (!active) return;
    const { width, height } = canvas;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return;
    const ratio = width / height;
    if (ratio === last) return;
    last = ratio;
    canvas.style.setProperty('--frame-ratio', String(ratio));
    canvas.classList.add('fit-frame');
  };
  const observer = new MutationObserver(update);
  observer.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
  update();
  return () => {
    if (!active) return;
    active = false;
    observer.disconnect();
    canvas.classList.remove('fit-frame');
    canvas.style.removeProperty('--frame-ratio');
  };
}

// Errors that belong to the game runtime, not to the page. A Wasm trap (any thread),
// an Emscripten ExitStatus/abort, or an error raised from the client's own module or worker
// script. Anything else (extensions, unrelated page scripts, a failed image) is left alone.
function runtimeFault(value, filename, entry) {
  const name = typeof value?.name === 'string' ? value.name : '';
  if (typeof WebAssembly === 'object' && value instanceof WebAssembly.RuntimeError) return true;
  if (name === 'RuntimeError' || name === 'ExitStatus') return true;
  const text = typeof value === 'string' ? value : typeof value?.message === 'string' ? value.message : '';
  if (/^(?:Uncaught )?RuntimeError: /.test(text) || /^Aborted\(/.test(text)) return true;
  const file = typeof filename === 'string' ? filename : '';
  return Boolean(file && typeof entry === 'string' && entry && file.split(/[?#]/)[0].endsWith('/' + entry.split('/').pop()));
}
function watchRuntimeErrors(config, onFault) {
  const target = globalThis;
  if (typeof target.addEventListener !== 'function') return () => {};
  const onError = e => {
    if (runtimeFault(e?.error ?? e?.message, e?.filename, config?.entry)) onFault(e?.error ?? e?.message);
  };
  const onRejection = e => {
    if (runtimeFault(e?.reason, undefined, config?.entry)) onFault(e.reason);
  };
  target.addEventListener('error', onError);
  try {
    target.addEventListener('unhandledrejection', onRejection);
  } catch (error) {
    try { target.removeEventListener?.('error', onError); } catch {}
    throw error;
  }
  return () => {
    target.removeEventListener?.('error', onError);
    target.removeEventListener?.('unhandledrejection', onRejection);
  };
}
// LOST-CARD-01: the browser took the graphics card away (driver reset, sleep, card full). The game cannot draw any more, so it is
// ended as after a crash: its connections close and the relay sends the native client's goodbye packet for it. That is no safe
// logout: the server decides how long the character stays (three minutes by default), so the message promises nothing.
// A second loss within a few minutes gets advice instead of another start. The tab remembers only the time of the loss.
const CARD_LOST_KEY = 'swgCardLost', CARD_LOST_AGAIN_MS = 5 * 60 * 1000;
function noteCardLost(now = Date.now()) {
  let last = 0;
  try { const store = globalThis.sessionStorage; last = Number(store.getItem(CARD_LOST_KEY)) || 0; store.setItem(CARD_LOST_KEY, String(now)); } catch {}
  return last > 0 && now >= last && now - last < CARD_LOST_AGAIN_MS;
}
// When the browser gives no WebGL any more (graphicsOff in perf.mjs).
const GRAPHICS_OFF = 'The browser has switched off its graphics, so the game cannot draw. Browsers do this when the graphics card was lost several times within a short time. Close the browser completely, with all its windows, and start it again. Loading the page again is not enough. If this message comes back, turn on graphics acceleration in the settings of the browser.';
function cardLostText({ again, hd }) {
  const what = 'The connection to the server was closed. As after any lost connection, your character may stay in the world for a few minutes.';
  if (again) return `The graphics card was lost again within a few minutes. ${what} The card is probably short of memory. ` +
    `Close other programs and tabs that use it, then play in a smaller window${hd ? ', or start in Classic, which needs far less memory. Your HD files stay, and the game\'s graphics options turn HD on again' : ''}.`;
  return `The browser lost the graphics card, so the game had to stop. ${what} After the restart you sign in again and choose your character.`;
}
function offerRestart(doc, status, again, hd) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = again ? 'Go to the start page' : 'Restart the game';
  button.addEventListener('click', () => {
    if (button.disabled) return;
    button.disabled = true;
    if (again) globalThis.location.assign('/');
    else globalThis.location.reload();   // no sign-in is kept for this: the game asks for it again
  });
  status.append(' ', button);
  if (again && hd) status.append(' ', classicButton(doc));
  button.focus?.();
}
// The same saved choice as "HD models and textures" in the game's options, for a card that fails before the player gets there.
function classicButton(doc) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Start in Classic';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      if ((await askHd({ hd: false })).hd) throw Error('still HD');
      globalThis.location.reload();
    } catch {
      button.textContent = 'Classic could not be saved. Try again';
      button.disabled = false;
    }
  });
  return button;
}
function watchContextLoss(canvases, onLost, onRestored) {
  const attached = [];
  const detach = () => {
    for (const [el, type, fn] of attached) {
      try { el.removeEventListener?.(type, fn); } catch {}
    }
    attached.length = 0;
  };
  try {
    for (const el of new Set(canvases)) {
      if (typeof el?.addEventListener === 'function') {
        el.addEventListener('webglcontextlost', onLost);
        attached.push([el, 'webglcontextlost', onLost]);
        el.addEventListener('webglcontextrestored', onRestored);
        attached.push([el, 'webglcontextrestored', onRestored]);
      }
    }
  } catch (error) {
    detach();
    throw error;
  }
  return detach;
}

const hasJspi = (W = globalThis.WebAssembly) =>
  typeof W?.Suspending === 'function' && typeof W?.promising === 'function' && W.swgNoJspi !== true;

// Pre-start probe for shared 64-bit WebAssembly memory (matches lib/native-width.js flags=7).
// Never pass { index: 'i64' } to WebAssembly.Memory — finalized API uses 'address' and throws.
const MEMORY64_PROBE = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 5, 4, 1, 7, 0, 1]);
const hasMemory64 = (W = globalThis.WebAssembly) => {
  try { return typeof W?.validate === 'function' && W.validate(MEMORY64_PROBE) === true; }
  catch { return false; }
};

const DEFAULT_KLID = '00000409';
const KLID_HEX_RE = /^[0-9a-f]{8}$/i;
const KLID_MAP_TIMEOUT_MS = 250;
// BCP-47 fallback table (exact lowercased tags and primary subtags -> Windows KLID).
const KLID_BY_LOCALE = new Map([
  ['fr', '0000040c'],
  ['fr-be', '0000080c'],
  ['fr-ca', '00000c0c'],
  ['fr-ch', '0000100c'],
  ['de', '00000407'],
  ['de-at', '00000407'],
  ['de-ch', '00000807'],
  ['es', '00000c0a'],
  ['es-mx', '0000080a'],
  ['es-419', '0000080a'],
  ['it', '00000410'],
  ['pt-br', '00000416'],
  ['pt', '00000816'],
  ['ru', '00000419'],
  ['pl', '00000415'],
  ['ja', '00000411'],
  ['ko', '00000412'],
  ['zh-cn', '00000804'],
  ['zh-tw', '00000404'],
  ['zh-hk', '00000404'],
  ['zh-hant', '00000404'],
  ['zh', '00000804'],
  ['en-gb', '00000809'],
  ['en', '00000409'],
  ['nl-be', '00000813'],
  ['nl', '00000413'],
  ['sv', '0000041d'],
  ['da', '00000406'],
  ['nb', '00000414'],
  ['nn', '00000414'],
  ['no', '00000414'],
  ['fi', '0000040b'],
  ['cs', '00000405'],
  ['hu', '0000040e'],
  ['tr', '0000041f'],
  ['uk', '00000422'],
]);

// Resolve SWG_KEYBOARD_LAYOUT KLID from ?klid=, Keyboard Map, or BCP-47 locale.
async function keyboardLayout({
  search = globalThis.location?.search,
  nav = globalThis.navigator,
  timeoutMs = KLID_MAP_TIMEOUT_MS,
} = {}) {
  try {
    const raw = new URLSearchParams(typeof search === 'string' ? search : '').get('klid');
    if (typeof raw === 'string' && KLID_HEX_RE.test(raw)) return raw.toLowerCase();
  } catch {}
  try {
    const getLayoutMap = nav?.keyboard?.getLayoutMap;
    if (typeof getLayoutMap === 'function') {
      let timer;
      const map = await Promise.race([
        Promise.resolve().then(() => getLayoutMap.call(nav.keyboard)).catch(() => null),
        new Promise(resolve => {
          timer = setTimeout(() => resolve(null), timeoutMs);
          timer?.unref?.();
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
      if (map && typeof map.get === 'function') {
        const key = code => {
          const value = map.get(code);
          return typeof value === 'string' ? value.toLowerCase() : '';
        };
        const q = key('KeyQ'), w = key('KeyW'), e = key('KeyE'), r = key('KeyR');
        const y = key('KeyY'), a = key('KeyA'), z = key('KeyZ');
        if (q === 'a' && a === 'q' && z === 'w') return '0000040c'; // AZERTY
        if (y === 'z' && z === 'y') return '00000407';             // QWERTZ
        if (q === "'" && w === ',') return '00020409';             // US Dvorak
        if (e === 'f' && r === 'p') return DEFAULT_KLID;           // Colemak (keep US KLID)
      }
    }
  } catch {}
  try {
    const rawList = Array.isArray(nav?.languages) && nav.languages.length
      ? nav.languages
      : (typeof nav?.language === 'string' ? [nav.language] : []);
    for (const entry of rawList) {
      if (typeof entry !== 'string') continue;
      const tag = entry.trim().toLowerCase().replace(/_/g, '-');
      if (!tag) continue;
      if (KLID_BY_LOCALE.has(tag)) return KLID_BY_LOCALE.get(tag);
      const primary = tag.split('-', 1)[0];
      if (KLID_BY_LOCALE.has(primary)) return KLID_BY_LOCALE.get(primary);
    }
  } catch {}
  return DEFAULT_KLID;
}

const loadPerf = () => import(import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-perf.mjs' : './perf.mjs');
// The frame recorder starts only with ?perf=1 (public/native/perf.mjs). It writes to
// this gateway's private runtime/perf folder, or offers a download when not on loopback.
async function startPerfRecorder(Module, doc, { config, fit, terrain, jspi }) {
  let search = '';
  try { search = String(globalThis.location?.search ?? ''); } catch {}
  if (new URLSearchParams(search).get('perf') !== '1') return null;
  try {
    const m = await loadPerf();
    const scr = globalThis.screen;
    const id = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
    const session = {
      browser: m.browserVersion(),
      renderer: m.rendererString(),
      canvas: fit ? [fit.width, fit.height] : 'installed',
      screen: [scr?.width | 0, scr?.height | 0],
      dpr: Number(globalThis.devicePixelRatio) || 1,
      jspi: Boolean(jspi),
      options: m.pictureOptions(search, { edition: config.edition, present: config.present, terrain: terrain ? 'chosen' : 'installed' }),
    };
    const out = m.localSink({ id });
    const recorder = m.createFrameRecorder({ module: Module, doc, sink: out.sink, session }).start();
    m.mountSummary(doc, recorder, { session, kept: out.kept });
    console.info('native client: frame recorder on (' + out.mode + ')');
    return recorder;
  } catch (error) {
    console.warn('native client: frame recorder unavailable:', safeErrorText(error));
    return null;
  }
}

let activeFrameDetach;
let activeFullscreenDetach;
let activeCrashDetach;
let activePagehide;
let activeProfileDetach;
let activeBootAbort;
const safeErrorText = v => {
  try {
    const raw = v?.message ?? v;
    return typeof raw === 'symbol' ? raw.toString() : String(raw);
  } catch {
    return 'unknown error';
  }
};

// The client keeps every key from the browser and asks before the tab closes. A client that stopped must not: F5 and
// Ctrl+W work again and nothing asks. Registered before the client's own listeners, so it can go first.
let ownedTarget, clientEnded = false;
const KEPT_EVENTS = ['keydown', 'keyup', 'beforeunload'];
const whenEnded = e => { if (clientEnded) e.stopImmediatePropagation?.(); };
function watchEnded(target = globalThis) {
  clientEnded = false;
  for (const type of KEPT_EVENTS) {
    try { ownedTarget?.removeEventListener?.(type, whenEnded, true); } catch {}
    try { target.addEventListener?.(type, whenEnded, true); } catch {}
  }
  ownedTarget = target;
}
// Beside the last message: what a player can do now.
function offerWayOn(doc, status, reload = true) {
  if (typeof doc?.createElement !== 'function' || typeof status?.append !== 'function') return;
  const again = doc.createElement('button'), home = doc.createElement('a');
  again.type = 'button';
  again.textContent = 'Reload the page';
  again.onclick = () => globalThis.location?.reload?.();
  home.href = '/';
  home.textContent = 'Start page';
  if (reload) status.append(' ', again);
  status.append(' ', home);
  try { doc.exitPointerLock?.(); } catch {}
}

export async function boot(doc = document) {
  const screenEpoch = ++screenReaderEpoch;
  const SUPERSEDED = Symbol('superseded');
  const isCurrent = () => screenEpoch === screenReaderEpoch;
  const assertCurrent = () => {
    if (!isCurrent()) throw SUPERSEDED;
  };
  const bootAbort = typeof AbortController === 'function' ? new AbortController() : null;
  const prevBootAbort = activeBootAbort;
  activeBootAbort = undefined;
  if (prevBootAbort) {
    try { prevBootAbort.abort(Error('Native boot was superseded.')); } catch {}
  }
  const bootSignal = bootAbort?.signal ?? null;
  installScreenReader(null, screenEpoch);
  if (activeFrameDetach) {
    activeFrameDetach();
    activeFrameDetach = undefined;
  }
  if (activeFullscreenDetach) {
    activeFullscreenDetach();
    activeFullscreenDetach = undefined;
  }
  if (activeCrashDetach) {
    activeCrashDetach();
    activeCrashDetach = undefined;
  }
  if (activePagehide) {
    globalThis.removeEventListener?.('pagehide', activePagehide);
    activePagehide = undefined;
  }
  if (activeProfileDetach) {
    try { activeProfileDetach(); } catch {}
    activeProfileDetach = undefined;
  }
  if (doc && typeof doc === 'object') {
    const prevTitle = bootSetTitles.get(doc);
    if (prevTitle !== undefined && doc.title === prevTitle) {
      doc.title = DEFAULT_TITLE;
      bootSetTitles.delete(doc);
    }
  }
  const setBootTitle = title => {
    if (!isCurrent()) return;
    doc.title = title;
    if (doc && typeof doc === 'object') bootSetTitles.set(doc, title);
  };
  watchEnded();
  const telemetry = createBootTelemetry();
  let perfPage;
  loadPerf().then(m => { perfPage = m; }, () => {});   // loaded now: a stopped gateway cannot serve it later
  let published = false;
  const publishTelemetry = () => {
    if (published || !isCurrent()) return;
    published = true;
    globalThis.__swgBootTelemetry = telemetry.finalize();
  };
  let unwatchFullscreen = () => {};
  let detachFrame = () => {};
  let runtimeEnded = false;
  let unwatchCrash = () => {
    runtimeEnded = true;
    try { unwatchFullscreen(); } catch {}
    try { detachFrame(); } catch {}
  };
  let crashedModule;
  // A crashed client must let go of its relay sockets, as a native process's
  // ports close when it dies. They live in the network pthread; ending the
  // threads closes them, so the server sees the port go away instead of waiting out its
  // 46 s silence timeout with the character still in the world.
  let threadsEnded = false;
  const endThreads = mod => {
    if (threadsEnded || !mod) return;
    threadsEnded = true;
    try { mod.PThread?.terminateAllThreads?.(); } catch (error) { console.warn('native client: thread stop failed:', safeErrorText(error)); }
  };
  try {
  if (!isCurrent()) return null;
  activeBootAbort = bootAbort;
  const status = doc.getElementById('status');
  let notice = '', gameFiles = { start: '', stop: '' };
  const say = (text, state) => {
    if (isCurrent()) setNativeStatus(status, text + notice, state);
  };
  if (!globalThis.crossOriginIsolated) throw Error('This page is not cross-origin isolated. Open it at the address the web client prints when it starts, in Chrome or Edge.');
  const config = await telemetry.measure('configMs', () => getJson(BASE + 'config.json', {}, undefined, bootSignal)
    .catch(error => { throw configError(error); }));
  assertCurrent();
  if (!config?.ready) throw Error('Choose a game folder in the web client first.');
  checkLaunch(config);
  if (typeof config.entry !== 'string' || !SAFE_ENTRY.test(config.entry) || config.entry.includes('..'))
    throw Error('Invalid native selection. Reload the page.');
  telemetry.setConfig(config);
  if (config.memory64 === true && !hasMemory64()) {
    throw Error(
      'This browser does not support 64-bit WebAssembly memory (memory64). ' +
      'Use Chrome or Edge 133 or newer (137 or newer recommended). ' +
      'Safari cannot run this client; Firefox is untested.'
    );
  }
  async function confirmSelection() {
    assertCurrent();
    const latest = await getJson(BASE + 'config.json', { 'X-SWG-Boot': config.bootId }, undefined, bootSignal)
      .catch(error => { throw configError(error); });
    assertCurrent();
    if (!sameLaunch(config, latest))
      throw Error('The game selection changed. Reload the page.');
  }
  // Without indices.json the gateway serves no archive catalog and the client would start with no
  // game files and then fail. Stop here with a plain sentence. Tests that boot a stub client with no
  // archives opt out explicitly with globalThis.SWG_TEST_BOOT_WITHOUT_ARCHIVES = true.
  if (!config.archives && globalThis.SWG_TEST_BOOT_WITHOUT_ARCHIVES !== true)
    throw Error('The native client folder is missing indices.json, the list of game archives, so the client cannot load your game files. Use a package that includes it.');
  const klidPromise = keyboardLayout({
    search: typeof doc?.location?.search === 'string' ? doc.location.search : globalThis.location?.search,
  });
  say('Reading the archive catalog…');
  const catalog = config.archives
    ? await telemetry.measure('manifestMs', () =>
        getJson(BASE + 'archive/manifest', { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': config.bootId },
          headers => {
            if (!isCurrent()) return;
            gameFiles = gameFileNotes(headers);
            if (gameFiles.stop) console.warn('native client: ' + gameFiles.stop);
            const models = modelsNotice(config, headers) + builtNotice(config, headers);
            notice = artworkNotice(config, headers);
            if (notice && headers.get('X-SWG-Artwork') === 'offline') {
              setBootTitle('SWG native client — artwork update unavailable');
              console.warn('native client:' + notice);
            } else if (models) {
              console.warn('native client:' + models);
            }
          }, bootSignal).catch(err => { throw manifestError(err, config.edition); }))
    : null;
  assertCurrent();
  if (config.archives && !catalog) throw Error('The requested game archive catalog is empty. Check the game folder in the web client, then reload the page.');
  const packsMount = config.edition === 'hd' && catalog?.mount !== undefined ? packsCfg(catalog.mount, catalog.maxSearchPriority) : null;
  if (config.edition === 'hd' && catalog?.mount !== undefined && !packsMount) throw Error('The list of built HD packs is not valid. Reload the page.');
  if (catalog && catalog.edition !== config.edition) throw Error('The game edition changed. Reload the page.');
  const terrain = await chooseEnvironment(doc, config, catalog, notice, bootSignal);
  assertCurrent();
  if (terrain) await confirmSelection();
  const input = doc.getElementById('canvas'), draw = doc.getElementById('draw');
  // #canvas is the HWND: the only visible, focusable element. In present=draw the
  // module's renderer owns its context; #draw stays hidden and is moved to the
  // pthread by the build (-sOFFSCREENCANVASES_TO_PTHREAD=#draw). The page never
  // creates a context on either canvas or transfers one itself.
  draw.hidden = true;
  // Direct present needs JSPI. The same build runs without it (its pre-js stubs the API and the
  // renderer keeps the readback copy); say why once, before the stubs make the test pass.
  const jspi = hasJspi();
  if (!jspi) console.info('native client: JSPI not available in this browser; the client uses the copy present path');
  say('Starting the native client…');
  const { default: SwgClient } = await telemetry.measure('wasmImportMs', () => import(BASE + config.entry));
  assertCurrent();
  status.hidden = true;
  // Measured once the status bar is hidden and the stage has its full 100vh.
  let fit = renderSize(config, doc.getElementById('stage'));
  input.focus({ preventScroll: true });
  let userProfile, haptics, frameDetach;
  const onFullscreenChange = () => {
    if (isCurrent() && !doc.fullscreenElement) input.focus?.({ preventScroll: true });
  };
  if (typeof doc?.addEventListener === 'function') {
    doc.addEventListener('fullscreenchange', onFullscreenChange);
    let fullscreenDetached = false;
    const detachFullscreen = () => {
      if (fullscreenDetached) return;
      fullscreenDetached = true;
      if (activeFullscreenDetach === detachFullscreen) activeFullscreenDetach = undefined;
      doc.removeEventListener?.('fullscreenchange', onFullscreenChange);
    };
    unwatchFullscreen = detachFullscreen;
    activeFullscreenDetach = detachFullscreen;
  }
  detachFrame = () => {
    const detach = frameDetach;
    if (!detach) return;
    frameDetach = undefined;
    if (activeFrameDetach === detach) activeFrameDetach = undefined;
    detach();
  };
  const save = () => { try { userProfile?.flush(); } catch (error) { console.warn('native client: profile flush failed:', safeErrorText(error)); } };
  const stopHaptics = () => { try { haptics?.stopAll(); } catch (error) { console.warn('native client: haptics stop failed:', safeErrorText(error)); } };
  const safeText = safeErrorText;
  // One crash path for onAbort, a rejected callMain promise and errors that escape
  // the runtime (a trap in a pthread arrives as a window error from the Worker, not as onAbort).
  let crashed = false, perf = null, fatal = '';
  // The status always shows the latest report (onAbort may fire more than once); the
  // side effects run on the first.
  const crash = (mod, what) => {
    if (cardLost) return;   // its threads were ended on purpose, and the message for the player stands
    perf?.stop();
    if (!crashed) {
      crashed = true;
      // What every thread did last, from the memory they share. Empty unless [EditionSwap] flips, sharpen or trace is on.
      try {
        const at = Number(mod?._swg_job_trace?.() ?? 0), bytes = mod?.HEAPU8;
        if (at && bytes?.[at]) console.error(new TextDecoder().decode(bytes.slice(at, bytes.indexOf(0, at))));
      } catch {}
      unwatchCrash();
      unwatchFullscreen();
      stopHaptics();
      save();
      endThreads(mod);
    } else {
      stopHaptics();
      save();
    }
    say('The native client stopped: ' + stopReason(what, fatal) + (gameFiles.stop ? ' ' + gameFiles.stop : ''), 'error');
    if (isCurrent()) { clientEnded = true; offerWayOn(doc, status); }
  };
  let cardLost = false, cardWait = null;
  // LOST-CARD-02: with [ClientGraphics] restoreCard (off by default) the client stands still until the browser gives the card back.
  // It gives up by itself after 20 s; the page's own clock is for a client that cannot say so any more.
  const waitForCard = mod => {
    if (cardLost || cardWait || crashed || runtimeEnded || !isCurrent()) return;
    noteCardLost();
    cardWait = { hidden: status.hidden, text: status.textContent, timer: setTimeout(() => stopForLostCard(mod, false), 60000) };
    cardWait.timer.unref?.();
    stopHaptics();
    say('The browser lost the graphics card. The game waits for it and then goes on; this can take a few seconds.');
    cardWait.said = status.textContent;
  };
  const cardIsBack = () => {
    if (!cardWait) return;
    clearTimeout(cardWait.timer);
    if (isCurrent() && status.textContent === cardWait.said) { status.textContent = cardWait.text; status.hidden = cardWait.hidden; }
    cardWait = null;
  };
  // clientSays: whether the client itself knows that this is the second loss within a few minutes.
  const stopForLostCard = (mod, clientSays) => {
    if (cardLost || crashed || runtimeEnded || !isCurrent()) return;
    if (cardWait) clearTimeout(cardWait.timer);
    cardLost = crashed = true;
    const again = clientSays ?? (cardWait ? false : noteCardLost());
    cardWait = null;
    perf?.stop();
    unwatchCrash();
    unwatchFullscreen();
    stopHaptics();
    save();
    endThreads(mod);
    say(cardLostText({ again, hd: config.edition === 'hd' }), 'error');
    clientEnded = true;   // the browser has its keys back
    try { doc.exitPointerLock?.(); } catch {}
    offerRestart(doc, status, again, config.edition === 'hd');
  };
  const klid = await klidPromise;
  assertCurrent();
  const Module = await telemetry.measure('moduleInitMs', () => SwgClient({
    ...displayOptions(config, input, draw),
    SWG_KEYBOARD_LAYOUT: klid,
    SWG_UDP_RELAY_URL: config.udp,
    // Name each relay socket on every (re)open, so the relay can tell a reconnect
    // of this page from another tab and keep its session instead of sending the farewell.
    SWG_UDP_RESUME: true,
    // The gateway's operator allow-list; the shim mirrors the relay's policy.
    ...(udpAllowList(config).length && { SWG_UDP_ALLOW: udpAllowList(config) }),
    // Host names resolve through the gateway, which returns only relay-allowed addresses.
    SWG_UDP_RESOLVE: resolveHostName,
    thisProgram: '/swg/SwgClient_r.exe',
    locateFile: f => BASE + f,
    print: t => console.log(t),
    printErr: t => { fatal = fatalLine(t) || fatal; console.error(t); },
    onExit: code => {
      if (cardLost) return;
      perf?.stop();
      unwatchCrash();
      stopHaptics();
      save();
      say('The native client exited (' + safeText(code) + ').');
      const off = perfPage?.graphicsOff?.();
      if (off) say(GRAPHICS_OFF, 'error');
      if (isCurrent()) { clientEnded = true; offerWayOn(doc, status, !off); }
    },
    onAbort: what => crash(crashedModule, what),
  }));
  crashedModule = Module;
  if (crashed) endThreads(Module);
  assertCurrent();
  // With signature conversions the JS allocator may return a Number even
  // though the guest uses 64-bit addresses. Keep evidence from the binary.
  const memory64 = config.memory64 === true || detectMemory64(Module);
  telemetry.setMemory64(memory64);
  const adapter = hasArchiveExports(Module);
  if (catalog && !adapter &&
      ['_swg_archive_add', '_swg_archive_seal', '_swg_archive_count'].some(key => typeof Module[key] === 'function'))
    throw Error('The native archive adapter is incomplete. Use a matching client build.');
  const FS = Module.FS;
  FS.mkdir('/swg');
  const inputs = {};
  await telemetry.measure('cfgsMs', async () => {
    if (terrain) {
      if (!adapter) throw Error('Remastered terrain needs the native archive adapter.');
      inputs[TERRAIN_CFG] = terrain.slice();
      FS.writeFile('/swg/' + TERRAIN_CFG, inputs[TERRAIN_CFG]);
    }
    const cfgAbort = typeof AbortController === 'function' ? new AbortController() : null;
    const onBootAbort = () => { try { cfgAbort?.abort(bootSignal?.reason); } catch {} };
    if (cfgAbort && bootSignal) {
      if (bootSignal.aborted) onBootAbort();
      else bootSignal.addEventListener?.('abort', onBootAbort, { once: true });
    }
    try {
      const loadedCfgs = await Promise.all(config.cfgs.map(name =>
        withTimeout(async signal => {
          const init = { redirect: 'error', mode: 'same-origin',
            credentials: 'omit', cache: 'no-store', headers: { 'X-SWG-Boot': config.bootId } };
          if (signal) init.signal = signal;
          const r = await fetch(BASE + 'cfg/' + name, init);
          if (r.status !== 200) {
            await cancelBody(r);
            throw Error('Cannot read ' + name + ' (' + r.status + '). Reload the page; if it happens again, restart the web client.');
          }
          if (hasUnexpectedMime(r, 'text/plain')) {
            await cancelBody(r);
            throw Error('Cannot read ' + name + ' (invalid type). Reload the page; if it happens again, restart the web client.');
          }
          return readProfileBytes(r, MAX_CFG, 'Cannot read ' + name + ' (invalid size).', signal);
        }, FETCH_TIMEOUT_MS, cfgAbort?.signal ?? bootSignal).catch(err => {
          try { cfgAbort?.abort(err); } catch {}
          throw err;
        })
      ));
      assertCurrent();
      for (let i = 0; i < config.cfgs.length; i++) {
        const name = config.cfgs[i];
        inputs[name] = loadedCfgs[i];
        FS.writeFile('/swg/' + name, loadedCfgs[i]);
      }
    } finally {
      bootSignal?.removeEventListener?.('abort', onBootAbort);
    }
  });
  const hasUserFs = Boolean(Module.SWGUSERFS && typeof Module.SWGUSERFS.attach === 'function' && config.profileNamespace);
  const screenshotsPromise = hasUserFs
    ? import(BASE + 'native-screenshots.mjs').catch(error => {
        if (isCurrent()) console.warn('native client: screenshot exporter unavailable:', safeErrorText(error));
        return null;
      })
    : Promise.resolve(null);
  const stockPromise = (hasUserFs && config.edition === 'historical') ? loadStockModule() : null;
  stockPromise?.catch(() => {});
  const hapticsPromise = import(
    import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-haptics.mjs' : './haptics.mjs'
  ).then(mod => ({ ok: true, mod }), error => ({ ok: false, error }));
  await confirmSelection();
  let screenshots = null;
  if (hasUserFs) {
    const mod = await screenshotsPromise;
    assertCurrent();
    if (mod?.createScreenshotExporter) screenshots = mod.createScreenshotExporter({ revokeDelayMs: 60_000 });
  }
  userProfile = await telemetry.measure('profileMs', () => attachUserProfile(Module, config, inputs, { screenshots, stockPromise }));
  let onPagehide;
  const detachProfile = () => {
    const detach = profileDetach.get(userProfile);
    if (!detach) return;
    profileDetach.delete(userProfile);
    if (activeProfileDetach === detach) activeProfileDetach = undefined;
    try { detach(); } catch (error) { console.warn('native client: profile detach failed:', safeErrorText(error)); }
  };
  if (!isCurrent()) {
    detachProfile();
    throw SUPERSEDED;
  }
  activeProfileDetach = profileDetach.get(userProfile);
  try {
    const optionsBefore = hasUserFs ? savedOptions(FS) : null;
    if (await openFilesPanel(doc, Module, config, bootSignal)) {
      assertCurrent();
      input.focus({ preventScroll: true });
    }
    if (hasUserFs) editionOptions(FS, config.edition, optionsBefore, ['custom.cfg', 'remaster_gfx.cfg'].map(n => inputs[n]), Boolean(config.beginClassic));
    if (terrain) {
      // The native command-line parser silently ignores missing @files.
      const staged = FS.readFile('/swg/' + TERRAIN_CFG);
      if (staged.length !== terrain.length || terrain.some((b, i) => b !== staged[i]))
        throw Error('Cannot confirm the mounted terrain settings. Reload with installed settings.');
    }
    // The window size (capped at the installed size) or an explicit ?render=WxH decides; saved window layouts are
    // brought to that size (carryLayouts), and the interface factor follows the height.
    const signIn = await takeStartPageSignIn(bootSignal);
    assertCurrent();
    if (config.edition === 'hd') {
      const installed = installedDisplay(['custom.cfg', 'remaster_gfx.cfg'].map(n => inputs[n]));
      fit = fitDisplay(fit, installed, null);
      const ref = displayReference(installed);
      carryLayouts(FS, fit ?? { width: ref.width, height: ref.height }, ref);
    } else {
      fit = null;
      const size = installedDisplay(['options.cfg', 'user.cfg'].map(n => inputs[n])), k = size.uiScale || 1;
      if (size.width && size.height)
        carryLayouts(FS, size, displayReference({}), undefined, [Math.round(size.width / k), Math.round(size.height / k)]);
    }
    if (fit) {
      inputs[DISPLAY_CFG] = displayFitCfg(fit);
      FS.writeFile('/swg/' + DISPLAY_CFG, inputs[DISPLAY_CFG]);
    }
    if (signIn) FS.writeFile('/swg/' + ACCOUNT_CFG, signIn);
    // Built HD packs with new names: written after the profile is attached, so a saved copy never replaces it.
    if (packsMount) {
      FS.writeFile('/swg/' + PACKS_CFG, packsMount);
      const staged = FS.readFile('/swg/' + PACKS_CFG);
      if (staged.length !== packsMount.length || packsMount.some((b, i) => b !== staged[i]))
        throw Error('Cannot confirm the built HD pack list. Reload the page.');
    }
    if (fit) {
      const staged = FS.readFile('/swg/' + DISPLAY_CFG), want = inputs[DISPLAY_CFG];
      if (staged.length !== want.length || want.some((b, i) => b !== staged[i]))
        throw Error('Cannot confirm the render size settings. Reload the page.');
    }
    if (hasSelectedServer(config)) {
      const want = inputs[LOGIN_CFG];
      let staged;
      try { staged = FS.readFile('/swg/' + LOGIN_CFG); } catch { staged = null; }
      if (!(want instanceof Uint8Array) || !want.length || !(staged instanceof Uint8Array) ||
          staged.length !== want.length || want.some((b, i) => b !== staged[i]))
        throw Error('Cannot confirm the selected server login settings. Reload the page.');
    }
    telemetry.setProfileMode(userProfile?.mode);
    const hapticsLoaded = await hapticsPromise;
    assertCurrent();
    if (hapticsLoaded.ok && typeof hapticsLoaded.mod?.createHapticsController === 'function') {
      try {
        const controller = hapticsLoaded.mod.createHapticsController();
        controller.bindModuleHaptics(Module);
        haptics = controller;
      } catch (error) {
        console.warn('native client: haptics unavailable:', safeErrorText(error));
      }
    } else {
      console.warn('native client: haptics unavailable:', hapticsLoaded.ok ? 'missing export' : safeErrorText(hapticsLoaded.error));
    }
    if (catalog && adapter) {
      await telemetry.measure('archiveBindMs', () => bindArchives(Module, catalog, info => {
        telemetry.setMemory64(memory64 || info.memory64);
        telemetry.setArchiveCount(info.archiveCount);
      }));
      if (catalog.hd) {
        const { bindHdFiles, runHdFiles } = await import(import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-hd-files.mjs' : './hd-files.mjs');
        const bound = bindHdFiles(Module, catalog.hd);
        if (bound) Module.hdFiles = runHdFiles(Module, bound);
      }
      const mode = new URLSearchParams(globalThis.location?.search ?? '').get('opfs');
      if ((mode === '1' || mode === 'import' || mode === 'fit') && globalThis.navigator?.storage?.getDirectory &&
          typeof Module._swg_archive_opfs_pin === 'function' && typeof Module._swg_archive_opfs_enable === 'function' &&
          catalog.files.some(row => row.sha256)) {
        assertCurrent();
        try {
          const { attachArchiveCache } = await import(
            import.meta.url.endsWith('/native-boot.mjs') ? BASE + 'native-opfs-import.mjs' : './opfs-import.mjs'
          );
          assertCurrent();
          await attachArchiveCache(Module, catalog.files, {
            mode, signal: bootSignal, beforeEnable: confirmSelection,
            consent: bytes => globalThis.confirm?.(
              `Cache up to ${(bytes / 1073741824).toFixed(2)} GiB of game archives in this browser? ` +
              (mode === 'fit' ? 'Files that do not fit will load from the installation. ' : '') +
              'Cancel to play from the installed files.'
            ),
            onSelection: ({ selected, eligible }) => {
              if (mode === 'fit' && selected < eligible)
                notice += ` Cached ${selected} of ${eligible} archives. Others will load from installed files.`;
            },
            progress: ({ phase, number, total, at, size }) => say(
              `${phase === 'copy' ? 'Copying' : 'Checking'} archive ${number} of ${total} · ${Math.floor(at * 100 / size)}%`
            ),
          });
        } catch (error) {
          assertCurrent();
          console.warn('native client: browser archive cache unavailable:', safeErrorText(error));
          notice += ' Browser archive cache unavailable. Using installed files.';
        }
      }
    }
    await confirmSelection();
    if (!crashed && !runtimeEnded) {
      onPagehide = () => { perf?.stop(); unwatchCrash(); unwatchFullscreen(); detachFrame(); stopHaptics(); save(); };
      if (activePagehide) globalThis.removeEventListener?.('pagehide', activePagehide);
      activePagehide = onPagehide;
      globalThis.addEventListener?.('pagehide', onPagehide);
    }
    if (!catalog || !adapter) {
      notice = catalog ? ' This build has no game archive adapter.' : ' No game archive catalog was supplied.';
      setBootTitle('SWG native client — game archives unavailable');
      console.warn('native client:' + notice + ' TRE archives are not bound.');
    }
    FS.chdir('/swg');
    if (!crashed && !runtimeEnded) say((config.edition === 'source'
      ? 'Running.' + (config.historicalNotUsed ? ' Historical Preservation applies to the browser view only: this client needs your server archives, so it uses them.' : '')
      : 'Running (' + config.edition + ').') + (gameFiles.start ? ' ' + gameFiles.start : ''), 'running');
    if (config.selectedServer) watchBlockedServer(() => isCurrent() && !crashed && !runtimeEnded, text => say(text, 'error'));
    publishTelemetry();
    if (config.present === 'draw') {
      installScreenReader(Module, screenEpoch);
      if (!crashed && !runtimeEnded) {
        frameDetach = fitNativeFrame(input);
        activeFrameDetach = frameDetach;
      }
    }
    Module.swgHd = await hdChoice(config.edition === 'hd' && !config.beginClassic);
    assertCurrent();
    const launchArgs = terrain ? [...config.args, '@' + TERRAIN_CFG] : [...config.args];
    if (packsMount) launchArgs.push('@' + PACKS_CFG);
    if (fit) launchArgs.push('@' + DISPLAY_CFG);
    if (signIn) launchArgs.push('@' + ACCOUNT_CFG);
    // What stands after edition_live.cfg counts for HD alone. The page's own lines count for both editions.
    if (launchArgs[1] === '@edition_live.cfg')
      launchArgs.splice(1, 0, ...[TERRAIN_CFG, DISPLAY_CFG, ACCOUNT_CFG].map(name => '@' + name).filter(arg => launchArgs.includes(arg)));
    // With -sJSPI callMain returns a promise. Not awaited: under PROXY_TO_PTHREAD the game runs
    // on its own thread, and boot must not wait for main to finish. A rejection is reported
    // like an abort instead of becoming an unhandled rejection.
    perf = await startPerfRecorder(Module, doc, { config, fit, terrain, jspi });
    assertCurrent();
    if (crashed || runtimeEnded) {
      if (onPagehide && activePagehide === onPagehide) {
        globalThis.removeEventListener?.('pagehide', onPagehide);
        activePagehide = undefined;
      }
      perf?.stop();
      unwatchCrash();
      return Module;
    }
    // For tests and the console: swgEdition('hd'), swgEdition('classic') or swgEdition() for the other one. The same way, and
    // the same refusals, as the row in the options. False: this start cannot switch. The game answers with EDITION lines.
    globalThis.swgEdition = to => Boolean(Module._swg_edition_ask?.(to === 'hd' ? 1 : to === 'classic' ? 0 : -1));
    const ran = Module.callMain(launchArgs);
    if (!runtimeEnded) perf?.mark('running');
    if (ran && typeof ran.then === 'function') {
      ran.then(undefined, error => crash(Module, error));
    }
    if (!crashed && !runtimeEnded && isCurrent()) {
      const detachRuntime = watchRuntimeErrors(config, what => crash(Module, what));
      let detachContext;
      try {
        detachContext = watchContextLoss(
          [input, draw],
          event => event?.detail?.wait ? waitForCard(Module) : stopForLostCard(Module, event?.detail?.again || undefined),
          cardIsBack,
        );
      } catch (error) {
        try { detachRuntime(); } catch {}
        throw error;
      }
      let crashDetached = false;
      const detachCrash = () => {
        runtimeEnded = true;
        if (!crashDetached) {
          crashDetached = true;
          try { detachRuntime(); } catch {}
          try { detachContext(); } catch {}
          if (activeCrashDetach === detachCrash) activeCrashDetach = undefined;
        }
        try { unwatchFullscreen(); } catch {}
        try { detachFrame(); } catch {}
      };
      unwatchCrash = detachCrash;
      if (crashed || runtimeEnded || !isCurrent()) unwatchCrash();
      else activeCrashDetach = detachCrash;
    }
    return Module;
  } catch (error) {
    if (onPagehide && activePagehide === onPagehide) {
      globalThis.removeEventListener?.('pagehide', onPagehide);
      activePagehide = undefined;
    }
    perf?.stop();
    unwatchCrash();
    unwatchFullscreen();
    detachFrame();
    if (isCurrent()) installScreenReader(null, screenEpoch);
    stopHaptics();
    detachProfile();
    endThreads(Module);
    throw error;
  }
  } catch (err) {
    unwatchCrash();
    unwatchFullscreen();
    if (crashedModule) endThreads(crashedModule);
    if (err === SUPERSEDED || (!isCurrent() && bootSignal?.aborted)) return null;
    throw err;
  } finally {
    if (activeBootAbort === bootAbort) activeBootAbort = undefined;
    publishTelemetry();
  }
}

if (globalThis.document?.getElementById('status')) {
  boot().catch(error => {
    const status = document.getElementById('status');
    if (status) {
      setNativeStatus(status, safeErrorText(error), 'error');
      clientEnded = true;
      offerWayOn(document, status);
    }
  });
}
