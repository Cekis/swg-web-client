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
function validateLoose(rows, edition) {
  if (rows === undefined) return [];
  if (edition !== 'hd' || !Array.isArray(rows) || !rows.length || rows.length > 1024)
    throw Error('invalid loose file selection');
  let last = '', total = 0;
  for (const row of rows) {
    const { name, bytes } = row ?? {};
    if (typeof name !== 'string' || name.length >= 260 || name <= last || !Number.isInteger(bytes) ||
        (looseRootSizes.has(name) ? bytes !== looseRootSizes.get(name)
          : !looseTypes.some(type => type.test(name)) || bytes < 36 || bytes > 4194304) ||
        (total += bytes) > 33554432)
      throw Error('invalid loose file row');
    last = name;
  }
  return rows;
}
// Same checks as the archive adapter's install.mjs: one sealed, immutable table
// per module. Returns the mount summary sorted by priority.
export function bindArchives(m, catalog) {
  if (!catalog || catalog.version !== 1 || !Array.isArray(catalog.files) ||
      !['historical', 'source', 'hd'].includes(catalog.edition) ||
      !catalog.files.length || catalog.files.length > 512 || m._swg_archive_count() !== 0)
    throw Error('invalid native archive catalog');
  const paths = new Set(), ids = new Set(), mounts = [];
  for (const { name, id, bytes, priority } of catalog.files) {
    if (typeof name !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/.test(name) || name.includes('..') ||
        typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id) || !Number.isInteger(bytes) || bytes < 36 || bytes > 2147483647 ||
        paths.has(name) || ids.has(id)) throw Error('invalid native archive record');
    paths.add(name); ids.add(id);
    if (priority !== null) {
      if (!Number.isInteger(priority) || priority < 0 || priority > 99) throw Error('invalid mount priority');
      mounts.push({ name, priority });
    }
  }
  const loose = validateLoose(catalog.loose, catalog.edition);
  for (const { name, id } of loose) {
    if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id) || paths.has(name) || ids.has(id))
      throw Error('invalid loose resource identity');
    paths.add(name);
    ids.add(id);
  }
  const nameBytes = loose.length ? 260 : 96;
  const encoder = new TextEncoder(), p = m._malloc(nameBytes + 36);
  if (!p) throw Error('cannot stage native archive catalog');
  const is64 = typeof p === 'bigint';
  const base = Number(p);
  const idPtr = is64 ? p + BigInt(nameBytes) : p + nameBytes;
  try {
    for (const { name, id, bytes } of [...catalog.files, ...loose]) {
      m.HEAPU8.set(encoder.encode(name + '\0'), base);
      m.HEAPU8.set(encoder.encode(id + '\0'), base + nameBytes);
      if (m._swg_archive_add(p, idPtr, bytes) !== 1) throw Error('cannot register archive');
    }
    if (m._swg_archive_seal() !== paths.size) throw Error('cannot seal archive catalog');
  } finally { m._free(p); }
  return mounts.sort((a, b) => a.priority - b.priority);
}

export const hasArchiveExports = m => ['_swg_archive_add', '_swg_archive_seal', '_swg_archive_count', '_malloc', '_free']
  .every(k => typeof m[k] === 'function');

async function getJson(url, headers = {}) {
  const r = await fetch(url, { mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error', headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(body.error || String(r.status));
  return body;
}

// Module options for the two display contracts. present=draw: canvas #draw (offscreen,
// moved to the pthread at link time), no mainScriptUrlOrBlob (assertion builds
// reject it). present=canvas: as the boot harness.
export function displayOptions(config, input, draw) {
  if (config.present === 'draw') return { canvas: draw, SWG_CANVAS: '#canvas' };
  return { canvas: input, SWG_CANVAS: '#canvas', mainScriptUrlOrBlob: BASE + config.entry };
}

/**
 * Attach the per-edition persistent user profile filesystem.
 * Uses SWGUSERFS at /swg when available with a namespace; falls back to IDBFS at /profile.
 */
export async function attachUserProfile(Module, config, inputs) {
  if (Module.SWGUSERFS && typeof Module.SWGUSERFS.attach === 'function' && config?.profileNamespace) {
    await Module.SWGUSERFS.attach({ mountpoint: '/swg', namespace: config.profileNamespace, inputs });
    return { mode: 'userfs', flush: () => Module.SWGUSERFS.flush?.() };
  }
  const FS = Module.FS;
  FS.mkdir('/profile');
  FS.mount(Module.IDBFS, {}, '/profile');
  await new Promise((ok, bad) => FS.syncfs(true, e => e ? bad(e) : ok()));
  return { mode: 'idbfs', flush: () => Module.FS.syncfs(false, () => {}) };
}

export async function boot(doc = document) {
  const status = doc.getElementById('status');
  const say = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
  if (!globalThis.crossOriginIsolated) throw Error('This page is not cross-origin isolated.');
  const config = await getJson(BASE + 'config.json');
  if (!config.ready) throw Error('Choose a game folder in the web client first.');
  say('Reading the archive catalog…');
  const catalog = config.archives ? await getJson(BASE + 'archive/manifest', { 'X-SWG-Archive': 'range-v1' }) : null;
  if (catalog && catalog.edition !== config.edition) throw Error('The game edition changed. Reload the page.');
  const input = doc.getElementById('canvas'), draw = doc.getElementById('draw');
  // #canvas is the HWND: the only visible, focusable element. In present=draw the
  // module's renderer owns its context; #draw stays hidden and is moved to the
  // pthread by the build (-sOFFSCREENCANVASES_TO_PTHREAD=#draw). The page never
  // creates a context on either canvas or transfers one itself.
  draw.hidden = true;
  input.focus();
  say('Starting the native client…');
  const { default: SwgClient } = await import(BASE + config.entry);
  let userProfile;
  const save = () => userProfile?.flush();
  const Module = await SwgClient({
    ...displayOptions(config, input, draw),
    SWG_KEYBOARD_LAYOUT: '00000409',
    SWG_UDP_RELAY_URL: config.udp,
    thisProgram: '/swg/SwgClient_r.exe',
    locateFile: f => BASE + f,
    print: t => console.log(t),
    printErr: t => console.error(t),
    onExit: code => { save(); say('The native client exited (' + code + ').'); },
    onAbort: what => say('The native client stopped: ' + what, true),
  });
  const FS = Module.FS;
  FS.mkdir('/swg');
  const inputs = {};
  for (const name of config.cfgs) {
    const r = await fetch(BASE + 'cfg/' + name, { mode: 'same-origin', credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw Error('Cannot read ' + name + ' (' + r.status + ').');
    const data = new Uint8Array(await r.arrayBuffer());
    inputs[name] = data;
    FS.writeFile('/swg/' + name, data);
  }
  userProfile = await attachUserProfile(Module, config, inputs);
  globalThis.addEventListener?.('pagehide', save);
  if (catalog && hasArchiveExports(Module)) bindArchives(Module, catalog);
  else console.warn('native client: this build has no archive exports; TRE archives are not bound');
  FS.chdir('/swg');
  say('Running (' + config.edition + ').');
  Module.callMain(config.args);
  return Module;
}

if (globalThis.document?.getElementById('status')) {
  boot().catch(error => {
    const status = document.getElementById('status');
    status.textContent = String(error.message || error);
    status.classList.add('error');
  });
}
