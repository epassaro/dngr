// Feedback for what happens in the game: sounds, toasts and effects on the
// board. Each game event triggers the three together (see main.js).
//
// Sounds are synthesized with Web Audio: no files, no licenses.

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Sound {
  constructor() {
    this.muted = localStorage.getItem('teg-muted') === '1';
    this.ctx = null;
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem('teg-muted', muted ? '1' : '0');
  }

  // Browsers only allow audio after a user gesture: create the context lazily.
  #audio() {
    if (this.muted) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  #tone(freq, { at = 0, dur = 0.12, type = 'sine', gain = 0.15, slide = 0 } = {}) {
    const ctx = this.#audio();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  #noise({ at = 0, dur = 0.05, gain = 0.2, freq = 1800 } = {}) {
    const ctx = this.#audio();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t);
  }

  /** One army placed (pitch rises a little with the count). */
  place(n = 0) { this.#tone(520 + Math.min(n, 12) * 25, { dur: 0.07, type: 'triangle', gain: 0.12 }); }
  /** One army removed. */
  unplace() { this.#tone(420, { dur: 0.07, type: 'triangle', gain: 0.1, slide: 0.8 }); }
  /** Dice rattling. */
  dice() {
    for (let i = 0; i < 5; i++) this.#noise({ at: i * 0.045 + Math.random() * 0.02, dur: 0.04, freq: 1500 + Math.random() * 1500 });
  }
  /** Outcome of one roll: attacker won (good) or lost (bad), from the listener's side. */
  outcome(good) {
    if (good) this.#tone(660, { at: 0.25, dur: 0.12, type: 'square', gain: 0.06 });
    else this.#tone(220, { at: 0.25, dur: 0.18, type: 'sawtooth', gain: 0.06, slide: 0.7 });
  }
  /** A country changed hands. */
  conquest(mine) {
    const notes = mine ? [523, 659, 784, 1047] : [392, 330];
    notes.forEach((f, i) => this.#tone(f, { at: 0.3 + i * 0.09, dur: 0.16, type: 'triangle', gain: 0.12 }));
  }
  /** It is my turn. */
  myTurn() { [440, 660].forEach((f, i) => this.#tone(f, { at: i * 0.12, dur: 0.15, gain: 0.12 })); }
  /** Something noteworthy (card, exchange…). */
  chime() { this.#tone(880, { dur: 0.25, gain: 0.08 }); }
}

/** Short messages over the map; they stack, fade away and can be closed. */
export class Toasts {
  constructor(container) {
    this.box = document.createElement('div');
    this.box.className = 'toasts';
    this.box.setAttribute('aria-live', 'polite');
    container.append(this.box);
  }

  show(html, { kind = 'info', ms = 3500 } = {}) {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    // short notices read better without a final full stop (an ellipsis stays)
    el.innerHTML = html.trim().replace(/(?<!\.)\.$/, '');
    const close = document.createElement('button');
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Cerrar');
    close.textContent = '×';
    close.onclick = () => el.remove();
    el.append(close);
    this.box.append(el);
    while (this.box.children.length > 4) this.box.firstChild.remove();
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 400);
    }, ms);
    return el;
  }
}

/** Effects anchored to countries on the board. */
export class BoardFx {
  constructor(board) {
    this.board = board;
    this.popup = null;
    this.popupTimer = null;
  }

  /** Centre of a country's army marker, in the map container's coordinates. */
  anchor(id) {
    const item = this.board.items[id];
    if (!item) return null;
    const a = item.army.getBoundingClientRect();
    const c = this.board.container.getBoundingClientRect();
    return { x: a.left + a.width / 2 - c.left, y: a.top + a.height / 2 - c.top };
  }

  /** Make an army marker jump, with a floating "+n" / "−n". */
  bump(id, delta) {
    const item = this.board.items[id];
    if (!item) return;
    if (!reducedMotion()) {
      item.army.classList.remove('bump');
      void item.army.offsetWidth; // restart the animation
      item.army.classList.add('bump');
    }
    if (!delta) return;
    const p = this.anchor(id);
    if (!p) return;
    const el = document.createElement('div');
    el.className = `float ${delta > 0 ? 'up' : 'down'}`;
    el.textContent = delta > 0 ? `+${delta}` : `−${-delta}`;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    this.board.container.append(el);
    setTimeout(() => el.remove(), 1100);
  }

  /** A refused click on a country. */
  shake(id) {
    const item = this.board.items[id];
    if (!item || reducedMotion()) return;
    item.army.classList.remove('shake');
    void item.army.offsetWidth;
    item.army.classList.add('shake');
  }

  /** A country changed owner. */
  /** Make a country blink a few times, to show where it is (cards). */
  blink(id) {
    const el = this.board.items[id]?.el;
    if (!el) return;
    el.classList.remove('blink');
    void el.offsetWidth; // restart the animation
    el.classList.add('blink');
    clearTimeout(el.blinkTimer);
    el.blinkTimer = setTimeout(() => el.classList.remove('blink'), 2100);
  }

  flash(id) {
    const item = this.board.items[id];
    if (!item || reducedMotion()) return;
    item.el.classList.remove('conquered');
    void item.el.offsetWidth;
    item.el.classList.add('conquered');
    item.army.classList.remove('bump');
    void item.army.offsetWidth;
    item.army.classList.add('bump');
  }

  /** Mark the countries of the attack in progress. */
  fighting(src, dst) {
    for (const it of this.board.items) it.el.classList.remove('fight-src', 'fight-dst');
    if (src >= 0) this.board.items[src]?.el.classList.add('fight-src');
    if (dst >= 0) this.board.items[dst]?.el.classList.add('fight-dst');
    clearTimeout(this.fightTimer);
    this.fightTimer = setTimeout(() => this.fighting(-1, -1), 3000);
  }

  /**
   * Popup between the two countries of a combat with both rolls and the
   * losses. A new combat replaces the previous popup. With onRepeat it gets
   * a "Repetir ataque" button and stays until closeCombat().
   */
  combat({ src, dst, srcDice, dstDice, attacker, defender, onRepeat }) {
    const a = src >= 0 ? this.anchor(src) : null;
    const b = dst >= 0 ? this.anchor(dst) : null;
    const at = a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? b;
    if (!at) return null;

    const att = srcDice.filter((n) => n > 0);
    const def = dstDice.filter((n) => n > 0);
    let attLost = 0;
    let defLost = 0;
    for (let i = 0; i < Math.min(att.length, def.length); i++) {
      if (att[i] > def[i]) defLost++;
      else attLost++; // ties go to the defender
    }

    const withOdds = this.withOdds && onRepeat; // the chance of going on: only for my attacks
    const row = (side, values, lost, cls) => {
      const dice = values.map((v) => dieHTML(v, cls)).join('');
      return `<div class="combat-row">
        <span class="who" style="--c:${side.color}">${side.country}</span>
        <span class="dice-faces">${dice}</span>
        <span class="lost${lost ? '' : ' none'}">${lost ? `−${lost}` : '✓'}</span>
        ${withOdds ? '<span class="odds"></span>' : ''}
      </div>`;
    };

    this.popup?.remove();
    const el = document.createElement('div');
    el.className = `combat${withOdds ? ' with-odds' : ''}`;
    el.dataset.src = src;
    el.dataset.dst = dst;
    el.innerHTML = row(attacker, att, attLost, 'atk') + row(defender, def, defLost, 'def');
    if (onRepeat) {
      const btn = document.createElement('button');
      btn.className = 'combat-repeat';
      btn.textContent = '↻ Repetir ataque';
      btn.onclick = onRepeat;
      el.append(btn);
    }
    this.board.container.append(el);
    const spot = this.#freeSpot(el.offsetWidth, el.offsetHeight, at, [src, dst]);
    el.style.left = `${spot.x}px`;
    el.style.top = `${spot.y}px`;
    if (!reducedMotion()) el.classList.add('rolling');
    this.popup = el;
    clearTimeout(this.popupTimer);
    if (!onRepeat) this.popupTimer = setTimeout(() => this.closeCombat(), 2800);
    return { attLost, defLost };
  }

  /**
   * Popup before an attack, the same shape as the combat one: both countries
   * with blank dice (as many as each will roll) and an "Atacar" button.
   * Stays until an attack replaces it or closeCombat().
   */
  preview({ src, dst, attacker, defender, odds, onAttack }) {
    const a = this.anchor(src);
    const b = this.anchor(dst);
    if (!a || !b) return;
    const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const row = (side, cls) => `<div class="combat-row">
        <span class="who" style="--c:${side.color}">${side.country}</span>
        <span class="dice-faces">${`<span class="die blank ${cls}"></span>`.repeat(side.dice)}</span>
        <span class="lost"></span>
        ${this.withOdds ? '<span class="odds"></span>' : ''}
      </div>`;
    this.popup?.remove();
    clearTimeout(this.popupTimer);
    const el = document.createElement('div');
    el.className = `combat preview${this.withOdds ? ' with-odds' : ''}`;
    el.innerHTML = row(attacker, 'atk') + row(defender, 'def');
    const btn = document.createElement('button');
    btn.className = 'combat-repeat';
    btn.textContent = '⚔️ Atacar';
    btn.onclick = onAttack;
    el.append(btn);
    this.board.container.append(el);
    const spot = this.#freeSpot(el.offsetWidth, el.offsetHeight, at, [src, dst]);
    el.style.left = `${spot.x}px`;
    el.style.top = `${spot.y}px`;
    this.popup = el;
    this.setOdds(odds);
  }

  /** Each side's chance in the open popup ({ attacker, defender }: text and title), or null for none. */
  setOdds(odds) {
    const cells = this.popup?.querySelectorAll('.odds') ?? [];
    [odds?.attacker, odds?.defender].forEach((side, i) => {
      if (!cells[i]) return;
      cells[i].textContent = side?.text ?? '';
      cells[i].title = side?.title ?? '';
    });
  }

  /**
   * Where a w×h popup near \p at covers no army counter, above all those of
   * the countries in \p mine; if every spot covers some, the one that covers
   * least. Inside the map, in the container's coordinates.
   */
  #freeSpot(w, h, at, mine) {
    const c = this.board.container.getBoundingClientRect();
    const pad = 4;
    const counters = this.board.items.map((it) => {
      const r = it.army.getBoundingClientRect();
      return {
        x1: r.left - c.left - pad, y1: r.top - c.top - pad, x2: r.right - c.left + pad, y2: r.bottom - c.top + pad,
        weight: mine.includes(it.id) ? 20 : 1,
      };
    }).filter((r) => r.x2 > r.x1);
    const clamp = (x, y) => ({
      x: Math.max(pad, Math.min(c.width - w - pad, x)),
      y: Math.max(pad, Math.min(c.height - h - pad, y)),
    });
    const covered = (p) => counters.reduce((sum, r) => {
      const ox = Math.min(p.x + w, r.x2) - Math.max(p.x, r.x1);
      const oy = Math.min(p.y + h, r.y2) - Math.max(p.y, r.y1);
      return ox > 0 && oy > 0 ? sum + ox * oy * r.weight : sum;
    }, 0);
    let best = null;
    // rings of candidates around the fight, nearest first
    for (const d of [14, 30, 50, 75, 105, 140, 180, 230, 290]) {
      for (let k = 0; k < 16; k++) {
        const t = -Math.PI / 2 + (k * Math.PI) / 8; // from straight up, all around
        const dx = Math.cos(t);
        const dy = Math.sin(t);
        const p = clamp(at.x - w / 2 + dx * (w / 2 + d), at.y - h / 2 + dy * (h / 2 + d));
        const cost = covered(p) * 1000 + Math.hypot(p.x + w / 2 - at.x, p.y + h / 2 - at.y);
        if (!best || cost < best.cost) best = { ...p, cost };
      }
    }
    return best;
  }

  /**
   * The attack cannot be repeated any more (conquered, one army left): the
   * button says "¡Victoria!" after a conquest or "Derrota" (and closes the
   * popup), which stays a moment, so the dice are seen.
   */
  endRepeat(outcome = null) {
    const conquered = outcome === 'won';
    const el = this.popup;
    if (!el || el.classList.contains('moving')) return;
    this.setOdds(null);
    const btn = el.querySelector('.combat-repeat');
    if (btn) {
      // how it ended, on the button, which closes the popup
      if (conquered) {
        btn.textContent = '¡Victoria!';
        btn.classList.add('won');
        btn.onclick = () => this.closeCombat();
      } else if (outcome === 'lost') {
        // no army left to attack with: "Derrota", which closes it too
        btn.textContent = 'Derrota';
        btn.classList.add('lost-fight');
        btn.onclick = () => this.closeCombat();
      } else {
        // the turn moved on: the button goes, its room stays
        btn.disabled = true;
        btn.style.visibility = 'hidden';
      }
    }
    clearTimeout(this.popupTimer);
    this.popupTimer = setTimeout(() => this.closeCombat(), 2800);
  }

  /**
   * After a conquest, how many armies go to the new country, chosen in the
   * popup itself: "− ¡Victoria! Mover n +", the middle button confirms.
   * Returns false if there is no popup to do it in.
   */
  conquestMove({ min, max, initial = min, onMove }) {
    const el = this.popup;
    if (!el) return false;
    el.classList.add('moving');
    this.setOdds(null);
    clearTimeout(this.popupTimer);
    el.querySelector('.combat-repeat, .combat-move')?.remove();
    let value = initial;
    const row = document.createElement('div');
    row.className = 'combat-move';
    const minus = Object.assign(document.createElement('button'), { textContent: '−', title: 'Uno menos' });
    const plus = Object.assign(document.createElement('button'), { textContent: '+', title: 'Uno más' });
    const ok = Object.assign(document.createElement('button'), { className: 'won celebrate' });
    const label = document.createElement('span');
    ok.append(label);
    // "¡Victoria!" for a second, then the choice: "Mover n"
    let celebrating = true;
    const show = () => {
      label.textContent = celebrating ? '¡Victoria!' : `Mover ${value}`;
      minus.disabled = celebrating || value <= min;
      plus.disabled = celebrating || value >= max;
    };
    setTimeout(() => {
      celebrating = false;
      ok.classList.remove('celebrate');
      label.classList.add('swap'); // fades the new word in
      row.classList.add('ready');
      show();
    }, 1000);
    minus.onclick = () => { value = Math.max(min, value - 1); show(); };
    plus.onclick = () => { value = Math.min(max, value + 1); show(); };
    ok.onclick = () => {
      onMove(value);
      this.closeCombat();
    };
    row.append(minus, ok, plus);
    el.append(row);
    show();
    return true;
  }

  /** The popup is asking how many armies go to a conquered country. */
  get moving() {
    return Boolean(this.popup?.classList.contains('moving'));
  }

  /** Fade out the combat popup, if any. */
  closeCombat() {
    const el = this.popup;
    if (!el) return;
    this.popup = null;
    clearTimeout(this.popupTimer);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 400);
  }
}

