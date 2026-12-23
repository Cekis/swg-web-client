#!/usr/bin/env node
// Explicit offline installer. No network code is imported by the gateway.
import { constants as fs, lstatSync, realpathSync } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, realpath, rename, statfs, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { earlierRelease, release } from '../lib/hd-release.js';
import { libraryFile, openLibrary, sameRealPath, selection, stamp, verifyArchive } from '../lib/hd-library.js';
import { parseUniqueJson } from '../lib/native-artwork.js';

const repository = 'https://github.com/Akilleez-QA/swg-web-client/releases/download/';
const formatArchives = (count, label='archive') => count+' '+label+(count===1?'':'s');
const formatSize = n => n >= 2**30 ? (n / 2**30).toFixed(2)+' GiB'
  : n >= 2**20 ? (n / 2**20).toFixed(2)+' MiB'
  : n >= 2**10 ? (n / 2**10).toFixed(2)+' KiB'
  : n+' B';
const stat = async path => lstat(path,{bigint:true}).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
const regular = (s, max) => s?.isFile() && s.nlink === 1n && s.size <= BigInt(max);
import { unlinkSync } from 'node:fs';
const writeHandle = fs.O_CREAT | fs.O_WRONLY | fs.O_NOFOLLOW | (fs.O_NONBLOCK ?? 0);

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

// Never print a signed mirror URL or forward credentials on a redirect.
function secure(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.href.includes('#')) return u;
  } catch {}
  throw Error('Use an HTTPS URL without a username, password or fragment.');
}
export function remoteFor({mirror, links, tier, catalog = release}, name) {
  if (links) {
    if (!Object.hasOwn(links,name)) throw Error('Missing download link for '+name);
    return secure(links[name]);
  }
  const tag = tier === 'starter' && catalog.starterTag || catalog.tag;
  const root = secure(mirror ?? (repository + tag + '/'));
  if (root.search) throw Error('Use --links for signed URLs.');
  if (!root.pathname.endsWith('/')) root.pathname += '/';
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(name) || name === '.' || name === '..')
    throw Error('Invalid archive name.');
  const url = new URL(name,root);
  if (url.origin !== root.origin || url.pathname !== root.pathname + name || url.search || url.hash)
    throw Error('Invalid archive name.');
  return url;
}

async function responseFor(url, offset, fetcher, signal) {
  const headers = {'Accept-Encoding':'identity'};
  if (offset) headers.Range = 'bytes='+offset+'-';
  for (let i=0; i<6; i++) {
    const response = await fetcher(url,{headers, signal, redirect:'manual', credentials:'omit'});
    if (response.redirected) {
      await response.body?.cancel().catch(() => {});
      throw Error('Download redirect failed.');
    }
    if (![301,302,303,307,308].includes(response.status)) {
      if (response.url) {
        try { secure(response.url); }
        catch (error) {
          await response.body?.cancel().catch(() => {});
          throw error;
        }
      }
      return response;
    }
    await response.body?.cancel().catch(() => {});
    const location = response.headers.get('location');
    if (!location) break;
    url = secure(new URL(location,url));
  }
  throw Error('Download redirect failed.');
}

