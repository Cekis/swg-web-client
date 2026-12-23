import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { createHd } from '../lib/hd-setup.js'; import { recipes, release } from '../lib/hd-release.js';
test('the shipped file list names published packs, and nothing is asked for or built before the player chooses HD', async t => {
  const d = mkdtempSync(join(tmpdir(), 'hdsetup-')); t.after(() => rmSync(d, { recursive: true, force: true })); const said = [];
  const { hdStream: s, optionRows } = createHd({ cacheDir: join(d, 'a'), warn: m => said.push(m) }); assert.ok(optionRows.length); assert.equal(s.state().packVersion, release.tag);
  const known = new Map([...release.core, ...recipes.packs].map(p => [p.name, p.bytes])); for (const p of s.packs) assert.equal(p.bytes, known.get(p.name), p.name);
  assert.equal(s.packs.length, 35); await s.prepare(d); assert.deepEqual(said, []); assert.equal(s.state().state, 'none');
  assert.equal(createHd({ dir: d, cacheDir: join(d, 'c') }).hdStream, null);
});
