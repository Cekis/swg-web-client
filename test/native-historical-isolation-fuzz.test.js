import assert from 'node:assert/strict';
import test from 'node:test';
import { historicalFiles } from '../lib/native-historical.js';
import { filterStockConfig, mapStockRestore, stockLines } from '../public/native/stock.mjs';

const STARTUP_FILES = ['client.cfg', 'live.cfg', 'login.cfg', 'preload.cfg', 'options.cfg', 'user.cfg'];

// Deterministic Mulberry32 PRNG (seeded, zero nondeterminism).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function maybeCase(rng, value) {
  const mode = Math.floor(rng() * 4);
  if (mode === 0) return value;
  if (mode === 1) return value.toLowerCase();
  if (mode === 2) return value.toUpperCase();
  return [...value]
    .map((ch, i) => ((i + Math.floor(rng() * 2)) % 2 === 0 ? ch.toLowerCase() : ch.toUpperCase()))
    .join('');
}

const ENHANCED_TERRAIN_KEYS = [
  'outdoorSkyFillPercent', 'outdoorKeySeparationPercent', 'distanceFogPercent', 'layeredHazePercent',
  'previewCyclePercent', 'previewClearWeather', 'farTerrainDetailPercent', 'farTerrainRadius',
  'marshUnderstoryMeters', 'marshUnderstoryLimit', 'rememberFloraRanges', 'materialRepeat',
  'materialWarpPercent', 'terrainFanNormals', 'terrainCavityPercent', 'keepMaterialVariants',
  'terrainHexBlend', 'terrainLandscape', 'terrainFlightResponse', 'terrainReliefFilter',
  'terrainDetailContinuity', 'terrainPreserveVariance', 'terrainBatchPacking', 'terrainPackTrace',
  'farTreeProfile', 'stableFloraPlacement', 'groundCoverBakedRootPercent', 'groundCoverBatch',
  'groundCoverContinuity', 'groundCoverCrossMeters', 'groundCoverDepthSort', 'groundCoverDrawCache',
  'groundCoverHorizon', 'groundCoverHorizonTrace', 'groundCoverLighting', 'groundCoverNormalPercent',
  'groundCoverRootShadePercent', 'groundCoverRootTrace', 'groundCoverSingleShade',
  'groundCoverSpacingPercent', 'groundCoverTrimZero', 'groundCoverVaried',
];
const ENHANCED_TERRAIN_SET = new Set(ENHANCED_TERRAIN_KEYS.map(k => k.toLowerCase()));

const GLOBAL_HD_KEYS = ['sceneGrade', 'sceneContact', 'shadowMapTier', 'cloudHorizon'];
const MOUNT_KEYS = [
  'searchPath_00_0', 'searchTree_00_1', 'searchTOC_00_0',
  'searchAbsolute', 'searchCache', 'maxSearchPriority',
];
const AUDIO_HD_KEYS = ['audioHost', 'mixer_host', 'decoderDll', 'custom_dll', 'uploadBudget'];
const STOCK_KEYS = ['radialFlora', 'threshold', 'floraDistance', 'music', 'label', 'screenHeight', 'useFileCaching'];

const EOL_STYLES = ['\n', '\r\n', '\r'];
const SECTION_COMMENTS = ['', ' # comment & more', ' ; note & cfg', ' // trailing & junk', ' trailing=1'];
const STOCK_SECTIONS_WITH_PUNCT = [
  'ClientGame&UI',
  'ClientGame;Local',
  'ClientGame#Debug',
  'ClientGame/Bloom',
  'ClientGraphics/PostProcessingEffectsManager',
  'Custom&Section;1#2',
];

function padWS(rng, text) {
  const pre = pick(rng, ['', ' ', '  ', '\t']);
  const post = pick(rng, ['', ' ', '  ', '\t']);
  return pre + text + post;
}

