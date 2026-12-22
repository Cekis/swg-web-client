import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { clearArtwork, stageArtwork, statusArtwork } from '../lib/native-artwork-store.js';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');

function dds(tint = 1) {
  const b = Buffer.alloc(136);
  b.write('DDS ');
  for (const [offset, value] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tint]]) {
    b.writeUInt32LE(value, offset);
  }
  return b;
}

function mesh(fill = 0) {
  const b = Buffer.alloc(36, fill);
  b.write('FORM');
  b.writeUInt32BE(28, 4);
  b.write('MESH', 8);
  return b;
}

function deadPid() {
  const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
  assert.equal(child.status, 0);
  assert.ok(Number.isInteger(child.pid) && child.pid > 0);
  return child.pid;
}

function makeTemp(t, prefix = 'artwork-rt-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makePublisherFixture(t) {
  const root = makeTemp(t, 'artwork-pub-rt-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  mkdirSync(app);
  mkdirSync(from);
  const storeDir = join(app, '.swg-artwork');
  const lock = join(storeDir, 'publish.lock');
  const put = (name, data) => {
    const path = join(from, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    return path;
  };
  return { root, app, from, storeDir, lock, put };
}

function makeExportFixture(t) {
  const root = makeTemp(t, 'artwork-exp-rt-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  const to = join(root, 'out');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  const stage = value => {
    const data = mesh(value);
    writeFileSync(join(from, 'appearance/model.msh'), data);
    return stageArtwork({ app, from });
  };
  return { root, app, from, to, lock: join(to, '.export.lock'), stage };
}

function captureWarnings(t) {
  const lines = [];
  const orig = console.warn;
  console.warn = (...args) => lines.push(args.map(a => String(a)).join(' '));
  t.after(() => { console.warn = orig; });
  return lines;
}

test('RT-12-11: createArtworkFeed logs distinct error categories and redacts secrets', async t => {
  const warnings = captureWarnings(t);
  const app = makeTemp(t, 'artwork-feed-rt-');
  const tex = dds(42);
  const entry = { name: 'texture/panel.dds', bytes: tex.length, sha256: digest(tex) };
  const validIndex = JSON.stringify({ version: 1, files: [entry] });

  // 1. Network error during fetch-index.
  const netFeed = createArtworkFeed(app, 'https://art.example.test/', async () => {
    throw Error('connect failed https://user:pw123@art.example.test/active.json?token=tok999');
  });
  const netRes = await netFeed(() => {});
  assert.equal(netRes.status, 'offline');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /network error during fetch-index/);
  assert.doesNotMatch(warnings[0], /pw123|tok999/);

  // 2. admit() validation failure logs validation error (not network).
  const valFeed = createArtworkFeed(app, 'https://art.example.test/', async url => {
    if (url.pathname === '/active.json') return new Response(validIndex);
    return new Response(tex);
  });
  const valRes = await valFeed(() => { throw Error('disallowed override'); });
  assert.equal(valRes.status, 'offline');
  assert.equal(warnings.length, 2);
  assert.match(warnings[1], /validation error during validate-index/);
  assert.match(warnings[1], /disallowed override/);

  // 3. Programming bug (ReferenceError) inside admit() logs local error.
  const bugRes = await valFeed(() => { throw new ReferenceError('missingVar is not defined'); });
  assert.equal(bugRes.status, 'offline');
  assert.equal(warnings.length, 3);
  assert.match(warnings[2], /local error during validate-index/);
  assert.match(warnings[2], /ReferenceError/);

  // 4. Member fetch failure logs network error.
  const memberFeed = createArtworkFeed(app, 'https://art.example.test/', async url => {
    if (url.pathname === '/active.json') return new Response(validIndex);
    return new Response(null, { status: 503 });
  });
  const memberRes = await memberFeed(() => {});
  assert.equal(memberRes.status, 'offline');
  assert.equal(warnings.length, 4);
  assert.match(warnings[3], /network error during/);

  // 5. Local cache directory error logs local error during cache-dir.
  const blockedApp = makeTemp(t, 'artwork-feed-blocked-');
  writeFileSync(join(blockedApp, '.swg-feeds'), 'not-a-directory');
  const blockedFeed = createArtworkFeed(blockedApp, 'https://art.example.test/', async () => new Response(validIndex));
  const blockedRes = await blockedFeed(() => {});
  assert.equal(blockedRes.status, 'offline');
  assert.equal(warnings.length, 5);
  assert.match(warnings[4], /local error during cache-dir/);
});

test('RT-16-13: publish.lock recovers stale locks safely and never steals live or unsafe locks', t => {
  const warnings = captureWarnings(t);
  const f = makePublisherFixture(t);
  f.put('texture/one.dds', dds(1));
  const initial = stageArtwork({ app: f.app, from: f.from });
  assert.equal(initial.files.length, 1);
  assert.deepEqual(readdirSync(f.storeDir).sort(), ['active.json', 'blobs']);

  // Stale lock with dead PID in owner.json is recovered.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), JSON.stringify({ pid: deadPid(), startedAt: Date.now() - 1000 }));
  f.put('texture/one.dds', dds(2));
  const afterDead = stageArtwork({ app: f.app, from: f.from });
  assert.notEqual(afterDead.files[0].sha256, initial.files[0].sha256);
  assert.equal(existsSync(f.lock), false);
  assert.deepEqual(readdirSync(f.storeDir).sort(), ['active.json', 'blobs']);
  assert.ok(warnings.some(w => /recovered stale publish\.lock \(dead pid/.test(w)));

  // Stale empty lock older than threshold is recovered.
  const old = new Date(Date.now() - 15 * 60 * 1000);
  mkdirSync(f.lock, { mode: 0o700 });
  utimesSync(f.lock, old, old);
  assert.deepEqual(clearArtwork({ app: f.app }), { version: 1, files: [] });
  assert.equal(existsSync(f.lock), false);
  assert.ok(warnings.some(w => /recovered stale publish\.lock \(expired empty lock/.test(w)));

  // Stale lock with 0-byte owner.json older than threshold is recovered.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), '');
  utimesSync(f.lock, old, old);
  const afterEmptyOwner = stageArtwork({ app: f.app, from: f.from });
  assert.equal(afterEmptyOwner.files.length, 1);
  assert.equal(existsSync(f.lock), false);

  // Live PID lock is NEVER recovered (even with an old startedAt / mtime).
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), JSON.stringify({ pid: process.pid, startedAt: old.getTime() }));
  utimesSync(f.lock, old, old);
  assert.throws(() => stageArtwork({ app: f.app, from: f.from }), /locked/);
  assert.equal(existsSync(f.lock), true);
  rmSync(f.lock, { recursive: true });

  // Corrupt non-empty owner.json is NEVER recovered.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), '{not-json');
  utimesSync(f.lock, old, old);
  assert.throws(() => stageArtwork({ app: f.app, from: f.from }), /locked/);
  assert.equal(existsSync(f.lock), true);
  rmSync(f.lock, { recursive: true });

  // Lock directory with unexpected extra file is NEVER deleted.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'keep.txt'), 'preserve');
  utimesSync(f.lock, old, old);
  assert.throws(() => stageArtwork({ app: f.app, from: f.from }), /locked/);
  assert.equal(readFileSync(join(f.lock, 'keep.txt'), 'utf8'), 'preserve');
  rmSync(f.lock, { recursive: true });

  // Fresh bare lock directory is NEVER deleted.
  mkdirSync(f.lock, { mode: 0o700 });
  assert.throws(() => stageArtwork({ app: f.app, from: f.from }), /locked/);
  assert.equal(existsSync(f.lock), true);
  rmSync(f.lock, { recursive: true });

  // Symlinked lock is NEVER touched.
  const victim = join(f.root, 'victim');
  mkdirSync(victim);
  symlinkSync(victim, f.lock);
  assert.throws(() => clearArtwork({ app: f.app }), /locked/);
  assert.equal(lstatSync(victim).isDirectory(), true);
  assert.equal(statusArtwork({ app: f.app }).files.length, 1);
});

test('RT-16-13 & RT-16-18: exportArtwork recovers stale .export.lock and avoids redundant target blob checks', t => {
  const warnings = captureWarnings(t);
  const f = makeExportFixture(t);
  const first = f.stage(1);
  const exported = exportArtwork({ app: f.app, to: f.to });
  assert.deepEqual(exported, first);
  assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);

  const blobPath = join(f.to, 'blobs', first.files[0].sha256);
  const before = statSync(blobPath, { bigint: true });

  // Repeated export with dead-PID stale lock succeeds and preserves existing blob inode/mtime.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), JSON.stringify({ pid: deadPid(), startedAt: Date.now() }));
  assert.deepEqual(exportArtwork({ app: f.app, to: f.to }), first);
  assert.equal(existsSync(f.lock), false);
  const after = statSync(blobPath, { bigint: true });
  assert.equal(after.ino, before.ino);
  assert.equal(after.mtimeNs, before.mtimeNs);
  assert.ok(warnings.some(w => /recovered stale \.export\.lock \(dead pid/.test(w)));

  // Expired empty .export.lock is recovered.
  const old = new Date(Date.now() - 15 * 60 * 1000);
  mkdirSync(f.lock, { mode: 0o700 });
  utimesSync(f.lock, old, old);
  const next = f.stage(2);
  assert.deepEqual(exportArtwork({ app: f.app, to: f.to }), next);
  assert.equal(existsSync(f.lock), false);
  assert.deepEqual(readdirSync(join(f.to, 'blobs')).sort(), [first.files[0].sha256, next.files[0].sha256].sort());

  // Live-PID .export.lock is NOT recovered.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'owner.json'), JSON.stringify({ pid: process.pid, startedAt: old.getTime() }));
  utimesSync(f.lock, old, old);
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /locked/);
  assert.equal(existsSync(f.lock), true);
  rmSync(f.lock, { recursive: true });

  // Unexpected entry inside .export.lock is preserved.
  mkdirSync(f.lock, { mode: 0o700 });
  writeFileSync(join(f.lock, 'notes.txt'), 'keep');
  utimesSync(f.lock, old, old);
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /locked/);
  assert.equal(readFileSync(join(f.lock, 'notes.txt'), 'utf8'), 'keep');
  rmSync(f.lock, { recursive: true });

  // Verify export-native-artwork.mjs reuses verifyTarget stamp map instead of unconditionally re-hashing store blobs.
  const exportSource = readFileSync(new URL('../tools/export-native-artwork.mjs', import.meta.url), 'utf8');
  assert.match(exportSource, /const verified = verifyTarget\(target, store, lockName\);/);
  assert.match(exportSource, /const checked = verified\.get\(sha256\);/);
});

