import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { open as openPromise } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { clientTarget, dockerTarget } from '../lib/deployment.js';
import {
  isOrmSheet,
  openLibrary,
  selection,
  verifyArchive,
} from '../lib/hd-library.js';

// Deterministic Mulberry32 PRNG only (never non-deterministic randomness).
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const sha = data => createHash('sha256').update(data).digest('hex');

const u32 = (...vals) => {
  const b = Buffer.alloc(vals.length * 4);
  vals.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
  return b;
};

function makeTre(entries, { tableMethod = 0, nameMethod = 0 } = {}) {
  const packed = [];
  const table = [];
  const names = [];
  let offset = 36;
  let pos = 0;
  for (const [name, raw, opts = {}] of entries) {
    const method = opts.method ?? 2;
    const baseData = method === 2 ? deflateSync(raw) : raw;
    const data = opts.rawPayload ?? (opts.extraTail ? Buffer.concat([baseData, opts.extraTail]) : baseData);
    const key = Buffer.from(name + '\0', 'latin1');
    const length = opts.length ?? raw.length;
    const packedLen = opts.packed ?? (method === 0 ? 0 : data.length);
    const entryOffset = opts.offset ?? offset;
    packed.push(data);
    names.push(key);
    table.push(u32(0, length, entryOffset, method, packedLen, pos));
    offset += data.length;
    pos += key.length;
  }
  const rawTable = Buffer.concat(table);
  const rawNames = Buffer.concat(names);
  const encTable = tableMethod === 2 ? deflateSync(rawTable) : rawTable;
  const encNames = nameMethod === 2 ? deflateSync(rawNames) : rawNames;
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32(entries.length, offset, tableMethod, encTable.length, nameMethod, encNames.length, rawNames.length),
    ...packed,
    encTable,
    encNames,
  ]);
}

function makeBc3(w = 4, h = 2) {
  let size = 128;
  let levels = 0;
  let cw = w;
  let ch = h;
  for (;;) {
    size += Math.ceil(cw / 4) * Math.ceil(ch / 4) * 16;
    levels++;
    if (cw === 1 && ch === 1) break;
    cw = Math.max(1, cw >> 1);
    ch = Math.max(1, ch >> 1);
  }
  const b = Buffer.alloc(size);
  b.write('DDS ');
  b.write('DXT5', 84);
  for (const [pos, value] of [[4, 124], [12, h], [16, w], [28, levels], [76, 32], [80, 4]]) {
    b.writeUInt32LE(value, pos);
  }
  return b;
}

function makeTemp(t, prefix = 'w10-fuzz-dh-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function tryMkfifo(path) {
  const res = spawnSync('mkfifo', [path], { encoding: 'utf8', timeout: 5000 });
  return res.status === 0;
}

function validPortsText(login = 49153, connection = 49154) {
  return JSON.stringify({ public_udp: { login: [login], connection: [connection] } });
}

const VALID_CFG = '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n';

const INVALID_UTF8_SAMPLES = [
  Buffer.from([0xff, 0xfe]),
  Buffer.from([0xc0, 0xaf]), // overlong '/'
  Buffer.from([0xe0, 0x80, 0xaf]), // 3-byte overlong '/'
  Buffer.from([0xf0, 0x80, 0x80, 0xaf]), // 4-byte overlong '/'
  Buffer.from([0xc2]), // truncated 2-byte
  Buffer.from([0xe2, 0x82]), // truncated 3-byte
  Buffer.from([0xf0, 0x9f, 0x98]), // truncated 4-byte
  Buffer.from([0xed, 0xa0, 0x80]), // UTF-8 encoded high surrogate
  Buffer.from([0xed, 0xbf, 0xbf]), // UTF-8 encoded low surrogate
  Buffer.from([0x80, 0x81, 0xbf]), // lone continuation bytes
  Buffer.from([0xf4, 0x90, 0x80, 0x80]), // > U+10FFFF
  Buffer.concat([Buffer.from('{"public_udp":{"login":[49153],"connection":[49154]},"x":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')]),
];

const NON_FINITE_NUMBERS = ['1e309', '-1e309', '1E+309', '9'.repeat(309), '-' + '9'.repeat(309), '1e9999'];

const TRAVERSAL_PATHS = [
  '',
  '.',
  '..',
  'relative/path',
  '../escape',
  '/abs/../escape',
  '/abs/./file',
  '/abs\\back\\slash',
  '/abs/file\0.json',
  '/abs/dir /file',
  '/abs/dir./file',
  '/abs/file ',
  '/abs/file.',
  'C:\\Windows\\System32',
  null,
  undefined,
  42,
  {},
  [],
  true,
];

const HD_TRE_ITEM = 'texture/panel.dds';
const HD_ORM_ITEM = 'texture/pbr/orm/panel_orm.dds';

function assertCleanPrototype(msg) {
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false, `Object.prototype polluted: ${msg}`);
  assert.equal(Object.hasOwn(Array.prototype, 'polluted'), false, `Array.prototype polluted: ${msg}`);
  assert.equal(({}).polluted, undefined, `prototype lookup polluted: ${msg}`);
}

async function withPollutedProtoAsync(fn) {
  const props = ['public_udp', 'login', 'connection', 'host', 'port', 'tag', 'starter', 'core', 'materials', 'aliases', 'name', 'bytes', 'files', 'sha256', 'version', 'root', 'stamp', 'sha'];
  const saved = props.map(p => [p, Object.getOwnPropertyDescriptor(Object.prototype, p)]);
  const savedArr0 = Object.getOwnPropertyDescriptor(Array.prototype, 0);
  try {
    for (const p of props) {
      Object.defineProperty(Object.prototype, p, {
        value: p === 'bytes' ? 100 : p === 'files' ? 1 : p === 'sha256' ? '0'.repeat(64) : 'polluted',
        configurable: true,
        writable: true,
      });
    }
    Object.defineProperty(Array.prototype, 0, { value: 49153, configurable: true, writable: true });
    return await fn();
  } finally {
    for (const [p, desc] of saved) {
      if (desc) Object.defineProperty(Object.prototype, p, desc);
      else delete Object.prototype[p];
    }
    if (savedArr0) Object.defineProperty(Array.prototype, 0, savedArr0);
    else delete Array.prototype[0];
  }
}