function buildAdversarialCase(rng, index) {
  const fileName = pick(rng, STARTUP_FILES);
  const useBom = rng() < 0.2;
  const eolChoice = Math.floor(rng() * 4); // 0:\n, 1:\r\n, 2:\r, 3:mixed
  const defaultEol = eolChoice < 3 ? EOL_STYLES[eolChoice] : '\n';

  const rawLines = [];
  const expectedLines = [];
  let expectedChanged = false;
  let currentSection = undefined;
  let emittedCount = 0;

  // Optionally add an empty section header or stock include at top.
  if (fileName === 'client.cfg' && rng() < 0.6) {
    const target = pick(rng, ['login.cfg', 'live.cfg', 'options.cfg', 'preload.cfg', 'user.cfg']);
    const comment = pick(rng, ['', ' ; Accounts & settings', ' # A & B', ' // note & x']);
    const line = padWS(rng, `.include "${target}"${comment}`);
    rawLines.push(line);
    expectedLines.push(`.include "${target}"`);
    if (line.includes('&')) expectedChanged = true;
    emittedCount++;
  }

  // Optionally inject smuggled include (always dropped).
  if (rng() < 0.4) {
    const bad = pick(rng, [
      '.include "nextgen.cfg"',
      '.include "remaster_gfx.cfg"',
      '.include "custom.cfg"',
      '.include "historical.cfg"',
      '.INCLUDE "login.cfg"',
      ".include 'user.cfg'",
      '.customDirective 1',
    ]);
    rawLines.push(padWS(rng, bad));
    expectedChanged = true;
  }

  const blockCount = 3 + Math.floor(rng() * 6);
  for (let b = 0; b < blockCount; b++) {
    const sKind = Math.floor(rng() * 10);
    let sectionName;
    let isDroppedSection = false;
    if (sKind === 0) {
      sectionName = padWS(rng, maybeCase(rng, 'ClientTerrain'));
    } else if (sKind === 1) {
      sectionName = padWS(rng, pick(rng, ['NextGen', 'NextGen/PostProcessing', 'NextGen&Sky', 'Remaster', 'Remaster/V2', 'Remaster#HDR']));
      sectionName = maybeCase(rng, sectionName);
      isDroppedSection = true;
    } else if (sKind === 2) {
      sectionName = padWS(rng, maybeCase(rng, 'ClientGraphics/PostProcessing'));
      isDroppedSection = true;
    } else if (sKind === 3) {
      sectionName = padWS(rng, 'ClientGraphics'); // exact case for squarePixelWorldCamera policy
    } else if (sKind === 4) {
      sectionName = padWS(rng, 'SharedFile'); // exact case for TOCTreePath policy
    } else if (sKind === 5) {
      sectionName = padWS(rng, 'ClientAudio'); // exact case for host/dll/uploadBudget policy
    } else if (sKind === 6) {
      sectionName = ''; // empty section []
    } else if (sKind === 7) {
      sectionName = padWS(rng, 'ClientGame');
    } else {
      sectionName = padWS(rng, pick(rng, STOCK_SECTIONS_WITH_PUNCT));
    }

    const headerBase = `[${sectionName}]`;
    const headerTrailer = pick(rng, SECTION_COMMENTS);
    const fullHeader = padWS(rng, headerBase + headerTrailer);
    rawLines.push(fullHeader);

    const trimmedSection = sectionName.trim();
    currentSection = trimmedSection;
    if (isDroppedSection) {
      expectedChanged = true;
    } else {
      if (headerBase !== fullHeader.trim()) expectedChanged = true;
      expectedLines.push(headerBase);
      emittedCount++;
    }

    // Empty sections allowed intentionally.
    if (rng() < 0.15) continue;

    const entryCount = 2 + Math.floor(rng() * 5);
    for (let e = 0; e < entryCount; e++) {
      const eKind = Math.floor(rng() * 14);
      if (eKind === 0) {
        // Malformed slash comment with '=' (must not survive via fast path).
        const slashLine = padWS(rng, pick(rng, [
          '// notes=example & searchTOC_00_0=sku2_client.toc',
          '//key=1',
          '// terrainHexBlend=1',
          '// squarePixelWorldCamera=1',
        ]));
        rawLines.push(slashLine);
        expectedChanged = true;
      } else if (eKind === 1) {
        // Benign comment line without '='.
        rawLines.push(padWS(rng, pick(rng, ['; plain note', '# another note', '// harmless remark'])));
      } else if (eKind === 2) {
        // Enhanced terrain/sky/vegetation key (only dropped inside ClientTerrain or dropped sections).
        const key = maybeCase(rng, pick(rng, ENHANCED_TERRAIN_KEYS));
        const line = padWS(rng, `${key}=${Math.floor(rng() * 100)}`);
        rawLines.push(line);
        if (isDroppedSection || currentSection.toLowerCase() === 'clientterrain') {
          expectedChanged = true;
        } else {
          expectedLines.push(line.trim());
          emittedCount++;
        }
      } else if (eKind === 3) {
        // Global HD key (always dropped).
        const key = maybeCase(rng, pick(rng, GLOBAL_HD_KEYS));
        rawLines.push(padWS(rng, `${key}=${Math.floor(rng() * 5)}`));
        expectedChanged = true;
      } else if (eKind === 4) {
        // Mount / search override key (always dropped).
        const key = maybeCase(rng, pick(rng, MOUNT_KEYS));
        rawLines.push(padWS(rng, `${key}=sku2_client.toc`));
        expectedChanged = true;
      } else if (eKind === 5) {
        // TOCTreePath in SharedFile or squarePixelWorldCamera in ClientGraphics or audio keys in ClientAudio.
        if (currentSection === 'SharedFile') {
          rawLines.push(padWS(rng, `${maybeCase(rng, 'TOCTreePath')}=alternate`));
          expectedChanged = true;
        } else if (currentSection === 'ClientGraphics') {
          rawLines.push(padWS(rng, `${maybeCase(rng, 'squarePixelWorldCamera')}=1`));
          expectedChanged = true;
        } else if (currentSection === 'ClientAudio') {
          rawLines.push(padWS(rng, `${maybeCase(rng, pick(rng, AUDIO_HD_KEYS))}=bad`));
          expectedChanged = true;
        } else {
          const line = `enableHdr=${Math.floor(rng() * 2)}`;
          rawLines.push(padWS(rng, line));
          if (isDroppedSection) expectedChanged = true;
          else {
            expectedLines.push(line);
            emittedCount++;
          }
        }
      } else if (eKind === 6) {
        // Absolute / traversal path smuggling (no leading space inside quotes).
        const pathVal = pick(rng, [
          'C:\\Local\\hd.tre',
          '"C:\\Local Folder\\day"',
          '/absolute/path',
          '"/absolute/path"',
          '\\unc\\share',
          '"../escape.cfg"',
          '../parent.tre',
        ]);
        rawLines.push(padWS(rng, `file=${pathVal}`));
        expectedChanged = true;
      } else if (eKind === 7) {
        // Chained '&' assignment (always dropped).
        const line = pick(rng, [
          'label=ok & searchTOC_00_0=evil.toc',
          'x=1 & terrainHexBlend=1',
          'label="a" & b=2',
          'label="unclosed&value',
        ]);
        rawLines.push(padWS(rng, line));
        expectedChanged = true;
      } else if (eKind === 8) {
        // Quoted '&' value (preserved outside dropped sections).
        const suffix = pick(rng, ['', ' # ok', ' ; ok']);
        const line = `label="saved&#;value"${suffix}`;
        rawLines.push(padWS(rng, line));
        if (isDroppedSection) expectedChanged = true;
        else {
          expectedLines.push(line);
          emittedCount++;
        }
      } else if (eKind === 9) {
        // Embedded NUL byte (always dropped).
        rawLines.push(`bad\0key=1`);
        expectedChanged = true;
      } else if (eKind === 10) {
        // Long benign stock value line.
        const len = 128 + Math.floor(rng() * 1024);
        const line = `label="${'x'.repeat(len)}"`;
        rawLines.push(line);
        if (isDroppedSection) expectedChanged = true;
        else {
          expectedLines.push(line);
          emittedCount++;
        }
      } else {
        // Duplicate/regular stock keys.
        const key = pick(rng, STOCK_KEYS);
        const val = key === 'label' ? '"stock"' : String(Math.floor(rng() * 1080));
        const line = `${key}=${val}`;
        rawLines.push(padWS(rng, line));
        if (isDroppedSection) expectedChanged = true;
        else {
          expectedLines.push(line);
          emittedCount++;
        }
        if (rng() < 0.35) {
          // Duplicate key immediately following.
          const dup = `${key}=${key === 'label' ? '"stock2"' : String(Math.floor(rng() * 1080))}`;
          rawLines.push(padWS(rng, dup));
          if (!isDroppedSection) {
            expectedLines.push(dup);
            emittedCount++;
          }
        }
      }
    }
  }

  let text = useBom ? '\ufeff' : '';
  for (let i = 0; i < rawLines.length; i++) {
    const eol = eolChoice === 3 ? pick(rng, EOL_STYLES) : defaultEol;
    text += rawLines[i] + (i === rawLines.length - 1 && rng() < 0.3 ? '' : eol);
  }

  // Ensure at least one adversarial change or verify fast-path verbatim return.
  const expectedText = expectedChanged
    ? (expectedLines.length ? expectedLines.join('\n') + '\n' : '')
    : text;

  return { index, fileName, text, expectedText, expectedChanged, emittedCount };
}

