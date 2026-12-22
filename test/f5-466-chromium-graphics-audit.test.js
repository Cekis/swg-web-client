import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { environmentProfiles } from '../lib/native-environment.js';
import { controller } from '../tools/native-browser.mjs';
import { both, fixture } from '../tools/native-environment-fixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REFRESH_SCRIPT = join(ROOT, 'tools', 'check-native-refresh.mjs');

function makeMockChild({ exitCode = null, signalCode = null } = {}) {
  const child = new EventEmitter();
  child.exitCode = exitCode;
  child.signalCode = signalCode;
  child.stdio = [null, null, null, new PassThrough(), new PassThrough()];
  return { child, writePipe: child.stdio[3], readPipe: child.stdio[4] };
}

function makeTempDir(t, prefix = 'f5-466-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeStub(dir, name, source) {
  const path = join(dir, name);
  writeFileSync(path, source);
  chmodSync(path, 0o755);
  return path;
}

function runScript(args, { env = process.env, timeoutMs = 15000 } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [REFRESH_SCRIPT, ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      rejectPromise(Error(`Timed out after ${timeoutMs}ms\nstdout=${stdout}\nstderr=${stderr}`));
    }, timeoutMs);
    child.once('error', err => { clearTimeout(timer); rejectPromise(err); });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolvePromise({ code, signal, stdout, stderr, child });
    });
  });
}

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch { return false; }
}

test('check-native-refresh rejects bad CLI args without leaking temp dirs', async t => {
  const tmp = makeTempDir(t);
  const env = { ...process.env, TMPDIR: tmp };
  for (const args of [
    [],
    ['--chromium'],
    ['--chromium', 'relative/chromium'],
    ['--wrong', '/usr/bin/chromium'],
    ['--chromium', '/usr/bin/chromium', '--extra'],
  ]) {
    const res = await runScript(args, { env });
    assert.notEqual(res.code, 0);
    assert.deepEqual(readdirSync(tmp), []);
  }
});

test('check-native-refresh handles nonexistent executable and cleans tmpdir', async t => {
  const tmp = makeTempDir(t);
  const res = await runScript(['--chromium', join(tmp, 'missing-chromium')], {
    env: { ...process.env, TMPDIR: tmp },
  });
  assert.notEqual(res.code, 0);
  assert.deepEqual(readdirSync(tmp), []);
});

test('check-native-refresh does not deadlock or leak when child dies via SIGKILL', async t => {
  const tmp = makeTempDir(t);
  const stubs = makeTempDir(t, 'f5-466-stub-');
  const stub = writeStub(stubs, 'sigkill-after.mjs', `#!/usr/bin/env node
import { createReadStream, createWriteStream } from 'node:fs';
const input = createReadStream(null, { fd: 3 });
const output = createWriteStream(null, { fd: 4 });
let buf = '';
input.setEncoding('utf8').on('data', chunk => {
  buf += chunk;
  const parts = buf.split('\\0');
  buf = parts.pop();
  for (const part of parts) {
    if (!part) continue;
    const msg = JSON.parse(part);
    if (msg.method === 'Browser.getVersion') {
      output.write(JSON.stringify({ id: msg.id, result: { product: 'Stub/1.0' } }) + '\\0');
    } else if (msg.method === 'Target.createTarget') {
      process.kill(process.pid, 'SIGKILL');
    }
  }
});
`);
  const res = await runScript(['--chromium', stub], {
    env: { ...process.env, TMPDIR: tmp },
    timeoutMs: 10000,
  });
  assert.notEqual(res.code, 0);
  assert.match(res.stdout, /Stub\/1\.0/);
  assert.deepEqual(readdirSync(tmp), []);
});

test('check-native-refresh escalates ignored SIGTERM to SIGKILL and cleans tmpdir', async t => {
  const tmp = makeTempDir(t);
  const stubs = makeTempDir(t, 'f5-466-stub-');
  const pidFile = join(stubs, 'stub.pid');
  const stub = writeStub(stubs, 'ignore-term.mjs', `#!/usr/bin/env node
import { createReadStream, createWriteStream, writeFileSync } from 'node:fs';
process.on('SIGTERM', () => {});
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
createReadStream(null, { fd: 3 }).resume();
createWriteStream(null, { fd: 4 });
setInterval(() => {}, 1000);
`);
  const res = await runScript(['--chromium', stub], {
    env: { ...process.env, TMPDIR: tmp },
    timeoutMs: 20000,
  });
  assert.notEqual(res.code, 0);
  const pid = Number(readFileSync(pidFile, 'utf8').trim());
  t.after(() => { if (Number.isInteger(pid) && pid > 0 && isPidAlive(pid)) process.kill(pid, 'SIGKILL'); });
  assert.ok(Number.isInteger(pid) && pid > 0);
  assert.equal(isPidAlive(pid), false);
  assert.deepEqual(readdirSync(tmp), []);
});

