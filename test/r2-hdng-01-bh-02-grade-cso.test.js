// Row 1 (R2-HDNG-01, R2-BH-02): the gateway serves the 8992-byte (reference) and 5660-byte (published)
// grade programs. For the installed 4840-byte one an old pin still validates, but it is never served or
// pinned. The client draws with its own translation of the 8992-byte program in all three cases.
// Bad sizes/magics are rejected, and HD launch args
// never include @nextgen.cfg even when nextgen.cfg exists on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildCatalog,
  checkLooseProgram,
  createNativeApp,
  looseProgramSizes,
  looseRootSizes,
  NATIVE_ARGS,
  validateLoose,
} from '../lib/native-app.js';
import { indexLooseOverrides } from '../lib/native-loose.js';

const GRADE_PATH = 'shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso';
const QUAD_PATH = 'shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso';

function makeCso(bytes, stageMagic) {
  const buf = Buffer.alloc(bytes, 0);
  buf.writeUInt32LE(stageMagic, 0);
  buf.writeUInt32LE(0xffff, bytes - 4);
  return buf;
}

function makeFakeTre(bytes = 64) {
  const buf = Buffer.alloc(bytes, 0);
  buf.write('5ERT', 0, 'ascii'); // TRE5 magic
  buf.write('0005', 4, 'ascii');
  buf.writeUInt32LE(36, 12); // index offset
  buf.writeUInt32LE(4, 20);  // name block size
  buf.writeUInt32LE(4, 28);  // record block size
  return buf;
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function makeMinimalHdAppDir(t, gradeBytes, { includeNextgen = true, includeRootLoose = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-r2-hdng-01-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const gameDir = join(root, 'game');
  const appDir = join(root, 'app');
  mkdirSync(join(gameDir, 'shaders_nextgen', 'gl07_parity'), { recursive: true });
  mkdirSync(appDir, { recursive: true });

  writeFileSync(join(gameDir, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=10\n');
  writeFileSync(join(gameDir, 'remaster_gfx.cfg'), '[ClientGraphics]\n');
  if (includeNextgen) {
    writeFileSync(join(gameDir, 'nextgen.cfg'), '[NextGen]\nenabled=1\n');
  }

  const tre = makeFakeTre(64);
  writeFileSync(join(gameDir, 'patch_00.tre'), tre);

  const gradeBuf = makeCso(gradeBytes, 0xffff0300);
  const quadBuf = makeCso(344, 0xfffe0300);
  writeFileSync(join(gameDir, GRADE_PATH), gradeBuf);
  writeFileSync(join(gameDir, QUAD_PATH), quadBuf);

  if (includeRootLoose) {
    for (const [name, size] of looseRootSizes) {
      writeFileSync(join(gameDir, name), Buffer.alloc(size, 0x20));
    }
  }

  const pins = [
    {
      name: 'patch_00.tre',
      bytes: tre.length,
      head: 36,
      sha256: sha256(tre.subarray(0, 36)),
      priority: 0,
      role: 'stock',
    },
  ];
  writeFileSync(join(appDir, 'indices.json'), JSON.stringify(pins, null, 2));

  const looseRows = [
    { name: GRADE_PATH, bytes: gradeBuf.length, sha256: sha256(gradeBuf) },
    { name: QUAD_PATH, bytes: quadBuf.length, sha256: sha256(quadBuf) },
  ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  writeFileSync(join(appDir, 'loose.json'), JSON.stringify(looseRows, null, 2));

  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default () => ({});\n');
  writeFileSync(join(appDir, 'SwgClient.wasm'), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
  return { root, gameDir, appDir, pins, looseRows, gradeBuf, quadBuf };
}

test('R2-HDNG-01: validateLoose and checkLooseProgram admit the 8992 and 5660 byte aces_colorgrade_ps30.cso', () => {
  assert.equal(looseProgramSizes.get(GRADE_PATH), 8992);
  for (const size of [5660, 8992]) {
    const rows = [
      { name: GRADE_PATH, bytes: size },
      { name: QUAD_PATH, bytes: 344 },
    ];
    assert.deepEqual(validateLoose(rows, 'hd'), rows);
    assert.doesNotThrow(() => checkLooseProgram(GRADE_PATH, makeCso(size, 0xffff0300)));
  }
  // Neighboring sizes and bad stage/end tokens must still be rejected.
  // An old 4840 pin still validates (never served); the program itself is not admitted.
  assert.doesNotThrow(() => validateLoose([{ name: GRADE_PATH, bytes: 4840 }], 'hd'));
  assert.throws(() => checkLooseProgram(GRADE_PATH, makeCso(4840, 0xffff0300)));
  for (const badSize of [4839, 4841, 5659, 5661, 8991, 8993]) {
    assert.throws(() => validateLoose([{ name: GRADE_PATH, bytes: badSize }], 'hd'), /invalid loose file row/);
    assert.throws(() => checkLooseProgram(GRADE_PATH, makeCso(badSize, 0xffff0300)));
  }
  const badStage = makeCso(5660, 0xfffe0300);
  assert.throws(() => checkLooseProgram(GRADE_PATH, badStage));
  const badEnd = makeCso(5660, 0xffff0300);
  badEnd.writeUInt32LE(0x0000, 5656);
  assert.throws(() => checkLooseProgram(GRADE_PATH, badEnd));
});

test('R2-HDNG-01: buildCatalog serves a 5660-byte grade, and leaves an installed 4840-byte one unserved without refusing', (t) => {
  for (const [size, served] of [[5660, true], [4840, false]]) {
    const { gameDir, pins, looseRows } = makeMinimalHdAppDir(t, size);
    const catalog = buildCatalog(gameDir, 'hd', pins, looseRows);
    const manifest = JSON.parse(catalog.manifest.toString('utf8'));
    const byName = new Map(manifest.loose.map(r => [r.name, r]));
    assert.equal(byName.get(GRADE_PATH)?.bytes, served ? size : undefined);
    assert.equal(byName.get(QUAD_PATH)?.bytes, 344);
  }
});

test('R2-HDNG-01: indexLooseOverrides admits a 5660-byte grade and marks a 4840-byte one untranslated', (t) => {
  const opts = { roots: ['shaders_nextgen'], enforceFixedSizes: true };
  const ok = indexLooseOverrides(makeMinimalHdAppDir(t, 5660).gameDir, 'hd', opts);
  assert.ok(ok.files.some(f => f.relPath === GRADE_PATH && f.bytes === 5660), JSON.stringify(ok.rejected));
  const old = indexLooseOverrides(makeMinimalHdAppDir(t, 4840).gameDir, 'hd', opts);
  assert.equal(old.files.some(f => f.relPath === GRADE_PATH), false);
  assert.ok(old.rejected.some(r => r.relPath === GRADE_PATH && r.reason === 'untranslated_program'));
});

test('R2-HDNG-01: generate-native-pins leaves an installed 4840-byte grade out of loose.json', (t) => {
  const { root, gameDir } = makeMinimalHdAppDir(t, 4840, { includeRootLoose: true });
  const outLoose = join(root, 'loose.out.json');
  execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs',
    '--loose-dir', gameDir,
    '--out-loose', outLoose,
  ], { cwd: process.cwd(), stdio: 'pipe' });
  const emitted = JSON.parse(readFileSync(outLoose, 'utf8'));
  assert.equal(emitted.some(r => r.name === GRADE_PATH), false);
  assert.ok(emitted.some(r => r.name === QUAD_PATH && r.bytes === 344));
});

test('R2-BH-02: HD launch config args never include @nextgen.cfg even when nextgen.cfg is present', async (t) => {
  const { gameDir, appDir } = makeMinimalHdAppDir(t, 4840, { includeNextgen: true });
  const app = createNativeApp({
    appDir,
    game: { status: () => ({ ready: true, folder: gameDir, edition: 'hd' }) },
  });
  try {
    const res = {
      statusCode: 0,
      headers: {},
      body: Buffer.alloc(0),
      writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
      end(chunk) { if (chunk) this.body = Buffer.from(chunk); },
    };
    const req = {
      method: 'GET',
      url: '/native/config.json',
      socket: { localPort: 8080, localAddress: '127.0.0.1', remoteAddress: '127.0.0.1' },
      headers: { host: '127.0.0.1:8080', 'sec-fetch-site': 'same-origin', 'x-swg-boot': '1' },
    };
    const handled = await app(req, res);
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    const config = JSON.parse(res.body.toString('utf8'));
    assert.deepEqual(config.args, NATIVE_ARGS);
    assert.ok(!config.args.includes('@nextgen.cfg'));
  } finally {
    await app.close?.();
  }
});
