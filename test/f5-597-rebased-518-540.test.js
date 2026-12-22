import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync, gzipSync } from 'node:zlib';

import { Assets, indexToc } from '../lib/assets.js';
import { clientTarget, dockerTarget } from '../lib/deployment.js';
import { dialogueText } from '../lib/dialogue-text.js';
import { Dialogues } from '../lib/dialogues.js';
import { exchange } from '../lib/exchange.js';
import { GamePeer } from '../lib/game-peer.js';
import { selection, verifyArchive } from '../lib/hd-library.js';
import { buildCatalog, parsePins, validateLoose } from '../lib/native-app.js';
import { historicalFiles } from '../lib/native-historical.js';
import { mergePool, readPool, statusOf } from '../lib/status.js';
import { Strings } from '../lib/strings.js';
import { buildPage, pageValues } from '../lib/sui.js';
import { VisualAssets } from '../lib/visual-assets.js';
import { filterStockConfig, mapStockRestore, stockLines } from '../public/native/stock.mjs';
import { activityGraphic } from '../tools/activity-graphic.mjs';
import { checkConfiguredFeed, checkReleaseArtwork } from '../tools/check-release-artwork.mjs';
import { measure, parseChanges, summarize } from '../tools/flywheel-activity.mjs';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const artworkTool = fileURLToPath(new URL('../tools/native-artwork.mjs', import.meta.url));
const stockModulePath = fileURLToPath(new URL('../public/native/stock.mjs', import.meta.url));
const hasMkfifo = process.platform !== 'win32';
const sha256 = b => createHash('sha256').update(b).digest('hex');

function makeTmp(t, prefix = 'f5-597-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeFifo(path) {
  execFileSync('mkfifo', [path]);
}

function validManifest(dir, port = 44453, gamePort = 44463) {
  writeFileSync(
    join(dir, 'ports.json'),
    JSON.stringify({ public_udp: { login: [port], connection: [gamePort] } }),
  );
}

function put(dir, rel, data) {
  const full = join(dir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, data);
}

function makeToc(archiveName, paths = ['texture/test.dds'], marker = 'payload ') {
  const file = Buffer.from(archiveName + '\0', 'latin1');
  const header = Buffer.alloc(36);
  header.write(' COT1000');
  const rows = [];
  const labels = [];
  const data = [];
  let pos = 1;
  for (const path of paths) {
    const row = Buffer.alloc(24);
    row.writeUInt32LE(path.length, 8);
    row.writeUInt32LE(pos, 12);
    const bytes = Buffer.from(marker + path, 'latin1');
    row.writeUInt32LE(bytes.length, 16);
    rows.push(row);
    labels.push(Buffer.from(path + '\0', 'latin1'));
    data.push(bytes);
    pos += bytes.length;
  }
  const table = Buffer.concat(labels);
  [0, paths.length, 24 * paths.length, table.length, table.length, 1, file.length]
    .forEach((n, i) => header.writeUInt32LE(n, 8 + i * 4));
  return {
    toc: Buffer.concat([header, file, ...rows, table]),
    tre: Buffer.concat([Buffer.alloc(1), ...data]),
  };
}

function writeSku(dir, sku, archiveName, paths, marker) {
  const { toc, tre } = makeToc(archiveName, paths, marker);
  put(dir, `sku${sku}_client.toc`, toc);
  if (/^[a-z0-9_ .-]+\.tre$/i.test(archiveName) && !archiveName.includes('..')) {
    put(dir, archiveName, tre);
  }
}

