import { enterWorld } from './world.js';
import { previewProfile, previewRatio } from './visual-profile.js';
import { validHost, validPort } from './endpoint.js';

const $ = id => document.getElementById(id);
const panel = $('panel');
const server = $('server');
const submit = $('submit');
const account = $('account');
const login = $('login');
const roster = $('roster');
const host = $('login-host');
const port = $('login-port');
const useLocal = $('use-local');
let preset;
let signedIn;
let checking = false;

const errors = {
  offline: 'No reply from LoginServer. Check the server IP, UDP login port and server status.',
  closed: 'LoginServer closed the connection. Try again when the cluster is ready.',
  incomplete: 'The server answered, but the roster did not finish loading. Please try again.',
  protocol: 'This server sent an unsupported login response.',
  version: 'LoginServer requires a different client version.',
  rejected: 'LoginServer declined this account. Check the account name and whether the server supports password-free login.',
  invalidServer: 'Enter an IPv4 address and a UDP port from 1 to 65535.',
  invalid: 'Enter an account name of up to 64 bytes.',
  busy: 'Another check is in progress. Try again in a moment.',
  inWorld: 'A character session is already open. Leave the world in the other tab first.',
  internal: 'The local gateway is unavailable. Start the web client and refresh the page.',
};

const sample = {
  maxCharacters: 8,
  galaxies: [
    { id: 1, name: 'Aurora', status: 'Online', population: 'Light', online: 43 },
    { id: 2, name: 'Meridian', status: 'Loading' },
  ],
  characters: [
    { name: 'Kira Vel', id: '10000000001', galaxyId: 1, type: 'Normal', species: "Twi'lek", template: 1869526621 },
    { name: 'Dax Corren', id: '10000000002', galaxyId: 1, type: 'Normal', species: 'Rodian', template: 3415154589 },
    { name: 'Sevi Tal', id: '10000000003', galaxyId: 2, type: 'Jedi', species: 'Human', template: 3567725168 },
  ],
};