test('RT-16-18: indexReleaseArtwork enforces offset >= 36 matching parseReleaseIndex', t => {
  const indexSource = readFileSync(new URL('../tools/index-release-artwork.mjs', import.meta.url), 'utf8');
  assert.match(indexSource, /offset < 36/);
  assert.doesNotMatch(indexSource, /offset < 0\s*\|\|/);

  function words(...args) {
    const b = Buffer.alloc(4 * args.length);
    args.forEach((x, i) => b.writeUInt32LE(x, 4 * i));
    return b;
  }
  function setupTre(offsetValue) {
    const root = makeTemp(t, 'index-rt-');
    const library = join(root, 'receipt.json');
    const archive = 'akilleez_hd_web_starter.tre';
    const raw = dds(9);
    const packed = deflateSync(raw);
    const name = 'texture/panel.dds';
    const key = Buffer.from(name + '\0');
    const rowData = words(0, raw.length, offsetValue, 2, packed.length, 0);
    const data = Buffer.concat([
      Buffer.from('EERT5000'),
      words(1, 36 + packed.length, 0, rowData.length, 0, key.length, key.length),
      packed,
      rowData,
      key,
    ]);
    const row = { name: archive, files: 1, bytes: data.length, sha256: digest(data) };
    const catalog = { tag: release.tag, starterTag: release.starterTag, starter: [row] };
    const pack = join(root, archive);
    writeFileSync(pack, data);
    writeFileSync(library, JSON.stringify({
      version: 1,
      tier: 'starter',
      root,
      stamps: [verifyArchive(pack, row)],
      id: selection('starter', catalog).id,
    }));
    return { library, catalog, name };
  }

  assert.throws(() => setupTre(35), /Tree member range/);
  assert.throws(() => setupTre(0), /Tree member range/);

  const ok = setupTre(36);
  const indexed = indexReleaseArtwork({ library: ok.library, names: [ok.name] }, ok.catalog);
  assert.equal(indexed.files[0].offset, 36);
});