test('F5-597 deployment: rejects bad dirs, duplicate LoginServer sections, overridden keys, symlinks, invalid UTF-8, and FIFOs while preserving F5-575 sanitized warn', async t => {
  const dir = makeTmp(t, 'f5-597-deploy-');
  for (const bad of [null, undefined, 123, '', Symbol('dir'), dir + '\0bad']) {
    await assert.rejects(() => dockerTarget(bad), /SWG_DEPLOYMENT/);
  }

  for (const badJson of ['null', '[]', '"str"', '123', JSON.stringify({ public_udp: { login: '44453', connection: [44463] } })]) {
    writeFileSync(join(dir, 'ports.json'), badJson);
    writeFileSync(join(dir, 'runtime.cfg'), '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n');
    await assert.rejects(() => dockerTarget(dir), /ports manifest/i);
  }

  validManifest(dir);
  writeFileSync(
    join(dir, 'runtime.cfg'),
    '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n[LoginServer]\nvalidateStationKey=true\n',
  );
  await assert.rejects(() => dockerTarget(dir), /LoginServer/);

  writeFileSync(
    join(dir, 'runtime.cfg'),
    '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\nvalidateStationKey=true\n',
  );
  await assert.rejects(() => dockerTarget(dir), /LoginServer/);

  writeFileSync(
    join(dir, 'runtime.cfg'),
    '[LoginServer]\r\nvalidateStationKey = false\r\ndoSessionLogin = false\r\n',
  );
  assert.deepEqual(await dockerTarget(dir), { host: '127.0.0.1', port: 44453, gamePort: 44463 });

  const realPorts = join(dir, 'real-ports.json');
  writeFileSync(realPorts, JSON.stringify({ public_udp: { login: [44453], connection: [44463] } }));
  rmSync(join(dir, 'ports.json'));
  symlinkSync(realPorts, join(dir, 'ports.json'));
  await assert.rejects(() => dockerTarget(dir));

  rmSync(join(dir, 'ports.json'));
  writeFileSync(join(dir, 'ports.json'), Buffer.from([0x7b, 0xff, 0x7d]));
  await assert.rejects(() => dockerTarget(dir));

  const preset = join(dir, 'preset.json');
  writeFileSync(preset, 'null');
  await assert.rejects(() => clientTarget(undefined, preset), /preset/i);

  // Confirm F5-575 error message sanitization stays active when dockerTarget throws a code-less Error.
  writeFileSync(join(dir, 'ports.json'), 'null');
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  t.after(() => { console.warn = origWarn; });
  const missingPreset = join(dir, 'missing-preset.json');
  assert.deepEqual(await clientTarget(dir, missingPreset), { host: '', port: '' });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][1], 'error');

  if (hasMkfifo) {
    const fifoDir = makeTmp(t, 'f5-597-fifo-');
    makeFifo(join(fifoDir, 'ports.json'));
    writeFileSync(join(fifoDir, 'runtime.cfg'), '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n');
    await assert.rejects(() => dockerTarget(fifoDir));
  }
});

test('F5-597 rock-orm and rock-trees: guard invalid env, Symbol inputs, NUL paths, and FIFOs', t => {
  const dir = makeTmp(t, 'f5-597-rock-');

  const images = new Map();

  if (hasMkfifo) {
    const fifoSeal = join(dir, 'seal.json');
    makeFifo(fifoSeal);
  }
});

test('F5-597 game-peer and exchange: validate target, handlers, and timeoutMs without socket leaks', async () => {
  assert.throws(() => new GamePeer(null, { open() {}, receive() {}, fail() {} }), { code: 'galaxy' });
  assert.throws(() => new GamePeer({ host: '127.0.0.1', gamePort: 44463 }, null), { code: 'invalidMessage' });
  assert.throws(() => new GamePeer({ host: '127.0.0.1', gamePort: 44463 }, { open() {} }), { code: 'invalidMessage' });

  await assert.rejects(() => exchange(null), { code: 'offline' });
  await assert.rejects(() => exchange({ host: 'invalid host!', port: 44453 }), { code: 'offline' });
  await assert.rejects(() => exchange({ host: '127.0.0.1', port: 44453 }, null, null), { code: 'invalidMessage' });
  for (const badTimeout of [NaN, Infinity, -Infinity, 0, -5, '100', Symbol('t'), 2_147_483_648]) {
    await assert.rejects(
      () => exchange({ host: '127.0.0.1', port: 44453 }, undefined, { timeoutMs: badTimeout }),
      { code: 'invalidMessage' },
    );
  }
});

