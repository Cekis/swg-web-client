#!/usr/bin/env node
// Explicit offline installer. No network code is imported by the gateway.
import { constants as fs } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readFile, realpath, rename, statfs, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { release } from '../lib/hd-release.js';
import { libraryFile, openLibrary, riverbank, selection, stamp, verifyArchive } from '../lib/hd-library.js';

const repository = 'https://github.com/Akilleez-QA/swg-web-client/releases/download/';
const formatArchives = (count, label='archive') => count+' '+label+(count===1?'':'s');
const formatSize = n => n >= 2**30 ? (n / 2**30).toFixed(2)+' GiB'
  : n >= 2**20 ? (n / 2**20).toFixed(2)+' MiB'
  : n >= 2**10 ? (n / 2**10).toFixed(2)+' KiB'
  : n+' B';
const stat = async path => lstat(path,{bigint:true}).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
const regular = (s, max) => s?.isFile() && s.size <= BigInt(max);
const writeHandle = fs.O_CREAT | fs.O_WRONLY | fs.O_NOFOLLOW;

// Never print a signed mirror URL or forward credentials on a redirect.
function secure(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && !u.username && !u.password && !u.hash) return u;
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
  return new URL(name,root);
}

async function responseFor(url, offset, fetcher, signal) {
  const headers = {'Accept-Encoding':'identity'};
  if (offset) headers.Range = 'bytes='+offset+'-';
  for (let i=0; i<6; i++) {
    const response = await fetcher(url,{headers, signal, redirect:'manual', credentials:'omit'});
    if (![301,302,303,307,308].includes(response.status)) return response;
    await response.body?.cancel();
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
  try {
    response = await responseFor(url,offset,fetcher,stop.signal);
    const {status, headers} = response;
    const start = status === 206 ? offset : 0;
    if (![200,206].includes(status)) throw Error('Server returned HTTP '+status+'.');
    if (status === 206 && headers.get('content-range') !== 'bytes '+start+'-'+(row.bytes-1)+'/'+row.bytes)
      throw Error('Invalid resume offset.');
    const length = headers.get('content-length');
    if ((length !== null && Number(length) !== row.bytes-start) ||
        ![null,'identity'].includes(headers.get('content-encoding'))) throw Error('Unexpected archive size or encoding.');
    handle = await open(temp, writeHandle | (prior ? 0 : fs.O_EXCL),0o600);
    const target = await handle.stat({bigint:true});
    if (!target.isFile() || target.nlink !== 1n || (prior && stamp(target)!==stamp(prior)))
      throw Error('Partial file changed.');
    if (!start && offset) await handle.truncate(0);
    let pos = start, last = 0;
    for await (const block of response.body) {
      reset();
      if (pos+block.length > row.bytes) throw Error('Download exceeds declared size.');
      let n=0;
      while (n<block.length) {
        const {bytesWritten} = await handle.write(block,n,block.length-n,pos);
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
  } finally {
    clearTimeout(timer);
    stop.abort();
    await handle?.close();
    if (response?.body && !response.body.locked) await response.body.cancel().catch(()=>{});
  }
}

const noLink = code => ['EXDEV','EPERM','EACCES','ENOTSUP','EOPNOTSUPP','ENOSYS','EINVAL','UNKNOWN'].includes(code);

// exFAT and some Windows/network drives cannot publish a verified partial
// with a hard link. Use a private probe only if that affects the decision.
async function supportsLinks(root) {
  const source = join(root,'.swg-link-'+randomUUID());
  const target = source+'.tmp';
  await writeFile(source,'',{flag:'wx',mode:0o600});
  try {
    try { await link(source,target); }
    catch (error) {
      if (noLink(error.code)) return false;
      throw error;
    }
    await unlink(target);
    return true;
  } finally { await unlink(source); }
}

// A completed partial costs no bandwidth but may still need a second slot
// on disk. The copy is released before downloading the next archive.
export function downloadSpace(pending,block) {
  const blocks = n => (BigInt(n)+block-1n)/block;
  let download = 0, growth = 0n, peak = 0n;
  for (const {bytes,offset} of pending) {
    download += bytes-offset;
    growth += blocks(bytes)-blocks(offset);
    const copying = growth+blocks(bytes);
    if (copying>peak) peak=copying;
  }
  return {download, growth:growth*block, peak:peak*block};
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
    throw Error('Move the unexpected partial file aside and retry. File '+temp);
  const url = remoteFor(options,row.name);
  for (let attempt=1; attempt<=3; attempt++) {
    try {
      await receive(temp,row,url,options.fetcher,options.log);
      break;
    } catch (error) {
      // Redact all system/fetch errors, which may contain private URLs.
      const status = /^Server returned HTTP \d+\.$/.test(error.message) ? error.message : '';
      if (attempt === 3 || /HTTP (?:40[0134]|410)\./.test(status) || error.code === 'ENOSPC')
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
  if (stamp(await stat(temp)) !== verified) throw Error('Verified download changed.');
  // A no-replace link cannot clobber a game file even if another install won.
  let copied = false;
  try { await link(temp,path); }
  catch (error) {
    if (!noLink(error.code)) throw error;
    await copyFile(temp,path,fs.COPYFILE_EXCL);
    copied = true;
  }
  await unlink(temp);
  if (copied) return verifyArchive(path,row);
  const final = await stat(path);
  // Linking and unlinking change ctime. Device, inode, size and mtime must match.
  if (!regular(final,row.bytes) || stamp(final).split(':').slice(0,4).join(':') !== verified.split(':').slice(0,4).join(':'))
    throw Error('Archive changed during installation.');
  return stamp(final);
}

async function readSettings(file) {
  const current = await stat(file);
  if (!current) return;
  if (!regular(current,65536)) throw Error('Unexpected file at HD settings path.');
  const data = JSON.parse(await readFile(file,'utf8'));
  if (data?.version !== 1 || !['starter','core','full'].includes(data.tier) ||
      typeof data.id !== 'string' || !/^[0-9a-f]{64}$/.test(data.id) ||
      typeof data.root !== 'string' || !isAbsolute(data.root) ||
      !Array.isArray(data.stamps) || !data.stamps.length || data.stamps.length>128 ||
      !data.stamps.every(v=>typeof v==='string' && /^-?\d+(?::-?\d+){4}$/.test(v)) ||
      Object.keys(data).some(key=>!['version','tier','id','root','stamps'].includes(key)))
    throw Error('Not an HD settings file. Refusing to replace or detach it.');
  return {data, identity:stamp(current)};
}

async function activate(file,receipt,catalog,previous) {
  const temp = file+'.'+randomUUID()+'.tmp';
  await writeFile(temp,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  try {
    const library = openLibrary(temp,catalog);
    if (library.check()) throw Error('Library changed during verification.');
    if ((await readSettings(file))?.identity !== previous)
      throw Error('HD settings changed during this installation. Retry when the other installer has finished.');
    await rename(temp,file);
    return library.status;
  } finally {
    await unlink(temp).catch(error=>{if(error.code!=='ENOENT')throw error;});
  }
}

export async function install({tier, root, file = libraryFile, local = false, mirror, links,
    fetcher = fetch, log = console.log, retry = delay, catalog = release}) {
  const {rows, bytes, files, id} = selection(tier,catalog);
  if (!isAbsolute(file) || !isAbsolute(root)) throw Error('Use absolute local paths.');
  if (Number(local)+Number(mirror!==undefined)+Number(links!==undefined)>1)
    throw Error('Choose one source.');
  // Check the intended destination and settings directory before spending bandwidth.
  const previous = (await readSettings(file))?.identity;
  const probe = file+'.'+randomUUID()+'.tmp';
  await writeFile(probe,'',{flag:'wx',mode:0o600});
  await unlink(probe);
  if (!local && !await stat(root)) await mkdir(root,{recursive:true,mode:0o700});
  root = await realpath(root);
  if (!(await stat(root))?.isDirectory()) throw Error('Library folder not found.');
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
      throw Error('Check partial download '+join(root,'.swg-hd-'+row.sha256+'.part'));
    pending.push({bytes:row.bytes,offset:Number(partial?.size ?? 0)});
  }
  log('Akilleez HD '+tier+' · '+formatArchives(rows.length)+' · '+files+' items · '+formatSize(bytes));
  if (!local && pending.length) {
    const {bavail,bsize} = await statfs(root,{bigint:true});
    const available = bavail*bsize;
    const {download,growth,peak} = downloadSpace(pending,bsize);
    log('To download  '+formatSize(download)+' · Free space  '+formatSize(Number(available)));
    if (available < growth)
      throw Error('Not enough free space. The archives need '+formatSize(Number(growth-available))+' more on this drive.');
    if (available < peak && !await supportsLinks(root))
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
  if (catalog === release) {
    // The optional numeric layout enables the offline riverbank. It contains
    // no game art. A missing layout never blocks an otherwise valid install.
    try {
      await acquire(root,riverbank,{tier,catalog,fetcher,mirror,links,retry,log,local},seen);
      log('Rori riverbank layout verified.');
    } catch { log('Rori riverbank unavailable. Check '+riverbank.name+' in the library or rerun the download. Other previews remain available.'); }
  }
  return activate(file,{version:1,tier,id,root,stamps},catalog,previous);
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
      if (!isAbsolute(file)) throw Error('Use an absolute HD settings filename.');
      const selected = (await readSettings(file))?.data;
      if (selected) {
        console.log('Current selection  '+selected.tier+' · '+selected.root);
        console.log('Press A to download only missing files here. Other packs stay on disk.');
      }
      const choice = (await prompt.question('Download (Enter) or use existing files offline (U)  ')).trim().toLowerCase();
      if (selected && choice==='a') {
        if (!(await stat(selected.root))?.isDirectory() || await realpath(selected.root)!==selected.root)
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
  const {values,positionals} = parseArgs({args, allowPositionals:true, options:{
    to:{type:'string'}, use:{type:'string'}, mirror:{type:'string'}, links:{type:'string'},
    help:{type:'boolean',short:'h'}
  }});
  if (values.help || !positionals.length) {
    console.log(help);
    for (const tier of ['starter','core','full']) {
      const {rows,bytes} = selection(tier);
      console.log('  '+tier.padEnd(10)+formatSize(bytes)+'  '+formatArchives(rows.length,'TRE'));
    }
    return;
  }
  const [action] = positionals;
  if (positionals.length !== 1 || (values.to !== undefined && values.use !== undefined)) throw Error(help);
  const file = process.env.SWG_HD_LIBRARY ?? libraryFile;
  if (!isAbsolute(file)) throw Error('Set SWG_HD_LIBRARY to an absolute settings filename or unset it.');
  let result;
  if (['verify','status','detach'].includes(action)) {
    if (Object.keys(values).length) throw Error(help);
    if (!await stat(file)) {
      if (action === 'verify') throw Error('Install an HD library first.');
      console.log('No managed HD library selected.');
      return;
    }
    const {data} = await readSettings(file);
    if (action === 'detach') {
      await unlink(file);
      console.log('HD library detached. The archives remain in '+data.root);
      return;
    }
    if (action === 'status') {
      const current = openLibrary(file);
      const {library,project,visuals,bytes} = current.status;
      console.log(library+' · '+formatArchives(project)+' · '+visuals+' items · '+formatSize(bytes)+'\n'+data.root);
      try {
        verifyArchive(current.riverbankPath,riverbank);
        console.log('Rori riverbank layout verified.');
      } catch { console.log('Optional Rori riverbank unavailable. Check '+riverbank.name+' in the library.'); }
      return;
    }
    result = await install({tier:data.tier,root:data.root,file,local:true});
  } else {
    const location = values.use ?? values.to ?? join(homedir(),'.swg-web-client',release.tag);
    if (!location.trim()) throw Error('Select a library folder.');
    let links;
    if (values.links !== undefined) {
      if (!regular(await stat(values.links),1024*1024)) throw Error('Invalid links file.');
      links = JSON.parse((await readFile(values.links,'utf8')).replace(/^\uFEFF/,''));
      if (!links || typeof links !== 'object' || Array.isArray(links)) throw Error('Invalid links file.');
    }
    result = await install({tier:action,root:resolve(location),file,local:values.use!==undefined,
      mirror:values.mirror,links});
  }
  console.log('Verified '+formatArchives(result.project)+'. Restart the gateway and choose Akilleez HD Remaster.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    // JSON syntax errors can include a fragment of an expiring URL.
    console.error(error instanceof SyntaxError ? 'Invalid JSON input.' :
      error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? help : error.message);
    process.exitCode = 1;
  });
}
