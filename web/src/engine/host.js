// The game host: runs the TEG server (WebAssembly) and its robots in this page.
//
// Remote players reach it over WebRTC; the local player through an in-page
// pipe. Either way a connection is { send(text), close() } on the peer side
// and the host hands back { receive(text), hangup() }.
//
// Everything crossing a module boundary is delivered asynchronously: the C++
// code is not re-entrant (the server may be in the middle of processing a
// line when it sends something that makes a robot answer).

import { later, toWasm, withLanguage } from './util.js';

export class TegHost {
  /**
   * @param {object} factories  { createTegServer, createTegRobot } from the
   *                            Emscripten builds.
   * @param {object} [options]  { seed, robotTickMs, robotDelayMs, log, lang }
   *   robotDelayMs: number, or function returning it, of milliseconds each
   *   robot move (placing, attacking, moving, ending the turn) waits before
   *   reaching the server, so people can follow what the robots do.
   */
  static async create(factories, options = {}) {
    const host = new TegHost(factories, options);
    host.server = await factories.createTegServer(withLanguage({
      onSend: (id, text) => host.#toPeer(id, text),
      onClosed: (id) => host.#closed(id),
      onLaunchRobot: (id) => host.#launchRobot(id),
      print: (t) => host.log('[server]', t),
      printErr: (t) => host.log('[server]', t),
    }, host.lang));
    const seed = options.seed ?? (Math.random() * 0x7fffffff) >>> 0;
    host.server._teg_server_init(seed);
    return host;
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
      }),
    };
  }

  #feed(id, text) {
    if (!this.peers.has(id)) return;
    toWasm(this.server, text, (ptr, len) => this.server._teg_server_feed(id, ptr, len));
  }

  #toPeer(id, text) {
    const peer = this.peers.get(id);
    if (peer) later(() => peer.send(text));
  }

  #closed(id) {
    const peer = this.peers.get(id);
    this.peers.delete(id);
    if (peer) later(() => peer.close());
  }

  // The server asked for a robot on connection \p id (it already counts it).
  async #launchRobot(id) {
    const robot = { module: null, timer: null, inbox: [], pending: 0, queue: Promise.resolve() };
    this.robots.add(robot);
    const stop = () => {
      clearTimeout(robot.timer);
      this.robots.delete(robot);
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
      arguments: ['--connected'],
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