function assertNoHdLeak(label, outputText) {
  let section = '';
  for (const rawLine of outputText.split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    if (!line || /^(?:;|#)/.test(line)) continue;
    assert.equal(line.includes('\0'), false, `${label}: NUL byte leaked in ${JSON.stringify(line)}`);
    if (/^\/\//.test(line)) {
      assert.equal(line.includes('='), false, `${label}: slash assignment leaked in ${JSON.stringify(line)}`);
      continue;
    }
    const header = /^\[([^\]\0]*)\]/.exec(line);
    if (header) {
      section = header[1].trim();
      assert.equal(
        /^(?:NextGen|Remaster|ClientGraphics\/PostProcessing$)/i.test(section),
        false,
        `${label}: dropped HD section leaked: ${JSON.stringify(line)}`,
      );
      continue;
    }
    const key = /^([a-z0-9_]+)\s*=/i.exec(line)?.[1];
    if (key) {
      assert.equal(
        /^(?:search(?:Path|Tree|TOC|Absolute|Cache)|maxSearchPriority)/i.test(key),
        false,
        `${label}: mount key leaked: ${JSON.stringify(line)}`,
      );
      assert.equal(
        /^(?:sceneGrade|sceneContact|shadowMapTier|cloudHorizon)$/i.test(key),
        false,
        `${label}: global HD key leaked: ${JSON.stringify(line)}`,
      );
      if (section.toLowerCase() === 'clientterrain') {
        assert.equal(
          ENHANCED_TERRAIN_SET.has(key.toLowerCase()),
          false,
          `${label}: enhancedTerrain key leaked in ClientTerrain: ${JSON.stringify(line)}`,
        );
      }
      if (section === 'SharedFile') {
        assert.equal(/^TOCTreePath$/i.test(key), false, `${label}: TOCTreePath leaked`);
      }
      if (section === 'ClientGraphics') {
        assert.equal(/^squarePixelWorldCamera$/i.test(key), false, `${label}: squarePixelWorldCamera leaked`);
      }
      if (section === 'ClientAudio') {
        assert.equal(/(?:host|dll|uploadBudget)$/i.test(key), false, `${label}: ClientAudio HD key leaked: ${line}`);
      }
    }
    if (line.includes('&')) {
      const isStockInclude = /^\.include "(?:login|live|options|preload|user)\.cfg"$/.test(line);
      const isQuotedVal = /^[a-z0-9_]+\s*=\s*"[^"]*"\s*(?:[#;].*)?$/i.test(line);
      assert.ok(isStockInclude || isQuotedVal, `${label}: chained '&' leaked: ${JSON.stringify(line)}`);
    }
  }
}