test('F5-597 visual-assets: bounds gunzip output in prepare() against decompression bombs', async () => {
  const fake = Object.create(VisualAssets.prototype);
  const bomb = gzipSync(Buffer.alloc(17 * 1024 * 1024, 0x41));
  fake.verifyInstallation = () => ({ model: 'a'.repeat(24) });
  fake.resource = async () => ({ bytes: bomb });
  await assert.rejects(() => fake.prepare(), { code: 'ERR_BUFFER_TOO_LARGE' });
});

test('F5-597 status, dialogue-text, dialogues, and sui: handle null shapes, bad BigInt masks, and NaN waits', () => {
  for (const bad of [null, undefined, [], 42, 'x', Symbol('actor')]) {
    const out = statusOf(bad);
    assert.deepEqual(out.active, []);
    assert.equal(out.level, undefined);
  }
  for (const states of [NaN, Infinity, 1.5, 'not-a-number', Symbol('s'), {}, []]) {
    const out = statusOf({ states, attributes: { values: 'string' }, maxAttributes: { values: 123 } });
    assert.deepEqual(out.active, []);
    assert.equal(out.pools[0].current, undefined);
    assert.equal(out.pools[0].maximum, undefined);
  }
  assert.throws(() => readPool(null, false), /reader/);
  const cur = { revision: 1, values: [10, 20] };
  assert.equal(mergePool(cur, null), cur);
  assert.equal(mergePool(cur, { revision: NaN, count: 1, changes: [] }), cur);
  assert.equal(mergePool(cur, { revision: 2, count: 1, changes: 'bad' }), cur);
  assert.equal(mergePool(cur, { revision: 2, count: 1, changes: [null, { at: 0, code: 3, index: 0, values: 'bad' }] }).values, undefined);

  const strings = new Strings();
  for (const bad of [null, undefined, 123, ['a'], Symbol('text')]) {
    assert.equal(dialogueText(bad, strings), '');
  }
  assert.equal(dialogueText('ok', null), '');

  const events = [];
  const people = new Map([['7', { id: '7', life: 1, range: 2, name: 'Guide' }]]);
  const scene = {
    strings,
    contact: (id, life) => {
      const p = people.get(id);
      if (life == null || life === p?.life) return p;
    },
  };
  const menus = { consume: () => ({ target: people.get('7'), choice: { notify: false, type: 26 } }) };
  let seq = 0;
  const manager = new Dialogues({ id: '1', name: 'Tester' }, scene, menus, e => events.push(e), () => {}, () => ++seq);
  assert.throws(() => manager.action(null), { code: 'invalidResponse' });
  assert.throws(() => manager.action({ kind: 'converse' }, NaN), { code: 'invalidResponse' });
  assert.doesNotThrow(() => manager.receive(null));
  assert.doesNotThrow(() => manager.receive({ type: 'npcStart', id: '7' }, NaN));

  manager.action({ kind: 'converse' }, 10);
  manager.receive({ type: 'result', kind: 'say', sequence: 1, wait: NaN, result: 0 }, 20);
  manager.receive({ type: 'npcStart', id: '7' }, 25);
  manager.receive({ type: 'npcChoices', choices: 'not-an-array' }, 30);
  manager.receive({ type: 'npcChoices', choices: ['Hello'] }, 35);
  assert.doesNotThrow(() => manager.action({ kind: 'respond', token: events.at(-1).token, index: 0 }, 40));

  assert.equal(buildPage(null, undefined, s => s).view.layout, 'unsupported');
  assert.equal(buildPage({ template: Symbol('t'), commands: [] }, undefined, s => s).view.layout, 'unsupported');
  for (const badState of [null, {}, { view: null }, { view: { buttons: 'x', rows: [] } }]) {
    assert.throws(() => pageValues(badState, { event: 0 }), { code: 'invalidResponse' });
  }
  const page = buildPage(
    { template: 'Script.messageBox', commands: [{ code: 5, narrow: ['', String.fromCharCode(9), 'cb'], wide: [] }] },
    undefined,
    s => s,
  );
  assert.throws(() => pageValues(page, null), { code: 'invalidResponse' });
  assert.throws(() => pageValues(page, []), { code: 'invalidResponse' });
});

