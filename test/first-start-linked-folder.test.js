// A linked game folder is followed once, to the real folder; the page names that one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { GameFiles, listFolders } from '../lib/game-files.js';

const source = readFileSync('public/client.js', 'utf8');
const start = source.indexOf('function fileIssue(');
const fileIssue = runInNewContext('const errors = {};' + source.slice(start, source.indexOf('\n}\n', start) + 3) + 'fileIssue');

test('a symlinked game folder leads to the real one', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'swg-linked-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'game'));
  symlinkSync(join(root, 'game'), join(root, 'link'), 'junction');
  const files = new GameFiles({ file: join(root, 'game-folders.json'), client: '' });
  t.after(() => files.close());
  for (const result of [await files.choose(undefined, join(root, 'link')), await listFolders(join(root, 'link'))]) {
    assert.equal(result.folder, realpathSync.native(join(root, 'game')));
    assert.notEqual(result.issue, 'folder');
  }
  assert.match(fileIssue({ issue: 'startup', detail: 'client.cfg' }), /has no client\.cfg/);
  assert.match(fileIssue({ issue: 'startup', detail: 'a.tre' }), /names? no game archive that is there\. Missing: a\.tre\./);
  const absent = await files.choose(undefined, join(root, 'absent'));
  assert.equal(absent.issue, 'folder');
  assert.match(fileIssue(absent), /^That folder could not be opened\. Check the path for typing mistakes, reconnect its drive/);
});

test('a path that is not whole gets advice that fits a typed Mac path', () => {
  assert.match(fileIssue({ issue: 'invalid' }), /not a full folder path.* \/ on Mac and Linux \(no ~ and no backslashes there\)\./);
});