// Only resume a prefix inside a digest-specific temporary file. If a server
// ignores Range, restart at byte zero. Verify the entire file before linking.
async function receive(temp, row, url, fetcher, log) {
  const prior = await stat(temp);
  if (prior && (!regular(prior,row.bytes) || prior.nlink !== 1n)) throw Error('Unexpected partial file for '+row.name);
  const offset = prior ? Number(prior.size) : 0;
  if (offset === row.bytes) return;
  const stop = new AbortController();
  let timer;
  function reset() {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(),90000);
    timer.unref();
  }
  reset();
  let handle, response;
  let hasError = false;
  try {
    response = await responseFor(url,offset,fetcher,stop.signal);
    const {status, headers} = response;
    const start = status === 206 ? offset : 0;
    if (![200,206].includes(status)) throw Error('Server returned HTTP '+status+'.');
    if (status === 206 && (!offset || headers.get('content-range') !== 'bytes '+start+'-'+(row.bytes-1)+'/'+row.bytes))
      throw Error('Invalid resume offset.');
    const length = headers.get('content-length');
    if ((length !== null && (!/^\d+$/.test(length) || BigInt(length) !== BigInt(row.bytes-start))) ||
        ![null,'identity'].includes(headers.get('content-encoding'))) throw Error('Unexpected archive size or encoding.');
    if (!response.body) throw Error('Empty download body.');
    handle = await open(temp, writeHandle | (prior ? 0 : fs.O_EXCL),0o600);
    const target = await handle.stat({bigint:true});
    if (!target.isFile() || target.nlink !== 1n || (prior && stamp(target)!==stamp(prior)))
      throw Error('Partial file changed.');
    if (!start && offset) await handle.truncate(0);
    let pos = start, last = 0;
    for await (const block of response.body) {
      reset();
      if (!(block instanceof Uint8Array)) throw Error('Unexpected download chunk.');
      if (pos+block.byteLength > row.bytes) throw Error('Download exceeds declared size.');
      let n=0;
      while (n<block.byteLength) {
        const {bytesWritten} = await handle.write(block,n,block.byteLength-n,pos);
        if (!bytesWritten) throw Error('Cannot write archive.');
        pos += bytesWritten;
        n += bytesWritten;
      }
      if (Date.now()-last > 10000 || pos === row.bytes) {
        log(row.name+'  '+Math.floor(100*pos/row.bytes)+'%  '+formatSize(pos)+' / '+formatSize(row.bytes));
        last = Date.now();
      }
    }
    if (pos !== row.bytes) throw Error('Incomplete download.');
    await handle.sync();
  } catch (error) {
    hasError = true;
    throw error;
  } finally {
    clearTimeout(timer);
    stop.abort();
    let closeError;
    if (handle) {
      try { await handle.close(); }
      catch (error) { closeError = error; }
    }
    if (response?.body && !response.body.locked) await response.body.cancel().catch(()=>{});
    if (closeError && !hasError) throw closeError;
  }
}

const noLink = code => ['EXDEV','EPERM','EACCES','ENOTSUP','EOPNOTSUPP','ENOSYS','EINVAL','UNKNOWN'].includes(code);
const postCreateCopyError = code => ['ENOSPC','EDQUOT','EIO','EFBIG','EPIPE','EREMOTEIO'].includes(code);

// exFAT and some Windows/network drives cannot publish a verified partial
// with a hard link. Use a private probe only if that affects the decision.
async function supportsLinks(root, tempFiles) {
  const source = join(root,'.swg-link-'+randomUUID());
  const target = source+'.tmp';
  let linked = false;
  let hasError = false;
  tempFiles?.add(source);
  await writeFile(source,'',{flag:'wx',mode:0o600});
  try {
    try { tempFiles?.add(target); await link(source,target); linked = true; }
    catch (error) {
      tempFiles?.delete(target);
      if (noLink(error.code)) return false;
      throw error;
    }
    await unlink(target);
    tempFiles?.delete(target);
    linked = false;
    return true;
  } catch (error) {
    hasError = true;
    throw error;
  } finally {
    if (linked) await unlink(target).catch(error => { if (error.code !== 'ENOENT' && !hasError) throw error; });
    tempFiles?.delete(target);
    await unlink(source).catch(error => { if (error.code !== 'ENOENT' && !hasError) throw error; });
    tempFiles?.delete(source);
  }
}

// A completed partial costs no bandwidth but may still need a second slot
// on disk. The copy is released before downloading the next archive.
export function downloadSpace(pending,block) {
  if (typeof block !== 'bigint' || block <= 0n) throw Error('Invalid filesystem block size.');
  const blocks = n => (BigInt(n)+block-1n)/block;
  let download = 0n, growth = 0n, peak = 0n;
  for (const {bytes,offset} of pending) {
    if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(offset) || bytes < 0 || offset < 0 || offset > bytes)
      throw Error('Invalid download space entry.');
    download += BigInt(bytes)-BigInt(offset);
    growth += blocks(bytes)-blocks(offset);
    const copying = growth+blocks(bytes);
    if (copying>peak) peak=copying;
  }
  return {download: download <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(download) : download, growth:growth*block, peak:peak*block};
}

