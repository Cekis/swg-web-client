import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLaunch, sameLaunch } from '../public/native/boot.mjs';

function launch(edition = 'historical') {
  const source = edition === 'source';
  return { ready: true, bootId: '1'.repeat(32), edition, profileNamespace: 'swg-v1-' + (edition === 'source' ? 'hd' : edition) + '-123456789abc',
    cfgs: source ? ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg'] : ['client.cfg'],
    args: ['--'],
    entry: 'client.mjs', present: 'canvas', archives: true };
}

test('native startup checks edition, namespace, filenames and argument vector before mounting', () => {
  const base = launch();
  checkLaunch(base);
  checkLaunch(launch('source'));
  for (const override of [
    { ready: false }, { bootId: '' }, { edition: null }, { edition: 'unknown' }, { profileNamespace: null },
    { profileNamespace: launch('source').profileNamespace }, { profileNamespace: 'swg-v1-historical-../saved' },
    { cfgs: ['client.cfg', 'client.cfg'] }, { cfgs: ['nextgen.cfg'] }, { cfgs: ['../user.cfg'] },
    { cfgs: ['remaster_gfx.cfg'] }, { args: ['--', '@other.cfg'] },
  ]) assert.throws(() => checkLaunch({ ...base, ...override }), /selection/);
});

test('a changed launch must be retried even when the edition string is unchanged', () => {
  const base = launch();
  assert.ok(sameLaunch(base, structuredClone(base)));
  for (const value of [null, launch('source'), ...[
    { ready: false }, { profileNamespace: 'swg-v1-historical-aaaaaaaaaaaa' },
    { bootId: '2'.repeat(32) }, { args: [] }, { cfgs: [] }, { archives: false }, { entry: 'other.mjs' }, { present: 'draw' },
  ].map(change => ({ ...base, ...change }))]) assert.equal(sameLaunch(base, value), false);
});

test('the player\'s nextgen.cfg is placed for the game but never loaded from the command line (as native launchers)', () => {
  const source = launch('source');
  const cfgs = [...source.cfgs, 'nextgen.cfg'];
  const args = [...source.args, '@nextgen.cfg'];
  checkLaunch(source);
  checkLaunch({ ...source, cfgs });
  assert.throws(() => checkLaunch({ ...source, args }), /selection/);
  assert.throws(() => checkLaunch({ ...source, cfgs, args }), /selection/);
  assert.throws(() => checkLaunch({ ...launch(), cfgs, args }), /selection/);
});
