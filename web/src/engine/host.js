// The game host: runs the TEG server (WebAssembly) and its robots in this page.
//
// Remote players reach it over WebRTC; the local player through an in-page
// pipe. Either way a connection is { send(text), close() } on the peer side
// and the host hands back { receive(text), hangup() }.
//
// Everything crossing a module boundary is delivered asynchronously: the C++
// code is not re-entrant (the server may be in the middle of processing a
// line when it sends something that makes a robot answer).
//
// Saved games: when a player's phase starts (placing armies, or a turn), the
// host hands a copy of the server's memory to options.onSave; restore() loads
// it into a fresh server, where every player is disconnected but keeps its
// seat, and each one comes back with the usual reconnection (same name).
// Whoever reconnects is told again whose phase it is, so the game goes on
// from the start of that phase.

import { later, toWasm, withLanguage } from './util.js';

export class TegHost {
  /**
   * @param {object} factories  { createTegServer, createTegRobot } from the
   *                            Emscripten builds.
   * @param {object} [options]  { seed, robotTickMs, robotDelayMs, log, lang, onSave }
   *   robotDelayMs: number, or function returning it, of milliseconds each
   *   robot move (placing, attacking, moving, ending the turn) waits before
   *   reaching the server, so people can follow what the robots do.
   *   onSave({ memory, turnLine, round, robots }) when a phase starts, onSave(null)
   *   when the game ends.
   */
  static async create(factories, options = {}) {
    const host = new TegHost(factories, options);
    host.server = await host.#createServer();
    const seed = options.seed ?? (Math.random() * 0x7fffffff) >>> 0;
    host.server._teg_server_init(seed);
    return host;
  }

  /**
   * A host resuming \p saved (what onSave got). Connect the local player
   * (same name as before) and then call resumeRobots().
   */
  static async restore(factories, options, saved) {
    const host = new TegHost(factories, options);
    host.server = await host.#createServer();
    // Same build, same layout: the saved memory replaces the fresh one. A
    // malloc() grows the memory the way Emscripten expects, if needed.
    const have = host.server.wasmMemory.buffer.byteLength;
    if (have < saved.memory.length) host.server._malloc(saved.memory.length - have + 65536);
    new Uint8Array(host.server.wasmMemory.buffer).set(saved.memory);
    host.server._teg_server_detach_all();
    host.turnLine = saved.turnLine;
    host.savedRobots = saved.robots ?? [];
    return host;
  }

  /** Bring back the robots of a restored game, each with its name. */
  resumeRobots() {
    for (const name of this.savedRobots ?? []) this.#launchRobot(this.server._teg_server_open(), name);
    this.savedRobots = [];
  }

