import { strict as assert } from 'node:assert';
import test from 'node:test';
import { artworkNotice } from '../public/native/boot.mjs';

test('artwork notices describe the selection without reflecting untrusted headers', () => {
  const hd = { edition: 'hd', memory64: true };
  const h = (source, count) => new Headers({ 'X-SWG-Artwork': source, 'X-SWG-Artwork-Count': count });
  assert.match(artworkNotice(hd, h('current', '1')), /1 verified artwork file\.$/);
  assert.match(artworkNotice(hd, h('local', '1024')), /1024 local artwork files/);
  assert.match(artworkNotice(hd, h('current', '0')), /Using installed artwork/);
  assert.match(artworkNotice(hd, h('offline', '0')), /unavailable.*installed/);
  assert.match(artworkNotice(hd, h('offline', '1')), /unavailable.*last verified/);
  for (const headers of [undefined, new Headers(), h('wrong', '0'), h('current', '01'),
    h('current', '-1'), h('current', '1025'), h('current', '<injected>')])
    assert.equal(artworkNotice(hd, headers), '');
  for (const config of [{ edition: 'historical', memory64: true }, { edition: 'hd', memory64: false }])
    assert.equal(artworkNotice(config, h('current', '1')), '');
});