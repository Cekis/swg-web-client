#!/usr/bin/env node
// Print a metadata-only selection from an installed HD release.
// node tools/index-release-artwork.mjs --library /absolute/receipt.json texture/panel.dds
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openLibrary } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { checkArtwork } from '../lib/native-artwork.js';

const member = /^(?:texture\/[a-z0-9_-]+\.dds|appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.msh)$/;
const maxFile = 4 * 1024 * 1024, maxTotal = 32 * 1024 * 1024;
const usage = 'Use --library ABSOLUTE_RECEIPT FILE [FILE ...]';

function safeText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try { return String(value); } catch { return '[unserializable]'; }
}

function redactSecrets(text) {
  const redactUrl = url => {
    const schemeEnd = url.indexOf('://') + 3;
    let rest = url.slice(schemeEnd);
    const slash = rest.search(/[/\\?#]/);
    const authority = slash >= 0 ? rest.slice(0, slash) : rest;
    const at = authority.lastIndexOf('@');
    if (at >= 0) rest = '[REDACTED]@' + rest.slice(at + 1);
    const qf = rest.search(/[?#]/);
    if (qf >= 0) rest = rest.slice(0, qf) + '[REDACTED]';
    return url.slice(0, schemeEnd) + rest;
  };
  return safeText(text)
    .replace(/(?:\x1b\]|\x9d)[^\x07\x1b\x9c\x9d]*(?:\x07|\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^\x1b\x90\x98\x9c\x9e\x9f]*(?:\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    .replace(/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]*)/gi, redactUrl)
    .replace(/(?<=--)([a-z][a-z0-9+.]*(?:-[a-z0-9+.]+)*:\/\/[^\s'"`<>]*)/gi, redactUrl)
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
    .replace(/(^|[\s'"`(\[\x7b<,;]|--)((?:token|access_token|api_key|apikey|client_secret|password|passwd|pwd|secret|sig|signature|jwt|session|security_token|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^\s&'"`<>#,;\])\x7d]+/gi, '$1$2[REDACTED]')
    .replace(/(file:\/\/)[^\s'"`<>)]+/gi, '$1[REDACTED]')
    .replace(/(,\s*[a-z]{2,16}\s+|->\s+)'(?:\/|[A-Za-z]:[\\/]|\\\\)(?:[^'\r\n]|'(?![\r\n]|$| -> '|[,;.)\]]))*(?:'|(?=\r|\n|$))/gi, "$1'[PATH]'")
    .replace(/(^|[\s'"`(\[\x7b<=,:;])(?:\/(?!\/)[^\s/'"`<>#,;\])\x7d]+(?:\/[^\s/'"`<>#,;\])\x7d]*)+|[A-Za-z]:[\\/][^\s'"`<>#,;\])\x7d]*|\\\\[^\s\\'"`<>#,;\])\x7d]+\\[^\s'"`<>#,;\])\x7d]*)/g, '$1[PATH]')
    .replace(/[\r\n]+/g, '');
}

// A test may supply a miniature catalog. The CLI always uses the shipped one.
export function indexReleaseArtwork(options, catalog = release) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error(usage);
  const { library, names } = options;
  if (typeof library !== 'string' || library.includes('\0') || !isAbsolute(library) ||
      !Array.isArray(names) || !names.length || names.length > 1024) throw Error(usage);
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) throw Error('Unexpected release tag.');
  if (new Set(names).size !== names.length ||
      Array.from(names).some(name => typeof name !== 'string' || name.length >= 260 || !member.test(name)))
    throw Error('Use unique lowercase texture DDS or appearance MSH paths.');
  const source = openLibrary(library, catalog);
  if (!source) throw Error('Missing HD library receipt.');
  const key = source.status?.library === 'starter' ? 'starterTag' : 'tag';
  const tag = catalog[key];
  if (tag !== release[key]) throw Error('Unexpected release tag.');

  let total = 0, stored = 0;
  const files = [...names].sort().map(name => {
    const info = source.memberInfo(name);
    if (!info) throw Error('Missing from the installed HD library: ' + name);
    const { archive, length: bytes, offset, packed, method } = info;
    if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(packed) ||
        !Number.isSafeInteger(offset) || offset < 36 ||
        bytes < 36 || bytes > maxFile || packed < 1 || packed > maxFile ||
        (total += bytes) > maxTotal || (stored += packed) > maxTotal)
      throw Error('Artwork budget exceeded at ' + name);
    const hit = source.read(name);
    if (!hit || hit.archive !== archive || !(hit.bytes instanceof Uint8Array) || hit.bytes.length !== bytes)
      throw Error('The HD library changed during indexing.');
    checkArtwork(name, hit.bytes);
    const sha256 = createHash('sha256').update(hit.bytes).digest('hex');
    return { name, bytes, sha256, archive, offset, packed, method };
  });
  if (source.check()) throw Error('The HD library changed during indexing.');
  const index = { version: 2, tag, files };
  if (Buffer.byteLength(JSON.stringify(index)) > 524288) throw Error('Artwork index too large.');
  return index;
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
  try {
    const { values, positionals } = parseArgs({
      options: { library: { type: 'string', multiple: true } }, allowPositionals: true,
    });
    if (values.library?.length !== 1) throw Error(usage);
    const index = indexReleaseArtwork({ library: values.library[0], names: positionals });
    process.stdout.write(JSON.stringify(index));
  } catch (error) {
    console.error(error?.code || error instanceof SyntaxError ? 'Could not read the release or its arguments.' : redactSecrets(error?.message ?? 'Could not read the release or its arguments.'));
    process.exitCode = 1;
  }
}
