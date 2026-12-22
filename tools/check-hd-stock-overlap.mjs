#!/usr/bin/env node
// Audit HD remaster TRE5 packs for unchanged copies of stock SWG archive members.
// Read-only, zero local imports, zero shell exec, zero network access.
// Exit codes: 0 = clean / --help, 1 = overlap / load-order issue / runtime error, 2 = usage error.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInflate, inflateSync } from 'node:zlib';

const MAX_TRE_BYTES = 0xffff_ffff;
const MAX_TRE_RECORDS = 500_000;
const MAX_SECTION_BYTES = 32 * 1024 * 1024;
const MAX_MEMBER_BYTES = 256 * 1024 * 1024;
const MAX_CFG_BYTES = 1024 * 1024;
const MAX_TOC_BYTES = 32 * 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;
const OPEN_READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const DEFAULT_EXCLUDED_STOCK = /^(?:akilleez_hd_|swgsource_)/i;
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f-\x9f]/;

const USAGE = `Usage: node tools/check-hd-stock-overlap.mjs --stock-dir <dir> (--hd-dir <dir> | --pack <file> ...) [options]

Options:
  --stock-dir <dir>                Stock SWG installation directory containing .tre archives (required)
  --hd-dir <dir>                   Directory of HD .tre packs to check (mutually exclusive with --pack)
  --pack <file>                    HD .tre file to check (repeatable; mutually exclusive with --hd-dir)
  --include-stock-prefix <prefix>  Do not exclude stock archives matching prefix (repeatable)
  --include-all-stock              Check against all .tre archives in --stock-dir (still skips self)
  --check-load-order               Inspect [SharedFile] cfgs and sku0..3_client.toc for shadowing/winners
  --strict-same-length             Also fail on same virtual path + uncompressed length with different bytes
  --json                           Emit deterministic JSON report to stdout
  -h, --help                       Show this help and exit 0
`;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function safeText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try { return String(value); } catch { return '[unserializable]'; }
}

