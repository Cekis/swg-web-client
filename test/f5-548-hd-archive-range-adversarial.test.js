import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { registerHooks } from 'node:module';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';

import { openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { MAX_RANGE, parseRange } from '../lib/native-app.js';
import { gateway } from '../server.js';
import { downloadSpace, install } from '../tools/hd-library.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');

const u32 = (...values) => {
  const buf = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => buf.writeUInt32LE(v >>> 0, 4 * i));
  return buf;
};

function makeTre(name, payload = Buffer.from('local pixels')) {
  const body = deflateSync(payload);
  const filename = Buffer.from(name + '\0');
  const table = u32(0, payload.length, 36, 2, body.length, 0);
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32(1, 36 + body.length, 0, table.length, 0, filename.length, filename.length),
    body,
    table,
    filename,
  ]);
}

function makeBc3Orm() {
  const buf = Buffer.alloc(128 + 3 * 16);
  buf.write('DDS ');
  buf.write('DXT5', 84);
  for (const [at, val] of [[4, 124], [12, 2], [16, 4], [28, 3], [76, 32], [80, 4]]) {
    buf.writeUInt32LE(val, at);
  }
  return buf;
}

const TEX = 'texture/panel.dds';
const ORM = 'texture/pbr/orm/panel_orm.dds';
const rowFor = (name, data) => ({ name, bytes: data.length, files: 1, sha256: sha(data) });

async function makeHdLab(t, body = makeTre(TEX), maps = makeTre(ORM, makeBc3Orm())) {
  const root = await realpathSync.native(mkdtempSync(join(tmpdir(), 'f5-548-hd-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'selected.json');
  const starter = rowFor('akilleez_hd_web_starter.tre', body);
  const material = rowFor('akilleez_hd_pbr_orm_01.tre', maps);
  const catalog = {
    tag: 'test',
    starterTag: 'try',
    starter: [starter],
    core: [starter],
    materials: [material],
    aliases: { models: { 'shader/a.sht': { path: 'shader/b.sht', sha256: 'a'.repeat(64) } } },
  };
  const path = join(root, starter.name);
  const part = join(root, '.swg-hd-' + starter.sha256 + '.part');
  const events = [];
  const run = (options = {}) => install({
    root,
    file,
    catalog,
    tier: 'starter',
    log: msg => events.push(msg),
    retry: async () => {},
    fetcher: async () => { throw Error('Unexpected network'); },
    ...options,
  });
  return { root, file, starter, material, catalog, path, part, body, maps, events, run };
}

function makeArchiveFixture(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'f5-548-arch-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  const game = join(root, 'game');
  mkdirSync(app);
  mkdirSync(game);

  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(app, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  const toc = Buffer.alloc(4096);
  for (let i = 0; i < toc.length; i++) toc[i] = (i * 37 + 11) & 0xff;
  const tre = Buffer.alloc(MAX_RANGE + 1024);
  for (let i = 0; i < tre.length; i++) tre[i] = (i * 19 + 7) & 0xff;
  tre.writeUInt32LE(512, 12);
  tre.writeUInt32LE(64, 20);
  tre.writeUInt32LE(64, 28);

  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(game, 'data_548_00.tre'), tre);
  writeFileSync(join(game, 'client.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  writeFileSync(join(app, 'indices.json'), JSON.stringify([
    { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: toc.length, head: toc.length, sha256: sha(toc) },
    {
      name: 'data_548_00.tre',
      role: 'stock',
      priority: null,
      bytes: tre.length,
      head: 36,
      sha256: sha(tre.subarray(0, 36)),
      indexHash: sha(tre.subarray(512, 640)),
    },
  ]));
  return { root, app, game, toc, tre };
}

async function startGateway(t, { appDir, folder, edition = 'historical', ready = true, createApp = null }) {
  const state = { ready, folder, edition };
  const game = { requireAssets: async () => ({ edition: state.edition }), status: async () => state };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native: { appDir } });
  if (createApp) {
    // Route directly when testing hooked module imports.
    const route = createApp({ appDir, game });
    server.removeAllListeners('request');
    server.on('request', async (req, res) => {
      if (!await route(req, res)) {
        res.writeHead(404);
        res.end();
      }
    });
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = server.address().port;
  return { state, port };
}

function rawGet(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: 'GET', headers: { Host: `127.0.0.1:${port}`, ...headers } },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function rawSocketGet(port, path, headerLines) {
  return new Promise((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => {
      sock.write(Buffer.from([
        `GET ${path} HTTP/1.1`,
        `Host: 127.0.0.1:${port}`,
        ...headerLines,
        'Connection: close',
        '',
        '',
      ].join('\r\n'), 'utf8'));
    });
    const chunks = [];
    sock.on('data', c => chunks.push(c));
    sock.on('end', () => {
      const text = Buffer.concat(chunks).toString('latin1');
      const status = Number(/^HTTP\/1\.1 (\d{3}) /.exec(text)?.[1]);
      resolve({ status, raw: text });
    });
    sock.on('error', reject);
  });
}

