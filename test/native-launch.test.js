import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLaunch, sameLaunch } from '../public/native/boot.mjs';

function launch(edition = 'historical') {
  const hd = edition === 'hd';
  return { ready: true, bootId: '1'.repeat(32), edition, profileNamespace: 'swg-v1-' + edition + '-123456789abc',
    cfgs: hd ? ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg'] : ['client.cfg'],
    args: hd ? ['--', '@custom.cfg', '@remaster_gfx.cfg'] : ['--'],
    entry: 'client.mjs', present: 'canvas', archives: true };
}

test('native startup checks edition, namespace, filenames and argument vector before mounting', () => {
  const base = launch();
  checkLaunch(base);
  checkLaunch(launch('hd'));
  for (const override of [
    { ready: false }, { bootId: '' }, { edition: null }, { edition: 'unknown' }, { profileNamespace: null },
    { profileNamespace: launch('hd').profileNamespace }, { profileNamespace: 'swg-v1-historical-../saved' },
    { cfgs: ['client.cfg', 'client.cfg'] }, { cfgs: ['nextgen.cfg'] }, { cfgs: ['../user.cfg'] },
    { cfgs: ['remaster_gfx.cfg'] }, { args: launch('hd').args }, { args: ['--', '@other.cfg'] },
  ]) assert.throws(() => checkLaunch({ ...base, ...override }), /selection/);
});

test('a changed launch must be retried even when the edition string is unchanged', () => {
  const base = launch();
  assert.ok(sameLaunch(base, structuredClone(base)));
  for (const value of [null, launch('hd'), ...[
    { ready: false }, { profileNamespace: 'swg-v1-historical-aaaaaaaaaaaa' },
    { bootId: '2'.repeat(32) }, { args: [] }, { cfgs: [] }, { archives: false }, { entry: 'other.mjs' }, { present: 'draw' },
  ].map(change => ({ ...base, ...change }))]) assert.equal(sameLaunch(base, value), false);
});

test('HD stages nextgen.cfg but never loads it from the command line (R2-HDNG-02, as native launchers)', () => {
  const hd = launch('hd');
  const cfgs = [...hd.cfgs, 'nextgen.cfg'];
  const args = [...hd.args, '@nextgen.cfg'];
  checkLaunch(hd);
  checkLaunch({ ...hd, cfgs });
  assert.throws(() => checkLaunch({ ...hd, args }), /selection/);
  assert.throws(() => checkLaunch({ ...hd, cfgs, args }), /selection/);
  assert.throws(() => checkLaunch({ ...launch(), cfgs, args }), /selection/);
});
