// The start page hands one sign-in to the native client through the gateway's memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { validHost, validHostName, validPort } from '../public/endpoint.js';
import { launchText } from '../public/native/boot.mjs';

async function start(t, native = true) {
  const appDir = mkdtempSync(join(tmpdir(), 'swg-sign-in-'));
  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  const srv = gateway({ host: '', port: '' }, { status: async () => ({ ready: false }) }, native ? { native: { appDir, present: 'canvas' } } : {});
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => { srv.closeAllConnections(); srv.close(); rmSync(appDir, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const post = async (body, from = origin) => {
    const r = await fetch(origin + '/api/native-sign-in', { method: 'POST', body: JSON.stringify(body),
      headers: { Origin: from, 'Content-Type': 'application/json' } });
    return { status: r.status, body: await r.json() };
  };
  return { origin, post };
}

test('a sign-in is handed over once and only to this page', async t => {
  const { origin, post } = await start(t);
  assert.equal((await (await fetch(origin + '/api/target')).json()).native, '/native/');
  assert.deepEqual((await post({ take: true })).body, {});
  assert.equal((await post({ username: 'Pilot', password: 'a b' })).status, 200);
  assert.equal((await post({ take: true }, 'http://example.invalid')).status, 403);
  assert.deepEqual((await post({ take: true })).body, { username: 'Pilot', password: 'a b' });
  assert.deepEqual((await post({ take: true })).body, {});
  for (const bad of [{ username: '', password: '' }, { username: 'a\nb', password: '' }, { username: 'a' }, { username: 'a', password: 'x'.repeat(129) }])
    assert.equal((await post(bad)).status, 400);
  assert.deepEqual((await post({ take: true })).body, {});
});

test('without the native client there is no hand-over', async t => {
  const { origin, post } = await start(t, false);
  assert.equal((await (await fetch(origin + '/api/target')).json()).native, undefined);
  assert.equal((await post({ take: true })).status, 404);
});

test('the client signs in by itself only when the settings file can hold the values exactly', () => {
  const { signInCfg } = launchText;
  assert.equal(signInCfg({ username: 'Pilot', password: 'a #;&b' }),
    '[ClientGame]\n\tloginClientID="Pilot"\n\tloginClientPassword="a #;&b"\n\tautoConnectToLoginServer=true\n');
  assert.match(signInCfg({ username: 'Pilot', password: '' }), /loginClientPassword=""\n\tautoConnectToLoginServer=true/);
  // A quote cannot be written: the game's own sign-in screen opens with the name filled in.
  for (const password of ['a"b', 'a\nb', 'caf\u00e9', undefined])
    assert.equal(signInCfg({ username: 'Pilot', password }), '[ClientGame]\n\tloginClientID="Pilot"\n');
  assert.equal(signInCfg({ username: 'a"\n[X]', password: '' }), null);
  assert.equal(signInCfg({}), null);
});

test('the browser lets Sign in through with an empty server field only for the native client', () => {
  const source = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
  const body = ['formTarget', 'serverChanged'].map(name => new RegExp(`^function ${name}\\(\\) \\{\\n[^]*?^\\}`, 'm').exec(source)[0]).join('\n');
  const blocked = (preset, address, number) => {
    const field = value => ({ value, message: '', setCustomValidity(text) { this.message = text; } });
    const host = field(address), port = field(number), other = { classList: { remove() {} } };
    const args = { preset, host, port, validHost, validHostName, validServerName: validHostName, validPort, matchesPreset: () => false, useLocal: {}, $: () => other, server: other };
    new Function(...Object.keys(args), body + '\nserverChanged();')(...Object.values(args));
    return [Boolean(host.message), Boolean(port.message)];
  };
  const native = { native: '/native/' };
  assert.deepEqual(blocked(native, '', ''), [false, false]);
  assert.deepEqual(blocked(native, '127.0.0.3', '44453'), [false, false]);
  assert.deepEqual(blocked(native, '127.0.0.3', ''), [false, true]);
  assert.deepEqual(blocked(native, '', '44453'), [true, false]);
  assert.deepEqual(blocked({}, '', ''), [true, true]);
});

test('a second Sign in with the same wrong server name shows its answer anew', async () => {
  const source = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
  const body = /^async function chooseServerForPlay\(\) \{\n[^]*?^\}/m.exec(source)[0];
  const shown = [], note = { hidden: true, textContent: '', animate(frames, ms) { shown.push([this.hidden, this.textContent, frames.at(-1).opacity, ms > 0]); } };
  const choose = new Function('note', `
    let selectingServer = false, serverBusy = false, preset = { native: '/native/' }, selectToken = '', selectMutationEpoch = 0;
    const selectErrors = { nameNotFound: 'not found', internal: 'internal' };
    const formTarget = () => ({ host: 'no-such-host.invalid', port: 44453 }), validPort = () => true, syncSelectButtons = () => {}, $ = () => note;
    const postSelectApi = async () => ({ ok: false, data: { error: 'nameNotFound' } });
    ${body}
    return chooseServerForPlay;`)(note);
  await choose();
  await choose();
  const answer = [false, 'not found', 1, true];
  assert.deepEqual(shown, [answer, answer]);
});

// Simulate a browser that defers navigation or stays on the page after Stop.
function launchForm(t, handOff) {
  const source = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('function showNativeSignIn()'), source.indexOf('async function setupFiles('));
  const fields = Object.create(null);
  const field = name => fields[name] ??= {
    value: '', setAttribute(key, value) { this[key] = value; },
    querySelector(key) { return field(name + ':' + key); },
  };
  const signIn = new Function('$', 'handOff', `
    const host = $('host'), port = $('port'), account = $('account'), submit = $('submit');
    const preset = { native: '/native/' }, checking = false, filesReady = true, nativeStops = false, selectingFolder = false, serverBusy = false;
    ${code}
    showNativeSignIn();
    handOver = handOff;
    return openNative;`)(field, handOff);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return { signIn, field };
}

test('Classic folder help follows the configuration and each navigation submits once', async t => {
  const received = [];
  const { signIn, field } = launchForm(t, async name => { received.push(name); return true; });
  for (const id of ['folder-help', 'folder-instructions']) {
    assert.match(field(id).textContent, /client\.cfg/);
    assert.doesNotMatch(field(id).textContent, /sku0/i);
  }
  field('account').value = '  Pilot  ';
  await Promise.all([signIn(), signIn()]);
  await signIn();
  assert.deepEqual(received, ['Pilot']);
  assert.equal(field('submit').disabled, true);
  assert.equal(field('submit')['aria-busy'], 'true');
  assert.equal(field('submit:span').textContent, 'Opening game…');
  assert.equal(field('choose-folder').disabled, true);
  t.mock.timers.tick(3000);
  assert.equal(field('account').readOnly, false);
  assert.equal(field('choose-folder').disabled, false);
  assert.equal(field('submit').disabled, false);
  assert.equal(field('submit:span').textContent, 'Sign in');
});

test('a failed handoff returns control immediately', async t => {
  const { field, signIn } = launchForm(t, async () => { throw Error('cancelled'); });
  await signIn();
  assert.equal(field('submit').disabled, false);
  assert.equal(field('submit')['aria-busy'], 'false');
  assert.equal(field('password').readOnly, false);
});