test('F5-548 hd-library: selection rejects non-plain aliases and hasCompanion re-verifies archive identity after caching', async t => {
  const lab = await makeHdLab(t);
  for (const badAliases of ['abc', ['shader/x.sht'], 42, { models: 'abc' }, { models: ['shader/x.sht'] }, { models: 123 }]) {
    assert.throws(() => selection('full', { ...lab.catalog, aliases: badAliases }));
  }

  await writeFile(lab.path, lab.body);
  await writeFile(join(lab.root, lab.material.name), lab.maps);
  await lab.run({ local: true, tier: 'full' });

  const lib = openLibrary(lab.file, lab.catalog);
  assert.equal(lib.hasCompanion(ORM), true);

  // Tamper with the material archive AFTER hasCompanion cached true.
  const matPath = join(lab.root, lab.material.name);
  appendFileSync(matPath, 'X');
  assert.throws(() => lib.hasCompanion(ORM), /HD library changed or incomplete/);

  // Replacing with a symlink must also throw.
  const copy = join(lab.root, 'copy.tre');
  writeFileSync(copy, lab.maps);
  unlinkSync(matPath);
  try {
    symlinkSync(copy, matPath);
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('Symlinks unavailable');
    throw e;
  }
  assert.throws(() => lib.hasCompanion(ORM), /HD library changed or incomplete/);
});