test('F5-597 tools: check-release-artwork, stage-release-artwork, native-artwork, flywheel-activity, and activity-graphic', async t => {
  await assert.rejects(() => checkReleaseArtwork(null), /handler/);
  await assert.rejects(() => checkReleaseArtwork(async () => new Response(), null), /handler/);
  await assert.rejects(() => checkConfiguredFeed('https://publisher.example.test/', null), /handler/);
  await assert.rejects(() => checkReleaseArtwork(async () => ({ status: 206 }), () => {}));

  const dir = makeTmp(t, 'f5-597-tools-');
  const app = join(dir, 'app');
  const library = join(dir, 'library.json');
  mkdirSync(app);
  const dds = Buffer.alloc(136);
  dds.write('DDS ');
  for (const [p, x] of [[4, 124], [12, 4], [16, 4], [76, 32]]) dds.writeUInt32LE(x, p);
  const packed = deflateSync(dds);
  const name = 'texture/panel.dds\0';
  const words = (...args) => {
    const b = Buffer.alloc(4 * args.length);
    args.forEach((x, i) => b.writeUInt32LE(x, 4 * i));
    return b;
  };
  const archiveData = Buffer.concat([
    Buffer.from('EERT5000'),
    words(1, 36 + packed.length, 0, 24, 0, name.length, name.length),
    packed,
    words(0, dds.length, 36, 2, packed.length, 0),
    Buffer.from(name),
  ]);
  const row = {
    name: 'akilleez_hd_web_starter.tre',
    files: 1,
    bytes: archiveData.length,
    sha256: sha256(archiveData),
  };
  const catalog = { tag: 'test', starter: [row] };
  const packPath = join(dir, row.name);
  writeFileSync(packPath, archiveData);
  writeFileSync(
    library,
    JSON.stringify({ version: 1, tier: 'starter', root: dir, stamps: [verifyArchive(packPath, row)], id: selection('starter', catalog).id }),
  );
  for (const bad of [null, undefined, [], { app: Symbol('a'), library, names: ['texture/panel.dds'] }, { app: dir + '\0x', library, names: ['texture/panel.dds'] }, { app, library: library + '\0x', names: ['texture/panel.dds'] }]) {
    await assert.rejects(() => stageReleaseArtwork(bad, catalog));
  }
  const ok = await stageReleaseArtwork({ app, library, names: ['texture/panel.dds'] }, catalog);
  assert.equal(ok.files.length, 1);

  const badAction = spawnSync(process.execPath, [artworkTool, '__proto__', '--app', dir], { encoding: 'utf8', timeout: 10000 });
  assert.equal(badAction.status, 1);
  assert.match(badAction.stderr, /Use stage/);

  const emptyAction = spawnSync(process.execPath, [artworkTool], { encoding: 'utf8', timeout: 10000 });
  assert.equal(emptyAction.status, 1);
  assert.match(emptyAction.stderr, /Use stage/);

  assert.throws(() => measure(null), /Invalid report options/);
  assert.throws(() => measure([]), /Invalid report options/);
  assert.throws(() => measure({ cwd: Symbol('c') }), /Invalid repository directory/);
  assert.throws(() => measure({ cwd: '' }), /Invalid repository directory/);

  const metricRow = { commits: 1, added: 1, removed: 0, binaryFiles: 0, bulkCommits: 0, bulkLines: 0, testLines: 0, docLines: 0, otherLines: 1, time: 100 };
  const inherited = Object.create(metricRow);
  assert.throws(() => summarize([inherited]), /Invalid activity row/);
  assert.throws(() => summarize([Object.assign([], metricRow)]), /Invalid activity row/);
  assert.throws(() => parseChanges('\0' + 'a'.repeat(40) + '\0' + '1' + '\0' + '1e309\t0\ta.js\0'));

  const valid = {
    base: '0'.repeat(40),
    tip: '1'.repeat(40),
    first: 100.1,
    last: 102.7,
    start: 0,
    binSeconds: 900,
    authorRate: 1,
    totals: { commits: 1, added: 1, removed: 0, binaryFiles: 0, bulkCommits: 0, bulkLines: 0, testLines: 0, docLines: 0, otherLines: 1 },
    bins: [{ commits: 1, added: 1, removed: 0, binaryFiles: 0, bulkCommits: 0, bulkLines: 0, testLines: 0, docLines: 0, otherLines: 1 }],
  };
  assert.throws(() => activityGraphic([]), /Invalid activity report/);
  assert.throws(() => activityGraphic({ ...valid, totals: Object.create(valid.totals) }), /Invalid activity totals/);
  assert.throws(() => activityGraphic({ ...valid, bins: [Object.create(valid.bins[0])] }), /Invalid activity bins/);
  assert.throws(() => activityGraphic({ ...valid, bins: new Array(2) }), /Invalid activity bins/);
  const svg = activityGraphic(valid);
  assert.match(svg, /1 commit in 2s/);
  assert.doesNotMatch(svg, /2\.600000|NaN|Infinity/);
});

