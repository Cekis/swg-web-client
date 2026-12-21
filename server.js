import manifest from './package.json' with { type: 'json' };
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { clientTarget } from './lib/deployment.js';
import { destination } from './lib/destination.js';
import { validHost, validPort } from './public/endpoint.js';
import { pathToFileURL } from 'node:url';
import { LoginError } from './lib/login.js';
import { exchange } from './lib/exchange.js';
import { World } from './lib/world.js';
import { attachUdpRelay } from './lib/udp-relay.js';
import { createNativeApp } from './lib/native-app.js';
import { GameFiles, installationFolder, listFolders } from './lib/game-files.js';
import { previewScene } from './lib/scene.js';
import { loadEditionSurveys,studyFor } from './lib/rori-editions.js';
import { compileFixtures, fixturesFor, loadFixtures } from './lib/rori-fixtures.js';
import { roriScene } from './lib/rori.js';
import { roriExhibit } from './lib/rori-exhibit.js';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css']],
  ['/client.js', ['client.js', 'text/javascript']],
  ['/endpoint.js', ['endpoint.js', 'text/javascript']],
  ['/world.js', ['world.js', 'text/javascript']],
  ['/world.css', ['world.css', 'text/css']],
  ['/inventory.css', ['inventory.css', 'text/css']],
  ['/inventory.js', ['inventory.js', 'text/javascript']],
  ['/packing.js', ['packing.js', 'text/javascript']],
  ['/portrait.js', ['portrait.js', 'text/javascript']],
  ['/panels.js', ['panels.js', 'text/javascript']],
  ['/conversation.js', ['conversation.js', 'text/javascript']],
  ['/preview-dialogues.js', ['preview-dialogues.js', 'text/javascript']],
  ['/panels.css', ['panels.css', 'text/css']],
  ['/targeting.js', ['targeting.js', 'text/javascript']],
  ['/examine.js', ['examine.js', 'text/javascript']],
  ['/controls.js', ['controls.js', 'text/javascript']],
  ['/radial.js', ['radial.js', 'text/javascript']],
  ['/placement.js', ['placement.js', 'text/javascript']],
  ['/interactions.css', ['interactions.css', 'text/css']],
  ['/star-field.js', ['star-field.js', 'text/javascript']],
  ['/stock-water.js', ['stock-water.js', 'text/javascript']],
  ['/visual-profile.js', ['visual-profile.js', 'text/javascript']],
  ['/river.js', ['river.js', 'text/javascript']],
  ['/river-waves.js', ['river-waves.js', 'text/javascript']],
  ['/field.js', ['field.js', 'text/javascript']],
  ['/terrain-blend.js', ['terrain-blend.js', 'text/javascript']],
  ['/world-sky.js', ['world-sky.js', 'text/javascript']],
  ['/world-landscape.js', ['world-landscape.js', 'text/javascript']],
  ['/rori-radial.js', ['rori-radial.js', 'text/javascript']],
  ['/rori-census.js', ['rori-census.js', 'text/javascript']],
  ['/horizon.js', ['horizon.js', 'text/javascript']],
  ['/terrain-layers.js', ['terrain-layers.js', 'text/javascript']],
  ['/original-wall.js', ['original-wall.js', 'text/javascript']],
  ['/hd-actor.js', ['hd-actor.js','text/javascript']],
  ['/hd-shadow.js', ['hd-shadow.js','text/javascript']],
  ['/dragonfly.js', ['dragonfly.js', 'text/javascript']],
  ['/brush.js', ['brush.js', 'text/javascript']],
  ['/original-fixture.js', ['original-fixture.js','text/javascript']],
  ['/original-field.js', ['original-field.js', 'text/javascript']],
  ['/interior-floor-worker.js', ['interior-floor-worker.js','text/javascript']],
  ['/interior-floor.js', ['interior-floor.js','text/javascript']],
  ['/interior-occlusion.js', ['interior-occlusion.js','text/javascript']],
  ['/console-sockets.js', ['console-sockets.js','text/javascript']],
  ['/original-actor.js', ['original-actor.js', 'text/javascript']],
  ['/cell-lights.js', ['cell-lights.js', 'text/javascript']],
  ['/land.js', ['land.js', 'text/javascript']],
  ['/rori-sky.js', ['rori-sky.js', 'text/javascript']],
  ['/lod.js', ['lod.js', 'text/javascript']],
  ['/viewport.js', ['viewport.js', 'text/javascript']],
  ['/rig.js', ['rig.js', 'text/javascript']],
  ['/motion.js', ['motion.js', 'text/javascript']],
  ['/navigation.js', ['navigation.js', 'text/javascript']],
  ['/visual-loader.js', ['visual-loader.js', 'text/javascript']],
  ['/materials.js', ['materials.js', 'text/javascript']],
  ['/dds.js', ['dds.js', 'text/javascript']],
  ['/three.module.js', ['../node_modules/three/build/three.module.js', 'text/javascript']],
  ['/three.core.js', ['../node_modules/three/build/three.core.js', 'text/javascript']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']],
  ['/spaceport.png', ['spaceport.png', 'image/png']],
]);

