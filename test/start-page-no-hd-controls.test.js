// The start page keeps its original design: no HD or edition controls. HD is the default once installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('the start page, its style and its script hold no HD controls', () => {
  const removed = /visual-edition|edition-note|edition-options|preview-quality|hd-quality|hd-resolution|quality-help|id="(?:rori|survey|fixtures)"|\$\('(?:rori|survey|fixtures)'\)/;
  for (const file of ['public/index.html', 'public/style.css', 'public/client.js']) assert.doesNotMatch(read(file), removed, file);
  assert.doesNotMatch(read('public/index.html'), /remaster|\bHD\b/i);
});

test('the start page keeps its background picture', () => {
  assert.match(read('public/style.css'), /body::before\s*\{[^}]*url\(\/spaceport\.png\) 65% 40% \/ cover no-repeat/);
});
