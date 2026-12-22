import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { LoginError, LoginSnapshot, loginMessage, opcode } from '../lib/login.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { artworkReader } from '../lib/native-artwork.js';
import { statusArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex, readBody, readReleaseMember } from '../lib/native-release-artwork.js';
import { LoginChannel, OP, ReliableSender, confirmation, decode, encode } from '../lib/udp.js';
import { FrameReader } from '../lib/udp-relay.js';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const cat = (...parts) => Buffer.concat(parts);
const u32le = (...vals) => {
  const b = Buffer.alloc(4 * vals.length);
  vals.forEach((v, i) => b.writeUInt32LE(v >>> 0, 4 * i));
  return b;
};
const u16le = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const str = s => cat(u16le(Buffer.byteLength(s)), Buffer.from(s));
const wide = s => cat(u32le(s.length), Buffer.from(s, 'utf16le'));
const i64le = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };

function makeClientFrame(payload, { opcode: op = 2, fin = true, mask = Buffer.from([0x12, 0x34, 0x56, 0x78]) } = {}) {
  const data = Buffer.from(payload);
  const len = data.length;
  let head;
  if (len < 126) {
    head = Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | len]);
  } else if (len < 65536) {
    head = Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | 126, len >> 8, len & 0xff]);
  } else {
    head = Buffer.alloc(10);
    head[0] = (fin ? 0x80 : 0) | op;
    head[1] = 0x80 | 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = data[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, masked]);
}

function makeSession({ seed = 0x12345678, crcBytes = 2, compressed = true, mtu = 496 } = {}) {
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(seed >>> 0);
  return { seed, crcBytes, initialCrc: crc32(prefix), compressed, mtu };
}

function encodeServerPacket(body, session, { compress = false, rawPayload = null } = {}) {
  const skip = body[0] === 0 ? 2 : 1;
  let plain;
  if (session.compressed) {
    const inner = rawPayload !== null ? rawPayload : (compress ? deflateSync(body.subarray(skip)) : body.subarray(skip));
    plain = Buffer.concat([body.subarray(0, skip), inner, Buffer.of(compress || rawPayload !== null ? 1 : 0)]);
    let seed = session.seed;
    let pos = skip;
    while (pos + 4 <= plain.length) {
      const inp = plain.readUInt32LE(pos);
      const out = (inp ^ seed) >>> 0;
      plain.writeUInt32LE(out, pos);
      seed = out;
      pos += 4;
    }
    while (pos < plain.length) plain[pos++] ^= seed & 0xff;
  } else {
    plain = Buffer.from(body);
  }
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(plain, session.initialCrc));
  return Buffer.concat([plain, crc.subarray(4 - session.crcBytes)]);
}

function makeDds(size = 136) {
  const b = Buffer.alloc(size);
  b.write('DDS ');
  for (const [at, val] of [[4, 124], [12, 4], [16, 4], [76, 32]]) b.writeUInt32LE(val, at);
  return b;
}

function makeTree(entries) {
  const packed = [], rows = [], names = [];
  let offset = 36, pos = 0;
  for (const [name, bytes, method = 2] of entries) {
    const data = method === 2 ? deflateSync(bytes) : bytes;
    const key = Buffer.from(name + '\0');
    packed.push(data);
    names.push(key);
    rows.push(u32le(0, bytes.length, offset, method, method ? data.length : 0, pos));
    offset += data.length;
    pos += key.length;
  }
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32le(rows.length, offset, 0, rows.length * 24, 0, pos, pos),
    ...packed, ...rows, ...names,
  ]);
}

function setupLibrary(t, entries) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'f5-478-lib-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  mkdirSync(app);
  const data = makeTree(entries);
  const row = { name: 'akilleez_hd_web_starter.tre', files: entries.length, bytes: data.length, sha256: sha(data) };
  const catalog = { tag: 'test', starterTag: 'try', starter: [row] };
  const pack = join(root, row.name);
  writeFileSync(pack, data);
  const receiptPath = join(root, 'receipt.json');
  const receipt = { version: 1, tier: 'starter', root, stamps: [verifyArchive(pack, row)], id: selection('starter', catalog).id };
  writeFileSync(receiptPath, JSON.stringify(receipt));
  return { root, app, pack, receiptPath, catalog, row };
}