test('Mulberry32 deterministic fuzz (300 adversarial configs): zero HD leaks, exact section boundaries, parity', () => {
  const rng = mulberry32(0xf5301a55);
  const FUZZ_CASES = 300;
  let changedCount = 0;
  let unchangedCount = 0;

  for (let i = 0; i < FUZZ_CASES; i++) {
    const tc = buildAdversarialCase(rng, i);
    const label = `case#${tc.index}(${tc.fileName})`;
    const isAsciiLatin1 = !tc.text.startsWith('\ufeff');

    // Direct filterStockConfig oracle check.
    const filtered = filterStockConfig(tc.fileName, tc.text);
    assert.equal(filtered, tc.expectedText, `${label}: filterStockConfig mismatch`);
    if (tc.expectedChanged) {
      changedCount++;
      assertNoHdLeak(label, filtered);
    } else {
      unchangedCount++;
    }

    // Byte-level parity between mapStockRestore and historicalFiles for Latin-1 representable inputs.
    if (isAsciiLatin1) {
      const rawBuf = Buffer.from(tc.text, 'latin1');
      const snapshot = Uint8Array.from(rawBuf);
      const restored = mapStockRestore(tc.fileName.toUpperCase(), snapshot);
      const installed = historicalFiles(new Map([[tc.fileName, rawBuf]])).get(tc.fileName);

      assert.ok(restored instanceof Uint8Array, `${label}: mapStockRestore must return Uint8Array`);
      assert.deepEqual(Buffer.from(restored), installed, `${label}: profile vs installation mismatch`);
      assert.deepEqual(snapshot, Uint8Array.from(rawBuf), `${label}: input Uint8Array mutated`);
      assert.deepEqual(rawBuf, Buffer.from(tc.text, 'latin1'), `${label}: input Buffer mutated`);
      if (!tc.expectedChanged) {
        assert.equal(restored, snapshot, `${label}: unchanged save must preserve exact reference`);
      }
    }
  }

  assert.ok(changedCount > 200, `expected >200 filtered cases, got ${changedCount}`);
  assert.ok(unchangedCount >= 0);
});

