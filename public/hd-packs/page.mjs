// The HD pack page (SWG_HD_RECIPES=1 only): what is missing, what Start would download and how much disk space it
// needs. Nothing is downloaded until the player presses Start; the gateway does the work and this page only shows it.
const STATE = { ready: 'Built', partial: 'Built without some files', missing: 'Not built', interrupted: 'Stopped part way', other: 'Not the released file',
  downloading: 'Downloading recipe', building: 'Building', checking: 'Checking' };
const mb = n => (n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1) + ' GB' : Math.max(n ? 1 : 0, Math.round(n / 2 ** 20)) + ' MB');

// The new player's graphics settings (remaster_gfx.cfg), when the release has them.
const SETTINGS = { missing: 'Not downloaded', ready: 'Downloaded to the HD pack folder',
  yours: 'Your own file is used, unchanged (it is in your game folder)' };
const settingsText = s => (s.settings === 'missing' ? ' The graphics settings for new players are downloaded too (a few KB).' : '');

export function summary(s) {
  if (!s.missing && s.settings === 'missing') return 'The graphics settings for new players are not downloaded yet. Press Download and build.';
  if (!s.missing) return 'All HD packs are built. You can start the game.' + (s.partial ? ' ' + s.partial + (s.partial === 1 ? ' pack is' : ' packs are') +
    ' without some files because an original game file is missing or modified. After repairing your game folder, press Try again to complete ' +
    (s.partial === 1 ? 'it.' : 'them.') : '');
  return s.missing + ' HD pack' + (s.missing === 1 ? ' is' : 's are') + ' not built yet. Start downloads ' + s.downloadText +
    ' of recipes and needs ' + s.diskText + ' of free disk space' + (s.freeText ? ' (' + s.freeText + ' free).' : '.') + settingsText(s);
}

export function rows(s) {
  return s.packs.map(p => {
    const downloading = p.state === 'downloading';
    const done = downloading ? p.download.done : p.build.done, total = downloading ? p.download.bytes : p.build.bytes;
    const left = p.left ? ' (' + p.left + ' file' + (p.left === 1 ? '' : 's') + ' left out: ' + p.leftNames.join(', ') + (p.left > p.leftNames.length ? ' and ' + (p.left - p.leftNames.length) + ' more' : '') + ')' : '';
    return { name: p.name, state: (STATE[p.state] ?? p.state) + left, done, total, text: mb(done) + ' of ' + mb(total) };
  }).concat(s.settings ? [{ name: 'remaster_gfx.cfg', state: SETTINGS[s.settings], done: 0, total: 0, text: '' }] : []);
}

async function call(method, path) {
  const response = await fetch('/native/' + path, { method, headers: method === 'POST' ? { 'X-SWG-HD': '1' } : {}, cache: 'no-store' });
  if (!response.ok) throw Error('status ' + response.status);
  return response.json();
}

function render(doc, s) {
  doc.getElementById('hd-summary').textContent = summary(s);
  doc.getElementById('hd-message').textContent = s.message || '';
  const table = doc.getElementById('hd-list'), body = table.querySelector('tbody');
  table.hidden = false;
  body.replaceChildren(...rows(s).map(r => {
    const tr = doc.createElement('tr');
    const name = doc.createElement('td'); name.textContent = r.name;
    const state = doc.createElement('td'); state.textContent = r.state;
    const cell = doc.createElement('td');
    if (r.total) {
      const bar = doc.createElement('progress');
      bar.max = r.total; bar.value = r.done; bar.setAttribute('aria-label', r.name + ': ' + r.text);
      const label = doc.createElement('span'); label.textContent = r.text;
      cell.append(bar, label);
    }
    tr.append(name, state, cell);
    return tr;
  }));
  const start = doc.getElementById('hd-start'), pause = doc.getElementById('hd-pause');
  start.disabled = s.state === 'working' || !(s.missing || s.partial || s.settings === 'missing');
  start.textContent = !s.missing && s.partial ? 'Try again' : s.state === 'paused' || s.state === 'stopped' ? 'Continue' : 'Download and build';
  pause.hidden = s.state !== 'working';
  doc.getElementById('hd-continue').textContent = s.missing ? 'Continue to game without them' : 'Continue to game';
}

export function mount(doc = globalThis.document, win = globalThis) {
  let timer = 0;
  const show = s => {
    render(doc, s);
    win.clearTimeout(timer);
    if (s.state === 'working') timer = win.setTimeout(() => call('GET', 'hd-packs.json').then(show, fail), 1000);
  };
  const fail = () => { doc.getElementById('hd-message').textContent = 'The game gateway did not answer. Check that it is running, then reload this page.'; };
  doc.getElementById('hd-start').addEventListener('click', () => call('POST', 'hd-packs/start').then(show, fail));
  doc.getElementById('hd-pause').addEventListener('click', () => call('POST', 'hd-packs/pause').then(show, fail));
  return call('GET', 'hd-packs.json').then(show, fail);
}

if (globalThis.document?.getElementById?.('hd-packs')) mount();