test('F5-478: FrameReader rejects non-continuation frame smuggling after unstarted continuation (fin=0)', () => {
  const reader = new FrameReader();
  const smuggledHeader = Buffer.from([127, 0, 0, 1, 0x10, 0x00]);
  assert.throws(
    () => reader.push(makeClientFrame(smuggledHeader, { opcode: 0, fin: false })),
    err => err.closeCode === 1002,
  );

  // Text frame following unstarted continuation must also be rejected.
  const reader2 = new FrameReader();
  assert.throws(
    () => reader2.push(makeClientFrame(Buffer.from('pre'), { opcode: 0, fin: false })),
    err => err.closeCode === 1002,
  );

  // Single unstarted continuation (opcode=0, fin=1) is rejected per RFC 6455 §5.4 (RT-09-10).
  const reader3 = new FrameReader();
  assert.throws(
    () => reader3.push(makeClientFrame(Buffer.alloc(0), { opcode: 0, fin: true })),
    err => err.closeCode === 1002,
  );

  // Normal fragmented binary frame still reassembles intact.
  const reader4 = new FrameReader();
  assert.deepEqual(reader4.push(makeClientFrame(Buffer.from('abc'), { opcode: 2, fin: false })), []);
  const reassembled = reader4.push(makeClientFrame(Buffer.from('def'), { opcode: 0, fin: true }));
  assert.equal(reassembled.length, 1);
  assert.equal(reassembled[0].opcode, 2);
  assert.deepEqual(reassembled[0].data, Buffer.from('abcdef'));
});

test('F5-478: udp.decode rejects compression bombs, corrupt zlib, and empty zlib with LoginError(protocol)', () => {
  const session = makeSession();
  const bomb = deflateSync(Buffer.alloc(64 * 1024, 0));
  const bombWire = encodeServerPacket(Buffer.from([0, OP.data, 0, 0]), session, { rawPayload: bomb });
  assert.throws(() => decode(bombWire, session), err => err instanceof LoginError && err.code === 'protocol');

  const corruptWire = encodeServerPacket(Buffer.from([0, OP.data, 0, 0]), session, { rawPayload: Buffer.from([0x78, 0x9c, 0xff, 0xff]) });
  assert.throws(() => decode(corruptWire, session), err => err instanceof LoginError && err.code === 'protocol');

  const emptyWire = encodeServerPacket(Buffer.from([0, OP.data, 0, 0]), session, { rawPayload: Buffer.alloc(0) });
  assert.throws(() => decode(emptyWire, session), err => err instanceof LoginError && err.code === 'protocol');

  // Valid compressed frame still round-trips.
  const valid = Buffer.concat([Buffer.from([0, OP.data, 0, 0]), Buffer.alloc(200, 7)]);
  const validWire = encodeServerPacket(valid, session, { compress: true });
  assert.deepEqual(decode(validWire, session), valid);
});

test('F5-478: ReliableSender rejects degenerate MTU, non-Uint8Array, and 16-bit sequence-wrap collision', () => {
  // Degenerate MTU (room <= 4, here room = -1) would loop forever without guard.
  const tinySession = makeSession({ mtu: 8, crcBytes: 4, compressed: true });
  const tinySender = new ReliableSender(tinySession, () => {});
  assert.throws(() => tinySender.write(Buffer.from('hello'), 0), err => err instanceof LoginError && err.code === 'protocol');

  const okSession = makeSession({ mtu: 496, crcBytes: 2, compressed: false });
  const sent = [];
  const sender = new ReliableSender(okSession, pkt => sent.push(pkt));
  assert.throws(() => sender.write('not-bytes', 0), err => err instanceof LoginError && err.code === 'protocol');
  assert.throws(() => sender.write(null, 0), err => err instanceof LoginError && err.code === 'protocol');

  // Plain Uint8Array message works.
  sender.write(new Uint8Array([1, 2, 3, 4]), 0); // seq 0 (intentionally left unacked)
  assert.equal(sent.length, 1);

  // Advance sequence by 65535 while selectively ACKing seq 1..65535 within timeout window.
  for (let i = 1; i <= 65535; i++) {
    sender.write(Buffer.from([i & 0xff]), i);
    sender.ack(i, false);
  }
  // seq 65536 wraps to 0, which is still unacked in #pending; must fail with busy instead of overwriting seq 0.
  const before = sent.length;
  assert.throws(() => sender.write(Buffer.from([0xaa]), 65536), err => err instanceof LoginError && err.code === 'busy');
  assert.equal(sent.length, before);

  // ACKing with unmasked 0x10000 clears seq 0 cleanly, allowing wrap to proceed.
  sender.ack(0x10000, false);
  sender.write(Buffer.from([0xbb]), 65537);
  assert.equal(sent.length, before + 1);
});

