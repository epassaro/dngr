// A human player's game logic (the TEG client compiled to WebAssembly).
//
// The UI listens to 'gui' events (the gui_* callbacks of the C++ client),
// reads the state with snapshot() and acts with the methods below.

import { later, toWasm, withCString, withLanguage } from './util.js';

export const STATUS = Object.freeze({
  DISCONNECTED: 0, CONNECTED: 1, GAMEOVER: 2, ENABLED: 3, START: 4,
  PLACE1: 5, POSTPLACE1: 6, PLACE2: 7, POSTPLACE2: 8, IDLE: 9,
  PLACE_CONTINENTS: 10, EXCHANGE: 11, POSTPLACE_CONTINENTS: 12, PACT: 13,
  TURN_START: 14, ATTACK: 15, MOVE: 16, REGROUP: 17, CARD: 18, TURN_END: 19,
});

export class TegClient extends EventTarget {
  /**
   * @param {Function} createTegClient  factory from the Emscripten build
   * @param {object} [options]  { log, lang }
   */
  static async create(createTegClient, options = {}) {
    const client = new TegClient();
    const log = options.log ?? (() => {});
    client.module = await createTegClient(withLanguage({
      onGui: (event, args) => client.dispatchEvent(Object.assign(new Event('gui'), { name: event, args })),
      onEvent: (event) => {
        // "serverError:<token>": the server refused the request <token>
        const [name, token] = event.split(':');
        client.dispatchEvent(Object.assign(new Event('gui'), { name, args: token ? { token } : {} }));
      },
      onSend: (text) => {
        if (client.link) later(() => client.link?.send(text));
      },
      print: (t) => log('[client]', t),
      printErr: (t) => log('[client]', t),
    }, options.lang));
    return client;
  }

  /**
   * Join a game. \p link is { send(text) } towards the host; the host's
   * output must be passed to receive(), and its loss to hangup().
   */
  connect(link, name, { observer = false } = {}) {
    this.link = link;
    return withCString(this.module, name, (ptr) => this.module._teg_client_connect(ptr, observer ? 1 : 0)) === 1;
  }

  receive(text) {
    toWasm(this.module, text, (ptr, len) => this.module._teg_client_feed(ptr, len));
  }

  hangup() {
    this.module._teg_client_hangup();
    this.link = null;
  }

  disconnect() {
    this.module._teg_client_disconnect();
    this.link = null;
  }

  snapshot() {
    return JSON.parse(this.module.UTF8ToString(this.module._teg_client_snapshot()));
  }

  /** For each country id, the ids of its neighbours (fixed for the whole game). */
  adjacency() {
    this.neighbours ??= JSON.parse(this.module.UTF8ToString(this.module._teg_client_adjacency()));
    return this.neighbours;
  }

  /** Text of mission \p number; without argument, this player's secret mission. */
  missionText(number = -1) {
    return this.module.UTF8ToString(this.module._teg_client_mission_text(number));
  }

  chooseColor(color) { this.module._teg_client_choose_color(color); }
  setGameOptions({ secretMission = true, commonMission = true, fogOfWar = false, armies1 = 5, armies2 = 3, quickMode = false } = {}) {
    this.module._teg_client_set_game_options(+secretMission, +commonMission, +fogOfWar, armies1, armies2, +quickMode);
  }
  start() { this.module._teg_client_start(); }
  addRobot() { this.module._teg_client_add_robot(); }
  chat(text) { withCString(this.module, text, (ptr) => this.module._teg_client_chat(ptr)); }

  /** Left click (add=true) or right click on a country. */
  clickCountry(id, add = true) { this.module._teg_client_country_click(id, add ? 1 : 0); }
  hoverCountry(id, enter) { this.module._teg_client_country_hover(id, enter ? 1 : 0); }

  /** @returns {boolean} false when the placement is not complete yet */
  sendArmies() { return this.module._teg_client_send_armies() === 1; }
  resetAttack() { this.module._teg_client_reset_attack(); }
  repeatAttack() { this.module._teg_client_repeat_attack(); }
  moveAfterConquest(src, dst, count) { this.module._teg_client_move_after_conquest(src, dst, count); }
  startRegroup() { return this.module._teg_client_start_regroup() === 1; }
  regroup(src, dst, count) { this.module._teg_client_regroup(src, dst, count); }
  getCard() { this.module._teg_client_get_card(); }
  cardArmies(country) { this.module._teg_client_card_armies(country); }
  exchange(c1, c2, c3) { return this.module._teg_client_exchange(c1, c2, c3) === 1; }
  endTurn() { this.module._teg_client_end_turn(); }
  surrender() { this.module._teg_client_surrender(); }
  requestMission() { this.module._teg_client_request_mission(); }
  requestScores() { this.module._teg_client_request_scores(); }
  requestStatus() { this.module._teg_client_request_status(); }
}