async function acquire(root, row, options, seen) {
  const path = join(root, row.name), existing = await stat(path);
  if (existing) {
    if (!regular(existing,row.bytes) || existing.size !== BigInt(row.bytes))
      throw Error('Incorrect local file. Move '+row.name+' out of the library and retry.');
    try { return verifyArchive(path,row,seen); }
    catch { throw Error('Could not verify '+row.name+'. Move the damaged file aside and retry.'); }
  }
  if (options.local) throw Error('Missing local archive '+row.name);
  const temp = join(root,'.swg-hd-'+row.sha256+'.part');
  const part = await stat(temp);
  if (part && (!regular(part,row.bytes) || part.nlink !== 1n))
    throw Error('Move the unexpected partial file aside and retry. File '+basename(temp));
  const url = remoteFor(options,row.name);
  for (let attempt=1; attempt<=3; attempt++) {
    try {
      await receive(temp,row,url,options.fetcher,options.log);
      break;
    } catch (error) {
      // Redact all system/fetch errors, which may contain private URLs.
      const status = /^Server returned HTTP \d+\.$/.test(error?.message ?? '') ? error.message : '';
      if (attempt === 3 || /HTTP (?:40[0134]|410)\./.test(status) || error?.code === 'ENOSPC')
        throw Error('Could not finish '+row.name+'. '+status+' Check the source and disk space, then rerun to resume.');
      options.log('Retrying '+row.name+'…');
      await options.retry(1000 * attempt);
    }
  }
  let verified;
  try { verified = verifyArchive(temp,row,seen); }
  catch (error) {
    // Retain an invalid download for diagnosis without blocking the next try.
    const s = await stat(temp);
    if (regular(s,row.bytes) && s.nlink === 1n) await rename(temp,temp+'.bad-'+randomUUID());
    throw error;
  }
  const after = await stat(temp);
  if (!after || stamp(after) !== verified) throw Error('Verified download changed.');
  // A no-replace link cannot clobber a game file even if another install won.
  let copied = false;
  try { await link(temp,path); }
  catch (error) {
    if (!noLink(error.code)) throw error;
    const beforeCopy = await stat(path);
    try { await copyFile(temp,path,fs.COPYFILE_EXCL); }
    catch (copyError) {
      if (!beforeCopy && postCreateCopyError(copyError?.code)) {
        try {
          if (assertRealParent(path, 'Unexpected file at archive path.')) {
            const partial = await stat(path);
            if (regular(partial,row.bytes) && partial.size < BigInt(row.bytes)) await unlink(path);
          }
        } catch (cleanupError) {
          if (cleanupError?.name === 'ReferenceError' || cleanupError?.name === 'TypeError') throw cleanupError;
        }
      }
      throw copyError;
    }
    copied = true;
  }
  if (copied) {
    let copyStamp;
    try { copyStamp = verifyArchive(path,row); }
    catch (verifyError) {
      try {
        if (assertRealParent(path, 'Unexpected file at archive path.')) {
          const corrupt = await stat(path);
          if (regular(corrupt,row.bytes)) await unlink(path);
        }
      } catch (cleanupError) {
        if (cleanupError?.name === 'ReferenceError' || cleanupError?.name === 'TypeError') throw cleanupError;
      }
      throw verifyError;
    }
    await unlink(temp);
    return copyStamp;
  }
  await unlink(temp);
  const final = await stat(path);
  // Linking and unlinking change ctime. Device, inode, size and mtime must match.
  if (!regular(final,row.bytes) || final.nlink !== 1n || stamp(final).split(':').slice(0,4).join(':') !== verified.split(':').slice(0,4).join(':'))
    throw Error('Archive changed during installation.');
  return stamp(final);
}