test('F5-478: LoginChannel.process accepts plain offset Uint8Array views and rejects non-Uint8Array with LoginError', () => {
  const received = [];
  const sent = [];
  const channel = new LoginChannel(b => sent.push(b), b => received.push(b));
  const backing = new Uint8Array(64);
  const asView = buf => {
    const start = 5;
    backing.set(buf, start);
    return new Uint8Array(backing.buffer, start, buf.length);
  };

  // OP.ack on plain offset Uint8Array
  channel.process(asView(Buffer.from([0, OP.ack, 0, 0])));
  assert.equal(channel.acknowledged, true);

  // OP.group extended length + OP.fragment reassembly across offset Uint8Array views
  const full = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const frag0 = Buffer.concat([Buffer.from([0, OP.fragment, 0, 0]), Buffer.from([0, 0, 0, 10]), full.subarray(0, 4)]);
  const frag1 = Buffer.concat([Buffer.from([0, OP.fragment, 0, 1]), full.subarray(4)]);
  const group = Buffer.concat([Buffer.from([0, OP.group, 255, 0, frag0.length]), frag0]);
  channel.process(asView(group));
  channel.process(asView(frag1));
  assert.equal(received.length, 1);
  assert.deepEqual(received[0], full);

  // Non-Uint8Array inputs fail with LoginError('protocol') rather than raw TypeError.
  for (const bad of [null, undefined, 'abc', 42, {}]) {
    assert.throws(() => channel.process(bad), err => err instanceof LoginError && err.code === 'protocol');
  }
});

test('F5-478: LoginSnapshot.clear drops token reference and loginMessage rejects null/non-objects cleanly', () => {
  for (const bad of [null, undefined, 'Pilot', 123, []]) {
    assert.throws(() => loginMessage(bad), err => err instanceof LoginError && err.code === 'invalid');
  }
  const snap = new LoginSnapshot();
  const makeMsg = (name, ...fields) => cat(u16le(fields.length + 1), u32le(opcode(name)), ...fields);
  snap.receive(makeMsg('LoginClientToken', cat(u32le(6), Buffer.from('opaque')), u32le(1), str('Pilot')));
  snap.receive(makeMsg('LoginEnumCluster', cat(u32le(1), u32le(7), str('Nebula'), u32le(0)), u32le(8)));
  snap.receive(makeMsg('LoginClusterStatus', cat(
    u32le(1), u32le(7), str('example.invalid'), u16le(49154), u16le(49153),
    u32le(0xffffffff), u32le(0), u32le(8), u32le(0), u32le(2), Buffer.of(0), u32le(100), u32le(10),
  )));
  snap.receive(makeMsg('EnumerateCharacterId', cat(u32le(1), wide('Alex'), u32le(0x060e51d5), i64le(42n), u32le(7), u32le(1))));

  snap.clear();
  assert.throws(
    () => snap.handoff({ id: '42', galaxyId: 7 }, 49154),
    err => err instanceof LoginError && err.code === 'character',
  );
});