test('F5-548 hd-library: openLibrary reads receipt with a bounded read loop instead of unbounded readFileSync', async t => {
  const lab = await makeHdLab(t);
  await writeFile(lab.path, lab.body);
  await lab.run({ local: true, tier: 'starter' });

  const hookId = 'f5-548-hd-bound';
  const mockFsUrl = 'data:text/javascript,' + encodeURIComponent(`
    import * as real from 'node:fs';
    export const { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } = real;
    export function readFileSync(...args) {
      globalThis.__f5548ReadFileSyncCalls = (globalThis.__f5548ReadFileSyncCalls ?? 0) + 1;
      return real.readFileSync(...args);
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'node:fs' && context.parentURL?.includes(hookId)) {
        return { shortCircuit: true, url: mockFsUrl };
      }
      return next(specifier, context);
    },
  });
  globalThis.__f5548ReadFileSyncCalls = 0;
  t.after(() => {
    delete globalThis.__f5548ReadFileSyncCalls;
    hooks.deregister();
  });

  const { openLibrary: hookedOpen } = await import(`../lib/hd-library.js?${hookId}=1`);
  const lib = hookedOpen(lab.file, lab.catalog);
  assert.equal(lib.status.library, 'starter');
  assert.equal(globalThis.__f5548ReadFileSyncCalls, 0, 'openLibrary must not use unbounded readFileSync(fd)');
});

test('F5-548 hd-library installer: rejects redirected responses, insecure response.url, and cancels body without leaking URL', async t => {
  const lab = await makeHdLab(t);
  const secretToken = 'signed-secret-token-548';
  const cases = [
    ['response.redirected=true', () => {
      let cancelled = 0;
      const resp = {
        status: 200,
        redirected: true,
        url: 'https://example.com/file?token=' + secretToken,
        headers: new Headers(),
        body: { async cancel() { cancelled++; }, async *[Symbol.asyncIterator]() { yield lab.body; } },
      };
      return { resp, getCancelled: () => cancelled };
    }],
    ['insecure http response.url', () => {
      let cancelled = 0;
      const resp = {
        status: 200,
        redirected: false,
        url: 'http://downgrade.example/file?token=' + secretToken,
        headers: new Headers(),
        body: { async cancel() { cancelled++; }, async *[Symbol.asyncIterator]() { yield lab.body; } },
      };
      return { resp, getCancelled: () => cancelled };
    }],
    ['credentialed response.url', () => {
      let cancelled = 0;
      const resp = {
        status: 200,
        redirected: false,
        url: 'https://user:pass@example.com/file?token=' + secretToken,
        headers: new Headers(),
        body: { async cancel() { cancelled++; }, async *[Symbol.asyncIterator]() { yield lab.body; } },
      };
      return { resp, getCancelled: () => cancelled };
    }],
  ];

  for (const [label, build] of cases) {
    let totalCancelled = 0;
    await assert.rejects(
      () => lab.run({
        fetcher: async () => {
          const item = build();
          const origCancel = item.resp.body.cancel;
          item.resp.body.cancel = async () => { await origCancel(); totalCancelled++; };
          return item.resp;
        },
      }),
      err => /Could not finish/.test(err.message) && !err.message.includes(secretToken),
      label,
    );
    assert.ok(totalCancelled >= 1, `${label}: response body must be cancelled`);
    assert.ok(!lab.events.join('').includes(secretToken), `${label}: log must not leak signed URL`);
  }
});

test('F5-548 hd-library installer: rejects unsolicited 206 when offset=0, Content-Encoding variants, and non-Uint8Array chunks', async t => {
  const lab = await makeHdLab(t);

  // Unsolicited 206 with offset=0 (no Range header sent).
  let sentRange;
  await assert.rejects(
    () => lab.run({
      fetcher: async (_url, opts) => {
        sentRange = opts.headers.Range;
        return new Response(lab.body, {
          status: 206,
          headers: { 'Content-Range': `bytes 0-${lab.body.length - 1}/${lab.body.length}` },
        });
      },
    }),
    /Could not finish/,
  );
  assert.equal(sentRange, undefined);
  assert.deepEqual(readdirSync(lab.root), []);

  // Adversarial Content-Encoding headers must all fail closed.
  for (const enc of ['gzip', 'GZIP', 'br', 'deflate', 'identity, gzip', '']) {
    await assert.rejects(
      () => lab.run({
        fetcher: async () => new Response(lab.body, { status: 200, headers: { 'Content-Encoding': enc } }),
      }),
      /Could not finish/,
      `Content-Encoding=${JSON.stringify(enc)}`,
    );
  }

  // Non-Uint8Array chunk (DataView has length===undefined; string counts UTF-16 units not UTF-8 bytes).
  for (const chunk of [new DataView(lab.body.buffer, lab.body.byteOffset, lab.body.byteLength), '\u20ac'.repeat(lab.body.length)]) {
    await assert.rejects(
      () => lab.run({
        fetcher: async () => ({
          status: 200,
          redirected: false,
          url: '',
          headers: new Headers(),
          body: { async cancel() {}, async *[Symbol.asyncIterator]() { yield chunk; } },
        }),
      }),
      /Could not finish/,
    );
  }
  assert.equal(readdirSync(lab.root).includes(lab.starter.name), false);
  assert.equal((await readFile(lab.part)).length, 0);
});

test('F5-548 hd-library installer: downloadSpace rejects zero/negative block sizes and offset > bytes bypass', () => {
  for (const badBlock of [0n, -4096n, 4096, 0]) {
    assert.throws(() => downloadSpace([{ bytes: 100, offset: 0 }], badBlock), /Invalid filesystem block size/);
  }
  for (const badEntry of [
    { bytes: 100, offset: 200 },
    { bytes: -10, offset: 0 },
    { bytes: 100, offset: -1 },
    { bytes: 10.5, offset: 0 },
    { bytes: Number.NaN, offset: 0 },
  ]) {
    assert.throws(() => downloadSpace([badEntry], 4096n), /Invalid download space entry/);
  }
  // Valid case still computes exact growth and peak.
  assert.deepEqual(downloadSpace([{ bytes: 100, offset: 20 }, { bytes: 50, offset: 0 }], 16n), {
    download: 130,
    growth: 144n,
    peak: 208n,
  });
});

test('F5-548 hd-library installer: copyFile fallback cleans partial target and preserves verified .part on verify failure', async t => {
  const hookId = 'f5-548-copy-fallback';
  const mockFsUrl = 'data:text/javascript,' + encodeURIComponent(`
    import * as real from 'node:fs/promises';
    export const { lstat, mkdir, open, realpath, rename, statfs, unlink, writeFile } = real;
    export async function link(...args) {
      const mode = globalThis.__f5548CopyMode;
      if (mode) {
        const err = new Error('Simulated EXDEV');
        err.code = 'EXDEV';
        throw err;
      }
      return real.link(...args);
    }
    export async function copyFile(src, dst, flags) {
      const mode = globalThis.__f5548CopyMode;
      if (mode === 'partial-enospc') {
        await real.writeFile(dst, Buffer.alloc(7, 0xaa), { flag: 'wx' });
        const err = new Error('Simulated ENOSPC');
        err.code = 'ENOSPC';
        throw err;
      }
      if (mode === 'corrupt-copy') {
        const data = Buffer.from(await real.readFile(src));
        data[data.length - 1] ^= 0xff;
        await real.writeFile(dst, data, { flag: 'wx' });
        return;
      }
      if (mode === 'eexist') {
        const err = new Error('Simulated EEXIST');
        err.code = 'EEXIST';
        throw err;
      }
      return real.copyFile(src, dst, flags);
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'node:fs/promises' && context.parentURL?.includes(hookId)) {
        return { shortCircuit: true, url: mockFsUrl };
      }
      return next(specifier, context);
    },
  });
  t.after(() => {
    delete globalThis.__f5548CopyMode;
    hooks.deregister();
  });

  const { install: hookedInstall } = await import(`../tools/hd-library.mjs?${hookId}=1`);

  // Case 1: mid-copy ENOSPC removes partial target path and keeps .part intact.
  const lab1 = await makeHdLab(t);
  globalThis.__f5548CopyMode = 'partial-enospc';
  await assert.rejects(
    () => hookedInstall({
      root: lab1.root, file: lab1.file, catalog: lab1.catalog, tier: 'starter',
      log: () => {}, retry: async () => {}, fetcher: async () => new Response(lab1.body),
    }),
    /ENOSPC/,
  );
  assert.equal(readdirSync(lab1.root).includes(lab1.starter.name), false, 'partial target must be unlinked');
  assert.equal(readdirSync(lab1.root).includes(basename(lab1.part)), true, 'verified .part must stay');

  // Case 2: post-copy verification failure unlinks corrupt target and preserves verified .part.
  const lab2 = await makeHdLab(t);
  globalThis.__f5548CopyMode = 'corrupt-copy';
  await assert.rejects(
    () => hookedInstall({
      root: lab2.root, file: lab2.file, catalog: lab2.catalog, tier: 'starter',
      log: () => {}, retry: async () => {}, fetcher: async () => new Response(lab2.body),
    }),
    /SHA-256/,
  );
  assert.equal(readdirSync(lab2.root).includes(lab2.starter.name), false, 'corrupt copy must be unlinked');
  assert.equal(readdirSync(lab2.root).includes(basename(lab2.part)), true, 'verified .part must survive corrupt copy');

  // Case 3: EEXIST during copyFile must NOT unlink the winning file.
  const lab3 = await makeHdLab(t);
  globalThis.__f5548CopyMode = 'eexist';
  await assert.rejects(
    () => hookedInstall({
      root: lab3.root, file: lab3.file, catalog: lab3.catalog, tier: 'starter',
      log: () => {}, retry: async () => {}, fetcher: async () => new Response(lab3.body),
    }),
    /EEXIST/,
  );
  assert.equal(readdirSync(lab3.root).includes(basename(lab3.part)), true);
});