test('check-native-refresh cleans child process and tmpdir on SIGTERM', async t => {
  const tmp = makeTempDir(t);
  const stubs = makeTempDir(t, 'f5-466-stub-');
  const pidFile = join(stubs, 'child.pid');
  const stub = writeStub(stubs, 'sleep.mjs', `#!/usr/bin/env node
import { createReadStream, writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
createReadStream(null, { fd: 3 }).resume();
setInterval(() => {}, 1000);
`);
  const proc = spawn(process.execPath, [REFRESH_SCRIPT, '--chromium', stub], {
    env: { ...process.env, TMPDIR: tmp },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childPid = 0;
  t.after(() => {
    if (childPid > 0 && isPidAlive(childPid)) process.kill(childPid, 'SIGKILL');
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  });
  const exited = new Promise(resolvePromise => proc.once('exit', (code, signal) => resolvePromise({ code, signal })));
  for (let i = 0; i < 100; i++) {
    if (readdirSync(stubs).includes('child.pid')) {
      const parsed = Number(readFileSync(pidFile, 'utf8').trim());
      if (Number.isInteger(parsed) && parsed > 0) { childPid = parsed; break; }
    }
    await new Promise(r => setTimeout(r, 50));
  }
  assert.ok(childPid > 0, 'stub did not write a valid child.pid');
  proc.kill('SIGTERM');
  const result = await exited;
  assert.equal(result.code, 143);
  assert.equal(isPidAlive(childPid), false);
  assert.deepEqual(readdirSync(tmp), []);
});

test('check-native-refresh handles malformed JSON on CDP pipe without leaking tmpdir', async t => {
  const tmp = makeTempDir(t);
  const stubs = makeTempDir(t, 'f5-466-stub-');
  const stub = writeStub(stubs, 'bad-json.mjs', `#!/usr/bin/env node
import { createWriteStream } from 'node:fs';
const output = createWriteStream(null, { fd: 4 });
output.write('{bad\\0');
setTimeout(() => process.exit(0), 500);
`);
  const res = await runScript(['--chromium', stub], {
    env: { ...process.env, TMPDIR: tmp },
    timeoutMs: 10000,
  });
  assert.notEqual(res.code, 0);
  assert.deepEqual(readdirSync(tmp), []);
});

test('check-native-refresh normalizes query strings, retries context destruction, and escapes dialog id', () => {
  const source = readFileSync(REFRESH_SCRIPT, 'utf8');
  assert.match(source, /req\.url\?\.split\('\?'\)\[0\]/);
  assert.match(source, /getElementById\(\$\{JSON\.stringify\(id\)\}\)/);
  assert.match(source, /document\.activeElement\?\.id/);
  assert.match(source, /if \(!immediate && send\) await send\('Browser\.close'\)/);
  assert.match(source, /browser\.signalCode === null/);
  assert.match(source, /browser\.kill\('SIGKILL'\)/);
});

test('native-browser controller on HEAD rejects malformed JSON and oversized frames', async () => {
  const { child, readPipe } = makeMockChild();
  const send = controller(child);
  const bad = send('Browser.getVersion');
  readPipe.write('{bad\x00');
  await assert.rejects(bad, /JSON|position/i);

  const nonObj = send('Browser.getVersion');
  readPipe.write('[]\x00');
  await assert.rejects(nonObj, /Malformed Chromium control message/);

  const big = send('Browser.getVersion');
  readPipe.write('a'.repeat(16 * 1024 * 1024 + 1));
  await assert.rejects(big, /exceeded limit/);
});

test('native-environment-fixture builds valid Memory64 profiles', () => {
  const full = fixture(7, both());
  const profiles = environmentProfiles(full);
  assert.ok(profiles.terrain && profiles.materials);
  assert.notEqual(profiles.terrain, profiles.materials);
  assert.ok(profiles.materials.startsWith(profiles.terrain));
  assert.ok(profiles.materials.length <= 1024);
  assert.equal(environmentProfiles(fixture(7, Buffer.alloc(127))).terrain, null);
});
