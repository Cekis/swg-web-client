#!/usr/bin/env node
// Local publisher. Use a dedicated input tree, and keep it still during publication.
//   node tools/native-artwork.mjs stage --app DIR --from DIRECTORY
//   node tools/native-artwork.mjs status --app DIR
//   node tools/native-artwork.mjs clear --app DIR
// Clearing switches to an empty selection. Old blobs stay valid for readers.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearArtwork, stageArtwork, statusArtwork } from '../lib/native-artwork-store.js';

export { clearArtwork, stageArtwork, statusArtwork };

function safeText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try { return String(value); } catch { return '[unserializable]'; }
}

function redactSecrets(text) {
  return safeText(text)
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

function check(ok, message) {
  if (!ok) throw Error(message);
}

function main(rawArgs) {
  const usage = 'Use stage --app DIR --from DIRECTORY, clear --app DIR or status --app DIR';
  check(Array.isArray(rawArgs) && rawArgs.length > 0, usage);
  const [action, ...args] = rawArgs;
  check(action === 'stage' || action === 'status' || action === 'clear', usage);
  const opts = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    check((key === '--app' || (key === '--from' && action === 'stage')) &&
      !Object.hasOwn(opts, key.slice(2)) && typeof value === 'string' &&
      value.length > 0 && !value.includes('\0') && !value.startsWith('--'), usage);
    opts[key.slice(2)] = value;
  }
  check(opts.app && (action === 'stage' ? opts.from : true), usage);
  const run = action === 'clear' ? clearArtwork : action === 'stage' ? stageArtwork : statusArtwork;
  console.log(JSON.stringify(run(opts)));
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
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(redactSecrets(error?.message || (error instanceof Error ? error.name : error) || 'Artwork command failed.')); process.exitCode = 1; }
}