test('F5-548 hd-library installer: readRegularFile rejects mid-read modification of settings receipt', async t => {
  const lab = await makeHdLab(t);
  await writeFile(lab.path, lab.body);
  await lab.run({ local: true, tier: 'starter' });
  const original = await readFile(lab.file);

  const hookId = 'f5-548-settings-toctou';
  const mockFsUrl = 'data:text/javascript,' + encodeURIComponent(`
    import * as real from 'node:fs/promises';
    export const { copyFile, link, lstat, mkdir, realpath, rename, statfs, unlink, writeFile } = real;
    export async function open(path, flags, mode) {
      const fh = await real.open(path, flags, mode);
      const hook = globalThis.__f5548SettingsHook;
      if (!hook || !String(path).endsWith(hook.suffix)) return fh;
      return {
        stat: (...args) => fh.stat(...args),
        async read(...args) {
          const out = await fh.read(...args);
          if (!hook.fired) {
            hook.fired = true;
            await real.writeFile(path, hook.replacement);
          }
          return out;
        },
        write: (...args) => fh.write(...args),
        truncate: (...args) => fh.truncate(...args),
        sync: (...args) => fh.sync(...args),
        close: () => fh.close(),
      };
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'node:fs/promises' && context.parentURL?.includes(hookId)) {
        return { shortCircuit: true, url: mockFsUrl };
      }
      return next(specifier, context);
    },
  });
  globalThis.__f5548SettingsHook = {
    suffix: 'selected.json',
    fired: false,
    replacement: Buffer.concat([original, Buffer.from('\n')]),
  };
  t.after(() => {
    delete globalThis.__f5548SettingsHook;
    hooks.deregister();
  });

  const { install: hookedInstall } = await import(`../tools/hd-library.mjs?${hookId}=1`);
  await assert.rejects(
    () => hookedInstall({
      root: lab.root, file: lab.file, catalog: lab.catalog, tier: 'starter', local: true,
      log: () => {}, retry: async () => {},
    }),
    /Unexpected file at HD settings path/,
  );
  assert.equal(globalThis.__f5548SettingsHook.fired, true);
});

test('F5-548 hd-library installer: quarantine keeps active receipt intact on corrupt download and duplicate virtual path', async t => {
  const dup = makeTre(TEX);
  const lab = await makeHdLab(t, dup, dup);
  await writeFile(lab.path, lab.body);
  await lab.run({ local: true, tier: 'starter' });
  const prevReceipt = await readFile(lab.file);

  // Full upgrade with same archive contents (duplicate virtual member path across starter/core & materials).
  await assert.rejects(
    () => lab.run({ tier: 'full', fetcher: async () => new Response(lab.maps) }),
    /HD library changed or incomplete/,
  );
  assert.deepEqual(await readFile(lab.file), prevReceipt);
  assert.equal(openLibrary(lab.file, lab.catalog).read(TEX).bytes.toString(), 'local pixels');
  assert.equal(readdirSync(lab.root).filter(n => n.includes('.bad-')).length, 1);
  assert.equal(readdirSync(lab.root).includes(lab.material.name), false);
});

test('F5-548 native-app: /native/archive/<id> duplicate headers, Unicode digits, If-Range/If-None-Match, and status ordering', async t => {
  const f = makeArchiveFixture(t);
  const { state, port } = await startGateway(t, { appDir: f.app, folder: f.game, edition: 'historical' });
  const manifestRes = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  const manifest = JSON.parse(manifestRes.body.toString('utf8'));
  const treId = manifest.files.find(x => x.name === 'data_548_00.tre').id;
  const size = f.tre.length;

  // Raw duplicate Range headers (Node joins with ", ") and duplicate X-SWG-Archive must fail closed.
  const dupRange = await rawSocketGet(port, `/native/archive/${treId}`, [
    'X-SWG-Archive: range-v1',
    'Range: bytes=0-1',
    'Range: bytes=2-3',
  ]);
  assert.equal(dupRange.status, 400);

  const dupEmptyRange = await rawSocketGet(port, `/native/archive/${treId}`, [
    'X-SWG-Archive: range-v1',
    'Range: bytes=0-1',
    'Range: ',
  ]);
  assert.equal(dupEmptyRange.status, 400);

  const dupGate = await rawSocketGet(port, `/native/archive/${treId}`, [
    'X-SWG-Archive: range-v1',
    'X-SWG-Archive: range-v1',
    'Range: bytes=0-0',
  ]);
  assert.equal(dupGate.status, 400);

  // Non-ASCII digits (Arabic-Indic, Fullwidth, Devanagari) over raw socket (UTF-8 bytes) and parseRange -> 416 / null.
  for (const [label, range] of [
    ['multi', 'bytes=0-0,1-1'],
    ['suffix', 'bytes=-500'],
    ['open-ended', 'bytes=0-'],
    ['b-eq-size', `bytes=0-${size}`],
    ['b-gt-size', `bytes=${size - 2}-${size + 10}`],
  ]) {
    const res = await rawGet(port, `/native/archive/${treId}`, { 'X-SWG-Archive': 'range-v1', Range: range });
    assert.equal(res.status, 416, `${label}: status`);
    assert.equal(res.headers['content-range'], `bytes */${size}`, `${label}: content-range`);
  }
  for (const [label, range] of [
    ['arabic-indic', 'bytes=\u0660-\u0661'],
    ['fullwidth', 'bytes=\uff10-\uff11'],
    ['devanagari', 'bytes=\u0966-\u0967'],
  ]) {
    const rawRes = await rawSocketGet(port, `/native/archive/${treId}`, [
      'X-SWG-Archive: range-v1',
      `Range: ${range}`,
    ]);
    assert.equal(rawRes.status, 416, `${label}: raw socket status`);
    assert.equal(parseRange(range, size), null, `${label}: parseRange`);
  }

  // Valid bytes=0-0 and canonicalized 10-digit leading zeros -> 206.
  for (const range of ['bytes=0-0', 'bytes=0000000000-0000000000']) {
    const res = await rawGet(port, `/native/archive/${treId}`, { 'X-SWG-Archive': 'range-v1', Range: range });
    assert.equal(res.status, 206, range);
    assert.equal(res.headers['content-range'], `bytes 0-0/${size}`);
    assert.deepEqual(res.body, f.tre.subarray(0, 1));
  }

  // If-Range / If-None-Match never expand a ranged archive read to 200 or short-circuit to 304.
  for (const cond of [
    { 'If-Range': '"deadbeef"' },
    { 'If-Range': 'Mon, 01 Jan 1990 00:00:00 GMT' },
    { 'If-None-Match': '*' },
    { 'If-None-Match': '"deadbeef"' },
  ]) {
    const res = await rawGet(port, `/native/archive/${treId}`, {
      'X-SWG-Archive': 'range-v1',
      Range: 'bytes=0-15',
      ...cond,
    });
    assert.equal(res.status, 206, JSON.stringify(cond));
    assert.equal(res.headers['etag'], undefined);
    assert.equal(res.body.length, 16);
  }

  // Status ordering: 403 (gate) beats 409 (unready) beats 404 (bad id) beats 416 (bad range).
  state.ready = false;
  assert.equal((await rawGet(port, '/native/archive/bad-id', { Range: 'bad' })).status, 403);
  assert.equal((await rawGet(port, '/native/archive/bad-id', { 'X-SWG-Archive': 'range-v1', Range: 'bad' })).status, 409);
  state.ready = true;
  assert.equal((await rawGet(port, '/native/archive/bad-id', { 'X-SWG-Archive': 'range-v1', Range: 'bad' })).status, 404);
  // R2-FILES-08: retired valid treId stays recognized after ready toggle, so bad Range returns 416.
  assert.equal((await rawGet(port, `/native/archive/${treId}`, { 'X-SWG-Archive': 'range-v1', Range: 'bad' })).status, 416);
  const manifest2 = JSON.parse((await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' })).body.toString('utf8'));
  const treId2 = manifest2.files.find(x => x.name === 'data_548_00.tre').id;
  assert.equal((await rawGet(port, `/native/archive/${treId2}`, { 'X-SWG-Archive': 'range-v1', Range: 'bad' })).status, 416);

  // parseRange must not trigger attacker toString() on non-string headers.
  let invoked = false;
  assert.equal(parseRange({ toString() { invoked = true; return 'bytes=0-1'; } }, 100), null);
  assert.equal(invoked, false);
});

test('F5-548 native-app: /native/archive/<id> returns 409 if selection switches during async readAt', async t => {
  const hookId = 'f5-548-sel-race';
  const mockFsUrl = 'data:text/javascript,' + encodeURIComponent(`
    import { lstat, open as realOpen, realpath } from 'node:fs/promises';
    export { lstat, realpath };
    export async function open(path, flags) {
      const fh = await realOpen(path, flags);
      const hook = globalThis.__f5548SelRace;
      if (!hook || !String(path).endsWith(hook.suffix)) return fh;
      return {
        stat: (...args) => fh.stat(...args),
        async read(...args) {
          const out = await fh.read(...args);
          if (!hook.fired) {
            hook.fired = true;
            hook.onRead();
          }
          return out;
        },
        close: () => fh.close(),
      };
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'node:fs/promises' && context.parentURL?.includes(hookId)) {
        return { shortCircuit: true, url: mockFsUrl };
      }
      return next(specifier, context);
    },
  });
  t.after(() => {
    delete globalThis.__f5548SelRace;
    hooks.deregister();
  });

  const { createNativeApp: createHookedApp } = await import(`../lib/native-app.js?${hookId}=1`);
  const f = makeArchiveFixture(t);
  const { state, port } = await startGateway(t, { appDir: f.app, folder: f.game, edition: 'historical', createApp: createHookedApp });
  const manifestRes = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  const treId = JSON.parse(manifestRes.body.toString('utf8')).files.find(x => x.name === 'data_548_00.tre').id;

  globalThis.__f5548SelRace = {
    suffix: 'data_548_00.tre',
    fired: false,
    onRead: () => { state.ready = false; },
  };
  const res = await rawGet(port, `/native/archive/${treId}`, { 'X-SWG-Archive': 'range-v1', Range: 'bytes=0-31' });
  assert.equal(globalThis.__f5548SelRace.fired, true);
  assert.equal(res.status, 409, 'must return 409 when selection becomes unready mid-read');
  assert.equal(res.headers['content-type'], 'application/octet-stream');
  assert.equal(res.body.length, 0);
});