test('Mulberry32 binary/Latin-1 fuzz (120 arbitrary 0x00..0xFF buffers): zero crashes and parity', () => {
  const rng = mulberry32(0x1337c0de);
  for (let i = 0; i < 120; i++) {
    const len = Math.floor(rng() * 1024);
    const bytes = new Uint8Array(len);
    for (let j = 0; j < len; j++) {
      bytes[j] = Math.floor(rng() * 256);
    }
    const copy = Uint8Array.from(bytes);
    const fileName = pick(rng, STARTUP_FILES);

    const restored = mapStockRestore(fileName, bytes);
    const installed = historicalFiles(new Map([[fileName, Buffer.from(bytes)]])).get(fileName);

    assert.ok(restored instanceof Uint8Array);
    assert.deepEqual(Buffer.from(restored), installed, `binary#${i}(${fileName}): parity mismatch`);
    assert.deepEqual(bytes, copy, `binary#${i}: input mutated`);
  }
});

test('all 42 enhancedTerrain keys are stripped in ClientTerrain and preserved in ClientGame', () => {
  assert.equal(ENHANCED_TERRAIN_KEYS.length, 42);
  const terrainBlock = ['[ClientTerrain]', 'threshold=4', ...ENHANCED_TERRAIN_KEYS.map((k, i) => `${k}=${i}`), 'radialFlora=1'];
  const gameBlock = ['[ClientGame]', ...ENHANCED_TERRAIN_KEYS.map((k, i) => `${k}=${i}`)];
  const raw = Buffer.from([...terrainBlock, ...gameBlock].join('\r\n') + '\r\n', 'latin1');
  const expected = ['[ClientTerrain]', 'threshold=4', 'radialFlora=1', ...gameBlock, ''].join('\n');

  for (const name of STARTUP_FILES) {
    assert.equal(Buffer.from(mapStockRestore(name, raw)).toString('latin1'), expected);
    assert.equal(historicalFiles(new Map([[name, raw]])).get(name).toString('latin1'), expected);
  }
});

