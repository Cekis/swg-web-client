// Local opt-in HD artwork. The publisher writes immutable objects first,
// then switches one small index. An existing client keeps all its file IDs.
import { createHash, randomBytes } from 'node:crypto';
import { realpath } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sameRealPath } from './native-cfg-includes.js';

const realpathNative = promisify(realpath.native);
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const SHA256_RE = /^[a-f0-9]{64}$/;
const STAT_CONCURRENCY = 16;
const READ_CONCURRENCY = 8;

const MAX_INDEX = 524288;
const MAX_FILE = 4 * 1024 * 1024;
const MAX_TOTAL = 32 * 1024 * 1024;
const MAX_FILES = 1024;
const MAX_HANDLES = 8192;
const allowed = /^(?:texture\/[a-z0-9_-]+\.dds|appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.msh)$/;
const valid = ok => { if (!ok) throw Error('Invalid native artwork update.'); };
const exact = (o, fields) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  for (let i = 0; i < fields.length; i++) if (!Object.hasOwn(o, fields[i])) return false;
  let count = 0;
  for (const k in o) if (Object.hasOwn(o, k) && ++count > fields.length) return false;
  return count === fields.length;
};
const validName = n => typeof n === 'string' && n.length < 260 && allowed.test(n);

export function parseUniqueJson(text, { maxLength, maxDepth = 128 } = {}) {
  valid(typeof text === 'string');
  if (maxLength !== undefined) valid(Number.isInteger(maxLength) && maxLength >= 0 && text.length <= maxLength);
  valid(Number.isInteger(maxDepth) && maxDepth >= 0);
  const len = text.length;
  let depth = 0, inString = false;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 92) i++;
      else if (c === 34) inString = false;
    } else if (c === 34) {
      inString = true;
    } else if (c === 123 || c === 91) {
      if (++depth > maxDepth) valid(false);
    } else if (c === 125 || c === 93) {
      if (depth > 0) depth--;
    }
  }
  const parsed = JSON.parse(text);
  const stack = [];
  let expectKey = false;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    if (c === 123) {
      stack.push(new Set());
      expectKey = true;
    } else if (c === 91) {
      stack.push(null);
      expectKey = false;
    } else if (c === 125 || c === 93) {
      stack.pop();
      expectKey = false;
    } else if (c === 44) {
      expectKey = stack[stack.length - 1] !== null;
    } else if (c === 34) {
      let j = i + 1;
      let hasEscape = false;
      while (j < len) {
        const sc = text.charCodeAt(j);
        if (sc === 92) { hasEscape = true; j += 2; continue; }
        if (sc === 34) break;
        j++;
      }
      const frame = stack[stack.length - 1];
      if (expectKey && frame) {
        const key = hasEscape ? JSON.parse(text.slice(i, j + 1)) : text.slice(i + 1, j);
        valid(!frame.has(key));
        frame.add(key);
        expectKey = false;
      }
      i = j;
    } else if (c === 45 || (c >= 48 && c <= 57)) {
      let j = i + 1;
      let hasExp = false;
      while (j < len) {
        const nc = text.charCodeAt(j);
        if ((nc >= 48 && nc <= 57) || nc === 46 || nc === 43 || nc === 45) { j++; continue; }
        if (nc === 101 || nc === 69) { hasExp = true; j++; continue; }
        break;
      }
      if (hasExp || j - i > 300) valid(Number.isFinite(Number(text.slice(i, j))));
      i = j - 1;
    }
  }
  return parsed;
}

export function validateArtwork(update) {
  valid(exact(update, ['version', 'files']) && update.version === 1 &&
    Array.isArray(update.files) && update.files.length <= MAX_FILES);
  let previous = '', total = 0;
  const files = [];
  for (let i = 0; i < update.files.length; i++) {
    const row = update.files[i];
    valid(exact(row, ['name', 'bytes', 'sha256']));
    const { name, bytes, sha256 } = row;
    valid(validName(name) && name > previous && Number.isSafeInteger(bytes) && bytes >= 36 &&
      bytes <= MAX_FILE && (total += bytes) <= MAX_TOTAL &&
      typeof sha256 === 'string' && SHA256_RE.test(sha256));
    previous = name;
    files.push({ name, bytes, sha256 });
  }
  return { version: 1, files };
}

export function parseArtwork(text) {
  valid(typeof text === 'string' && Buffer.byteLength(text) <= MAX_INDEX);
  return validateArtwork(parseUniqueJson(text));
}

// Basic format checks. Content must still come from a trusted publisher.
export function checkArtwork(name, data) {
  valid(validName(name) && Buffer.isBuffer(data) && data.length >= 36 && data.length <= MAX_FILE);
  if (name.endsWith('.dds')) {
    valid(data.length > 128 && data.readUInt32BE(0) === 0x44445320 &&
      data.readUInt32LE(4) === 124 && data.readUInt32LE(76) === 32);
    const height = data.readUInt32LE(12);
    const width = data.readUInt32LE(16);
    valid(height > 0 && height <= 16384 && width > 0 && width <= 16384);
  } else {
    valid(data.readUInt32BE(0) === 0x464f524d && data.readUInt32BE(4) === data.length - 8 &&
      data.readUInt32BE(8) === 0x4d455348);
  }
}