test('fuzz deployment.js: duplicate-key JSON, prototype pollution, non-finite numbers, invalid UTF-8, BOM, and size boundaries', async t => {
  const rng = mulberry32(0x10b30001);
  const canary = 'SYN_W10_FUZZ_DEP_CANARY';
  const root = makeTemp(t, `w10-fuzz-dep-${canary}-`);
  const depDir = join(root, 'dep');
  mkdirSync(depDir);
  const preset = join(root, 'server-address.json');

  // Explicit duplicate-key vectors (plain, nested, inside arrays, unicode-escaped, __proto__/constructor/prototype).
  const dupPorts = [
    '{"public_udp":{"login":[49153],"login":[49154],"connection":[49155]}}',
    '{"public_udp":{"login":[49153],"\\u006cogin":[49154],"connection":[49155]}}',
    '{"public_udp":{"login":[49153],"connection":[49154]},"public_udp":{"login":[49153],"connection":[49154]}}',
    '{"public_udp":{"login":[49153],"connection":[49154]},"extra":[{"a":1,"a":2}]}',
    '{"public_udp":{"login":[49153],"connection":[49154]},"__proto__":{"a":1},"\\u005f_proto__":{"a":2}}',
    '{"public_udp":{"login":[49153],"connection":[49154]},"constructor":1,"constructor":2}',
    '{"public_udp":{"login":[49153],"connection":[49154]},"prototype":1,"prototype":2}',
  ];
  writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG);
  for (const payload of dupPorts) {
    writeFileSync(join(depDir, 'ports.json'), payload);
    await assert.rejects(() => dockerTarget(depDir), /ports manifest/i);
  }

  // Non-finite numbers and raw JS NaN/Infinity literals rejected in ports.json & preset.
  for (const num of NON_FINITE_NUMBERS) {
    writeFileSync(join(depDir, 'ports.json'), `{"public_udp":{"login":[${num}],"connection":[49154]}}`);
    await assert.rejects(() => dockerTarget(depDir), /ports manifest/i);
    writeFileSync(join(depDir, 'ports.json'), `{"public_udp":{"login":[49153],"connection":[49154]},"extra":[${num}]}`);
    await assert.rejects(() => dockerTarget(depDir), /ports manifest/i);
    writeFileSync(preset, `{"host":"192.0.2.1","port":${num}}`);
    await assert.rejects(() => clientTarget(undefined, preset), /preset/i);
  }
  for (const lit of ['NaN', 'Infinity', '-Infinity']) {
    writeFileSync(join(depDir, 'ports.json'), `{"public_udp":{"login":[${lit}],"connection":[49154]}}`);
    await assert.rejects(() => dockerTarget(depDir), /ports manifest/i);
    writeFileSync(preset, `{"host":"192.0.2.1","port":${lit}}`);
    await assert.rejects(() => clientTarget(undefined, preset), /preset/i);
  }

  // __proto__, constructor, prototype extra keys in preset must be rejected by destination().
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    writeFileSync(preset, `{"host":"192.0.2.1","port":49153,"${key}":{"polluted":true}}`);
    await assert.rejects(() => clientTarget(undefined, preset), err => err.code === 'invalidServer');
    assertCleanPrototype(`preset ${key}`);
  }
  // Same keys in ports.json must never pollute Object.prototype.
  writeFileSync(join(depDir, 'ports.json'), '{"public_udp":{"login":[49153],"connection":[49154]},"__proto__":{"polluted":true},"constructor":{"polluted":true},"prototype":{"polluted":true}}');
  assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
  assertCleanPrototype('ports.json proto keys');

  // Prototype-polluted environment cannot satisfy missing properties in ports.json or preset.
  await withPollutedProtoAsync(async () => {
    for (const badPorts of ['{}', '{"public_udp":{}}', '{"public_udp":{"login":[],"connection":[]}}', '{"public_udp":{"login":[49153]}}']) {
      writeFileSync(join(depDir, 'ports.json'), badPorts);
      await assert.rejects(() => dockerTarget(depDir), /ports manifest/i);
    }
    for (const badPreset of ['{}', '{"host":"192.0.2.1"}', '{"port":49153}', '[]', 'null', '"192.0.2.1"']) {
      writeFileSync(preset, badPreset);
      await assert.rejects(() => clientTarget(undefined, preset));
    }
  });

  // Invalid UTF-8 sequences (deterministic samples + Mulberry32 mutations).
  for (const bad of INVALID_UTF8_SAMPLES) {
    writeFileSync(join(depDir, 'ports.json'), bad);
    await assert.rejects(() => dockerTarget(depDir), err => !err.message.includes(canary));
    writeFileSync(join(depDir, 'ports.json'), validPortsText());
    writeFileSync(join(depDir, 'runtime.cfg'), bad);
    await assert.rejects(() => dockerTarget(depDir), err => !err.message.includes(canary));
    writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG);
    writeFileSync(preset, bad);
    await assert.rejects(() => clientTarget(undefined, preset), err => !err.message.includes(canary));
  }

  // Exact size boundary checks (0, 16383, 16384, 16385, 262144, 262145).
  const basePorts = validPortsText();
  for (const size of [16383, 16384, 16385, 32768, 65537, 262144]) {
    writeFileSync(join(depDir, 'ports.json'), basePorts + ' '.repeat(size - basePorts.length));
    assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG + '#'.repeat(size - VALID_CFG.length));
    assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    const basePreset = '{"host":"192.0.2.1","port":49153}';
    writeFileSync(preset, basePreset + ' '.repeat(size - basePreset.length));
    assert.deepEqual(await clientTarget(undefined, preset), { host: '192.0.2.1', port: 49153 });
  }
  // Regression test: 256 KiB newline-padded runtime.cfg (and space-padded value line) must stay linear (< 50 ms).
  {
    const maxBytes = 256 * 1024;
    writeFileSync(join(depDir, 'ports.json'), validPortsText());
    const nlPad = '\n'.repeat(maxBytes);
    writeFileSync(join(depDir, 'runtime.cfg'), nlPad);
    const t0 = performance.now();
    await assert.rejects(() => dockerTarget(depDir), /LoginServer/);
    const dtReject = performance.now() - t0;
    assert.ok(dtReject < 50, `256 KiB newline runtime.cfg took ${dtReject.toFixed(1)} ms`);

    const leadNl = '\n'.repeat(maxBytes - VALID_CFG.length) + VALID_CFG;
    writeFileSync(join(depDir, 'runtime.cfg'), leadNl);
    const t1 = performance.now();
    assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    const dtLead = performance.now() - t1;
    assert.ok(dtLead < 50, `256 KiB leading-newline runtime.cfg took ${dtLead.toFixed(1)} ms`);

    const trailNl = VALID_CFG + '\n'.repeat(maxBytes - VALID_CFG.length);
    writeFileSync(join(depDir, 'runtime.cfg'), trailNl);
    const t2 = performance.now();
    assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    const dtTrail = performance.now() - t2;
    assert.ok(dtTrail < 50, `256 KiB trailing-newline runtime.cfg took ${dtTrail.toFixed(1)} ms`);

    const wsPrefix = '[LoginServer]\nvalidateStationKey=';
    const wsCfg = wsPrefix + ' '.repeat(maxBytes - wsPrefix.length - 1) + 'x';
    writeFileSync(join(depDir, 'runtime.cfg'), wsCfg);
    const t3 = performance.now();
    await assert.rejects(() => dockerTarget(depDir), /LoginServer/);
    const dtWs = performance.now() - t3;
    assert.ok(dtWs < 50, `256 KiB whitespace-line runtime.cfg took ${dtWs.toFixed(1)} ms`);
  }
  for (const badSize of [0, 262145, 270000]) {
    writeFileSync(join(depDir, 'ports.json'), ' '.repeat(badSize));
    await assert.rejects(() => dockerTarget(depDir), /Invalid local deployment file/);
    writeFileSync(join(depDir, 'ports.json'), validPortsText());
    writeFileSync(join(depDir, 'runtime.cfg'), ' '.repeat(badSize));
    await assert.rejects(() => dockerTarget(depDir), /Invalid local deployment file/);
    writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG);
    writeFileSync(preset, ' '.repeat(badSize));
    await assert.rejects(() => clientTarget(undefined, preset), /Invalid local deployment file/);
  }
  rmSync(preset);

  // 200 Mulberry32-fuzzed ports.json payloads.
  const badPortsValues = [0, -1, 65536, 49153.5, '49153', true, false, null, {}, [], 1e308];
  for (let i = 0; i < 200; i++) {
    const mode = randInt(rng, 0, 5);
    let payload;
    if (mode === 0) {
      const lp = pick(rng, badPortsValues);
      payload = JSON.stringify({ public_udp: { login: [lp], connection: [49154] } });
    } else if (mode === 1) {
      const gp = pick(rng, badPortsValues);
      payload = JSON.stringify({ public_udp: { login: [49153], connection: [gp] } });
    } else if (mode === 2) {
      const same = randInt(rng, 1, 65535);
      payload = JSON.stringify({ public_udp: { login: [same], connection: [same] } });
    } else if (mode === 3) {
      const k = pick(rng, ['login', 'connection', 'public_udp', '__proto__', 'constructor']);
      payload = `{"public_udp":{"login":[49153],"connection":[49154],"${k}":1,"${k}":2}}`;
    } else if (mode === 4) {
      const n = pick(rng, NON_FINITE_NUMBERS);
      payload = `{"public_udp":{"login":[49153],"connection":[49154]},"f":${n}}`;
    } else {
      const lp = randInt(rng, 1, 65535);
      const gp = lp === 65535 ? 1 : lp + 1;
      const esc = pick(rng, ['', '\uFEFF']);
      const trail = ' '.repeat(randInt(rng, 0, 16));
      payload = `${esc}{"public_udp":{"login":[${lp}],"connection":[${gp}]},"note":"1e309\\\\"}${trail}`;
      writeFileSync(join(depDir, 'ports.json'), payload);
      assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: lp, gamePort: gp });
      continue;
    }
    writeFileSync(join(depDir, 'ports.json'), payload);
    await assert.rejects(() => dockerTarget(depDir), err => !err.message.includes(canary));
    assertCleanPrototype(`ports fuzz ${i}`);
  }

  // 120 Mulberry32-fuzzed runtime.cfg payloads.
  const cfgTemplates = [
    () => '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=true\n',
    () => '[LoginServer]\nvalidateStationKey=true\ndoSessionLogin=false\n',
    () => '[LoginServer]\nvalidateStationKey=false\n',
    () => '[LoginServer]\ndoSessionLogin=false\n',
    () => '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\n',
    () => '[LoginServer]\nvalidateStationKey=false\ndoSessionLogin=false\nvalidateStationKey=true\n',
    () => '[LoginServer]\nvalidateStationKey=false ; comment\ndoSessionLogin=false\n',
    () => '[LoginServer]\nvalidateStationKey=false\rdoSessionLogin=false\n',
    () => '[OtherSection]\nvalidateStationKey=false\ndoSessionLogin=false\n',
    () => '[LoginServer] # comment\nvalidateStationKey=false\ndoSessionLogin=false\n',
  ];
  writeFileSync(join(depDir, 'ports.json'), validPortsText());
  for (let i = 0; i < 120; i++) {
    if (rng() < 0.2) {
      const ws = ' '.repeat(randInt(rng, 0, 4));
      const eol = pick(rng, ['\n', '\r\n']);
      const bom = rng() < 0.5 ? '\uFEFF' : '';
      const vCase = pick(rng, ['false', 'FALSE', 'False']);
      const cfg = `${bom}${ws}[LoginServer]${ws}${eol}${ws}validateStationKey${ws}=${ws}${vCase}${ws}${eol}${ws}doSessionLogin${ws}=${ws}${vCase}${ws}${eol}[Other]${eol}validateStationKey=true${eol}`;
      writeFileSync(join(depDir, 'runtime.cfg'), cfg);
      assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    } else {
      const cfg = pick(rng, cfgTemplates)();
      writeFileSync(join(depDir, 'runtime.cfg'), cfg);
      await assert.rejects(() => dockerTarget(depDir), /LoginServer/);
    }
  }
});