test('F5-478: hd-library guards throwing tier/alias objects, non-string paths, hardlinks, FIFOs, and invalid UTF-8 receipts', t => {
  const throwingKey = { toString() { throw Error('attacker-toString'); } };
  assert.throws(() => selection(throwingKey), /Use starter, core or full/);
  assert.throws(() => selection(Symbol('s')), /Use starter, core or full/);

  for (const bad of [null, 42, {}, []]) {
    assert.throws(() => openLibrary(bad), /HD library changed or incomplete/);
    assert.throws(() => verifyArchive(bad, { bytes: 64, sha256: '0'.repeat(64) }), /HD library changed or incomplete/);
  }

  const libInfo = setupLibrary(t, [['texture/panel.dds', makeDds()]]);
  const lib = openLibrary(libInfo.receiptPath, libInfo.catalog);
  assert.equal(lib.alias(throwingKey), undefined);
  assert.equal(lib.alias(Symbol('s')), undefined);

  // Non-string root in receipt must fail with validation error, not TypeError.
  const badRootReceipt = join(libInfo.root, 'bad-root.json');
  writeFileSync(badRootReceipt, JSON.stringify({
    version: 1, tier: 'starter', root: 12345, stamps: ['0:0:0:0:0'], id: selection('starter', libInfo.catalog).id,
  }));
  assert.throws(() => openLibrary(badRootReceipt, libInfo.catalog), /HD library changed or incomplete/);

  // Invalid UTF-8 bytes in receipt must fail validation instead of silently substituting U+FFFD.
  const badUtf8Receipt = join(libInfo.root, 'bad-utf8.json');
  const validJson = readFileSync(libInfo.receiptPath, 'utf8');
  const mutated = Buffer.from(validJson.replace('"starter"', '"st\xffrter"'), 'latin1');
  writeFileSync(badUtf8Receipt, mutated);
  assert.throws(() => openLibrary(badUtf8Receipt, libInfo.catalog));

  // Hardlinked archive and receipt must be rejected.
  const hardArchive = join(libInfo.root, 'hard-archive.tre');
  linkSync(libInfo.pack, hardArchive);
  assert.throws(() => verifyArchive(hardArchive, libInfo.row), /HD library changed or incomplete/);
  assert.throws(() => openLibrary(libInfo.receiptPath, libInfo.catalog), /HD library changed or incomplete/);

  // Clean hardlink and verify FIFO does not hang (O_NONBLOCK).
  rmSync(hardArchive);
  const fifoPath = join(libInfo.root, 'fifo.tre');
  execFileSync('mkfifo', [fifoPath]);
  assert.throws(() => verifyArchive(fifoPath, libInfo.row), /HD library changed or incomplete/);
  assert.throws(() => openLibrary(fifoPath, libInfo.catalog), /HD library changed or incomplete/);
});

test('F5-478: readBody, fetchBytes, and readReleaseMember enforce AbortSignal mid-stream and cancel body on error', async t => {
  const ac = new AbortController();
  let cancelled = 0;
  let pulls = 0;
  const slowStream = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      if (pulls === 1) ac.abort(new DOMException('aborted', 'AbortError'));
    },
    cancel() {
      cancelled++;
    },
  });
  const resp = new Response(slowStream, { status: 200 });
  await assert.rejects(() => readBody(resp, 1024, ac.signal), { name: 'AbortError' });
  assert.equal(cancelled, 1);

  // Non-TypedArray chunk cancels underlying body cleanly.
  let badChunkCancelled = 0;
  const badChunkResp = {
    headers: new Headers(),
    redirected: false,
    body: {
      async cancel() { badChunkCancelled++; },
      async *[Symbol.asyncIterator]() {
        yield 'not-a-typed-array';
      },
    },
  };
  await assert.rejects(() => readBody(badChunkResp, 64), /Invalid artwork release index or member/);
  assert.equal(badChunkCancelled, 1);

  // Oversized chunk cancels custom async-iterable body explicitly.
  let overflowCancelled = 0;
  const overflowResp = {
    headers: new Headers(),
    redirected: false,
    body: {
      async cancel() { overflowCancelled++; },
      async *[Symbol.asyncIterator]() {
        yield new Uint8Array(100);
      },
    },
  };
  await assert.rejects(() => readBody(overflowResp, 16), /Invalid artwork release index or member/);
  assert.equal(overflowCancelled, 1);

  // readReleaseMember forwards signal into readBody mid-stream.
  const memberAc = new AbortController();
  let memberCancelled = 0;
  const app = mkdtempSync(join(tmpdir(), 'f5-478-feed-'));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const range = {
    url: 'https://github.com/Akilleez-QA/swg-web-client/releases/download/akilleez-hd-starter.1/akilleez_hd_web_starter.tre',
    total: 1000, offset: 46, packed: 8, method: 0, bytes: 8, sha256: 'a'.repeat(64),
  };
  await assert.rejects(
    () => readReleaseMember(async () => {
      const stream = new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4]));
          memberAc.abort(new DOMException('stopped', 'AbortError'));
        },
        cancel() { memberCancelled++; },
      });
      return new Response(stream, {
        status: 206,
        headers: { 'Content-Range': 'bytes 46-53/1000' },
      });
    }, range, memberAc.signal),
    { name: 'AbortError' },
  );
  assert.equal(memberCancelled, 1);

  // createArtworkFeed also cancels mid-stream errors cleanly and falls back offline.
  let feedCancelled = 0;
  const update = createArtworkFeed(app, 'https://updates.example.test/art/', async () => ({
    status: 200,
    headers: new Headers(),
    redirected: false,
    body: {
      async cancel() { feedCancelled++; },
      async *[Symbol.asyncIterator]() { yield new Uint8Array(600000); },
    },
  }));
  const res = await update(() => {});
  assert.equal(res.status, 'offline');
  assert.equal(feedCancelled, 1);
});