  #createServer() {
    return this.factories.createTegServer(withLanguage({
      onSend: (id, text) => this.#toPeer(id, text),
      onClosed: (id) => this.#closed(id),
      onLaunchRobot: (id) => this.#launchRobot(id),
      print: (t) => this.log('[server]', t),
      printErr: (t) => this.log('[server]', t),
    }, this.lang));
  }

  constructor(factories, options) {
    this.factories = factories;
    this.robotTickMs = options.robotTickMs ?? 1000;
    const delay = options.robotDelayMs ?? 0;
    this.robotDelayMs = typeof delay === 'function' ? delay : () => delay;
    this.log = options.log ?? (() => {});
    this.lang = options.lang;
    /** @type {Map<number, {send:(t:string)=>void, close:()=>void}>} */
    this.peers = new Map();
    this.robots = new Set();
    /** @type {Map<number, object>} robots by connection id */
    this.robotById = new Map();
    this.onSave = options.onSave ?? null;
    this.turnLine = null; // the server's last "whose phase is it" message
    this.round = null;
    this.saveDue = false;
    this.savedKey = null;
    this.ended = false;
    this.resync = new Set(); // reconnecting peers still to be told turnLine
  }

  /**
   * Attach a peer. \p peer.send delivers server output to it, \p peer.close
   * is called when the server drops it.
   */
  connect(peer) {
    const id = this.server._teg_server_open();
    this.peers.set(id, peer);
    return {
      id,
      receive: (text) => later(() => this.#feed(id, text)),
      hangup: () => later(() => {
        if (this.peers.has(id)) this.server._teg_server_hangup(id);
        this.#maybeSave();
      }),
    };
  }

  #feed(id, text) {
    if (!this.peers.has(id)) return;
    toWasm(this.server, text, (ptr, len) => this.server._teg_server_feed(id, ptr, len));
    this.#maybeSave();
  }

  #toPeer(id, text) {
    const peer = this.peers.get(id);
    let resync = false;
    for (const part of text.split(/[;\n]/)) {
      const seg = part.trim();
      const [token, args = ''] = seg.split('=');
      if (token === 'fichas' || token === 'fichas2' || token === 'fichasc' || token === 'turno') {
        this.turnLine = seg;
        this.saveDue = true;
      } else if (token === 'new_round') {
        this.round = args;
        if (this.resync.delete(id)) resync = true;
      } else if (token === 'winner') {
        this.ended = true;
        this.saveDue = true;
      } else if (token === 'reconnect') {
        this.resync.add(id);
      }
      if ((token === 'player_id' || token === 'reconnect') && this.robotById.has(id)) {
        this.robotById.get(id).name = args.split(',')[0];
      }
    }
    if (!peer) return;
    later(() => peer.send(text));
    // a player coming back (a restored game, or a rejoin) learns whose phase it is
    if (resync && this.turnLine) later(() => peer.send(`${this.turnLine}\n`));
  }

  // After the server is done with a message: save if a phase just started.
  #maybeSave() {
    if (!this.saveDue || !this.onSave) return;
    this.saveDue = false;
    if (this.ended) {
      this.savedKey = null;
      this.onSave(null);
      return;
    }
    const key = `${this.round}|${this.turnLine}`;
    if (key === this.savedKey) return;
    this.savedKey = key;
    this.onSave({
      memory: new Uint8Array(this.server.wasmMemory.buffer).slice(),
      turnLine: this.turnLine,
      round: Number(this.round?.split(',')[1]) || null, // "who started,number"
      robots: [...this.robots].map((r) => r.name).filter(Boolean),
    });
  }

  #closed(id) {
    const peer = this.peers.get(id);
    this.peers.delete(id);
    if (peer) later(() => peer.close());
  }

  // A robot on connection \p id: asked by the server (it already counts it),
  // or coming back to a restored game as \p name.
  async #launchRobot(id, name = null) {
    const robot = { module: null, timer: null, inbox: [], pending: 0, queue: Promise.resolve(), name };
    this.robots.add(robot);
    this.robotById.set(id, robot);
    const stop = () => {
      clearTimeout(robot.timer);
      this.robots.delete(robot);
      this.robotById.delete(id);
      robot.module = null;
    };
    this.peers.set(id, {
      send: (text) => {
        if (robot.module) feedRobot(text);
        else robot.inbox.push(text);
      },
      close: () => {
        if (robot.module) robot.module._teg_client_hangup();
        stop();
      },
    });
    const feedRobot = (text) =>
      toWasm(robot.module, text, (ptr, len) => robot.module._teg_client_feed(ptr, len));

    // Moves wait before reaching the server; everything keeps its order.
    const MOVE = /(^|;)\s*(fichas2?|fichasc|ataque|tropas|reagrupe|tarjeta|canje|ejer2|turno)\b/;
    const fromRobot = (text) => {
      const wait = MOVE.test(text) ? this.robotDelayMs() : 0;
      robot.pending++;
      robot.queue = robot.queue.then(() => new Promise((resolve) => setTimeout(() => {
        robot.pending--;
        this.#feed(id, text);
        resolve();
      }, wait)));
    };

    const module = await this.factories.createTegRobot(withLanguage({
      arguments: name ? ['--connected', '--name', name] : ['--connected'],
      onSend: fromRobot,
      onExit: () => {
        stop();
        later(() => {
          if (this.peers.has(id)) this.server._teg_server_hangup(id);
        });
      },
      print: (t) => this.log('[robot]', t),
      printErr: (t) => this.log('[robot]', t),
    }, this.lang));
    if (!this.robots.has(robot)) return; // dropped while loading
    robot.module = module;
    for (const text of robot.inbox.splice(0)) feedRobot(text);

    const tick = () => {
      if (!robot.module) return;
      // A robot with moves still on their way must not be asked again.
      if (robot.pending > 0) {
        robot.timer = setTimeout(tick, this.robotTickMs);
        return;
      }
      const seconds = robot.module._teg_robot_tick();
      robot.timer = setTimeout(tick, Math.max(1, seconds) * this.robotTickMs);
    };
    robot.timer = setTimeout(tick, this.robotTickMs);
  }

  stop() {
    for (const robot of this.robots) clearTimeout(robot.timer);
    this.robots.clear();
    for (const [id] of this.peers) this.server._teg_server_hangup(id);
  }
}