test('fuzz deployment.js: symlinks, hardlinks, FIFOs, directories, traversal, short reads, and post-read drift', async t => {
  const rng = mulberry32(0x10b30002);
  const canary = 'SYN_W10_FUZZ_DEP_FS_CANARY';
  const root = makeTemp(t, `w10-fuzz-depfs-${canary}-`);
  const depDir = join(root, 'dep');
  const otherDir = join(root, 'other');
  mkdirSync(depDir);
  mkdirSync(otherDir);
  writeFileSync(join(depDir, 'ports.json'), validPortsText(49153, 49154));
  writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG);
  writeFileSync(join(otherDir, 'ports.json'), validPortsText(50001, 50002));
  writeFileSync(join(otherDir, 'runtime.cfg'), VALID_CFG);
  const preset = join(root, 'server-address.json');
  writeFileSync(preset, '{"host":"192.0.2.10","port":49153}');

  // Symlinked target file and symlinked parent dir rejected.
  const symDir = join(root, 'sym-dir');
  symlinkSync(depDir, symDir, 'dir');
  await assert.rejects(() => dockerTarget(symDir), err => /Invalid local deployment file/.test(err.message) && !err.message.includes(canary));
  await assert.rejects(() => clientTarget(undefined, join(symDir, 'ports.json')), /Invalid local deployment file/);

  const symPreset = join(root, 'sym-preset.json');
  symlinkSync(preset, symPreset, 'file');
  await assert.rejects(() => clientTarget(undefined, symPreset), /Invalid local deployment file/);

  const symTargetDep = join(root, 'sym-target-dep');
  mkdirSync(symTargetDep);
  symlinkSync(join(depDir, 'ports.json'), join(symTargetDep, 'ports.json'), 'file');
  writeFileSync(join(symTargetDep, 'runtime.cfg'), VALID_CFG);
  await assert.rejects(() => dockerTarget(symTargetDep), /Invalid local deployment file/);

  // Dangling symlink preset must be rejected (distinct from absent ENOENT).
  const danglingPreset = join(root, 'dangling-preset.json');
  symlinkSync(join(root, 'never-existed.json'), danglingPreset, 'file');
  await assert.rejects(
    () => clientTarget(undefined, danglingPreset),
    err => /Invalid local deployment file/.test(err.message) && !err.message.includes(canary),
  );
  // Truly absent preset (ENOENT) still returns empty host/port.
  assert.deepEqual(await clientTarget(undefined, join(root, 'absent-preset.json')), { host: '', port: '' });

  // Non-canonical directory paths (sym/../dep, trailing slash, trailing dot) rejected by dockerTarget.
  const symOther = join(root, 'sym-other');
  symlinkSync(otherDir, symOther, 'dir');
  await assert.rejects(() => dockerTarget(symOther + '/../dep'), /Invalid local deployment file/);
  await assert.rejects(() => dockerTarget(depDir + '/'), /Invalid local deployment file/);
  await assert.rejects(() => dockerTarget(depDir + '/.'), /Invalid local deployment file/);

  // Hardlinked files (nlink > 1) rejected.
  const hardPorts = join(root, 'hard-ports.json');
  linkSync(join(depDir, 'ports.json'), hardPorts);
  await assert.rejects(() => dockerTarget(depDir), /Invalid local deployment file/);
  rmSync(hardPorts);

  const hardCfg = join(root, 'hard-cfg.cfg');
  linkSync(join(depDir, 'runtime.cfg'), hardCfg);
  await assert.rejects(() => dockerTarget(depDir), /Invalid local deployment file/);
  rmSync(hardCfg);

  const hardPreset = join(root, 'hard-preset.json');
  linkSync(preset, hardPreset);
  await assert.rejects(() => clientTarget(undefined, preset), /Invalid local deployment file/);
  rmSync(hardPreset);

  // Directory in place of regular file rejected.
  const dirAsFile = join(root, 'dir-as-file.json');
  mkdirSync(dirAsFile);
  await assert.rejects(() => clientTarget(undefined, dirAsFile), /Invalid local deployment file/);

  // FIFO non-regular file guard (run in short-timeout child so it can never hang).
  const fifoDep = join(root, 'fifo-dep');
  mkdirSync(fifoDep);
  const fifoPorts = join(fifoDep, 'ports.json');
  if (tryMkfifo(fifoPorts)) {
    writeFileSync(join(fifoDep, 'runtime.cfg'), VALID_CFG);
    const modUrl = new URL('../lib/deployment.js', import.meta.url).href;
    const probe = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { dockerTarget, clientTarget } from ${JSON.stringify(modUrl)};` +
        `let ok = 0;` +
        `try { await dockerTarget(${JSON.stringify(fifoDep)}); } catch { ok++; }` +
        `try { await clientTarget(undefined, ${JSON.stringify(fifoPorts)}); } catch { ok++; }` +
        `if (ok !== 2) process.exit(1);`,
      ],
      { encoding: 'utf8', timeout: 3000 },
    );
    assert.equal(probe.status, 0, `FIFO probe failed/timed out: ${probe.stderr}`);
  }

  // Path traversal, NUL, backslash, trailing dot/space, and invalid URL schemes.
  for (const bad of TRAVERSAL_PATHS) {
    await assert.rejects(() => dockerTarget(bad), err => !err.message.includes(canary));
    if (bad === undefined) continue;
    if (typeof bad === 'string' && bad.startsWith('/') && !bad.includes('\0')) {
      // Nonexistent absolute path triggers ENOENT in realPathOf(), which clientTarget maps to absent preset.
      assert.deepEqual(await clientTarget(undefined, bad), { host: '', port: '' });
    } else {
      await assert.rejects(() => clientTarget(undefined, bad), err => !err.message.includes(canary));
    }
  }
  for (const badUrl of [
    new URL('http://127.0.0.1/server-address.json'),
    new URL('data:application/json,{}'),
    new URL('file:///tmp/bad%00name.json'),
  ]) {
    await assert.rejects(() => clientTarget(undefined, badUrl), err => !err.message.includes(canary));
  }

  // Truncated prefixes of valid ports.json, runtime.cfg, and preset must all fail closed.
  const fullPorts = validPortsText();
  for (let len = 0; len < fullPorts.length; len++) {
    writeFileSync(join(depDir, 'ports.json'), fullPorts.slice(0, len));
    await assert.rejects(() => dockerTarget(depDir));
  }
  writeFileSync(join(depDir, 'ports.json'), fullPorts);
  for (let len = 0; len < VALID_CFG.length - 1; len++) {
    writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG.slice(0, len));
    await assert.rejects(() => dockerTarget(depDir));
  }
  writeFileSync(join(depDir, 'runtime.cfg'), VALID_CFG);

  // Short-read simulation via FileHandle.prototype.read returning 1..7 bytes at a time.
  const probeHandle = await openPromise(preset, 'r');
  const fhProto = Object.getPrototypeOf(probeHandle);
  await probeHandle.close();
  const origRead = fhProto.read;
  fhProto.read = async function patchedRead(buffer, offset, length, position) {
    const cap = Math.max(1, Math.min(length, randInt(rng, 1, 7)));
    return origRead.call(this, buffer, offset, cap, position);
  };
  try {
    assert.deepEqual(await dockerTarget(depDir), { host: '127.0.0.1', port: 49153, gamePort: 49154 });
    assert.deepEqual(await clientTarget(undefined, preset), { host: '192.0.2.10', port: 49153 });
  } finally {
    fhProto.read = origRead;
  }

  // Post-read realpathSync.native drift rejected without leaking canary path.
  const origNative = realpathSync.native;
  const portsPath = join(depDir, 'ports.json');
  let calls = 0;
  Object.defineProperty(realpathSync, 'native', {
    value(p) {
      if (p === portsPath) {
        calls++;
        if (calls >= 2) return join(root, 'swapped.json');
      }
      return origNative.call(this, p);
    },
    configurable: true,
  });
  try {
    await assert.rejects(() => dockerTarget(depDir), err => /Invalid local deployment file/.test(err.message) && !err.message.includes(canary));
    assert.ok(calls >= 2);
  } finally {
    Object.defineProperty(realpathSync, 'native', { value: origNative, configurable: true });
  }
});

test('fuzz hd-library.js: selection() catalog/tier/alias hardening and prototype pollution', async () => {
  const rng = mulberry32(0x10b30003);
  const baseRow = (name = 'akilleez_hd_web_starter.tre', extra = {}) => ({
    name,
    bytes: 64,
    files: 1,
    sha256: 'a'.repeat(64),
    ...extra,
  });
  const baseCat = (over = {}) => ({
    tag: 'fuzz-tag',
    starter: [baseRow('akilleez_hd_web_starter.tre')],
    core: [baseRow('akilleez_hd_core_tex_01.tre')],
    materials: [baseRow('akilleez_hd_pbr_orm_01.tre')],
    ...over,
  });

  // Invalid tier names including prototype keys.
  for (const tier of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '', null, undefined, 0, {}, []]) {
    assert.throws(() => selection(tier, baseCat()));
  }

  // Prototype-polluted object cannot supply missing catalog/row fields.
  await withPollutedProtoAsync(() => {
    assert.throws(() => selection('starter', {}));
    assert.throws(() => selection('starter', { tag: 'x' }));
    assert.throws(() => selection('starter', { tag: 'x', starter: [{}] }));
    assert.throws(() => selection('core', { tag: 'x', core: [{ name: 'akilleez_hd_core_tex_01.tre', bytes: 64, files: 1 }] }));
  });

  // 200 Mulberry32-fuzzed invalid catalogs must all throw.
  const badNames = [
    '../akilleez_hd_web_starter.tre',
    'akilleez_hd_web_starter.tre\0',
    'akilleez_hd_web_starter.tre ',
    'akilleez_hd_web_starter.tre.',
    'dir\\akilleez_hd_web_starter.tre',
    'akilleez_hd_core_tex_1.tre',
    'evil.tre',
    '__proto__',
  ];
  const badBytes = [0, -1, 35, 2 ** 31, NaN, Infinity, -Infinity, 64.5, '64', null];
  const badFiles = [0, -1, 500001, 1.5, NaN, Infinity, '1', null];
  const badSha = ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'z'.repeat(64), 'a'.repeat(63) + '\0', null];
  const badAliasVal = [42, null, [], {}, { path: 'a' }, { path: 'a', sha256: 'bad' }, { path: 'a', sha256: 'a'.repeat(64), extra: 1 }, { path: 1, sha256: 'a'.repeat(64) }, { path: 'a', sha256: 'A'.repeat(64) }];

  for (let i = 0; i < 200; i++) {
    const mode = randInt(rng, 0, 9);
    let cat;
    let tier = pick(rng, ['starter', 'core', 'full']);
    if (mode === 0) {
      cat = baseCat({ starter: [baseRow(pick(rng, badNames))] });
      tier = 'starter';
    } else if (mode === 1) {
      cat = baseCat({ core: [baseRow('akilleez_hd_core_tex_01.tre', { bytes: pick(rng, badBytes) })] });
      tier = 'core';
    } else if (mode === 2) {
      cat = baseCat({ core: [baseRow('akilleez_hd_core_tex_01.tre', { files: pick(rng, badFiles) })] });
      tier = 'core';
    } else if (mode === 3) {
      cat = baseCat({ materials: [baseRow('akilleez_hd_pbr_orm_01.tre', { sha256: pick(rng, badSha) })] });
      tier = 'full';
    } else if (mode === 4) {
      // Duplicate archive name across core and materials.
      cat = baseCat({ materials: [baseRow('akilleez_hd_core_tex_01.tre')] });
      tier = 'full';
    } else if (mode === 5) {
      // Sparse array.
      const arr = [];
      arr[1] = baseRow('akilleez_hd_core_tex_01.tre');
      cat = baseCat({ core: arr });
      tier = 'core';
    } else if (mode === 6) {
      // > 128 rows.
      const rows = Array.from({ length: 129 }, (_, idx) =>
        baseRow(`akilleez_hd_core_tex_${String(idx).padStart(2, '0')}.tre`));
      cat = baseCat({ core: rows });
      tier = 'core';
    } else if (mode === 7) {
      // Total files > 500000 across 2 rows.
      cat = baseCat({
        core: [baseRow('akilleez_hd_core_tex_01.tre', { files: 300000 })],
        materials: [baseRow('akilleez_hd_pbr_orm_01.tre', { files: 200001 })],
      });
      tier = 'full';
    } else if (mode === 8) {
      const aliasKey = tier === 'starter' ? 'starter' : 'models';
      cat = baseCat({ aliases: { [aliasKey]: { 'shader/a.sht': pick(rng, badAliasVal) } } });
    } else {
      // Inherited tag/core/aliases field.
      const proto = { tag: 'x', starter: [baseRow()] };
      cat = Object.create(proto);
      tier = 'starter';
    }
    assert.throws(() => selection(tier, cat), /HD library changed or incomplete/, `case ${i} mode ${mode}`);
  }
  assertCleanPrototype('selection fuzz');
});

test('fuzz hd-library.js: openLibrary() & verifyArchive() JSON/UTF-8/oversize/FS-type/traversal/drift', t => {
  const rng = mulberry32(0x10b30004);
  const canary = 'SYN_W10_FUZZ_HD_CANARY';
  const root = makeTemp(t, `w10-fuzz-hd-${canary}-`);
  const treData = makeTre([[HD_TRE_ITEM, Buffer.from('pixels')], [HD_ORM_ITEM, makeBc3()]]);
  const starterRow = { name: 'akilleez_hd_web_starter.tre', bytes: treData.length, files: 2, sha256: sha(treData) };
  const archivePath = join(root, starterRow.name);
  writeFileSync(archivePath, treData);
  const cat = { tag: 'fuzz', starter: [starterRow], aliases: { starter: { 'shader/a.sht': 'shader/b.sht' } } };
  const sel = selection('starter', cat);
  const idStamp = verifyArchive(archivePath, starterRow);
  const receiptPath = join(root, 'receipt.json');
  const validReceipt = { version: 1, root, tier: 'starter', id: sel.id, stamps: [idStamp] };

  // Receipt duplicate-key, prototype pollution, non-finite numbers, BOM, invalid UTF-8, size bounds.
  const badReceipts = [
    JSON.stringify({ ...validReceipt, extra: 1 }),
    JSON.stringify(validReceipt).slice(0, -1) + ',"__proto__":{"x":1}}',
    `{"version":1,"version":1,"root":${JSON.stringify(root)},"tier":"starter","id":${JSON.stringify(sel.id)},"stamps":[${JSON.stringify(idStamp)}]}`,
    `{"version":1,"root":${JSON.stringify(root)},"\\u0074ier":"starter","tier":"starter","id":${JSON.stringify(sel.id)},"stamps":[${JSON.stringify(idStamp)}]}`,
    `{"version":1e309,"root":${JSON.stringify(root)},"tier":"starter","id":${JSON.stringify(sel.id)},"stamps":[${JSON.stringify(idStamp)}]}`,
    `{"version":1,"root":${JSON.stringify(root)},"tier":"starter","id":${JSON.stringify(sel.id)},"stamps":[-1e309]}`,
    '\uFEFF' + JSON.stringify(validReceipt),
    '',
    ' '.repeat(65537),
    JSON.stringify({ ...validReceipt, root: root + '/' }),
    JSON.stringify({ ...validReceipt, root: root + '/.' }),
    JSON.stringify({ ...validReceipt, root: root + '/../' + root.split('/').pop() }),
    JSON.stringify({ ...validReceipt, stamps: ['0:0:0:0:0'] }),
    JSON.stringify({ ...validReceipt, stamps: [] }),
    JSON.stringify({ ...validReceipt, version: 2 }),
    JSON.stringify({ ...validReceipt, id: '0'.repeat(64) }),
  ];
  for (const r of badReceipts) {
    writeFileSync(receiptPath, r);
    assert.throws(() => openLibrary(receiptPath, cat), err => /HD library changed or incomplete/.test(err.message) && !err.message.includes(canary));
  }
  for (const badUtf8 of INVALID_UTF8_SAMPLES) {
    writeFileSync(receiptPath, badUtf8);
    assert.throws(() => openLibrary(receiptPath, cat), err => /HD library changed or incomplete/.test(err.message) && !err.message.includes(canary));
  }
  // Exact 65536-byte receipt succeeds.
  const okStr = JSON.stringify(validReceipt);
  writeFileSync(receiptPath, okStr + ' '.repeat(65536 - okStr.length));
  const lib = openLibrary(receiptPath, cat);
  assert.equal(lib.check(), undefined);
  assert.equal(lib.alias('__proto__'), undefined);
  assert.equal(lib.alias('constructor'), undefined);
  assert.equal(lib.alias('toString'), undefined);
  assert.equal(lib.textureInfo('texture/../panel.dds'), undefined);
  assert.equal(lib.textureInfo('__proto__'), undefined);
  assert.equal(lib.hasCompanion('texture/pbr/orm/../panel_orm.dds'), false);
  assert.equal(lib.hasCompanion('__proto__'), false);
  assert.equal(lib.memberInfo('texture/../panel.dds'), undefined);
  assert.deepEqual(lib.read(HD_TRE_ITEM).bytes, Buffer.from('pixels'));
  assert.equal(lib.hasCompanion(HD_ORM_ITEM), true);

  // FS hazards: symlink target, symlink parent, hardlink, directory, FIFO.
  const symDir = join(root, 'sym-dir');
  symlinkSync(root, symDir, 'dir');
  assert.throws(() => openLibrary(join(symDir, 'receipt.json'), cat), /HD library changed or incomplete/);
  assert.throws(() => verifyArchive(join(symDir, starterRow.name), starterRow), /HD library changed or incomplete/);

  const symReceipt = join(root, 'sym-receipt.json');
  symlinkSync(receiptPath, symReceipt, 'file');
  assert.throws(() => openLibrary(symReceipt, cat), /HD library changed or incomplete/);

  const hardReceipt = join(root, 'hard-receipt.json');
  linkSync(receiptPath, hardReceipt);
  assert.throws(() => openLibrary(receiptPath, cat), /HD library changed or incomplete/);
  assert.equal(lib.check().issue, 'invalidRemaster');
  rmSync(hardReceipt);
  // linkSync/rmSync updates ctimeNs, so the prior handle's stamp check remains invalidated.
  assert.equal(lib.check().issue, 'invalidRemaster');

  const hardArchive = join(root, 'hard-archive.tre');
  linkSync(archivePath, hardArchive);
  assert.throws(() => verifyArchive(archivePath, starterRow), /HD library changed or incomplete/);
  assert.throws(() => openLibrary(receiptPath, cat), /HD library changed or incomplete/);
  assert.equal(lib.check().issue, 'invalidRemaster');
  rmSync(hardArchive);
  // Re-verify archive stamp after removing the hardlink (ctimeNs changed) before continuing.
  assert.equal(typeof verifyArchive(archivePath, starterRow), 'string');

  const dirAsReceipt = join(root, 'dir-as-receipt');
  mkdirSync(dirAsReceipt);
  assert.throws(() => openLibrary(dirAsReceipt, cat), /HD library changed or incomplete/);
  assert.throws(() => verifyArchive(dirAsReceipt, starterRow), /HD library changed or incomplete/);

  const fifoPath = join(root, 'fifo.tre');
  if (tryMkfifo(fifoPath)) {
    const modUrl = new URL('../lib/hd-library.js', import.meta.url).href;
    const probe = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { openLibrary, verifyArchive } from ${JSON.stringify(modUrl)};` +
        `let ok = 0;` +
        `try { openLibrary(${JSON.stringify(fifoPath)}, {}); } catch { ok++; }` +
        `try { verifyArchive(${JSON.stringify(fifoPath)}, {name:'akilleez_hd_web_starter.tre',bytes:64,files:1,sha256:${JSON.stringify('0'.repeat(64))}}); } catch { ok++; }` +
        `if (ok !== 2) process.exit(1);`,
      ],
      { encoding: 'utf8', timeout: 3000 },
    );
    assert.equal(probe.status, 0, `HD FIFO probe failed/timed out: ${probe.stderr}`);
  }

  // Path traversal & NUL bytes.
  for (const bad of TRAVERSAL_PATHS) {
    if (bad === '') {
      assert.equal(openLibrary('', cat), undefined);
      assert.throws(() => verifyArchive('', starterRow));
      continue;
    }
    if (bad === undefined) {
      // Default parameter resolves to SWG_HD_LIBRARY ?? libraryFile (absent => undefined).
      assert.throws(() => verifyArchive(undefined, starterRow));
      continue;
    }
    assert.throws(() => openLibrary(bad, cat), err => !err.message.includes(canary));
    assert.throws(() => verifyArchive(bad, starterRow), err => !err.message.includes(canary));
  }

  // 100 random fuzzed receipt JSON strings.
  for (let i = 0; i < 100; i++) {
    const base = Buffer.from(okStr);
    const pos = randInt(rng, 0, base.length - 1);
    base[pos] = randInt(rng, 0, 255);
    if (base.toString('utf8') === okStr) continue;
    writeFileSync(receiptPath, base);
    try {
      const opened = openLibrary(receiptPath, cat);
      // Only a whitespace-only mutation could still parse as the identical receipt.
      assert.equal(opened.id, sel.id);
    } catch (err) {
      assert.match(err.message, /(?:HD library changed or incomplete|Use starter, core or full\.)/);
      assert.equal(err.message.includes(canary), false);
    }
  }
});