// Keep the catalog immutable for every native client that already sealed it.
// The original TREs are indexed once. Only new content needs a full digest.
export function artworkReader(appDir, base, { identity, readAt, validateLoose, feed }) {
  const initial = JSON.parse(base.manifest);
  const manifestDoc = { ...initial, loose: null };
  const baseLooseEntries = (Object.hasOwn(initial, 'loose') && Array.isArray(initial.loose) ? initial.loose : [])
    .map(item => [item.name, item]);
  const published = new Map();
  let pending;

  function combine(files) {
    const merged = new Map(baseLooseEntries);
    for (const row of files) merged.set(row.name, row);
    const ordered = [...merged.values()].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    if (ordered.length) validateLoose(ordered, 'hd');
    return ordered;
  }

  async function read() {
    if (feed && base.edition !== 'hd') return { manifest: base.manifest, count: 0, status: 'offline' };
    if (feed) {
      try {
        const result = await feed(combine);
        if (result && typeof result === 'object' && typeof result.directory === 'string' && result.directory) {
          return await selected(result.directory, result.status);
        }
      } catch {
        // A damaged update cache cannot invalidate the installed archives.
        // The manifest for this launch gets no unverified or local overrides.
      }
      return { manifest: base.manifest, count: 0, status: 'offline' };
    }
    return selected(appDir, 'local');
  }

  async function selected(directory, status) {
    const root = join(directory, '.swg-artwork');
    const active = join(root, 'active.json');
    const empty = { manifest: base.manifest, count: 0, status };
    let info;
    try { info = await lstat(active, { bigint: true }); }
    catch (error) { if (error?.code === 'ENOENT') return empty; throw Error('Invalid native artwork update.'); }
    valid(base.edition === 'hd' && info.isFile() && info.nlink === 1n && info.size > 0n && info.size <= BigInt(MAX_INDEX));
    let activeReal;
    try { activeReal = await realpathNative(active); }
    catch { throw Error('Invalid native artwork update.'); }
    valid(sameRealPath(active, activeReal));
    const data = await readAt({ path: active, stamp: identity(info) }, 0, Number(info.size));
    valid(Buffer.isBuffer(data) && data.length === Number(info.size));
    const { files } = parseArtwork(UTF8_FATAL.decode(data));
    if (!files.length) return empty;
    const ordered = combine(files);

    const blobsDir = join(root, 'blobs');
    const uniqueBlobs = new Map();
    for (const { bytes, sha256 } of files) {
      const prev = uniqueBlobs.get(sha256);
      if (prev !== undefined) valid(prev === bytes);
      else uniqueBlobs.set(sha256, bytes);
    }
    const blobIter = uniqueBlobs.entries();
    const blobRecords = new Map();
    let statFailed = false, statError;
    async function statWorker() {
      while (!statFailed) {
        const next = blobIter.next();
        if (next.done) return;
        const [sha256, bytes] = next.value;
        try {
          const path = join(blobsDir, sha256);
          let stat, blobReal;
          try {
            [stat, blobReal] = await Promise.all([lstat(path, { bigint: true }), realpathNative(path)]);
          } catch { throw Error('Invalid native artwork update.'); }
          valid(stat.isFile() && stat.nlink === 1n && stat.size === BigInt(bytes) && sameRealPath(path, blobReal));
          blobRecords.set(sha256, { path, stamp: identity(stat), length: bytes });
        } catch (error) {
          if (!statFailed) { statFailed = true; statError = error; }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(uniqueBlobs.size, STAT_CONCURRENCY) }, statWorker));
    if (statFailed) throw statError;

    const overrides = new Map();
    let uncachedBlobs, pendingAdditions;
    for (const { name, bytes, sha256 } of files) {
      const record = blobRecords.get(sha256);
      const key = name + ':' + sha256 + ':' + record.stamp;
      const item = published.get(key);
      if (item) {
        overrides.set(name, item);
      } else {
        // Do not evict IDs out from under an older tab. Refuse a new
        // generation once this selection's handle budget is exhausted.
        uncachedBlobs ??= new Map();
        pendingAdditions ??= [];
        valid(published.size + pendingAdditions.length + 1 <= MAX_HANDLES);
        pendingAdditions.push({ name, bytes, key, record });
        let entry = uncachedBlobs.get(sha256);
        if (!entry) {
          entry = { record, names: [] };
          uncachedBlobs.set(sha256, entry);
        }
        entry.names.push(name);
      }
    }
    if (uncachedBlobs) {
      const readIter = uncachedBlobs.entries();
      let readFailed = false, readError;
      async function readWorker() {
        while (!readFailed) {
          const next = readIter.next();
          if (next.done) return;
          const [sha256, { record, names }] = next.value;
          try {
            const payload = await readAt(record, 0, record.length);
            valid(Buffer.isBuffer(payload) && payload.length === record.length &&
              createHash('sha256').update(payload).digest('hex') === sha256);
            for (const name of names) checkArtwork(name, payload);
          } catch (error) {
            if (!readFailed) { readFailed = true; readError = error; }
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(uncachedBlobs.size, READ_CONCURRENCY) }, readWorker));
      if (readFailed) throw readError;
    }
    const additions = pendingAdditions ? [] : null;
    if (pendingAdditions) {
      const ids = new Set();
      for (const { name, bytes, key, record } of pendingAdditions) {
        const id = randomBytes(16).toString('hex');
        valid(!base.lookup.has(id) && !ids.has(id));
        ids.add(id);
        const item = { name, bytes, id };
        additions.push({ key, item, record });
        overrides.set(name, item);
      }
    }
    const loose = ordered.map(row => overrides.get(row.name) ?? row);
    manifestDoc.loose = loose;
    const manifest = Buffer.from(JSON.stringify(manifestDoc));
    // No handles are admitted until the complete candidate passes.
    if (additions) {
      for (const { key, item, record } of additions) {
        published.set(key, item);
        base.lookup.set(item.id, record);
      }
    }
    return { manifest, count: files.length, status };
  }

  // Multiple simultaneous tabs may share an in-flight verification.
  return () => pending ??= read().finally(() => { pending = undefined; });
}