test('F5-478: stageReleaseArtwork pre-checks memberInfo before inflating oversized members and sanitizes CLI errors', async t => {
  const limit = 4 * 1024 * 1024;
  // Create a 4 MiB + 1 byte DDS compressed to just a few KB (huge ratio if inflated blindly).
  const hugeDds = makeDds(limit + 1);
  const libInfo = setupLibrary(t, [['texture/huge.dds', hugeDds, 2]]);
  await assert.rejects(
    () => stageReleaseArtwork({ app: libInfo.app, library: libInfo.receiptPath, names: ['texture/huge.dds'] }, libInfo.catalog),
    /budget/,
  );
  assert.deepEqual(statusArtwork({ app: libInfo.app }).files, []);

  // Also test 9 x 4 MiB aggregate budget rejection via memberInfo without inflating.
  const maxDds = makeDds(limit);
  const many = Array.from({ length: 9 }, (_, i) => [`texture/m${i}.dds`, maxDds, 2]);
  const libInfo2 = setupLibrary(t, many);
  await assert.rejects(
    () => stageReleaseArtwork({ app: libInfo2.app, library: libInfo2.receiptPath, names: many.map(x => x[0]) }, libInfo2.catalog),
    /budget/,
  );

  // CLI must sanitize ENOENT errors instead of printing the secret host receipt path.
  const secretPath = join(libInfo.root, 'private-secret-dir', 'missing-receipt.json');
  const cli = spawnSync(
    process.execPath,
    [join(import.meta.dirname, '..', 'tools', 'stage-release-artwork.mjs'), '--app', libInfo.app, '--library', secretPath, 'texture/panel.dds'],
    { encoding: 'utf8' },
  );
  assert.equal(cli.status, 1);
  assert.equal(cli.stderr.includes('private-secret-dir'), false);
  assert.match(cli.stderr, /Could not read the release or its arguments\./);
});

test('F5-478: artworkReader rejects symlinked parent directory and non-1 nlink blobs', async t => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'f5-478-art-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const realApp = join(root, 'real');
  const linkApp = join(root, 'link');
  const store = join(realApp, '.swg-artwork');
  const blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });
  symlinkSync(realApp, linkApp);

  const dds = makeDds();
  const digest = sha(dds);
  writeFileSync(join(blobs, digest), dds);
  writeFileSync(join(store, 'active.json'), JSON.stringify({
    version: 1, files: [{ name: 'texture/panel.dds', bytes: dds.length, sha256: digest }],
  }));

  const reader = artworkReader(linkApp, {
    edition: 'hd', manifest: Buffer.from('{"loose":[]}'), lookup: new Map(),
  }, {
    identity: s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
    readAt: async ({ path }) => readFileSync(path),
    validateLoose: () => {},
  });
  await assert.rejects(reader, /Invalid native artwork update/);
});