async function api(path, data, signal) {
  const options = data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : {};
  const timeout = AbortSignal.timeout(data?.action === 'browse' ? 8000 : 30000);
  const response = await fetch('/api/' + path, { ...options, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

let filesReady = false;
let selectingFolder = false;

function fileIssue({ issue, detail, ready }) {
  const messages = {
    invalidRemaster: ready
      ? 'The remaster could not load. Check the HD installer or select Historical Preservation.'
      : 'Check the HD files and select Check again. If the library is unavailable, use Historical Preservation once the game folder is ready.',
    noRemaster: 'No HD library found. Run Install HD.cmd or npm run hd -- starter, then restart the gateway.',
    invalid: 'Paste the full path to your game installation.',
    drives: 'Could not list drives. Paste the installation path from File Explorer.',
    folder: 'That folder is unavailable. Reconnect the drive or choose another installation.',
    index: 'Could not read ' + detail + '. Select the folder containing the game archives.',
    archive: 'Missing or incomplete archive ' + detail + '. Choose a complete SWG installation.',
    assets: 'Could not load .' + detail + ' assets from these archives. Check the game installation.',
    templates: 'The game archives are missing a readable object template table.',
    reader: 'The model reader could not load a character mesh. Check the installation and try again.',
    unreadable: 'These game files could not be read. Check the installation and folder permissions.',
    settings: 'Could not read game-folders.json. Choose the installation again.',
    save: 'Cannot save the folder. Extract the web client to a writable folder and try again.',
  };
  const error = messages[issue] || errors[issue];
  if (issue === 'noRemaster' || issue === 'invalidRemaster') return error;
  return error ? error + (ready ? ' Your current folder is still in use.' : '') : '';
}

const editions = $('visual-edition');
let fileState;
const quality=$('hd-quality'), resolution=$('hd-resolution');
function explainPreview(reset=false){
  const profile=previewProfile('hd',quality.value,reset?undefined:resolution.valueAsNumber);
  if(reset)resolution.value=profile.lines;
  const {innerWidth:w,innerHeight:h,devicePixelRatio:dpr}=window;
  const ratio=previewRatio(profile,w,h,dpr);
  const pixels=Math.floor(w*ratio)+' × '+Math.floor(h*ratio);
  const limit=profile.lines+'p'+(profile.lines===2160?' · 4K':'');
  $('hd-limit').value=limit;
  resolution.setAttribute('aria-valuetext',limit+' maximum');
  $('quality-help').textContent='Next HD preview at this window size · '+pixels+
    '. Graphics settings leave the installed artwork unchanged.';
}
quality.addEventListener('change',()=>explainPreview(true));
resolution.addEventListener('input',()=>explainPreview());
window.addEventListener('resize',()=>{ if(!$('preview-quality').hidden)explainPreview(); });
explainPreview(true);

function displayEdition(result) {
  const mode = result.edition === 'hd' ? 'hd' : 'historical';
  document.documentElement.dataset.edition = mode;
  $('rori').hidden = mode !== 'hd';
  $('preview-quality').hidden = mode !== 'hd';
  if(mode==='hd')explainPreview();
  $('survey').hidden = !(mode === 'hd' && result.overlay?.riverbank) &&
    !(preset?.survey && preset.surveyEditions?.includes(mode));
  $('fixtures').hidden = !preset?.fixtureEditions?.includes(mode);
  editions.hidden = !result.ready;
  for (const button of editions.querySelectorAll('input')) button.checked = button.value === mode;
  const overlay = result.overlay;
  const description = overlay?.library ? 'HD '+overlay.library+' · '+overlay.visuals.toLocaleString()+' items in '+overlay.project+(overlay.project===1?' archive':' archives')
    : overlay?.project ? overlay.project + ' Akilleez archives'
    : overlay?.visuals ? overlay.visuals.toLocaleString() + ' replacement assets' : 'Local artwork';
  $('edition-note').textContent = mode === 'hd' && overlay
    ? description +
      ' · ' + (overlay.missing ? overlay.missing + ' mounts unavailable' : 'Originals fill any gaps')
    : 'Original archives · Stock rendering settings';
}

editions.addEventListener('change', async event => {
  if (selectingFolder || checking || !filesReady) { displayEdition(fileState); return; }
  selectingFolder = true;
  const chosen = event.target.value;
  editions.setAttribute('aria-busy','true');
  editions.disabled = $('choose-folder').disabled = $('explore').disabled = $('rori').disabled = $('survey').disabled = $('fixtures').disabled =
    $('preview').disabled = submit.disabled = true;
  $('edition-note').textContent = chosen === 'hd' ? 'Reading remaster archives…' : 'Restoring original artwork…';
  try {
    const state = await api('game-files', { action:'edition', edition:chosen });
    displayFiles(state);
  } catch (error) {
    // A timeout can race a completed worker swap. Reconcile with the gateway
    // before enabling entry to the world, never guess which reader is live.
    try { displayFiles(await api('game-files',{action:'status'})); }
    catch { displayFiles({ ready:false, issue:'internal' }); }
    $('folder-error').textContent = errors[error.message] || 'Unable to change the visual mode. Check your game files and retry.';
    $('folder-error').hidden = false;
  } finally {
    selectingFolder = false;
    editions.disabled = $('choose-folder').disabled = $('explore').disabled = $('rori').disabled = $('survey').disabled = $('fixtures').disabled = $('preview').disabled = false;
    editions.setAttribute('aria-busy','false');
    editions.querySelector('input:checked')?.focus({preventScroll:true});
  }
});

function displayFiles(result) {
  fileState = result;
  displayEdition(result);
  const { ready, folder, count, archives } = result;
  filesReady = Boolean(ready);
  const section = $('client-files');
  section.classList.toggle('ready', filesReady);
  section.setAttribute('aria-busy', 'false');
  $('files-label').textContent = filesReady ? 'Game files ready' : 'Locate your game files';
  $('folder-help').hidden = filesReady;
  $('folder-path').textContent = folder || '';
  $('folder-path').hidden = !folder;
  $('folder-path').title = filesReady
    ? folder + ' · ' + count.toLocaleString() + ' assets in ' + archives + ' archives'
    : folder || '';
  const error = fileIssue(result);
  $('folder-error').textContent = error;
  $('folder-error').hidden = !error;
  $('choose-folder').hidden = false;
  $('choose-folder').className = filesReady ? 'link' : 'primary';
  $('choose-folder').querySelector('span').textContent = filesReady ? 'Change folder' : 'Choose client folder';
  $('recheck-folder').hidden = filesReady;
  $('previews').hidden = !filesReady;
  $('sign-in-fields').hidden = $('sign-in-fields').disabled = !filesReady || Boolean(preset?.previewOnly);
  submit.disabled = !filesReady || checking || !preset || preset.previewOnly;
}

async function setupFiles(action) {
  if (selectingFolder) return;
  selectingFolder = true;
  $('client-files').classList.remove('ready');
  $('client-files').setAttribute('aria-busy', 'true');
  $('files-label').textContent = 'Checking game files…';
  for (const id of ['folder-path', 'folder-help', 'folder-error', 'choose-folder', 'recheck-folder',
    'sign-in-fields', 'visual-edition', 'previews', 'notice']) $(id).hidden = true;
  $('sign-in-fields').disabled = true;
  try {
    const result = await api('game-files', { action });
    displayFiles(result);
  } catch (error) {
    displayFiles({ ready: false, issue: errors[error.message] ? error.message : 'internal' });
  } finally {
    selectingFolder = false;
  }
  if (filesReady && location.hash === '#preview') $('explore').click();
  else if (filesReady && location.hash === '#rori') $('rori').click();
  else if (filesReady && !$('survey').hidden && location.hash === '#survey') $('survey').click();
  else if (action !== 'status') {
    setupFocus();
  }
}

const folderDialog = $('folder-dialog');
const installation = $('installation');
const folderList = $('folder-list');
const feedback = $('folder-feedback');
let listing;
let folderRequest;

function folderMessage(message, state = '') {
  feedback.className = state;
  feedback.textContent = message;
}

function folderControls() {
  const verifying = installation.readOnly;
  const path = installation.value.trim();
  $('folder-home').disabled = verifying;
  $('folder-up').disabled = verifying || !listing?.folder;
  $('browse-folder').disabled = verifying || !path;
  $('use-folder').disabled = verifying || !path || (!listing && Boolean(folderRequest)) ||
    (path === listing?.folder && !listing.index);
  folderList.inert = verifying;
}

function showFolders(result) {
  listing = result;
  installation.value = result.folder;
  const rows = document.createDocumentFragment();
  for (const name of result.folders) {
    const row = element('button');
    row.type = 'button';
    row.append(icon(result.folder ? 'folder-icon' : 'drive-icon'), element('span', name), icon('right'));
    row.onclick = () => openFolder(result.folder ? result.folder.replace(/\\$/, '') + '\\' + name : name);
    rows.append(row);
  }
  if (!result.folders.length) rows.append(element('p', result.folder ? 'No subfolders' : 'No drives found'));
  folderList.replaceChildren(rows);
  folderList.scrollTop = 0;
  if (!result.folder) folderMessage('Choose a drive to browse or paste a folder path.');
  else if (result.index) folderMessage('Found sku0_client.toc. Select “Use folder” to check the archives.', 'found');
  else folderMessage('Open the folder containing sku0_client.toc.');
  folderControls();
  folderList.querySelector('button')?.focus({ preventScroll: true });
}

function stopFolderRequest() {
  folderRequest?.abort();
  folderRequest = undefined;
}

async function openFolder(folder, verify = false) {
  stopFolderRequest();
  const controller = new AbortController();
  folderRequest = controller;
  installation.readOnly = verify;
  if (!verify) {
    folderList.replaceChildren(element('p', 'Loading folders…'));
    installation.value = folder;
    listing = undefined;
  }
  folderControls();
  folderMessage(verify ? 'Checking game archives, models and textures…' : '');
  try {
    const result = await api('game-files', { action: verify ? 'use' : 'browse', folder }, controller.signal);
    if (controller.signal.aborted || !folderDialog.open) return;
    if (result.issue) {
      folderMessage(fileIssue(result), 'error');
    } else if (!verify) {
      showFolders(result);
      return;
    } else {
      displayFiles(result);
      folderDialog.close();
      if (location.hash === '#preview') $('explore').click();
      if (location.hash === '#rori') $('rori').click();
      if (!$('survey').hidden && location.hash === '#survey') $('survey').click();
      else setupFocus();
      return;
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    const fallback = verify ? 'internal' : folder ? 'folder' : 'drives';
    const issue = error.message === 'invalid' || errors[error.message] ? error.message : fallback;
    folderMessage(fileIssue({ issue }), 'error');
  } finally {
    if (folderRequest === controller) folderRequest = undefined;
  }
  if (!verify) folderList.replaceChildren(element('p', 'Choose This PC to see your drives.'));
  installation.readOnly = false;
  folderControls();
  installation.focus();
  installation.select();
}

$('choose-folder').onclick = () => {
  folderDialog.showModal();
  openFolder($('folder-path').textContent);
};
$('folder-home').onclick = () => openFolder('');
$('folder-up').onclick = () => openFolder(listing.parent);
$('browse-folder').onclick = () => openFolder(installation.value);
installation.oninput = () => {
  if (folderRequest) {
    stopFolderRequest();
    folderList.replaceChildren(element('p', 'Press Enter to browse this path.'));
  }
  folderControls();
  folderMessage('Press Enter to open this path or use the folder directly.');
};
installation.onkeydown = event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  if (!installation.readOnly) openFolder(installation.value);
};
$('folder-form').onsubmit = event => {
  event.preventDefault();
  if (!$('use-folder').disabled) openFolder(installation.value, true);
};
$('cancel-folder').onclick = () => folderDialog.close();
folderDialog.onclose = stopFolderRequest;
$('recheck-folder').onclick = () => setupFiles('recheck');

function returnToSetup() {
  reset();
  return setupFiles('status');
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function fields(items) {
  const list = element('dl');
  for (const [name, value] of items) {
    const row = element('div');
    row.append(element('dt', name), element('dd', value));
    list.append(row);
  }
  return list;
}

function dialog(kicker, title, contents, connection = false) {
  $('panel-kicker').textContent = kicker;
  $('panel-title').textContent = title;
  $('details').replaceChildren(...contents);
  $('check').hidden = !connection;
  $('enter').hidden = true;
  $('enter').onclick = null;
  $('status').textContent = '';
  panel.showModal();
}

function connectionStatus(ok, latency) {
  server.classList.toggle('online', ok);
  server.classList.toggle('offline', !ok);
  $('server-label').textContent = ok ? 'Server online' : 'No response';
  if (!$('check').hidden) {
    $('status').className = ok ? 'online' : 'offline';
    $('status').textContent = ok ? 'Handshake confirmed in ' + latency + ' ms.' : errors.offline;
  }
}

function matchesPreset(target) {
  return preset?.host && target.host === preset.host && target.port === preset.port;
}

function formTarget() {
  return { host: host.value.trim(), port: Number(port.value.trim()) };
}

function serverChanged() {
  const target = formTarget();
  host.setCustomValidity(validHost(target.host) ? '' : 'Enter the numeric server address supplied by the operator.');
  port.setCustomValidity(/^\d{1,5}$/.test(port.value.trim()) && validPort(target.port)
    ? '' : 'Enter a UDP port from 1 to 65535.');
  useLocal.hidden = !preset?.host || matchesPreset(target);
  $('notice').hidden = true;
  server.classList.remove('online', 'offline');
  $('server-label').textContent = 'Check server';
}

function setServerBusy(busy) {
  for (const control of [host, port, useLocal, editions, $('refresh'), $('check')]) control.disabled = busy;
  submit.disabled = busy || !filesReady || selectingFolder || Boolean(preset?.previewOnly);
}

host.oninput = port.oninput = serverChanged;
useLocal.onclick = () => {
  host.value = preset.host;
  port.value = preset.port;
  serverChanged();
  account.focus();
};

server.onclick = () => {
  if (!signedIn && (!host.reportValidity() || !port.reportValidity())) return;
  const target = signedIn?.target ?? formTarget();
  const local = matchesPreset(target) && preset.gamePort;
  dialog(local ? 'Local Docker' : 'SWG network', 'Login server', [
    fields([['Server IP', target.host], ['Login UDP', target.port],
      ['Game UDP', local || 'From the selected galaxy'], ['Sign-in', 'Account name only']]),
    element('p', 'Check whether LoginServer responds without sending your account name. Galaxy availability is checked at sign-in.'),
  ], true);
};

async function checkConnection() {
  if (checking) return;
  checking = true;
  setServerBusy(true);
  $('check').textContent = 'Checking…';
  $('server-label').textContent = 'Checking…';
  $('status').textContent = '';
  try {
    const { latencyMs } = await api('check', { target: signedIn?.target ?? formTarget() });
    connectionStatus(true, latencyMs);
  } catch (error) {
    connectionStatus(false);
    if (!$('check').hidden) $('status').textContent = errors[error.message] || errors.internal;
  } finally {
    checking = false;
    setServerBusy(false);
    $('check').textContent = 'Check connection';
  }
}
$('check').onclick = checkConnection;

$('about').onclick = () => dialog('SWG Source  /  v0.7 preview', 'About this client', [
  element('p', 'WASD moves relative to the camera and activates mouse look. Move the mouse to turn and hold Shift to walk. Alt switches between mouse look and the cursor. With the cursor visible, drag to look or right-drag to turn. Esc stops movement and releases the mouse. V switches cameras.'),
  element('p', 'Click a character or terminal to select it. Right-click or press R to open its menu. Tab cycles visible targets, E examines and N toggles names. Escape closes a panel or clears the selection.'),
  element('p', 'Press I for your inventory, equipment and status. In the offline preview, try on a jacket and use Restore outfit. Live inventory is read only.'),
  element('p', 'Choose Converse on a friendly speaker or Use on a supported terminal. Click a reply beside the speaker or press its number. Esc ends the conversation. Try the visitor pass in the offline preview. Live choices can affect your character.'),
  element('p', 'The client uses local models and animations for you and nearby characters. Missing outfits and unsupported appearances use substitutes from the same installation.'),
  element('p', 'Use Leave world to log out before closing the tab. The client waits for the game server to confirm logout.'),
  element('p', 'Preview mode uses fictional characters. Preview messages stay in this tab.'),
]);

const full = $('fullscreen');
full.hidden = !document.fullscreenEnabled;
full.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    dialog('Display', 'Full screen unavailable', [element('p', 'Your browser blocked full screen for this page.')]);
  }
};
document.onfullscreenchange = () => {
  const active = Boolean(document.fullscreenElement);
  full.title = active ? 'Exit full screen' : 'Full screen';
  full.setAttribute('aria-label', full.title);
  full.replaceChildren(icon(active ? 'shrink' : 'full'));
};

function characterRow(character, galaxy, preview) {
  const row = element('button', undefined, 'row');
  const initials = character.name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('');
  const avatar = element('span', initials.toUpperCase(), 'avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const title = element('span', character.name, 'group-title');
  const description = [character.species, character.type === 'Normal' ? '' : character.type].filter(Boolean);
  title.append(element('small', description.join(' · ') || 'Standard character'));
  const arrow = icon('right');
  arrow.classList.add('chevron');
  row.append(avatar, title, arrow);
  row.onclick = () => {
    const available = preview || galaxy.status === 'Online';
    dialog(preview ? 'Preview  /  Sample character' : 'Character details', character.name, [
      fields([['Galaxy', galaxy.name], ['Status', galaxy.status], ['Species', character.species || 'Unknown'],
        ['Character type', character.type],
        ['Network ID', character.id], ['Template CRC', '0x' + character.template.toString(16).toUpperCase().padStart(8, '0')]]),
      element('p', preview ? 'Explore the chat and mailbox with sample data. Nothing is sent to the server.'
        : available ? 'Your character will appear online. Movement changes your saved position. Entering may disconnect another session on this account.'
          : 'Refresh the roster when this galaxy is online.'),
    ]);
    const enter = $('enter');
    enter.hidden = !available;
    enter.textContent = preview ? 'Preview session' : 'Enter world';
    enter.onclick = () => {
      panel.close();
      enter.onclick = null;
      enterWorld({ character, galaxy, preview, ...signedIn, onReturn: (reason, loggedOut, code) => {
        if (code === 'gameFiles') return returnToSetup();
        $('logout-notice').hidden = !loggedOut;
        $('logout-notice').textContent = loggedOut ? character.name + ' logged out. Server confirmed.' : '';
        $('refresh-error').hidden = !reason;
        $('refresh-error').textContent = reason || '';
        roster.hidden = false;
        row.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      } });
    };
  };
  return row;
}

function showRoster(data, preview) {
  const galaxies = new Map(data.galaxies.map(g => [g.id, { ...g, characters: [] }]));
  for (const character of data.characters) {
    if (!galaxies.has(character.galaxyId)) {
      galaxies.set(character.galaxyId, { name: 'Galaxy ' + character.galaxyId, status: 'Unknown', characters: [] });
    }
    galaxies.get(character.galaxyId).characters.push(character);
  }
  $('refresh').hidden = preview;
  server.hidden = preview;
  $('logout-notice').hidden = true;
  $('refresh-error').hidden = true;
  $('mode').textContent = preview ? 'Offline preview  /  Sample data'
    : signedIn.target.host + ':' + signedIn.target.port + '  /  ' + signedIn.username;
  const count = data.characters.length;
  $('summary').textContent = count + (data.maxCharacters > 0 ? ' of ' + data.maxCharacters : '') +
    (data.maxCharacters === 1 || (!data.maxCharacters && count === 1) ? ' character' : ' characters') +
    '  ·  ' + galaxies.size + (galaxies.size === 1 ? ' galaxy' : ' galaxies');
  const list = $('galaxies');
  list.replaceChildren();
  for (const galaxy of galaxies.values()) {
    const group = element('details');
    group.open = true;
    const heading = element('summary');
    const title = element('span', galaxy.name, 'group-title');
    const population = [];
    if (galaxy.online != null) population.push(galaxy.online + ' online');
    if (galaxy.population && galaxy.status !== 'Offline') population.push(galaxy.population + ' population');
    if (population.length) title.append(element('small', population.join(' · ')));
    const arrow = icon('right');
    arrow.classList.add('chevron');
    heading.append(icon('planet'), title, element('span', galaxy.status, 'state ' + galaxy.status.toLowerCase()), arrow);
    group.append(heading);
    for (const character of galaxy.characters) group.append(characterRow(character, galaxy, preview));
    if (!galaxy.characters.length) group.append(element('p', 'No characters on this galaxy.', 'empty'));
    list.append(group);
  }
  if (!galaxies.size) list.append(element('p', 'No galaxies were returned for this account.', 'empty'));
  $('back').querySelector('span').textContent = preview ? 'Back to sign in' : 'Sign out';
  login.hidden = true;
  roster.hidden = false;
  $('roster-title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function reset() {
  panel.close();
  $('enter').onclick = null;
  $('logout-notice').textContent = '';
  $('details').replaceChildren();
  $('panel-title').textContent = $('panel-kicker').textContent = '';
  $('galaxies').replaceChildren();
  $('summary').textContent = $('mode').textContent = '';
  $('notice').hidden = true;
  signedIn = undefined;
  server.hidden = false;
  account.value = '';
  roster.hidden = true;
  login.hidden = false;
}
function setupFocus() {
  const target = !filesReady ? $('choose-folder') : preset?.previewOnly
    ? editions.querySelector('input:checked') : account;
  target?.focus({ preventScroll:true });
}
$('back').onclick = () => {
  reset();
  setupFocus();
  window.scrollTo(0, 0);
};
window.addEventListener('pagehide', reset);
$('preview').onclick = () => { if (filesReady && !selectingFolder) showRoster(sample, true); };
$('explore').onclick = () => explore();
$('rori').onclick = () => explore('rori');
$('survey').onclick = () => {
  if ($('survey').hidden) return;
  if (preset?.surveyEditions?.includes(document.documentElement.dataset.edition)) explore('survey');
  else if (fileState?.overlay?.riverbank) explore('riverbank');
};
$('fixtures').onclick = () => { if(!$('fixtures').hidden) explore('fixtures'); };
function explore(scene) {
  if(scene==='fixtures' && !preset?.fixtureEditions?.includes(document.documentElement.dataset.edition))return;
  if (!filesReady || selectingFolder) return;
  // A URL fragment can programmatically click a hidden button.
  if ((scene==='rori' || scene==='riverbank') && document.documentElement.dataset.edition!=='hd') return;
  login.hidden = true;
  const character = scene ? { ...sample.characters[0], name: 'Ofen', species: 'Human' } : sample.characters[0];
  enterWorld({ character, galaxy: sample.galaxies[0], preview: true, scene,
    onReturn: (reason, loggedOut, code) => {
      if (['#preview','#rori','#survey'].includes(location.hash)) history.replaceState(null, '', location.pathname);
      if (code === 'gameFiles') return returnToSetup();
      login.hidden = false;
      setupFocus();
    } });
};

async function loadRoster(refresh) {
  if (!filesReady || selectingFolder || submit.disabled) return;
  const request = refresh ? signedIn : { username: account.value.trim(), target: formTarget() };
  $('logout-notice').hidden = true;
  const notice = $(refresh ? 'refresh-error' : 'notice');
  notice.hidden = true;
  setServerBusy(true);
  $('choose-folder').disabled = $('explore').disabled = $('rori').disabled = $('survey').disabled = $('fixtures').disabled = $('back').disabled = $('preview').disabled = server.disabled = account.disabled = true;
  $('refresh').querySelector('span').textContent = 'Refreshing…';
  submit.querySelector('span').textContent = 'Loading roster…';
  try {
    const result = await api('login', request);
    signedIn = request;
    $('server-label').textContent = 'Server online';
    server.classList.remove('offline');
    server.classList.add('online');
    showRoster(result, false);
  } catch (error) {
    if (error.message === 'gameFiles') return returnToSetup();
    if (error.message === 'offline') connectionStatus(false);
    notice.textContent = errors[error.message] || errors.internal;
    notice.hidden = false;
  } finally {
    setServerBusy(false);
    $('choose-folder').disabled = $('explore').disabled = $('rori').disabled = $('survey').disabled = $('fixtures').disabled = $('back').disabled = $('preview').disabled = server.disabled = account.disabled = false;
    $('refresh').querySelector('span').textContent = 'Refresh';
    submit.querySelector('span').textContent = 'Sign in';
  }
}
$('refresh').onclick = () => loadRoster(true);
$('credentials').onsubmit = event => {
  event.preventDefault();
  return loadRoster(false);
};

try {
  preset = await api('target');
  if (preset.host && !preset.gamePort) useLocal.textContent = 'Use saved server';
  host.value = preset.host;
  port.value = preset.port;
  if (preset.previewOnly) {
    server.hidden = $('server-fields').hidden = true;
    $('survey').hidden = !preset.survey || !preset.surveyEditions?.includes(document.documentElement.dataset.edition);
    $('fixtures').hidden = !preset.fixtureEditions?.includes(document.documentElement.dataset.edition);
    document.querySelector('.brand .edition').textContent = 'Offline preview';
  } else {
    serverChanged();
    server.disabled = host.disabled = port.disabled = false;
  }
  await setupFiles('status');
  if (preset.host && !login.hidden) await checkConnection();
  else if (!login.hidden) { if (preset.previewOnly) setupFocus(); else host.focus(); }
} catch {
  displayFiles({ ready: false, issue: 'internal' });
}
