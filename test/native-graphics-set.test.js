import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const native = fileURLToPath(new URL('../native/', import.meta.url));
const webgl = join(native, 'graphics/webgl');
const held = [...readFileSync(join(native, 'HELD.md'), 'utf8').matchAll(/^\| `([^`]+)` \|/gm)].map(m => m[1]);

test('the renderer script asks for exactly the withheld files a release build includes', () => {
  const missing = new Set();
  for (const folder of ['draw', 'program', 'source', 'translator'])
    for (const name of readdirSync(join(webgl, folder)).filter(f => /\.(cpp|h|inc)$/.test(f))) {
      // What a test build alone includes does not count, nor what is included only where it is there.
      const text = readFileSync(join(webgl, folder, name), 'utf8').replace(/#if defined\(SWG_GRADE_PINNED_QA\)[^]*?\n#(else|endif)/g, '')
        .replace(/^#if __has_include\([^]*?\n#endif/gm, '');
      for (const [, file] of text.matchAll(/^\s*#include "([^"/]+\.inc)"/gm))
        if (!['draw', 'program', 'source', 'translator'].some(f => existsSync(join(webgl, f, file)))) missing.add(file);
    }
  const asked = /for f in ([^;]*);/.exec(readFileSync(join(webgl, 'build.sh'), 'utf8'))[1].split(' ');
  assert.deepEqual(asked.map(f => f.split('/').pop()).sort(), [...missing].sort());
  for (const file of asked) assert.ok(held.includes('graphics/webgl/' + file), file + ' is listed in HELD.md');
});

test('the graphics set script names withheld sources instead of leaving them out of an archive', () => {
  const tree = mkdtempSync(join(tmpdir(), 'graphics-set-'));
  try {
    writeFileSync(join(tree, 'FLAGS.sh'), '');
    const run = spawnSync('bash', [join(native, 'build-graphics-set.sh'), join(tree, 'out')],
      { env: { PATH: process.env.PATH, HOME: tree, SWG_WASM64: '1', SWG_SRC_TREE: tree }, encoding: 'utf8' });
    const expected = held.filter(f => /^source\/engine\/[a-z]+\/library\/(clientGraphics|clientTerrain|sharedTerrain|clientTextureRenderer|clientParticle)\/src\/.*\.cpp$/.test(f));
    if (expected.length) {
      assert.equal(run.status, 1);
      for (const file of expected) assert.ok(run.stderr.includes(file.replace('source/', '')), file);
    }
    assert.ok(!existsSync(join(tree, 'out')));
  } finally {
    rmSync(tree, { recursive: true });
  }
});

test('the graphics set script refuses wasm32 and has valid syntax', () => {
  const script = join(native, 'build-graphics-set.sh');
  execFileSync('bash', ['-n', script]);
  assert.equal(spawnSync('bash', [script, '/nonexistent'], { env: { PATH: process.env.PATH } }).status, 2);
});