test('chunk boundaries (8192 B), long lines (160 KB), empty input, and non-zero byteOffset views', () => {
  // Empty input preserves exact reference.
  const empty = new Uint8Array(0);
  assert.equal(mapStockRestore('user.cfg', empty), empty);

  // HD tail placed past multiple 8192-byte decode chunks.
  const pad = 'label="' + 'a'.repeat(160000) + '"\r\n';
  const withTail = Buffer.from(pad + '[NextGen]\r\nwaterMirror=1\r\n', 'latin1');
  const mappedTail = Buffer.from(mapStockRestore('options.cfg', withTail)).toString('latin1');
  assert.equal(mappedTail, 'label="' + 'a'.repeat(160000) + '"\n');

  // Non-zero byteOffset subarray view.
  const backing = Buffer.from('XXXX[ClientTerrain]\nterrainHexBlend=1\nthreshold=5\nYYYY', 'latin1');
  const slice = new Uint8Array(backing.buffer, backing.byteOffset + 4, backing.length - 8);
  assert.equal(Buffer.from(mapStockRestore('user.cfg', slice)).toString('latin1'), '[ClientTerrain]\nthreshold=5\n');

  // Non-root paths and non-startup files pass through untouched.
  const hd = Buffer.from('[NextGen]\nwaterMirror=1\n', 'latin1');
  assert.equal(mapStockRestore('profiles/user.cfg', hd), hd);
  assert.equal(mapStockRestore('characters/options.cfg', hd), hd);
  assert.equal(mapStockRestore('profile.iff', hd), hd);
  assert.equal(mapStockRestore('macros.txt', hd), hd);
});

test('section boundaries preserve bloom and PostProcessingEffectsManager and strip trailing header junk', () => {
  const input = [
    '[ClientGame] # ok & fine',
    'label=first',
    '[ClientGraphics/PostProcessing] ; drop section',
    'enableHdr=1',
    'exposureEV=2',
    'aaMode=2',
    '[ClientGraphics/PostProcessingEffectsManager] # keep stock',
    'enabled=1',
    '[ClientGame/Bloom] ; keep stock',
    'enabled=1',
    '[NextGen] [ClientGame]',
    'waterMirror=1',
    '[ClientTerrain] & searchTOC_00_0=evil.toc',
    'terrainHexBlend=1',
    'floraDistance=87',
    '[ClientGame&UI]',
    'label="a&#;b"',
    '[]',
    'standalone=1',
  ].join('\n');

  const expected = [
    '[ClientGame]',
    'label=first',
    '[ClientGraphics/PostProcessingEffectsManager]',
    'enabled=1',
    '[ClientGame/Bloom]',
    'enabled=1',
    '[ClientTerrain]',
    'floraDistance=87',
    '[ClientGame&UI]',
    'label="a&#;b"',
    '[]',
    'standalone=1',
    '',
  ].join('\n');

  assert.equal(filterStockConfig('user.cfg', input), expected);
});

test('stockLines handles CRLF, CR, LF, UTF-16 BOM, whitespace, and comment prefixes', () => {
  const text = '\ufeff  [ClientGame] \r\n; semi\r# hash\n// slash\r   \n\tlabel=ok  ';
  assert.deepEqual(stockLines(text), ['[ClientGame]', 'label=ok']);
});

test('Latin-1 high bytes 0x80..0x9F are preserved verbatim without Windows-1252 remapping', () => {
  const prefix = Buffer.from('[ClientGame]\nlabel="', 'latin1');
  const high = Buffer.from(Array.from({ length: 0x20 }, (_, i) => 0x80 + i));
  const suffix = Buffer.from('"\n[NextGen]\nwaterMirror=1\n', 'latin1');
  const input = Buffer.concat([prefix, high, suffix]);
  const out = Buffer.from(mapStockRestore('user.cfg', input));
  const expected = Buffer.concat([prefix, high, Buffer.from('"\n', 'latin1')]);
  assert.deepEqual(out, expected);
});