function redactSecrets(text) {
  return safeText(text)
    .replace(/(?:\x1b\]|\x9d)[^\x07\x1b\x9c\x9d]*(?:\x07|\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b[P_]|\x90)[^\x1b\x90\x9c]*(?:\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    .replace(/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]*)/gi, url => {
      const schemeEnd = url.indexOf('://') + 3;
      let rest = url.slice(schemeEnd);
      const slash = rest.search(/[/\\?#]/);
      const authority = slash >= 0 ? rest.slice(0, slash) : rest;
      const at = authority.lastIndexOf('@');
      if (at >= 0) rest = '[REDACTED]@' + rest.slice(at + 1);
      const qf = rest.search(/[?#]/);
      if (qf >= 0) rest = rest.slice(0, qf) + '[REDACTED]';
      return url.slice(0, schemeEnd) + rest;
    })
    .replace(/(?<![^\s@:/'"`<>])[^\s@:/'"`<>]+:[^\s@:/'"`<>]+@/g, '[REDACTED]@')
    .replace(/((?:Authorization|Proxy-Authorization)\s*:\s*)(?:(?:Basic|Bearer|Digest|Token|ApiKey)\s+)?[^\r\n]+/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Authorization|Proxy-Authorization)"\s*:\s*")(?:\\.|[^\r\n"\\])*/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Authorization|Proxy-Authorization)'\s*:\s*')(?:\\.|[^\r\n'\\])*/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/((?:X-Api-Key|Api-Key)\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)=)[^&\s'"`<>#]+/gi, '$1[REDACTED]')
    .replace(/(^|[\s'"`(\[\x7b<,;]|--)((?:token|access_token|auth|key|api_key|apikey|client_secret|password|passwd|pwd|secret|sig|signature|jwt|session|security_token|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^\s&'"`<>#,;\])\x7d]+/gi, '$1$2[REDACTED]')
    .replace(/(file:\/\/)[^\r\n'"`<>]+/gi, '$1[REDACTED]')
    .replace(/(,\s*[a-z]{2,16}\s+|->\s+)'(?:\/|[A-Za-z]:[\\/]|\\\\)(?:[^'\r\n]|'(?![\r\n]|$| -> '|[,;.)\]]))*(?:'|(?=\r|\n|$))/gi, "$1'[PATH]'")
    .replace(/(^|[\s'"`(\[\x7b<=,:;])(?:\/(?!\/)[^\r\n/<>]+\/[^\r\n<>]*|[A-Za-z]:[\\/][^\r\n<>]*|\\\\[^\r\n\\<>]+\\[^\r\n<>]*)/g, '$1[PATH]')
    .replace(/[\r\n]+/g, '');
}

const fileStamp = s => [s.dev, s.ino, s.mode, s.nlink, s.size, s.mtimeNs, s.ctimeNs].join(':');
const nodeKey = s => `${s.dev}:${s.ino}`;
const compareAscii = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function assertCleanString(val, label) {
  if (typeof val !== 'string' || !val || val.includes('\0')) {
    throw new UsageError(`Invalid value for ${label}`);
  }
}

export function parseArgs(argv = []) {
  if (!Array.isArray(argv)) throw new UsageError('Arguments must be an array');
  const singleValue = new Set(['stock-dir', 'hd-dir']);
  const multiValue = new Set(['pack', 'include-stock-prefix']);
  const boolFlags = new Set(['include-all-stock', 'check-load-order', 'strict-same-length', 'json', 'help']);
  const out = {
    stockDir: null,
    hdDir: null,
    packs: [],
    includeStockPrefixes: [],
    includeAllStock: false,
    checkLoadOrder: false,
    strictSameLength: false,
    json: false,
    help: false,
  };
  const seen = new Set();

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (typeof raw !== 'string' || raw.includes('\0')) {
      throw new UsageError('Invalid CLI argument');
    }
    if (raw === '-h') {
      if (seen.has('help')) throw new UsageError('Duplicate flag: --help');
      seen.add('help');
      out.help = true;
      continue;
    }
    if (!raw.startsWith('--')) {
      throw new UsageError(`Unexpected positional argument: ${redactSecrets(raw)}`);
    }
    const eq = raw.indexOf('=');
    const key = eq >= 0 ? raw.slice(2, eq) : raw.slice(2);
    const hasInline = eq >= 0;
    const inlineVal = hasInline ? raw.slice(eq + 1) : undefined;

    if (boolFlags.has(key)) {
      if (hasInline) throw new UsageError(`Flag --${key} does not take a value`);
      if (seen.has(key)) throw new UsageError(`Duplicate flag: --${key}`);
      seen.add(key);
      if (key === 'include-all-stock') out.includeAllStock = true;
      else if (key === 'check-load-order') out.checkLoadOrder = true;
      else if (key === 'strict-same-length') out.strictSameLength = true;
      else out[key] = true;
      continue;
    }

    if (!singleValue.has(key) && !multiValue.has(key)) {
      throw new UsageError(`Unknown option: ${redactSecrets(raw)}`);
    }
    if (singleValue.has(key) && seen.has(key)) {
      throw new UsageError(`Duplicate option: --${key}`);
    }
    const val = hasInline ? inlineVal : argv[++i];
    if (typeof val !== 'string' || !val || (!hasInline && val.startsWith('-')) || val.includes('\0')) {
      throw new UsageError(`Missing or invalid value for --${key}`);
    }
    seen.add(key);
    if (key === 'stock-dir') out.stockDir = val;
    else if (key === 'hd-dir') out.hdDir = val;
    else if (key === 'pack') out.packs.push(val);
    else if (key === 'include-stock-prefix') out.includeStockPrefixes.push(val.toLowerCase());
  }

  if (out.help) return out;
  assertCleanString(out.stockDir, '--stock-dir');
  if (out.hdDir && out.packs.length > 0) {
    throw new UsageError('Specify either --hd-dir or --pack, not both');
  }
  if (!out.hdDir && out.packs.length === 0) {
    throw new UsageError('Specify --hd-dir <dir> or at least one --pack <file>');
  }
  return out;
}

function sameRealPath(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string' || !expected || !actual ||
      expected.includes('\0') || actual.includes('\0')) return false;
  if (expected === actual) return true;
  if (process.platform !== 'win32') return false;
  if (expected.length !== actual.length || expected.toLowerCase() !== actual.toLowerCase()) return false;
  if (!isAbsolute(expected)) return false;
  const { root } = parse(expected);
  if (!root || !expected.startsWith(root)) return false;
  const rest = expected.slice(root.length);
  if (rest) {
    let cur = root;
    for (const seg of rest.split(sep)) {
      if (!seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\')) return false;
      cur = join(cur, seg);
      let st;
      try { st = lstatSync(cur, { bigint: true }); }
      catch { return false; }
      if (st.isSymbolicLink()) return false;
    }
  }
  return true;
}

function assertRealDirectory(dirPath, label) {
  const abs = resolve(dirPath);
  const st = lstatSync(abs, { bigint: true });
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`${label} must be a real directory without symlinks`);
  }
  const real = realpathSync.native(abs);
  if (!sameRealPath(abs, real)) {
    throw new Error(`${label} must not traverse symlinks`);
  }
  return abs;
}

function assertRealFile(filePath, label) {
  const abs = resolve(filePath);
  const st = lstatSync(abs, { bigint: true });
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`${label} must be a regular file without symlinks`);
  }
  if (st.nlink !== 1n) {
    throw new Error(`${label} must not have multiple hard links`);
  }
  const real = realpathSync.native(abs);
  if (!sameRealPath(abs, real)) {
    throw new Error(`${label} must not traverse symlinks`);
  }
  return { abs, st, stamp: fileStamp(st) };
}

function readExact(fd, offset, length) {
  const buf = Buffer.allocUnsafe(length);
  let pos = 0;
  while (pos < length) {
    const n = readSync(fd, buf, pos, length - pos, offset + pos);
    if (n <= 0) throw new Error('Truncated archive read');
    pos += n;
  }
  return buf;
}

function withConfinedFile(filePath, label, fn) {
  const { abs, st: before, stamp } = assertRealFile(filePath, label);
  const fd = openSync(abs, OPEN_READ_FLAGS);
  let hasError = false;
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || fileStamp(opened) !== stamp) {
      throw new Error(`${label} changed while opening`);
    }
    const result = fn(fd, opened, abs, stamp);
    const afterFd = fstatSync(fd, { bigint: true });
    const afterPath = lstatSync(abs, { bigint: true });
    if (
      fileStamp(afterFd) !== stamp ||
      fileStamp(afterPath) !== stamp ||
      !sameRealPath(abs, realpathSync.native(abs))
    ) {
      throw new Error(`${label} changed while reading`);
    }
    return result;
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { closeSync(fd); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
}

export function readTre5Entries(filePath, { allowTre6 = false, pathFilter = null } = {}) {
  const name = basename(filePath);
  return withConfinedFile(filePath, name, (fd, st, abs, stamp) => {
    const size = Number(st.size);
    if (!Number.isSafeInteger(size) || size < 36 || size > MAX_TRE_BYTES) {
      throw new Error(`Invalid TRE size for ${name}`);
    }
    const hdr = readExact(fd, 0, 36);
    const magic = hdr.toString('latin1', 0, 8);
    if (magic === 'EERT6000' && allowTre6) {
      return {
        archive: name,
        absPath: abs,
        node: nodeKey(st),
        stamp,
        bytes: size,
        format: 'tre6',
        entries: [],
      };
    }
    if (magic !== 'EERT5000') {
      throw new Error(`Invalid TRE5 magic in ${name}`);
    }
    const count = hdr.readUInt32LE(8);
    const tableOffset = hdr.readUInt32LE(12);
    const tableMethod = hdr.readUInt32LE(16);
    const tableSize = hdr.readUInt32LE(20);
    const nameMethod = hdr.readUInt32LE(24);
    const nameSize = hdr.readUInt32LE(28);
    const nameExpanded = hdr.readUInt32LE(32);

    if (count > MAX_TRE_RECORDS) {
      throw new Error(`Invalid TRE5 record count in ${name}`);
    }
    if (count === 0) {
      if (tableOffset < 36 || tableOffset > size || (tableMethod !== 0 && tableMethod !== 2) || (nameMethod !== 0 && nameMethod !== 2)) {
        throw new Error(`Invalid TRE5 header in ${name}`);
      }
      if (tableSize > MAX_SECTION_BYTES || nameSize > MAX_SECTION_BYTES || nameExpanded > MAX_SECTION_BYTES) {
        throw new Error(`TRE5 metadata exceeds safe bounds in ${name}`);
      }
      if (BigInt(tableOffset) + BigInt(tableSize) + BigInt(nameSize) > st.size) {
        throw new Error(`TRE5 metadata extends past EOF in ${name}`);
      }
      return {
        archive: name,
        absPath: abs,
        node: nodeKey(st),
        stamp,
        bytes: size,
        format: 'tre5',
        entries: [],
      };
    }

    if (tableOffset < 36 || (tableMethod !== 0 && tableMethod !== 2) || (nameMethod !== 0 && nameMethod !== 2)) {
      throw new Error(`Invalid TRE5 header in ${name}`);
    }
    if (
      tableSize < 1 || tableSize > MAX_SECTION_BYTES ||
      nameSize < 1 || nameSize > MAX_SECTION_BYTES ||
      nameExpanded < 1 || nameExpanded > MAX_SECTION_BYTES
    ) {
      throw new Error(`TRE5 metadata exceeds safe bounds in ${name}`);
    }
    if (BigInt(tableOffset) + BigInt(tableSize) + BigInt(nameSize) > st.size) {
      throw new Error(`TRE5 metadata extends past EOF in ${name}`);
    }

    const rawTable = readExact(fd, tableOffset, tableSize);
    const expectedTable = count * 24;
    if (expectedTable > MAX_SECTION_BYTES) {
      throw new Error(`TRE5 table exceeds safe bounds in ${name}`);
    }
    let tableBuf;
    if (tableMethod === 2) {
      const res = inflateSync(rawTable, { maxOutputLength: expectedTable, info: true });
      if (res.engine.bytesWritten !== tableSize) {
        throw new Error(`TRE5 table trailing data in ${name}`);
      }
      tableBuf = res.buffer;
    } else {
      tableBuf = rawTable;
    }
    if (tableBuf.length !== expectedTable) {
      throw new Error(`TRE5 table size mismatch in ${name}`);
    }

    const rawNames = readExact(fd, tableOffset + tableSize, nameSize);
    let namesBuf;
    if (nameMethod === 2) {
      const res = inflateSync(rawNames, { maxOutputLength: nameExpanded, info: true });
      if (res.engine.bytesWritten !== nameSize) {
        throw new Error(`TRE5 name table trailing data in ${name}`);
      }
      namesBuf = res.buffer;
    } else {
      namesBuf = rawNames;
    }
    if (namesBuf.length !== nameExpanded) {
      throw new Error(`TRE5 name table size mismatch in ${name}`);
    }

    const entryMap = new Map();
    for (let i = 0; i < count; i++) {
      const at = i * 24;
      const length = tableBuf.readUInt32LE(at + 4);
      const offset = tableBuf.readUInt32LE(at + 8);
      const method = tableBuf.readUInt32LE(at + 12);
      const rawPacked = tableBuf.readUInt32LE(at + 16);
      const nameOffset = tableBuf.readUInt32LE(at + 20);

      if (nameOffset >= namesBuf.length) {
        throw new Error(`Invalid TRE5 name offset in ${name}`);
      }
      const limit = Math.min(nameOffset + 512, namesBuf.length);
      let end = nameOffset;
      while (end < limit && namesBuf[end] !== 0) end++;
      if (end === limit) {
        throw new Error(`Unterminated or oversized member name in ${name}`);
      }
      const virtualPath = namesBuf.toString('latin1', nameOffset, end).replaceAll('\\', '/').toLowerCase();
      if (!virtualPath || CONTROL_CHARS_RE.test(virtualPath)) {
        throw new Error(`Invalid member name in ${name}`);
      }
      if (length === 0) {
        if (!pathFilter || pathFilter.has(virtualPath)) {
          entryMap.set(virtualPath, { path: virtualPath, deleted: true, length: 0, offset: 0, method: 0, packed: 0 });
        }
        continue;
      }
      if (method !== 0 && method !== 2) {
        throw new Error(`Unsupported TRE5 compression method in ${name}`);
      }
      const packed = method === 0 ? length : rawPacked;
      if (length > MAX_MEMBER_BYTES || packed < 1 || packed > MAX_MEMBER_BYTES || offset < 36) {
        throw new Error(`Member out of bounds in ${name}`);
      }
      if (BigInt(offset) + BigInt(packed) > BigInt(tableOffset)) {
        throw new Error(`Member overlaps TRE5 table in ${name}`);
      }
      if (!pathFilter || pathFilter.has(virtualPath)) {
        entryMap.set(virtualPath, { path: virtualPath, deleted: false, length, offset, method, packed });
      }
    }

    return {
      archive: name,
      absPath: abs,
      node: nodeKey(st),
      stamp,
      bytes: size,
      format: 'tre5',
      entries: [...entryMap.values()],
    };
  });
}

async function hashMember(archiveInfo, entry) {
  const { absPath, stamp, archive } = archiveInfo;
  const checked = assertRealFile(absPath, archive);
  if (checked.stamp !== stamp) throw new Error(`${archive} changed before member read`);

  const fh = await open(absPath, OPEN_READ_FLAGS);
  let inflate = null;
  let hashErr = null;
  try {
    const opened = fstatSync(fh.fd, { bigint: true });
    if (!opened.isFile() || fileStamp(opened) !== stamp) {
      throw new Error(`${archive} changed while opening member`);
    }
    if (
      entry.offset < 0 ||
      entry.packed < 1 ||
      entry.length < 1 ||
      BigInt(entry.offset) + BigInt(entry.packed) > opened.size
    ) {
      throw new Error(`Member out of bounds in ${archive}`);
    }

    const hash = createHash('sha256');
    let totalRead = 0;

    if (entry.method === 0) {
      if (entry.packed !== entry.length) {
        throw new Error(`Member size mismatch in ${archive}`);
      }
      const buf = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, entry.packed));
      while (totalRead < entry.packed) {
        const want = Math.min(buf.length, entry.packed - totalRead);
        const { bytesRead } = await fh.read(buf, 0, want, entry.offset + totalRead);
        if (bytesRead <= 0) throw new Error(`Short member read in ${archive}`);
        totalRead += bytesRead;
        if (totalRead > entry.length) throw new Error(`Member size overflow in ${archive}`);
        hash.update(buf.subarray(0, bytesRead));
      }
      if (totalRead !== entry.length) throw new Error(`Short member read in ${archive}`);
    } else if (entry.method === 2) {
      inflate = createInflate();
      let inflated = 0;
      let streamErr = null;
      let ended = false;
      const done = new Promise((resolveDone, rejectDone) => {
        const fail = err => {
          if (streamErr) return;
          streamErr = err;
          inflate.destroy();
          rejectDone(err);
        };
        inflate.on('error', err => {
          fail(new Error(`Corrupt compressed member in ${archive}: ${redactSecrets(err.message)}`));
        });
        inflate.on('data', chunk => {
          if (streamErr) return;
          inflated += chunk.length;
          if (inflated > entry.length) {
            fail(new Error(`Compressed member exceeded declared length in ${archive}`));
            return;
          }
          hash.update(chunk);
        });
        inflate.on('end', () => {
          ended = true;
          if (!streamErr) resolveDone();
        });
        inflate.on('close', () => {
          if (!ended && !streamErr) {
            fail(new Error(`Compressed member stream closed early in ${archive}`));
          }
        });
      });
      done.catch(() => {});

      while (totalRead < entry.packed) {
        if (streamErr) throw streamErr;
        const want = Math.min(CHUNK_BYTES, entry.packed - totalRead);
        const chunkBuf = Buffer.allocUnsafe(want);
        const { bytesRead } = await fh.read(chunkBuf, 0, want, entry.offset + totalRead);
        if (bytesRead <= 0) throw new Error(`Short compressed member read in ${archive}`);
        totalRead += bytesRead;
        if (streamErr) throw streamErr;
        if (ended) {
          throw new Error(`Trailing data after compressed member in ${archive}`);
        }
        const slice = bytesRead === want ? chunkBuf : chunkBuf.subarray(0, bytesRead);
        if (!inflate.write(slice)) {
          const drain = once(inflate, 'drain');
          drain.catch(() => {});
          await Promise.race([drain, done]);
          if (streamErr) throw streamErr;
        }
      }

      if (totalRead !== entry.packed) {
        throw new Error(`Short compressed member read in ${archive}`);
      }
      if (!ended && !streamErr) {
        inflate.end();
      }
      await done;
      if (inflated !== entry.length) {
        throw new Error(`Inflated member length mismatch in ${archive}`);
      }
      if (inflate.bytesWritten !== entry.packed) {
        throw new Error(`Trailing data after compressed member in ${archive}`);
      }
    } else {
      throw new Error(`Unsupported TRE5 compression method in ${archive}`);
    }

    const afterFd = fstatSync(fh.fd, { bigint: true });
    const afterPath = lstatSync(absPath, { bigint: true });
    if (
      fileStamp(afterFd) !== stamp ||
      fileStamp(afterPath) !== stamp ||
      !sameRealPath(absPath, realpathSync.native(absPath))
    ) {
      throw new Error(`${archive} changed during member read`);
    }
    return hash.digest('hex');
  } catch (err) {
    hashErr = err;
    throw err;
  } finally {
    inflate?.destroy();
    try { await fh.close(); } catch (closeErr) { if (!hashErr) throw closeErr; }
  }
}

function readBoundedFile(filePath, label, maxBytes) {
  return withConfinedFile(filePath, label, (fd, st) => {
    if (st.size > BigInt(maxBytes)) throw new Error(`${label} exceeds safe size limit`);
    return readExact(fd, 0, Number(st.size));
  });
}

function parseSharedFilePriorities(stockDir) {
  const rawTrees = [];
  const rawTocs = [];
  let hasCfg = false;
  let maxSearchPriority = null;
  for (const cfgName of ['live.cfg', 'client.cfg', 'custom.cfg']) {
    const cfgPath = join(stockDir, cfgName);
    const present = lstatSync(cfgPath, { throwIfNoEntry: false, bigint: true });
    if (!present) continue;
    hasCfg = true;
    const text = readBoundedFile(cfgPath, cfgName, MAX_CFG_BYTES).toString('latin1');
    let inShared = false;
    for (const raw of text.split(/\r\n?|\n/)) {
      const line = raw.replace(/^(?:\ufeff|\xef\xbb\xbf)+/, '').replace(/(?:^|[ \t])(?:[#;]|\/\/).*$/, '').trim();
      if (!line) continue;
      if (line.startsWith('[')) {
        inShared = /^\[SharedFile\]$/i.test(line);
        continue;
      }
      if (!inShared) continue;
      const maxMatch = /^maxSearchPriority\s*=\s*(\d{1,4})$/i.exec(line);
      if (maxMatch) {
        maxSearchPriority = Number(maxMatch[1]);
        continue;
      }
      const m = /^search(Tree|TOC)_(\d{2})_(\d{1,4})\s*=\s*(.+)$/i.exec(line);
      if (!m) continue;
      const kind = m[1].toLowerCase();
      const prio = Number(m[3]);
      const target = m[4]
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .trim()
        .replaceAll('\\', '/')
        .replace(/^(?:\.\/)+/, '')
        .toLowerCase();
      if (!target) continue;
      if (kind === 'tree') rawTrees.push({ target, prio });
      else if (kind === 'toc') rawTocs.push({ target, prio });
    }
  }
  if (hasCfg && maxSearchPriority === null) maxSearchPriority = 20;

  const setMax = (map, key, val) => {
    const prev = map.get(key);
    map.set(key, prev === undefined ? val : Math.max(prev, val));
  };
  const priorities = new Map();
  const activePriorities = new Map();
  for (const { target, prio } of rawTrees) {
    setMax(priorities, target, prio);
    if (maxSearchPriority === null || prio <= maxSearchPriority) setMax(activePriorities, target, prio);
  }
  const skuPriorities = new Map();
  const activeSkuPriorities = new Map();
  for (const { target, prio } of rawTocs) {
    setMax(skuPriorities, target, prio);
    if (maxSearchPriority === null || prio <= maxSearchPriority) setMax(activeSkuPriorities, target, prio);
  }
  return { priorities, activePriorities, skuPriorities, activeSkuPriorities, maxSearchPriority };
}

function parseTocFile(tocPath, tocName) {
  const buf = readBoundedFile(tocPath, tocName, MAX_TOC_BYTES);
  if (buf.length < 36 || buf.toString('latin1', 0, 8) !== ' COT1000') return null;
  if (buf.readUInt32LE(8) !== 0) return null;
  const count = buf.readUInt32LE(12);
  const treLen = buf.readUInt32LE(32);
  const start = 36 + treLen;
  if (count > MAX_TRE_RECORDS || start > buf.length) return null;
  const treNames = [];
  for (let p = 36; p < start && treNames.length < 65536;) {
    const end = buf.indexOf(0, p);
    const stop = end < 0 || end > start ? start : end;
    treNames.push(
      buf.toString('latin1', p, stop).replaceAll('\\', '/').replace(/^(?:\.\/)+/, '').toLowerCase(),
    );
    if (end < 0 || end >= start) break;
    p = end + 1;
  }
  let nameAt = start + count * 24;
  if (nameAt > buf.length) return null;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const at = start + i * 24;
    const end = buf.indexOf(0, nameAt);
    if (end < 0) return null;
    const nameLen = end - nameAt;
    const rawName = buf.toString('latin1', nameAt, end);
    nameAt = end + 1;
    if (!nameLen || nameLen > 512) continue;
    const vpath = rawName.replaceAll('\\', '/').toLowerCase();
    if (!vpath || CONTROL_CHARS_RE.test(vpath)) continue;
    const method = buf[at];
    const treIdx = buf.readUInt16LE(at + 2);
    const offset = buf.readUInt32LE(at + 12);
    const length = buf.readUInt32LE(at + 16);
    const rawPacked = buf.readUInt32LE(at + 20);
    if (length === 0) {
      const archiveName = treIdx < treNames.length ? treNames[treIdx] : '';
      entries.push({ path: vpath, archiveName, deleted: true, length: 0, offset: 0, method: 0, packed: 0 });
      continue;
    }
    if (treIdx >= treNames.length) continue;
    const archiveName = treNames[treIdx];
    if (!archiveName || (method !== 0 && method !== 2)) continue;
    const packed = method === 0 ? length : (rawPacked || length);
    if (length > MAX_MEMBER_BYTES || packed < 1 || packed > MAX_MEMBER_BYTES) continue;
    entries.push({ path: vpath, archiveName, deleted: false, length, offset, method, packed });
  }
  return { tocName, entries };
}

function resolveTocPriority(tocName, sku, activeSkuPriorities, skuPriorities, maxSearchPriority) {
  const prio = activeSkuPriorities.has(tocName)
    ? activeSkuPriorities.get(tocName)
    : (skuPriorities.has(tocName) ? undefined : sku);
  if (prio === undefined) return undefined;
  if (maxSearchPriority !== null && prio > maxSearchPriority) return undefined;
  return prio;
}

function parseTocWinners(parsedTocs, activeSkuPriorities, skuPriorities, maxSearchPriority, mountedStockTrees = []) {
  const winners = new Map();
  const layers = [];
  for (const toc of parsedTocs) {
    const prio = resolveTocPriority(toc.tocName, toc.sku, activeSkuPriorities, skuPriorities, maxSearchPriority);
    if (prio === undefined) continue;
    layers.push({ prio, kind: 0, name: toc.tocName, entries: toc.entries });
  }
  for (const { prio, info } of mountedStockTrees) {
    layers.push({ prio, kind: 1, name: info.archive.toLowerCase(), entries: info.entries });
  }
  layers.sort((a, b) => a.prio - b.prio || a.kind - b.kind || compareAscii(a.name, b.name));
  for (const layer of layers) {
    for (const e of layer.entries) {
      if (e.deleted) winners.delete(e.path);
      else winners.set(e.path, layer.kind === 0 ? e.archiveName : layer.name);
    }
  }
  return winners;
}

function listTreFiles(dirPath, label) {
  const names = readdirSync(dirPath, { withFileTypes: true })
    .filter(d => d.name.toLowerCase().endsWith('.tre'))
    .map(d => d.name)
    .sort(compareAscii);
  const paths = [];
  for (const fn of names) {
    const full = join(dirPath, fn);
    const st = lstatSync(full, { bigint: true });
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`${label} archive ${fn} must be a regular file without symlinks`);
    }
    paths.push(full);
  }
  return paths;
}

function extBucket(virtualPath) {
  const ext = extname(virtualPath).toLowerCase();
  return ext || '(no-ext)';
}

export async function checkHdStockOverlap(options) {
  const stockDir = assertRealDirectory(options.stockDir, '--stock-dir');
  let hdPaths;
  if (options.hdDir) {
    hdPaths = listTreFiles(assertRealDirectory(options.hdDir, '--hd-dir'), '--hd-dir');
  } else {
    const seenAbs = new Set();
    const seenNodes = new Set();
    const unique = [];
    for (const p of options.packs) {
      const { abs, st } = assertRealFile(p, basename(p));
      const key = nodeKey(st);
      if (seenAbs.has(abs) || seenNodes.has(key)) continue;
      seenAbs.add(abs);
      seenNodes.add(key);
      unique.push(abs);
    }
    hdPaths = unique.sort(compareAscii);
  }

  if (hdPaths.length === 0) throw new Error('No HD .tre archives found to check');

  const hdArchives = hdPaths.map(p => readTre5Entries(p));
  const hdNodes = new Set(hdArchives.map(a => a.node));
  const nameCounts = new Map();
  for (const hd of hdArchives) {
    nameCounts.set(hd.archive, (nameCounts.get(hd.archive) ?? 0) + 1);
  }
  const usedLabels = new Set(hdArchives.filter(hd => nameCounts.get(hd.archive) === 1).map(hd => hd.archive));
  const seenCounts = new Map();
  for (const hd of hdArchives) {
    hd.fileName = hd.archive;
    if (nameCounts.get(hd.fileName) > 1) {
      let idx = (seenCounts.get(hd.fileName) ?? 0) + 1;
      let label = `${hd.fileName}#${idx}`;
      while (usedLabels.has(label)) {
        idx++;
        label = `${hd.fileName}#${idx}`;
      }
      seenCounts.set(hd.fileName, idx);
      usedLabels.add(label);
      hd.archive = label;
    }
  }

  const includePrefixes = options.includeStockPrefixes ?? [];
  const stockPaths = listTreFiles(stockDir, '--stock-dir').filter(p => {
    const bn = basename(p);
    const low = bn.toLowerCase();
    if (!options.includeAllStock && DEFAULT_EXCLUDED_STOCK.test(bn)) {
      if (!includePrefixes.some(pfx => low.startsWith(pfx))) return false;
    }
    return true;
  });

  const hdPathLens = new Map();
  for (const hd of hdArchives) {
    for (const entry of hd.entries) {
      if (entry.deleted) continue;
      let lens = hdPathLens.get(entry.path);
      if (!lens) {
        lens = new Set();
        hdPathLens.set(entry.path, lens);
      }
      lens.add(entry.length);
    }
  }

  const stockIndex = new Map();
  const stockArchives = [];
  const stockArchivesByName = new Map();
  let stockArchivesScanned = 0;
  for (const p of stockPaths) {
    const { st } = assertRealFile(p, basename(p));
    if (hdNodes.has(nodeKey(st))) continue; // never self-match when --stock-dir === --hd-dir
    const info = readTre5Entries(p, { allowTre6: true, pathFilter: hdPathLens });
    stockArchivesScanned++;
    stockArchives.push(info);
    stockArchivesByName.set(info.archive.toLowerCase(), info);
    if (info.format !== 'tre5') continue;
    for (const entry of info.entries) {
      if (entry.deleted) continue;
      const lens = hdPathLens.get(entry.path);
      if (!lens || !lens.has(entry.length)) continue;
      let list = stockIndex.get(entry.path);
      if (!list) {
        list = [];
        stockIndex.set(entry.path, list);
      }
      list.push({ info, entry, sha256: null });
    }
  }

  const parsedTocs = [];
  for (let sku = 0; sku <= 3; sku++) {
    const tocName = `sku${sku}_client.toc`;
    const tocPath = join(stockDir, tocName);
    if (!lstatSync(tocPath, { throwIfNoEntry: false, bigint: true })) continue;
    const parsed = parseTocFile(tocPath, tocName);
    if (parsed) parsedTocs.push({ sku, ...parsed });
  }
  const seenTre6Keys = new Set();
  for (const { entries } of parsedTocs) {
    for (const e of entries) {
      if (e.deleted) continue;
      const lens = hdPathLens.get(e.path);
      if (!lens || !lens.has(e.length)) continue;
      const info = stockArchivesByName.get(e.archiveName);
      if (!info || info.format !== 'tre6') continue;
      if (e.offset < 36 || BigInt(e.offset) + BigInt(e.packed) > BigInt(info.bytes)) continue;
      const dedupKey = `${info.node}\0${e.path}\0${e.offset}\0${e.length}\0${e.packed}\0${e.method}`;
      if (seenTre6Keys.has(dedupKey)) continue;
      seenTre6Keys.add(dedupKey);
      const entry = {
        path: e.path,
        deleted: false,
        length: e.length,
        offset: e.offset,
        method: e.method,
        packed: e.packed,
      };
      info.entries.push(entry);
      let list = stockIndex.get(entry.path);
      if (!list) {
        list = [];
        stockIndex.set(entry.path, list);
      }
      list.push({ info, entry, sha256: null });
    }
  }

  let activeWinners = null;
  let loadOrderIssues = [];
  if (options.checkLoadOrder) {
    const {
      priorities,
      activePriorities,
      skuPriorities,
      activeSkuPriorities,
      maxSearchPriority,
    } = parseSharedFilePriorities(stockDir);
    let maxStockPrio = -1;
    const mountedStockTrees = [];
    for (const info of stockArchives) {
      const prio = activePriorities.get(info.archive.toLowerCase());
      if (prio !== undefined) {
        if (prio > maxStockPrio) maxStockPrio = prio;
        mountedStockTrees.push({ prio, info });
      }
    }
    for (const prio of activeSkuPriorities.values()) {
      if (prio > maxStockPrio) maxStockPrio = prio;
    }
    for (const toc of parsedTocs) {
      const prio = resolveTocPriority(toc.tocName, toc.sku, activeSkuPriorities, skuPriorities, maxSearchPriority);
      if (prio !== undefined && prio > maxStockPrio) maxStockPrio = prio;
    }
    activeWinners = parseTocWinners(parsedTocs, activeSkuPriorities, skuPriorities, maxSearchPriority, mountedStockTrees);
    for (const hd of hdArchives) {
      const nameLower = hd.fileName.toLowerCase();
      const maxPrio = priorities.get(nameLower);
      const activePrio = activePriorities.get(nameLower);
      if (maxPrio !== undefined && maxSearchPriority !== null && maxPrio > maxSearchPriority) {
        loadOrderIssues.push({
          hdArchive: hd.archive,
          hdPriority: maxPrio,
          maxSearchPriority,
          reason: 'hd_priority_exceeds_max_search_priority',
        });
      } else if (activePrio !== undefined && maxStockPrio >= 0 && activePrio <= maxStockPrio) {
        loadOrderIssues.push({
          hdArchive: hd.archive,
          hdPriority: activePrio,
          maxStockPriority: maxStockPrio,
          reason: 'hd_priority_not_above_stock',
        });
      }
    }
  }

  const findings = [];
  const byArchiveMap = new Map();
  const byExtMap = new Map();
  let hdMembersScanned = 0;
  let overlapCount = 0;
  let strictSameLengthCount = 0;

  for (const hd of hdArchives) {
    let archOverlaps = 0;
    let archOverlapBytes = 0;
    let archMembers = 0;
    for (const entry of hd.entries) {
      if (entry.deleted) continue;
      hdMembersScanned++;
      archMembers++;
      const cands = stockIndex.get(entry.path);
      if (!cands) continue;
      const sameLen = cands.filter(c => c.entry.length === entry.length);
      if (sameLen.length === 0) continue;

      const winnerArchive = activeWinners?.get(entry.path);
      const orderedSameLen = winnerArchive && sameLen.length > 1
        ? [
            ...sameLen.filter(c => c.info.archive.toLowerCase() === winnerArchive),
            ...sameLen.filter(c => c.info.archive.toLowerCase() !== winnerArchive),
          ]
        : sameLen;
      const hdHash = await hashMember(hd, entry);
      let matched = null;
      for (const cand of orderedSameLen) {
        if (cand.sha256 === null) {
          cand.sha256 = await hashMember(cand.info, cand.entry);
        }
        if (cand.sha256 === hdHash) {
          matched = cand;
          break;
        }
      }

      if (matched || options.strictSameLength) {
        const chosen = matched ?? orderedSameLen[0];
        const reason = matched ? 'identical_bytes' : 'same_length_diff_bytes';
        if (matched) overlapCount++;
        else strictSameLengthCount++;
        archOverlaps++;
        archOverlapBytes += entry.length;
        const ext = extBucket(entry.path);
        const extRow = byExtMap.get(ext) ?? { extension: ext, count: 0, bytes: 0 };
        extRow.count++;
        extRow.bytes += entry.length;
        byExtMap.set(ext, extRow);

        const finding = {
          hdArchive: hd.archive,
          stockArchive: chosen.info.archive,
          virtualPath: entry.path,
          extension: ext,
          bytes: entry.length,
          sha256: hdHash,
          reason,
        };
        if (activeWinners) {
          finding.isActiveStockWinner = activeWinners.get(entry.path) === chosen.info.archive.toLowerCase();
        }
        findings.push(finding);
      }
    }
    byArchiveMap.set(hd.archive, {
      archive: hd.archive,
      members: archMembers,
      overlaps: archOverlaps,
      overlapBytes: archOverlapBytes,
    });
  }

  findings.sort((a, b) => compareAscii(a.hdArchive, b.hdArchive) || compareAscii(a.virtualPath, b.virtualPath));
  const byArchive = [...byArchiveMap.values()].sort((a, b) => compareAscii(a.archive, b.archive));
  const byExtension = [...byExtMap.values()].sort((a, b) => b.count - a.count || compareAscii(a.extension, b.extension));
  const ok = findings.length === 0 && loadOrderIssues.length === 0;

  return {
    ok,
    stockArchivesScanned,
    hdArchivesScanned: hdArchives.length,
    hdMembersScanned,
    overlapCount,
    strictSameLengthCount,
    byArchive,
    byExtension,
    loadOrderIssues,
    findings,
  };
}

export function formatTextReport(report) {
  const lines = [
    `check-hd-stock-overlap: ${report.ok ? 'PASS' : 'FAIL'} ` +
      `(stock=${report.stockArchivesScanned}, hd=${report.hdArchivesScanned}, ` +
      `members=${report.hdMembersScanned}, overlaps=${report.overlapCount}` +
      (report.strictSameLengthCount ? `, sameLenDiff=${report.strictSameLengthCount}` : '') +
      (report.loadOrderIssues.length ? `, loadOrderIssues=${report.loadOrderIssues.length}` : '') + ')',
  ];
  for (const row of report.byArchive) {
    lines.push(`  [${redactSecrets(row.archive)}] members=${row.members} overlaps=${row.overlaps} bytes=${row.overlapBytes}`);
  }
  if (report.byExtension.length) {
    lines.push('  By extension: ' + report.byExtension.map(e => `${redactSecrets(e.extension)}:${e.count}`).join(', '));
  }
  for (const issue of report.loadOrderIssues) {
    const hdName = redactSecrets(issue.hdArchive);
    if (issue.reason === 'hd_priority_exceeds_max_search_priority') {
      lines.push(`  LOAD-ORDER: ${hdName} priority ${issue.hdPriority} > maxSearchPriority ${issue.maxSearchPriority}`);
    } else {
      lines.push(`  LOAD-ORDER: ${hdName} priority ${issue.hdPriority} <= stock ${issue.maxStockPriority}`);
    }
  }
  for (const f of report.findings.slice(0, 20)) {
    const winTag = f.isActiveStockWinner === undefined ? '' : f.isActiveStockWinner ? ' [winner]' : ' [older]';
    lines.push(`  ${redactSecrets(f.reason)}: ${redactSecrets(f.hdArchive)} :: ${redactSecrets(f.virtualPath)} ` +
      `(${f.bytes} B, matches ${redactSecrets(f.stockArchive)}${winTag})`);
  }
  if (report.findings.length > 20) {
    lines.push(`  ... and ${report.findings.length - 20} more finding(s)`);
  }
  return lines.join('\n') + '\n';
}

export async function main(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr }) {
  let opts;
  try {
    opts = parseArgs(argv);
    if (opts.help) {
      io.stdout.write(USAGE);
      return 0;
    }
    const report = await checkHdStockOverlap(opts);
    if (opts.json) io.stdout.write(JSON.stringify(report, null, 2) + '\n');
    else io.stdout.write(formatTextReport(report));
    return report.ok ? 0 : 1;
  } catch (err) {
    const msg = redactSecrets(err?.message ?? err);
    if (opts?.json) io.stdout.write(JSON.stringify({ ok: false, error: msg }, null, 2) + '\n');
    else io.stderr.write(`check-hd-stock-overlap: ${msg}\n`);
    return err instanceof UsageError ? 2 : 1;
  }
}

const isMain = import.meta.main ?? (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  main().then(code => { process.exitCode = code; }, err => {
    process.stderr.write(`check-hd-stock-overlap: ${redactSecrets(err?.message ?? err)}\n`);
    process.exitCode = 1;
  });
}