async function readBody(req, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new LoginError('invalid');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new LoginError('invalid');
  }
}

function streamWorld(res, ticket, target, release, assets) {
  const key = randomUUID();
  let heartbeat;
  function emit(event) {
    if (res.destroyed || res.writableEnded) return;
    if (res.writableLength > 1024 * 1024) return res.destroy();
    res.write(JSON.stringify(event) + '\n');
  }
  const world = new World(ticket, emit, reason => {
    clearInterval(heartbeat);
    release();
    emit({ type: 'end', reason });
    res.end();
  }, assets);
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'X-World-Session': key,
    'X-Accel-Buffering': 'no',
  });
  res.on('close', () => world.close());
  heartbeat = setInterval(() => emit({ type: 'heartbeat' }), 10000);
  try { world.start(target); }
  catch { world.close('gameOffline'); return; }
  return { key, world };
}

export function gateway(defaults = { host: '', port: '' }, game = new GameFiles(), { previewOnly = false, survey, fixtures, native } = {}) {
  const surveyEditions=previewOnly?['historical','hd'].filter(e=>studyFor(survey,e)):[];
  const fixtureEditions=surveyEditions.filter(e=>fixturesFor(fixtures,e,studyFor(survey,e)));
  const manual = defaults.host === '' && defaults.port === '' && defaults.gamePort == null;
  if (!manual && (!validHost(defaults.host) || !validPort(defaults.port) ||
      (defaults.gamePort != null && !validPort(defaults.gamePort)))) throw new Error('Invalid SWG login target.');
  // The native WebAssembly client is opt-in (SWG_NATIVE_APP); offline previews never offer it.
  const nativeRoute = native && !previewOnly ? createNativeApp({ ...native, game }) : null;
  let pending;
  let choosing = false;
  let active;
  const server = createServer(async (req, res) => {
    const local = '127.0.0.1:' + server.address().port;
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== local) return json(403, { error: 'origin' });
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      if (nativeRoute && await nativeRoute(req, res)) return;
      if (req.method === 'GET' && files.has(req.url)) {
        const [file, type] = files.get(req.url);
        const data = await readFile(new URL('./public/' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': type });
        return res.end(data);
      }
      if (req.method === 'GET' && req.url === '/api/target') return json(200,
        previewOnly ? { host: '', port: '', previewOnly: true, survey: !!surveyEditions.length, ...(surveyEditions.length && {surveyEditions}),
          ...(fixtureEditions.length && {fixtureEditions}) } : defaults);
      // Offline mode has no world, login, check or action endpoint. An empty
      // hostname alone would still permit selecting a target in a POST.
      if (previewOnly && !['/api/game-files', '/api/preview', '/api/visual'].includes(req.url))
        return json(404, { error: 'missing' });
      if (req.method !== 'POST' || !['/api/game-files', '/api/check', '/api/login', '/api/enter', '/api/action', '/api/visual', '/api/preview'].includes(req.url)) {
        return json(404, { error: 'missing' });
      }
      if (req.headers.origin !== 'http://' + local ||
          req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return json(403, { error: 'origin' });
      }
      const data = await readBody(req, req.url === '/api/action' ? 12288 : 2048);
      if (req.url === '/api/game-files') {
        let folder;
        if (data.action === 'edition') {
          if (!['historical','hd'].includes(data.edition) || Object.keys(data).length !== 2)
            throw new LoginError('invalid');
        } else if (data.action === 'use' || data.action === 'browse') {
          const drives = data.action === 'browse' && data.folder === '';
          folder = drives ? '' : installationFolder(data.folder);
          if (folder === undefined || Object.keys(data).length !== 2 || process.platform !== 'win32') {
            throw new LoginError('invalid');
          }
        } else if (Object.keys(data).length !== 1 || !['status', 'choose', 'recheck'].includes(data.action)) {
          throw new LoginError('invalid');
        }
        if (data.action === 'status') return json(200, await game.status(!active && !pending));
        if (active) return json(409, { error: 'inWorld' });
        if (choosing || (pending && pending !== '/api/check')) return json(409, { error: 'busy' });
        if (data.action === 'browse') {
          const listing = await listFolders(folder, controller.signal);
          if (!res.destroyed) json(200, listing);
          return;
        }
        choosing = true;
        try {
          let result;
          if (data.action === 'edition') result = await game.selectEdition(data.edition, controller.signal);
          else if (data.action === 'recheck') result = await game.recheck(controller.signal);
          else result = await game.choose(controller.signal, folder);
          if (!res.destroyed) json(200, result);
          return;
        } finally { choosing = false; }
      }
      const sceneAssets = async () => {
        const assets = await game.requireAssets();
        const mode = req.headers['x-visual-edition'];
        if (mode != null && mode !== (assets.edition ?? 'historical')) throw new LoginError('gameFiles');
        return assets;
      };
      if (req.url === '/api/preview') {
        if (active) return json(409, { error: 'inWorld' });
        if (choosing || (pending && pending !== '/api/check')) return json(409, { error: 'busy' });
        const assets=await sceneAssets();
        if (Object.keys(data).length === 1) {
          if (data.scene === 'riverbank') return json(200, roriExhibit(assets,assets.riverbank));
          if (data.scene === 'rori' && assets.edition === 'hd') return json(200, roriScene(assets));
          if ((data.scene === 'survey'||data.scene === 'fixtures') && previewOnly) {
            const capture=studyFor(survey,assets.edition);
            const lab=data.scene === 'fixtures';
            const proof=lab && fixturesFor(fixtures,assets.edition,capture);
            if (!capture || (lab&&!proof)) return json(400,{error:'noScene'});
            const view=roriScene(assets,capture);
            if(lab){
              view.area='Rori material lab';
              view.field.fixtures=compileFixtures(assets,proof);
            }
            return json(200,view);
          }
        }
        if (data.scene !== undefined) return json(400, { error:'noScene' });
        return json(200, previewScene(assets, data.room));
      }
      if (req.url === '/api/visual') {
        const resource = await game.assets?.resource(data.key);
        if (res.destroyed) return;
        if (!resource) return json(404, { error: 'missing' });
        if (resource.encoding) res.setHeader('Content-Encoding', resource.encoding);
        res.writeHead(200, { 'Content-Type': resource.type, 'Content-Length': resource.bytes.length });
        return res.end(resource.bytes);
      }
      if (req.url === '/api/action') {
        if (!active || req.headers['x-world-session'] !== active.key) return json(403, { error: 'session' });
        return json(200, await active.world.action(data));
      }
      if (active && req.url !== '/api/check') return json(409, { error: 'inWorld' });
      if (pending || (choosing && req.url !== '/api/check')) return json(409, { error: 'busy' });
      // Support the packaged client's "server" field and the original "target" API.
      const { server: selected, target: original, ...payload } = data;
      if (selected !== undefined && original !== undefined) throw new LoginError('invalidServer');
      const target = destination(defaults, selected === undefined ? original : selected);
      if (req.url === '/api/check' && Object.keys(payload).length) throw new LoginError('invalid');
      pending = req.url;
      try {
        const assets = req.url === '/api/check' ? undefined : await sceneAssets();
        if (req.url === '/api/enter') {
          const { id, galaxyId, ...credentials } = payload;
          if (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id) || !Number.isInteger(galaxyId)) {
            throw new LoginError('character');
          }
          const ticket = await exchange(target, credentials, { signal: controller.signal, selection: { id, galaxyId } });
          if (controller.signal.aborted) return ticket.token.fill(0);
          try { await game.requireAssets(); }
          catch (error) { ticket.token.fill(0); throw error; }
          active = streamWorld(res, ticket, { ...target, gamePort: ticket.gamePort }, () => { active = undefined; }, assets);
          return;
        }
        const result = await exchange(target, req.url === '/api/login' ? payload : null,
          { signal: controller.signal });
        json(200, result);
      } finally {
        pending = undefined;
      }
    } catch (error) {
      const code = error instanceof LoginError ? error.code : 'internal';
      const status = { gameFiles: 409, noScene: 400, invalid: 400, invalidServer: 400, invalidMessage: 400, recipient: 400, letter: 400, notReady: 409,
        target: 409, invalidResponse: 400, range: 409, expired: 409, cooldown: 409, direction: 400, clock: 409, noFloor: 409, busy: 409, character: 403, rejected: 401,
        offline: 504, incomplete: 504, internal: 500 }[code] ?? 502;
      if (!res.destroyed) json(status, { error: code });
    }
  });
  server.requestTimeout = 15000;
  attachUdpRelay(server);
  server.on('close', () => game.close?.());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const previewOnly = process.argv.includes('--preview-only');
  const target = previewOnly ? { host: '', port: '' } : await clientTarget();
  const survey = previewOnly ? await loadEditionSurveys({
    historical:process.env.SWG_RORI_STUDY, hd:process.env.SWG_RORI_HD_STUDY
  }) : undefined;
  const fixtures=survey ? await loadFixtures({
    historical:process.env.SWG_RORI_FIXTURES, hd:process.env.SWG_RORI_HD_FIXTURES
  }) : undefined;
  const webPort = Number(process.env.SWG_WEB_PORT || manifest.config.webPort);
  if (!validPort(webPort)) throw new Error('Invalid SWG_WEB_PORT.');
  const game = previewOnly ? new GameFiles({file:process.env.SWG_PREVIEW_SETTINGS}) : new GameFiles();
  // Native WebAssembly client: --native-app <dir> or SWG_NATIVE_APP. Unset leaves /native off.
  const flag = process.argv.indexOf('--native-app');
  const nativeApp = flag > 0 ? process.argv[flag + 1] : process.env.SWG_NATIVE_APP;
  const native = nativeApp ? { appDir: nativeApp, present: process.env.SWG_NATIVE_PRESENT || 'canvas' } : undefined;
  const server = gateway(target,game,{previewOnly,survey,fixtures,native});
  server.on('error', error => {
    console.error('Cannot open the local web client on port %d (%s).', webPort, error.code);
    process.exitCode = 1;
  });
  server.listen(webPort, '127.0.0.1', () => {
    console.log('SWG Web Client   http://127.0.0.1:%d/', webPort);
    if (previewOnly) console.log('Offline preview only. Login and server connections are disabled.');
    else if (native) console.log('Native client   http://127.0.0.1:%d/native/', webPort);
    if (target.host) console.log('LoginServer      %s:%d   (UDP)', target.host, target.port);
    if (target.gamePort) console.log('ConnectionServer %s:%d   (UDP)', target.host, target.gamePort);
    console.log('Press Ctrl+C to stop.');
  });
}