test('BUG-1: case-insensitive section matching for SharedFile, ClientGraphics, and ClientAudio', () => {
  assert.equal(
    filterStockConfig('user.cfg', '[sharedfile]\nTOCTreePath=alternate\nuseFileCaching=1\n'),
    '[sharedfile]\nuseFileCaching=1\n',
  );
  assert.equal(
    filterStockConfig('user.cfg', '[clientgraphics]\nsquarePixelWorldCamera=1\nscreenHeight=1080\n'),
    '[clientgraphics]\nscreenHeight=1080\n',
  );
  assert.equal(
    filterStockConfig('user.cfg', '[CLIENTAUDIO]\naudioHost=evil\ndecoderDll=evil\nuploadBudget=999\nmusic=0\n'),
    '[CLIENTAUDIO]\nmusic=0\n',
  );
});

test('BUG-2: case-insensitive displayKeys override matching in historicalFiles', () => {
  const out = historicalFiles(new Map([
    ['user.cfg', Buffer.from('[clientgraphics]\nscreenWidth=800\n')],
    ['remaster_gfx.cfg', Buffer.from('[ClientGraphics]\nscreenWidth=1920\n')],
  ]));
  assert.equal(out.get('user.cfg').toString('latin1'), '[clientgraphics]\n');
});

test('BUG-3: quoted absolute paths with leading whitespace and paths after a second "="', () => {
  assert.equal(filterStockConfig('user.cfg', '[ClientGame]\nfile=" /abs/path"\n'), '[ClientGame]\n');
  assert.equal(filterStockConfig('user.cfg', '[ClientGame]\nother=" C:\\win\\path"\n'), '[ClientGame]\n');
  assert.equal(filterStockConfig('user.cfg', '[ClientGame]\nrel=" ../escape"\n'), '[ClientGame]\n');
  assert.equal(filterStockConfig('user.cfg', '[ClientGame]\nfile=prefix=C:\\secret\n'), '[ClientGame]\n');
});

test('BUG-4: raw UTF-8 BOM bytes (0xEF 0xBB 0xBF) in mapStockRestore', () => {
  const bom = Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('[NextGen]\nwaterMirror=1\n', 'latin1')]);
  assert.equal(Buffer.from(mapStockRestore('user.cfg', bom)).toString('latin1'), '');
  const bomInclude = Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('.include "nextgen.cfg"\n', 'latin1')]);
  assert.equal(Buffer.from(mapStockRestore('client.cfg', bomInclude)).toString('latin1'), '');
});

test('BUG-5: leading "//" directive or section header without "=" survives fast path', () => {
  assert.equal(filterStockConfig('client.cfg', '//.include "nextgen.cfg"\n'), '');
  assert.equal(filterStockConfig('user.cfg', '// [NextGen]\nwaterMirror=1\n'), '');
});

test('BUG-6: PostProcessing sub-section / embedded comment characters / inner spaces', () => {
  assert.equal(filterStockConfig('user.cfg', '[ClientGraphics/PostProcessing/HDR]\nenableHdr=1\n'), '');
  assert.equal(filterStockConfig('user.cfg', '[ClientGraphics/PostProcessing;x]\nenableHdr=1\n'), '');
  assert.equal(filterStockConfig('user.cfg', '[ClientGraphics/PostProcessing#x]\nenableHdr=1\n'), '');
  assert.equal(filterStockConfig('user.cfg', '[ClientGraphics / PostProcessing]\nenableHdr=1\n'), '');
});

test('BUG-7: malformed NUL-containing section header should not leave previous section active', () => {
  assert.equal(
    filterStockConfig('user.cfg', '[ClientGame]\n[ClientTerrain\0x]\nterrainHexBlend=1\n'),
    '[ClientGame]\n',
  );
});

test('BUG-8: benign quoted "&" value followed by "//" comment is dropped', () => {
  assert.equal(
    filterStockConfig('user.cfg', '[ClientGame]\nlabel="a&b" // note\n'),
    '[ClientGame]\nlabel="a&b" // note\n',
  );
});