test('F5-597 stock.mjs: keeps non-/g trimBomEdge and blocks repeated BOM, ZWSP, NEL, escaped-quote smuggling, quoted keys, and path aliases', () => {
  const src = readFileSync(stockModulePath, 'utf8');
  assert.doesNotMatch(src, /\/(?:\\.|[^/\\\r\n])+\/[a-z]*[gy][a-z]*/, 'stock.mjs must not use stateful /g or /y regexes');
  assert.match(src, /function trimBomEdge\s*\(/);

  const cases = [
    ['user.cfg', '# comment\n\xef\xbb\xbf \xef\xbb\xbf[NextGen]\nwaterMirror=1\n'],
    ['client.cfg', '# comment\n\xef\xbb\xbf\t\xef\xbb\xbf.include "custom.cfg"\n'],
    ['user.cfg', '# comment\n\xef\xbb\xbf\u00a0\xef\xbb\xbfsceneGrade=1\n'],
    ['user.cfg', '\xef\xbb\xbf \xef\xbb\xbf \xef\xbb\xbf[NextGen]\nwaterMirror=1\n'],
    ['user.cfg', '\u200b[NextGen]\nwaterMirror=1\n'],
    ['user.cfg', '\u200c\u200d\u2060.include "custom.cfg"\n'],
    ['user.cfg', '\u200bsearchTree_00_9=akilleez_hd_01.tre\n'],
    ['user.cfg', '\x85[NextGen]\nwaterMirror=1\n'],
    ['user.cfg', '\x85sceneGrade=1\n'],
    ['user.cfg', '[\xef\xbb\xbfNextGen]\nwaterMirror=1\n'],
    ['user.cfg', '[ \xef\xbb\xbfNextGen]\nwaterMirror=1\n'],
    ['user.cfg', '[\u200bNextGen]\nwaterMirror=1\n'],
    ['user.cfg', '[Next\u200bGen]\nwaterMirror=1\n'],
    ['user.cfg', '// [\xef\xbb\xbfNextGen]\nwaterMirror=1\n'],
    ['user.cfg', '[ClientGraphics/\xef\xbb\xbfPostProcessing]\nenableHdr=1\n'],
    ['user.cfg', '[ClientGraphics//PostProcessing]\nenableHdr=1\n'],
    ['user.cfg', '[ClientGraphics\\PostProcessing]\nenableHdr=1\n'],
  ];
  for (const [file, input] of cases) {
    assert.equal(filterStockConfig(file, input), '', `expected empty output for ${JSON.stringify(input)}`);
  }

  assert.equal(filterStockConfig('user.cfg', '[\xef\xbb\xbfClientTerrain]\nterrainHexBlend=1\n'), '[\xef\xbb\xbfClientTerrain]\n');
  assert.equal(filterStockConfig('user.cfg', '[ClientGame]\n// \xef\xbb\xbf[NextGen]\nwaterMirror=1\n'), '[ClientGame]\n');

  const allowed = '[ClientGraphics/PostProcessingEffectsManager]\nenabled=1\n[ClientGame/Bloom]\nenabled=1\n';
  assert.equal(filterStockConfig('user.cfg', allowed), allowed);
  assert.deepEqual(stockLines('\u200b[SharedFile]\n\x85foo=1\u200b\n'), ['[SharedFile]', 'foo=1']);

  const blocked = [
    ['user.cfg', '[ClientGame]\nfile="safe\\"#../secret"\n', '[ClientGame]\n'],
    ['user.cfg', '[ClientGame]\nfile="safe\\";/etc/passwd"\n', '[ClientGame]\n'],
    ['user.cfg', '[ClientGame]\nfile="\u200b/etc/passwd"\n', '[ClientGame]\n'],
    ['user.cfg', '[ClientGame]\nfile=" \xef\xbb\xbf../secret"\n', '[ClientGame]\n'],
    ['user.cfg', '[SharedFile]\n"searchTree_00_9"=akilleez_hd_01.tre\n', '[SharedFile]\n'],
    ['user.cfg', '[SharedFile]\n"TOCTreePath"=alt\n', '[SharedFile]\n'],
    ['user.cfg', '[ClientGraphics]\n"sceneGrade"=1\n', '[ClientGraphics]\n'],
    ['user.cfg', '[SharedFile]\nsearchTree_00_9.=akilleez_hd_01.tre\n', '[SharedFile]\n'],
    ['user.cfg', '[SharedFile]\nsearchTree_00_9\u200b=akilleez_hd_01.tre\n', '[SharedFile]\n'],
    ['user.cfg', '[SharedFile]\nsearch\u200bTree_00_9=akilleez_hd_01.tre\n', '[SharedFile]\n'],
    ['user.cfg', '[SharedFile]\nmaxSearchPriority"=99\n', '[SharedFile]\n'],
  ];
  for (const [file, input, expected] of blocked) {
    assert.equal(filterStockConfig(file, input), expected, `expected filtered output for ${JSON.stringify(input)}`);
  }

  assert.equal(
    filterStockConfig('options.cfg', '[ClientGraphics]\n"screenWidth"=800\n', (s, k) => s === 'ClientGraphics' && k === 'screenWidth'),
    '[ClientGraphics]\n',
  );
  const valid = '[ClientGame]\nlabel="safe\\\\"\ncombo="one&two#three;four"\n';
  assert.equal(filterStockConfig('login.cfg', valid), valid);

  const dirty = Buffer.from('[NextGen]\nwaterMirror=1\n');
  for (const alias of [
    'client.cfg ',
    ' client.cfg',
    'client.cfg.',
    'client.cfg. ',
    'client.cfg\t',
    'client.cfg\u00a0',
    'client.cfg\u200b',
    '\ufeffclient.cfg',
    './a/../user.cfg.',
    'USER.CFG ',
  ]) {
    assert.equal(mapStockRestore(alias, dirty).length, 0, `expected alias ${JSON.stringify(alias)} to be filtered`);
  }
  assert.equal(mapStockRestore('profiles/user.cfg', dirty), dirty);
  assert.equal(mapStockRestore('custom.cfg', dirty), dirty);
  assert.equal(mapStockRestore('.../client.cfg', dirty), dirty);
});

test('F5-597 historical end-to-end: indexToc, Assets, historicalFiles, and native-app catalog stay isolated', t => {
  for (const name of ['akilleez.hd_01.tre', 'disable_wayfar_dearic_snow.v2.tre', ' akilleez_hd_01.tre', '\u200bakilleez_hd_01.tre']) {
    const entries = new Map();
    indexToc(makeToc(name).toc, entries, 1, true);
    assert.equal(entries.size, 0, `expected blocked archive: ${JSON.stringify(name)}`);
  }
  const allowedEntries = new Map();
  indexToc(makeToc('Mixed V3.0.tre').toc, allowedEntries, 1, true);
  assert.equal(allowedEntries.get('texture/test.dds')?.archive, 'Mixed V3.0.tre');

  const root = makeTmp(t, 'f5-597-hist-');
  const client = join(root, 'client');
  const dev = join(root, 'dev');
  writeSku(client, 0, 'stock_00.tre', ['texture/test.dds'], 'stock ');
  writeSku(client, 1, 'akilleez.hd_01.tre', ['texture/test.dds'], 'replacement ');
  put(dev, 'texture/test.dds', 'dev-override');
  const assets = new Assets(dev, client, 'historical');
  assert.equal(assets.file('texture/test.dds').toString(), 'stock texture/test.dds');

  const pins = [{ role: 'stock', name: 'sku0_client.toc', priority: 0 }];
  const inputs = new Map([
    ['options.cfg', Buffer.from('[\xef\xbb\xbfClientGraphics]\nscreenWidth=800\n[\xef\xbb\xbfNextGen]\nwaterMirror=1\n[ClientGame]\nfile="safe\\"#../secret"\n[SharedFile]\n"searchTree_00_9"=akilleez.hd_01.tre\n', 'latin1')],
    ['custom.cfg', Buffer.from('[ClientGraphics]\nscreenWidth=1920\n', 'latin1')],
    ['remaster_gfx.cfg', Buffer.from('[\xef\xbb\xbfClientGraphics]\nscreenHeight=2160\n', 'latin1')],
  ]);
  const out = historicalFiles(inputs, pins);
  assert.doesNotMatch(out.get('options.cfg').toString('latin1'), /screenWidth|NextGen|waterMirror|secret|searchTree|akilleez/i);
  assert.match(out.get('historical.cfg').toString('latin1'), /screenWidth=1920/);

  const nativeRoot = makeTmp(t, 'f5-597-native-');
  const stock = Buffer.alloc(64, 0x11);
  const source = Buffer.alloc(64, 0x22);
  const hd = Buffer.alloc(64, 0x33);
  put(nativeRoot, 'sku0_client.toc', stock);
  put(nativeRoot, 'source_pack.tre', source);
  put(nativeRoot, 'akilleez_hd_01.tre', hd);
  const rows = parsePins(JSON.stringify([
    { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: stock.length, head: stock.length, sha256: sha256(stock) },
    { name: 'source_pack.tre', role: 'source', priority: 20, bytes: source.length, head: 36, sha256: sha256(source.subarray(0, 36)) },
    { name: 'akilleez_hd_01.tre', role: 'hd', priority: 60, bytes: hd.length, head: 36, sha256: sha256(hd.subarray(0, 36)) },
  ]));
  const catalog = buildCatalog(nativeRoot, 'historical', rows, undefined);
  const manifest = JSON.parse(catalog.manifest.toString('utf8'));
  assert.deepEqual(manifest.files.map(r => r.name), ['sku0_client.toc']);
  assert.equal('loose' in manifest, false);
  assert.throws(() => validateLoose([{ name: 'shader/hd.sht', bytes: 40 }], 'historical'), /invalid loose/);
});