function assertRealParent(file, errorMessage, optional = false) {
  const abs = resolve(file);
  let dir = dirname(abs);
  for (;;) {
    let realDir;
    try { realDir = realpathSync.native(dir); }
    catch (error) {
      if (optional && error.code === 'ENOENT') {
        let entry;
        try { entry = lstatSync(dir, { throwIfNoEntry: false }); }
        catch { throw Error(errorMessage); }
        if (entry) throw Error(errorMessage);
        const up = dirname(dir);
        if (up === dir) throw Error(errorMessage);
        dir = up;
        continue;
      }
      throw Error(errorMessage);
    }
    if (!sameRealPath(dir, realDir)) throw Error(errorMessage);
    let entry;
    try { entry = lstatSync(dir, { throwIfNoEntry: false }); }
    catch { throw Error(errorMessage); }
    if (!entry?.isDirectory()) throw Error(errorMessage);
    return dir === dirname(abs);
  }
}

async function readRegularFile(file, max, errorMessage, optional = false) {
  if (!assertRealParent(file, errorMessage, optional)) return;
  const prior = await stat(file);
  if (!prior) {
    if (optional) return;
    throw Error(errorMessage);
  }
  if (!regular(prior, max)) throw Error(errorMessage);
  let handle;
  try {
    handle = await open(file, fs.O_RDONLY | fs.O_NOFOLLOW | (fs.O_NONBLOCK ?? 0));
    const current = await handle.stat({bigint:true});
    if (!regular(current, max) || stamp(current) !== stamp(prior)) throw Error(errorMessage);
    const buf = Buffer.allocUnsafe(max + 1);
    let total = 0;
    while (total <= max) {
      const { bytesRead } = await handle.read(buf, total, buf.length - total, total);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > max) throw Error(errorMessage);
    const after = await handle.stat({bigint:true});
    const pathAfter = await stat(file);
    if (!pathAfter || !regular(after, max) || stamp(after) !== stamp(current) || stamp(pathAfter) !== stamp(current))
      throw Error(errorMessage);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf.subarray(0, total));
    } catch {
      throw Error(errorMessage);
    }
    return {text, identity:stamp(current)};
  } catch (error) {
    if (optional && error.code === 'ENOENT') return;
    if (['ELOOP','EISDIR','EINVAL'].includes(error.code)) throw Error(errorMessage);
    throw error;
  } finally {
    await handle?.close();
  }
}

async function readSettings(file) {
  const loaded = await readRegularFile(file, 65536, 'Unexpected file at HD settings path.', true);
  if (!loaded) return;
  let data;
  try { data = parseUniqueJson(loaded.text); }
  catch (error) {
    if (error instanceof SyntaxError) throw error;
    throw Error('Not an HD settings file. Refusing to replace or detach it.');
  }
  if (data?.version !== 1 || !['starter','core','full'].includes(data.tier) ||
      typeof data.id !== 'string' || !/^[0-9a-f]{64}$/.test(data.id) ||
      typeof data.root !== 'string' || data.root.includes('\0') || !isAbsolute(data.root) ||
      !Array.isArray(data.stamps) || !data.stamps.length || data.stamps.length>128 ||
      !data.stamps.every(v=>typeof v==='string' && /^-?\d+(?::-?\d+){4}$/.test(v)) ||
      Object.keys(data).some(key=>!['version','tier','id','root','stamps'].includes(key)))
    throw Error('Not an HD settings file. Refusing to replace or detach it.');
  return {data, identity:loaded.identity};
}