test('fuzz hd-library.js: truncated/corrupted TREs, zlib trailing bytes/bombs, virtual paths, and isOrmSheet()', t => {
  const rng = mulberry32(0x10b30005);
  const root = makeTemp(t, 'w10-fuzz-tre-');
  const name = 'akilleez_hd_web_starter.tre';
  const archivePath = join(root, name);

  // Compressed member with extra trailing byte after zlib stream: read() MUST fail.
  const tailTre = makeTre([[HD_TRE_ITEM, Buffer.from('hello world'), { extraTail: Buffer.from([0x00]) }]]);
  writeFileSync(archivePath, tailTre);
  const tailRow = { name, bytes: tailTre.length, files: 1, sha256: sha(tailTre) };
  const tailCat = { tag: 'tail', starter: [tailRow] };
  const tailReceipt = join(root, 'tail-receipt.json');
  writeFileSync(tailReceipt, JSON.stringify({
    version: 1,
    root,
    tier: 'starter',
    id: selection('starter', tailCat).id,
    stamps: [verifyArchive(archivePath, tailRow)],
  }));
  const tailLib = openLibrary(tailReceipt, tailCat);
  assert.throws(() => tailLib.read(HD_TRE_ITEM), /HD library changed or incomplete/);

  // Zip-bomb style member: claimed raw length smaller than inflated payload.
  const bombData = deflateSync(Buffer.alloc(1024, 0x41));
  const bombTre = makeTre([[HD_TRE_ITEM, Buffer.alloc(16), { method: 2, rawPayload: bombData, length: 16, packed: bombData.length }]]);
  writeFileSync(archivePath, bombTre);
  const bombRow = { name, bytes: bombTre.length, files: 1, sha256: sha(bombTre) };
  const bombCat = { tag: 'bomb', starter: [bombRow] };
  const bombReceipt = join(root, 'bomb-receipt.json');
  writeFileSync(bombReceipt, JSON.stringify({
    version: 1,
    root,
    tier: 'starter',
    id: selection('starter', bombCat).id,
    stamps: [verifyArchive(archivePath, bombRow)],
  }));
  const bombLib = openLibrary(bombReceipt, bombCat);
  assert.throws(() => bombLib.read(HD_TRE_ITEM));

  // Virtual paths: reject traversal, backslash, control chars, disallowed extensions, double dots.
  for (const badPath of [
    'texture/../panel.dds',
    'texture/a\\..\\b.dds',
    'texture/panel..dds',
    'texture/a\x01b.dds',
    'texture/a:b.dds',
    'object/thing.iff',
    'shader/code.psh',
    '/texture/panel.dds',
  ]) {
    const d = makeTre([[badPath, Buffer.from('x')]]);
    writeFileSync(archivePath, d);
    assert.throws(() => verifyArchive(archivePath, { name, bytes: d.length, files: 1, sha256: sha(d) }));
  }
  // Explicitly allowlisted stock double-dot virtual key passes verifyArchive.
  const allowedStock = makeTre([['texture/echo_base_signs..dds', Buffer.from('stock')]]);
  writeFileSync(archivePath, allowedStock);
  assert.equal(typeof verifyArchive(archivePath, { name, bytes: allowedStock.length, files: 1, sha256: sha(allowedStock) }), 'string');

  // 120 Mulberry32-truncated/mutated TRE buffers must never crash with unhandled errors.
  const goodTre = makeTre([[HD_TRE_ITEM, Buffer.from('sample payload')]]);
  for (let i = 0; i < 120; i++) {
    let buf;
    if (i < goodTre.length) {
      buf = goodTre.subarray(0, i);
    } else {
      buf = Buffer.from(goodTre);
      const flips = randInt(rng, 1, 4);
      for (let f = 0; f < flips; f++) {
        buf[randInt(rng, 0, buf.length - 1)] ^= 1 << randInt(rng, 0, 7);
      }
    }
    writeFileSync(archivePath, buf);
    try {
      verifyArchive(archivePath, { name, bytes: buf.length, files: 1, sha256: sha(buf) });
    } catch (err) {
      assert.ok(err instanceof Error);
    }
  }

  // isOrmSheet: valid 1x1, 4x2, 16x16; 200 fuzzed corrupted/truncated/extended buffers.
  assert.equal(isOrmSheet(makeBc3(1, 1)), true);
  assert.equal(isOrmSheet(makeBc3(4, 2)), true);
  assert.equal(isOrmSheet(makeBc3(16, 16)), true);
  for (const nonBuf of [null, undefined, '', 'DDS ', new Uint8Array(makeBc3()), {}, []]) {
    assert.equal(isOrmSheet(nonBuf), false);
  }
  const baseBc3 = makeBc3(8, 8);
  for (let i = 0; i < 200; i++) {
    const mode = randInt(rng, 0, 3);
    if (mode === 0) {
      const cut = randInt(rng, 0, baseBc3.length - 1);
      assert.equal(isOrmSheet(baseBc3.subarray(0, cut)), false);
    } else if (mode === 1) {
      const extra = randInt(rng, 1, 32);
      assert.equal(isOrmSheet(Buffer.concat([baseBc3, Buffer.alloc(extra)])), false);
    } else if (mode === 2) {
      const damaged = Buffer.from(baseBc3);
      const field = pick(rng, [0, 4, 12, 16, 24, 28, 76, 80, 84, 112]);
      damaged.writeUInt32LE(randInt(rng, 0, 0x7fffffff), field);
      if (field === 24 && damaged.readUInt32LE(24) <= 1) continue;
      if (field === 80 && (damaged.readUInt32LE(80) & 4) !== 0) continue;
      assert.equal(isOrmSheet(damaged), false);
    } else {
      const rnd = Buffer.alloc(randInt(rng, 0, 200));
      for (let j = 0; j < rnd.length; j++) rnd[j] = randInt(rng, 0, 255);
      assert.equal(typeof isOrmSheet(rnd), 'boolean');
    }
  }
});