/** A big notice centred over the map, for what the game asks of you now. */
/** Where the pips of each face go, in a 3×3 grid (0 top left … 8 bottom right). */
const PIPS = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

/** A die showing \p value: a box in the colour of its side with black pips. */
export function dieHTML(value, cls) {
  const pips = PIPS[value - 1].map((i) => `<i style="grid-area:${1 + Math.floor(i / 3)}/${1 + (i % 3)}"></i>`).join('');
  return `<span class="die pips ${cls}" title="${value}" aria-label="${value}">${pips}</span>`;
}

export class Banner {
  constructor(container) {
    this.el = document.createElement('div');
    this.el.className = 'banner';
    this.el.setAttribute('role', 'status');
    this.el.hidden = true;
    container.append(this.el);
  }

  show(title, subtitle = '', ms = 2600) {
    this.last = [title, subtitle, ms];
    this.el.innerHTML = `<div class="banner-title">${title}</div>${subtitle ? `<div class="banner-sub">${subtitle}</div>` : ''}`;
    this.el.hidden = false;
    this.el.classList.remove('leaving', 'entering');
    void this.el.offsetWidth; // restart the animation
    if (!reducedMotion()) this.el.classList.add('entering');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.el.classList.add('leaving');
      this.timer = setTimeout(() => { this.el.hidden = true; }, 450);
    }, ms);
  }

  /** Takes it away at once; returns what it showed, or null if nothing. */
  hide() {
    const shown = this.el.hidden ? null : this.last;
    clearTimeout(this.timer);
    this.el.hidden = true;
    return shown;
  }
}

/**
 * When the page is not in view: a marked tab title and, if the player
 * allowed it, a browser notification.
 */
export class Attention {
  constructor(baseTitle) {
    this.baseTitle = baseTitle;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) document.title = this.baseTitle;
    });
  }

  get enabled() {
    return localStorage.getItem('teg-notify') === '1' && 'Notification' in window && Notification.permission === 'granted';
  }

  /** Ask the browser for permission (must run from a click). */
  async enable(on) {
    if (!on) {
      localStorage.setItem('teg-notify', '0');
      return false;
    }
    if (!('Notification' in window)) return false;
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    localStorage.setItem('teg-notify', permission === 'granted' ? '1' : '0');
    return permission === 'granted';
  }

  call(text) {
    if (!document.hidden) return;
    document.title = `${text} · ${this.baseTitle}`;
    if (this.enabled) {
      try {
        const n = new Notification(this.baseTitle, { body: text, tag: 'teg-turn', icon: 'icons/icon-192.png' });
        n.onclick = () => { window.focus(); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  }
}
