#!/usr/bin/env node
// Replace the complete local artwork selection using exact installed HD names.
// node tools/stage-release-artwork.mjs --app DIR --library /absolute/receipt.json texture/panel.dds
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openLibrary } from '../lib/hd-library.js';
import { checkArtwork, parseArtwork } from '../lib/native-artwork.js';
import { cacheArtwork } from '../lib/native-artwork-store.js';

const member = /^(?:texture\/[a-z0-9_-]+\.dds|appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.msh)$/;
const maxFile = 4 * 1024 * 1024, maxTotal = 32 * 1024 * 1024;
const usage = 'Use --app DIR --library ABSOLUTE_RECEIPT FILE [FILE ...]';

function redactSecrets(text) {
  return String(text ?? '')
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
    .replace(/((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/((?:X-Api-Key|Api-Key)\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)=)[^&\s'"`<>#]+/gi, '$1[REDACTED]')
    .replace(/(^|[\s'"`(\[,;]|--)((?:token|access_token|api_key|apikey|client_secret|password|passwd|pwd|secret|sig|signature|jwt|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^\s&'"`<>#,;\])]+/gi, '$1$2[REDACTED]')
    .replace(/(file:\/\/)[^\s'"`<>)]+/gi, '$1[REDACTED]')
    .replace(/(,\s*[a-z]{2,16}\s+|->\s+)'(?:\/|[A-Za-z]:[\\/])(?:[^'\r\n]|'(?![\r\n]|$| -> '|[,;.)\]]))*(?:'|(?=\r|\n|$))/gi, "$1'[PATH]'");
}

// The CLI always uses the shipped release catalog. A test may supply a miniature catalog.
export async function stageReleaseArtwork(options, catalog) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error(usage);
  const { app, library, names } = options;
  if (typeof app !== 'string' || !app || app.includes('\0') ||
      typeof library !== 'string' || library.includes('\0') || !isAbsolute(library) ||
      !Array.isArray(names) || !names.length || names.length > 1024) throw Error(usage);
  if (new Set(names).size !== names.length ||
      Array.from(names).some(name => typeof name !== 'string' || name.length >= 260 || !member.test(name)))
    throw Error('Use unique lowercase texture DDS or appearance MSH paths.');

  const keys = [...names].sort();
  const contents = new Map();
  let manifest;
  // Take the active selection stamp before opening the library. The store verifies
  // it again under its publication lock. No virtual path is a filesystem destination.
  await cacheArtwork(app, () => {
    const source = openLibrary(library, catalog);
    if (!source) throw Error('Missing HD library receipt.');
    const files = [];
    let total = 0, stored = 0;
    for (const name of keys) {
      const info = source.memberInfo(name);
      if (!info) throw Error('Missing from the installed HD library: ' + name);
      const { archive, length: bytes, packed } = info;
      if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(packed) ||
          bytes < 36 || bytes > maxFile || packed < 1 || packed > maxFile ||
          (total += bytes) > maxTotal || (stored += packed) > maxTotal)
        throw Error('Artwork budget exceeded at ' + name);
      const hit = source.read(name);
      if (!hit || hit.archive !== archive || !(hit.bytes instanceof Uint8Array) || hit.bytes.length !== bytes)
        throw Error('The HD library changed while staging.');
      const data = hit.bytes;
      checkArtwork(name, data);
      const sha256 = createHash('sha256').update(data).digest('hex');
      contents.set(sha256, data);
      files.push({ name, bytes: data.length, sha256 });
    }
    if (source.check()) throw Error('The HD library changed while staging.');
    manifest = parseArtwork(JSON.stringify({ version: 1, files }));
    return manifest;
  }, row => contents.get(row.sha256));
  return manifest;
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
    const option = { type: 'string', multiple: true };
    const { values, positionals } = parseArgs({
      options: { app: option, library: option }, allowPositionals: true,
    });
    if (values.app?.length !== 1 || values.library?.length !== 1) throw Error(usage);
    const result = await stageReleaseArtwork({
      app: values.app[0], library: values.library[0], names: positionals,
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error?.code || error instanceof SyntaxError ? 'Could not read the release or its arguments.' : redactSecrets(error?.message ?? 'Could not read the release or its arguments.'));
    process.exitCode = 1;
  }
}