async function activate(file,receipt,catalog,previous,tempFiles) {
  const temp = file+'.'+randomUUID()+'.tmp';
  tempFiles?.add(temp);
  let handle;
  let hasError = false;
  try {
    assertRealParent(file, 'Unexpected file at HD settings path.');
    handle = await open(temp,'wx',0o600);
    await handle.writeFile(JSON.stringify(receipt,null,2)+'\n');
    await handle.sync();
    await handle.close();
    handle = undefined;
    const library = openLibrary(temp,catalog);
    if (library.check()) throw Error('Library changed during verification.');
    if ((await readSettings(file))?.identity !== previous)
      throw Error('HD settings changed during this installation. Retry when the other installer has finished.');
    await rename(temp,file);
    tempFiles?.delete(temp);
    return library.status;
  } catch (error) {
    hasError = true;
    throw error;
  } finally {
    let closeError;
    if (handle) {
      try { await handle.close(); }
      catch (error) { closeError = error; }
    }
    try { await unlink(temp).catch(error=>{if(error.code!=='ENOENT'&&!hasError)throw error;}); }
    finally { tempFiles?.delete(temp); }
    if (closeError && !hasError) throw closeError;
  }
}

export async function install(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('Use absolute local paths.');
  const {tier, root: rawRoot, file = libraryFile, local = false, mirror, links,
    fetcher = fetch, log = console.log, retry = delay, catalog = release} = options;
  let root = rawRoot;
  let wanted = selection(tier,catalog);
  if (typeof file !== 'string' || file.includes('\0') || !isAbsolute(file) ||
      typeof root !== 'string' || root.includes('\0') || !isAbsolute(root)) throw Error('Use absolute local paths.');
  if (Number(local)+Number(mirror!==undefined)+Number(links!==undefined)>1)
    throw Error('Choose one source.');
  const tempFiles = new Set();
  const onSignal = signal => {
    for (const p of tempFiles) {
      try { unlinkSync(p); } catch {}
    }
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
  // Check the intended destination and settings directory before spending bandwidth.
  const previous = (await readSettings(file))?.identity;
  const probe = file+'.'+randomUUID()+'.tmp';
  tempFiles.add(probe);
  let probeError = false;
  try {
    await writeFile(probe,'',{flag:'wx',mode:0o600});
  } catch (error) {
    probeError = true;
    throw error;
  } finally {
    await unlink(probe).catch(error => { if (error.code !== 'ENOENT' && !probeError) throw error; });
    tempFiles.delete(probe);
  }
  if (!local && !await stat(root)) await mkdir(root,{recursive:true,mode:0o700});
  root = await realpath(root);
  if (!(await stat(root))?.isDirectory()) throw Error('Library folder not found.');
  // Core as it was before two packs were replaced is as good.
  if (catalog === release && !await stat(join(root,'akilleez_hd_core_tex_30.tre')) &&
      await stat(join(root,'akilleez_hd_core_tex_10.tre')) && await stat(join(root,'akilleez_hd_core_tex_12.tre')))
    wanted = selection(tier,earlierRelease);
  const {rows, bytes, files, id} = wanted;
  const pending = [];
  for (const row of rows) {
    const present = await stat(join(root,row.name));
    if (present) {
      if (!regular(present,row.bytes) || present.size !== BigInt(row.bytes))
        throw Error('Unexpected archive. Move '+row.name+' aside and retry.');
      continue;
    }
    if (!local) remoteFor({tier,catalog,links,mirror},row.name);
    const partial = await stat(join(root,'.swg-hd-'+row.sha256+'.part'));
    if (partial && (!regular(partial,row.bytes) || partial.nlink !== 1n))
      throw Error('Check partial download .swg-hd-'+row.sha256+'.part');
    pending.push({bytes:row.bytes,offset:Number(partial?.size ?? 0),row});
  }
  // Ask for the last byte of each file first: some packs are no longer online, and that should show before 50 GB are here.
  if (!local && !mirror && !links && catalog === release) {
    const gone = (await Promise.all(pending.map(async ({row}) => {
      try {
        const response = await responseFor(remoteFor({tier,catalog},row.name),row.bytes-1,fetcher,AbortSignal.timeout(30000));
        await response.body?.cancel().catch(() => {});
        return [404,410].includes(response.status) && row.name;
      } catch { return false; }   // reported by the download itself
    }))).filter(Boolean);
    if (gone.length) throw Error('The '+tier+' pack is no longer online as a whole ('+gone[0]+(gone.length>1?' and '+(gone.length-1)+' more':'')+
      '). Turn on HD in the graphics options of the game, or use files you already have with --use FOLDER.');
  }
  log('Akilleez HD '+tier+' · '+formatArchives(rows.length)+' · '+files+' items · '+formatSize(bytes));
  if (!local && pending.length) {
    const {bavail,bsize} = await statfs(root,{bigint:true});
    const available = bavail*bsize;
    const {download,growth,peak} = downloadSpace(pending,bsize);
    log('To download  '+formatSize(Number(download))+' · Free space  '+formatSize(Number(available)));
    if (available < growth)
      throw Error('Not enough free space. The archives need '+formatSize(Number(growth-available))+' more on this drive.');
    if (available < peak && !await supportsLinks(root,tempFiles))
      throw Error('Not enough free space. This drive needs '+formatSize(Number(peak))+' free including temporary copies.');
  }
  const stamps = [], seen = new Set();
  let complete=0;
  for (const row of rows) {
    log('['+(stamps.length+1)+'/'+rows.length+'] '+row.name);
    stamps.push(await acquire(root,row,{tier,catalog,fetcher,mirror,links,retry,log,local},seen));
    complete+=row.bytes;
    if (rows.length>1) log('Verified  '+formatSize(complete)+' / '+formatSize(bytes)+'  '+Math.floor(100*complete/bytes)+'%');
  }
  return await activate(file,{version:1,tier,id,root,stamps},catalog,previous,tempFiles);
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}

const help = [
  'Akilleez HD artwork for the local web gateway',
  '  node tools/hd-library.mjs starter|core|full [--to FOLDER]',
  '  node tools/hd-library.mjs starter|core|full --use FOLDER',
  '  node tools/hd-library.mjs verify|status|detach',
  '  Optional download source  --mirror HTTPS_BASE or --links PRIVATE_JSON',
  'Use the same --to folder to reuse verified Core archives in Full.',
  'The game installation stays separate. Close the gateway before changing packs.',
].join('\n');

async function menu() {
  console.log('Akilleez HD Remaster\nClose the gateway before changing your artwork.');
  const modes = ['starter','core','full'];
  for (const [i,tier] of modes.entries()) {
    const {bytes,rows} = selection(tier);
    const details=['Preview scenes and selected material maps','Expanded textures and models','Core and the complete material packs'];
    console.log('  '+(i+1)+'   '+tier.padEnd(10)+formatSize(bytes)+'  '+formatArchives(rows.length,'TRE'));
    console.log('      '+details[i]);
  }
  console.log('  V   Verify files\n  I   Show installed library\n  D   Detach without deleting archives\n  Q   Quit');
  const prompt = createInterface({input:process.stdin,output:process.stdout});
  let args;
  try {
    const key = (await prompt.question('Select an option  ')).trim().toLowerCase();
    if (key === 'q' || !key) return;
    if (['i','v','d'].includes(key)) args = [{i:'status',v:'verify',d:'detach'}[key]];
    else {
      if (!['1','2','3'].includes(key)) throw Error('Choose 1, 2 or 3.');
      args = [modes[Number(key)-1]];
      const file = process.env.SWG_HD_LIBRARY ?? libraryFile;
      if (file === '') {
        console.log('HD library is disabled (SWG_HD_LIBRARY is empty).');
        return;
      }
      if (typeof file !== 'string' || file.includes('\0') || !isAbsolute(file)) throw Error('Use an absolute HD settings filename.');
      const selected = (await readSettings(file))?.data;
      if (selected) {
        console.log('Current selection  '+selected.tier+' · '+selected.root);
        console.log('Press A to download only missing files here. Other packs stay on disk.');
      }
      const choice = (await prompt.question('Download (Enter) or use existing files offline (U)  ')).trim().toLowerCase();
      if (selected && choice==='a') {
        if (!(await stat(selected.root))?.isDirectory() || !sameRealPath(selected.root, await realpath(selected.root)))
          throw Error('Library folder moved or disconnected. Choose a download folder instead.');
        args.push('--to',selected.root);
      } else {
        if (!['','u'].includes(choice)) throw Error(selected ? 'Choose Enter, U or A.' : 'Choose Enter or U.');
        const folder = (await prompt.question(choice ? 'Folder with existing TREs  ' :
          'Separate download folder (Enter for your profile)  ')).trim().replace(/^"(.*)"$/,'$1');
        if (choice && !folder) throw Error('Select a folder with the downloaded archives.');
        if (folder) args.push(choice ? '--use' : '--to', folder);
      }
    }
  } finally { prompt.close(); }
  return main(args);
}

async function main(args) {
  if (args.length === 1 && args[0] === '--menu') return menu();
  const strOpt = {type:'string', multiple:true};
  const {values,positionals} = parseArgs({args, allowPositionals:true, options:{
    to:strOpt, use:strOpt, mirror:strOpt, links:strOpt,
    help:{type:'boolean',short:'h'}
  }});
  if (values.help || (!positionals.length && !Object.keys(values).length)) {
    console.log(help);
    for (const tier of ['starter','core','full']) {
      const {rows,bytes} = selection(tier);
      console.log('  '+tier.padEnd(10)+formatSize(bytes)+'  '+formatArchives(rows.length,'TRE'));
    }
    return;
  }
  for (const key of ['to','use','mirror','links']) {
    if (values[key] && (values[key].length !== 1 || values[key][0].includes('\0'))) throw Error(help);
  }
  const to = values.to?.[0], use = values.use?.[0], mirror = values.mirror?.[0], linksPath = values.links?.[0];
  const [action] = positionals;
  if (positionals.length !== 1 || (to !== undefined && use !== undefined)) throw Error(help);
  const file = process.env.SWG_HD_LIBRARY ?? libraryFile;
  if (typeof file !== 'string' || file.includes('\0') || !isAbsolute(file)) throw Error('Set SWG_HD_LIBRARY to an absolute settings filename or unset it.');
  let result;
  if (['verify','status','detach'].includes(action)) {
    if (Object.keys(values).length) throw Error(help);
    const loaded = await readSettings(file);
    if (!loaded) {
      if (action === 'verify') throw Error('Install an HD library first.');
      console.log('No managed HD library selected.');
      return;
    }
    const {data} = loaded;
    if (action === 'detach') {
      await unlink(file);
      console.log('HD library detached. The archives remain in '+data.root);
      return;
    }
    if (action === 'status') {
      const current = openLibrary(file);
      if (!current) throw Error('Install an HD library first.');
      const {library,project,visuals,bytes} = current.status;
      console.log(library+' · '+formatArchives(project)+' · '+visuals+' items · '+formatSize(bytes)+'\n'+data.root);
      return;
    }
    result = await install({tier:data.tier,root:data.root,file,local:true});
  } else {
    const location = use ?? to ?? join(homedir(),'.swg-web-client',release.tag);
    if (!location.trim()) throw Error('Select a library folder.');
    let links;
    if (linksPath !== undefined) {
      const loaded = await readRegularFile(linksPath, 1024*1024, 'Invalid links file.');
      try { links = parseUniqueJson(loaded.text.replace(/^\uFEFF/,'')); }
      catch (error) {
        if (error instanceof SyntaxError) throw error;
        throw Error('Invalid links file.');
      }
      if (!links || typeof links !== 'object' || Array.isArray(links)) throw Error('Invalid links file.');
    }
    result = await install({tier:action,root:resolve(location),file,local:use!==undefined,
      mirror,links});
  }
  console.log('Verified '+formatArchives(result.project)+'. Restart the gateway and choose Akilleez HD Remaster.');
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
  main(process.argv.slice(2)).catch(error => {
    // JSON syntax errors can include a fragment of an expiring URL.
    console.error(error instanceof SyntaxError ? 'Invalid JSON input.' :
      ['ERR_PARSE_ARGS_UNKNOWN_OPTION', 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE'].includes(error?.code) ? help : redactSecrets(error?.message ?? 'HD library command failed.'));
    process.exitCode = 1;
  });
}
