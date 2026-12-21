import { LoginError } from './login.js';
import { GamePeer } from './game-peer.js';
import * as wire from './world-messages.js';
import { EntityIndex } from './entities.js';
import { Dialogues, dialogueActions } from './dialogues.js';
import { Interactions } from './interactions.js';
import { Scene } from './scene.js';

// Match the server's protocol driver. Starting a scene, seeing our baselines
// and receiving the server's ready reply are separate events.
export class World {
  #actor;
  #token;
  #peer;
  #timer;
  #deadline;
  #sequence = 0;
  #baselines = false;
  #readyAt;
  #phase;
  #scene;
  #objects;
  #interactions;
  #dialogues;
  #lastCount = -1;
  #letters = new Set();
  #pending = new Map();
  #emit;
  #end;
  #closed = false;
  #assets;
  #view;

  constructor(ticket, emit, end, assets) {
    this.#assets = assets;
    this.#objects = new EntityIndex(value => assets?.template(value));
    this.#actor = ticket.character;
    this.#token = ticket.token;
    this.#emit = emit;
    this.#end = end;
  }

  start(target, Peer = GamePeer) {
    this.#phaseChange('connecting');
    this.#peer = new Peer(target, {
      open: () => {
        this.#phaseChange('authorizing');
        this.#peer.send(wire.authenticate(this.#token));
        this.#token.fill(0);
      },
      receive: packet => this.#receive(packet),
      fail: error => this.close(error.code),
    });
    this.#timer = setInterval(() => {
      try { this.tick(); } catch (error) { this.close(error.code || 'gameProtocol'); }
    }, 50);
  }

  #phaseChange(phase, extra = {}) {
    this.#phase = phase;
    this.#deadline = phase === 'ready' ? Infinity : performance.now() + (phase === 'leaving' ? 65000 : 45000);
    this.#emit({ type: 'state', phase, ...extra });
  }

  #receive(packet) {
    if (this.#closed) return;
    const event = wire.parseWorld(packet, this.#actor);
    if (!event) return;
    switch (event.type) {
      case 'permissions':
        if (this.#phase !== 'authorizing' || !event.allowed) throw new LoginError('denied');
        this.#phaseChange('selecting');
        this.#peer.send(wire.select(this.#actor.id));
        break;
      case 'scene':
        if (!['selecting', 'loading', 'ready'].includes(this.#phase)) throw new LoginError('gameProtocol');
        this.#baselines = false;
        this.#readyAt = undefined;
        this.#objects.clear();
        this.#lastCount = -1;
        this.#scene = { scene: event.scene, position: event.position, yaw: event.yaw };
        if (this.#assets) {
          const number = () => ++this.#sequence;
          this.#view = new Scene(this.#assets, this.#actor, this.#emit, this.#peer, this.#scene, number, this.#objects);
          if (this.#interactions) {
            this.#interactions.reset(this.#view);
            this.#dialogues.reset(this.#view);
          } else {
            const send = packet => this.#peer.send(packet);
            this.#interactions = new Interactions(this.#actor.id, this.#view, send, number);
            this.#dialogues = new Dialogues(this.#actor, this.#view, this.#interactions, this.#emit, send, number);
          }
        }
        this.#phaseChange('loading', this.#scene);
        this.#peer.send(wire.sceneReady());
        break;
      case 'serverReady':
        if (this.#phase === 'loading') this.#readyAt ??= performance.now() + 1000;
        break;
      case 'baselines':
      case 'object':
      case 'transform':
      case 'cell':
      case 'details':
      case 'appearance':
      case 'parent':
      case 'motion':
        if (event.id === this.#actor.id) {
          if (event.type === 'baselines' && this.#phase === 'loading') this.#baselines = true;
          if (event.type === 'transform') this.#peer.send(wire.teleportAck(this.#actor.id, event.sequence));
        }
        if (this.#view) this.#view.receive(event);
        else this.#objects.apply(event);
        break;
      case 'npcStart':
      case 'npcStop':
      case 'npcText':
      case 'npcChoices':
      case 'npcInvalid':
      case 'page':
      case 'pageClose':
        if (this.#phase === 'ready') this.#dialogues?.receive(event);
        break;
      case 'menu':
      case 'attributes':
        this.#interactions?.receive(event);
        break;
      case 'letter':
        this.#letters.add(event.id);
        this.#emit(event);
        break;
      case 'chat':
        if (event.text) this.#emit(event);
        break;
      case 'result': {
        this.#dialogues?.receive(event);
        this.#interactions?.receive(event);
        const pending = this.#pending.get(event.sequence);
        if (!pending || pending.kind !== event.kind) break;
        this.#pending.delete(event.sequence);
        this.#emit(event);
        break;
      }
      case 'logout':
        // Allow the reliable channel to acknowledge this packet before closing.
        queueMicrotask(() => this.close(this.#phase === 'leaving' ? 'loggedOut' : 'closed'));
        break;
    }
  }

  tick(now = performance.now()) {
    if (this.#closed) return;
    if (now >= this.#deadline) return this.close(this.#phase === 'leaving' ? 'logoutTimeout' : 'sceneTimeout');
    if (this.#phase === 'loading' && this.#baselines && this.#readyAt && now >= this.#readyAt) {
      this.#peer.send(wire.clientReady());
      this.#phaseChange('ready', this.#scene);
      this.#view?.start();
    }
    if (this.#phase === 'ready') {
      this.#view?.tick(now);
      this.#interactions?.tick(now);
      this.#dialogues?.tick(now);
    }
    if (this.#phase === 'ready' && this.#objects.size !== this.#lastCount) {
      this.#lastCount = this.#objects.size;
      this.#emit({ type: 'objects', count: this.#lastCount });
    }
    for (const [sequence, { kind, due }] of this.#pending) {
      if (now > due) {
        this.#pending.delete(sequence);
        this.#emit({ type: 'result', sequence, kind, result: -1 });
      }
    }
  }

  action(action) {
    if (this.#closed || !action || typeof action !== 'object') throw new LoginError('closed');
    if (action.kind === 'leave') {
      if (this.#phase === 'leaving') return {};
      if (this.#phase !== 'ready') {
        this.close('cancelled');
        return {};
      }
      // Use the same two server commands as protocol_driver64.cpp. Await
      // LogoutMessage instead of claiming success upon sending a UDP packet.
      this.#interactions?.reset();
      this.#dialogues?.reset();
      this.#phaseChange('leaving');
      this.#peer.send(wire.sit(this.#actor.id, ++this.#sequence));
      this.#peer.send(wire.logout(this.#actor.id, ++this.#sequence));
      return {};
    }
    if (this.#phase !== 'ready') throw new LoginError('notReady');
    if (action.kind === 'menu' || action.kind === 'examine') {
      if (!this.#interactions) throw new LoginError('target');
      return this.#interactions.request(action);
    }
    if (dialogueActions.has(action.kind)) {
      if (!this.#dialogues) throw new LoginError('target');
      return this.#dialogues.action(action);
    }
    if (action.kind === 'move') {
      if (!this.#view) throw new LoginError('noScene');
      this.#view.move(action);
      return {};
    }
    const sequence = ++this.#sequence;
    if (action.kind === 'read') {
      if (!this.#letters.has(action.id)) throw new LoginError('letter');
      this.#peer.send(wire.readMail(sequence, action.id));
      return { sequence };
    }
    if (this.#pending.size >= 12) throw new LoginError('busy');
    const packet = wire.compose(this.#actor.id, sequence, action);
    this.#peer.send(packet);
    this.#pending.set(sequence, { kind: action.kind, due: performance.now() + 20000 });
    return { sequence };
  }

  close(reason = 'cancelled') {
    if (this.#closed) return;
    this.#closed = true;
    clearInterval(this.#timer);
    this.#token.fill(0);
    this.#peer?.close();
    this.#interactions?.reset();
    this.#dialogues?.reset();
    this.#pending.clear();
    this.#letters.clear();
    this.#end(reason);
  }
}
