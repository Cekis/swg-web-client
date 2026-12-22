import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { createHd } from '../lib/hd-setup.js'; import { release } from '../lib/hd-release.js';
test('the shipped file list names published packs, and a failed effect pack only warns', async t => {
  const d = mkdtempSync(join(tmpdir(), 'hdsetup-')); t.after(() => rmSync(d, { recursive: true, force: true })); const said = [];
  const { hdStream: s, optionRows } = createHd({ cacheDir: join(d, 'a'), warn: m => said.push(m) }); assert.ok(optionRows.length); assert.equal(s.state().packVersion, release.tag);
  const known = new Map(release.core.map(p => [p.name, p.bytes])); for (const p of s.packs) if (p.name !== 'akilleez_hd_web_effects_01.tre') assert.equal(p.bytes, known.get(p.name), p.name);
  await s.prepare(d); assert.equal(s.localMissing('akilleez_hd_web_effects_01.tre'), 11); assert.equal(said.length, 2); assert.equal(s.state().state, 'none');
  assert.equal(createHd({ dir: d, cacheDir: join(d, 'c') }).hdStream, null);
});
