// The board, drawn from an original TEG theme (teg_theme.xml + images).
//
// Geometry is the one of the GTK client: a country image sits at
// continent.pos + country.pos, and its army marker at the centre of the
// image shifted by half of (army_x, army_y).

export const PLAYER_COLORS = [
  { fill: '#e8262b', text: '#fff', name: 'rojo' },
  { fill: '#f5d90a', text: '#000', name: 'amarillo' },
  { fill: '#2457e6', text: '#fff', name: 'azul' },
  { fill: '#454545', text: '#fff', name: 'negro' },
  { fill: '#c81ea0', text: '#fff', name: 'magenta' },
  { fill: '#27b03a', text: '#000', name: 'verde' },
];
const NEUTRAL = { fill: '#bebebe', text: '#000' };

const loadImage = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  // decoded too, so it is painted the moment it enters the page
  img.onload = () => img.decode().catch(() => {}).then(() => resolve(img));
  img.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
  img.src = url;
});

/** Parse a theme directory into geometry and image URLs. */
export async function loadTheme(base) {
  const xml = await fetch(`${base}/teg_theme.xml`).then((r) => {
    if (!r.ok) throw new Error(`Tema no encontrado: ${base}`);
    return r.text();
  });
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const num = (el, attr) => Number(el?.getAttribute(attr) ?? 0);

  const mapEl = doc.querySelector('map') ?? doc.querySelector('board');
  const screen = doc.querySelector('screen');
  const countries = [];
  for (const cont of doc.querySelectorAll('continent')) {
    for (const c of cont.querySelectorAll('country')) {
      countries.push({
        name: c.getAttribute('name'),
        file: `${base}/${c.getAttribute('file')}`,
        x: num(cont, 'pos_x') + num(c, 'pos_x'),
        y: num(cont, 'pos_y') + num(c, 'pos_y'),
        armyX: num(c, 'army_x'),
        armyY: num(c, 'army_y'),
        // themes made by web/scripts/clean-theme.py have no lettering in the
        // images and say where to write the name instead
        label: c.hasAttribute('label_x')
          ? { x: num(c, 'label_x'), y: num(c, 'label_y'), angle: num(c, 'label_angle') }
          : null,
        // hand-picked layout (clean-theme.py TWEAKS)
        armyAt: c.getAttribute('army_at')?.split(',').map(Number) ?? null,
        labelStyle: c.getAttribute('label_style'),
        labelAt: c.getAttribute('label_at')?.split(',').map(Number) ?? null,
        labelRot: num(c, 'label_rot'),
      });
    }
  }
  // labels of the arrows that leave the board (themes made by clean-theme.py)
  const edges = [...doc.querySelectorAll('edge_label')].map((e) => ({
    x: num(e, 'x'), y: num(e, 'y'), country: num(e, 'country'),
  }));
  const card = (type) => {
    const el = doc.querySelector(`cards card[type="${type}"]`);
    return el ? `${base}/${el.textContent.trim()}` : null;
  };
  return {
    board: `${base}/${mapEl.getAttribute('file')}`,
    boardX: num(mapEl, 'offset_x'),
    boardY: num(mapEl, 'offset_y'),
    width: screen ? num(screen, 'size_x') : 0,
    height: screen ? num(screen, 'size_y') : 0,
    countries,
    edges,
    dice: [1, 2, 3, 4, 5, 6].map((n) => `${base}/dice-${n}.png`),
    cards: { 16: card('jocker'), 8: card('balloon'), 4: card('cannon'), 1: card('ship') },
  };
}

// Distance from the counter's centre to the top of the name below it, in board pixels.
const LABEL_GAP = 12;

/** Distance (in pixels) from each pixel of a shape to its edge: chamfer 3-4 transform. */
function distanceMap(alpha, w, h) {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = alpha[i * 4 + 3] > 40 ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

/**
 * Where a country's army counter goes. With \p nameWidth, the counter and a
 * horizontal name of that width below it must both fit; returns null if they
 * do not. Without it, the point deepest inside the shape.
 */
function bestSpot(dist, w, h, nameWidth = 0) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : dist[Math.round(y) * w + Math.round(x)]);
  const half = nameWidth / 2;
  const nameY = LABEL_GAP + 4; // from the counter's centre to the name's middle
  let best = null, bestScore = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const here = at(x, y);
      if (here < 1) continue;
      let score = here;
      if (nameWidth) {
        // the whole name inside: middle, ends and quarter points
        const ends = Math.min(at(x - half + 2, y + nameY), at(x + half - 2, y + nameY));
        const mid = Math.min(at(x, y + nameY), at(x - half / 2, y + nameY), at(x + half / 2, y + nameY));
        if (ends < 1 || mid < 2) continue;
        score = Math.min(here, mid * 1.3, ends * 3);
      }
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

export class BoardView extends EventTarget {
  constructor(container) {
    super();
    this.container = container;
    this.stage = document.createElement('div');
    this.stage.className = 'stage';
    container.append(this.stage);
    this.items = [];
    this.hover = -1;
    // user zoom on top of the fit-to-container scale, and the pan offset
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.touches = new Map();
    this.resetButton = document.createElement('button');
    this.resetButton.className = 'zoom-reset';
    this.resetButton.textContent = '⤢';
    this.resetButton.title = 'Ver el mapa completo';
    this.resetButton.hidden = true;
    this.resetButton.onclick = () => this.#setZoom(1, null);
    container.append(this.resetButton);
    this.#wireZoom();
    new ResizeObserver(() => this.#fit()).observe(container);
  }

  async setTheme(theme) {
    // everything loaded first: the board appears whole and in its final size
    // (until then, the previous theme stays)
    const loading = this.loading = {};
    const [boardEl, ...images] = await Promise.all([theme.board, ...theme.countries.map((c) => c.file)].map(loadImage));
    if (this.loading !== loading) return; // another theme was chosen meanwhile

    const first = !this.theme;
    this.theme = theme;
    this.stage.replaceChildren();
    this.items = [];
    boardEl.className = 'board';
    boardEl.style.left = `${theme.boardX}px`;
    boardEl.style.top = `${theme.boardY}px`;
    this.stage.append(boardEl);
    this.width = theme.width || boardEl.naturalWidth;
    this.height = theme.height || boardEl.naturalHeight;
    this.stage.style.width = `${this.width}px`;
    this.stage.style.height = `${this.height}px`;
    this.container.style.setProperty('--board-ratio', `${this.width} / ${this.height}`);

    images.forEach((el, id) => {
      const c = theme.countries[id];
      el.className = 'country';
      el.draggable = false;
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      el.alt = c.name;

      const army = document.createElement('div');
      army.className = 'army';

      // Alpha mask for exact hit testing on the irregular shapes.
      const canvas = document.createElement('canvas');
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(el, 0, 0);
      const alpha = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let area = 0;
      for (let i = 3; i < alpha.length; i += 4) if (alpha[i] > 40) area++;

      // Where the counter goes: themes without lettering (ours) get the best spot of
      // each shape (refined once the names are known, see #placeLabels); the others
      // keep the artist's.
      const dist = distanceMap(alpha, el.naturalWidth, el.naturalHeight);
      const spot = c.label
        ? bestSpot(dist, el.naturalWidth, el.naturalHeight)
        : { x: (el.naturalWidth + c.armyX) / 2, y: (el.naturalHeight + c.armyY) / 2 };
      army.style.left = `${c.x + spot.x}px`;
      army.style.top = `${c.y + spot.y}px`;

      let label = null;
      if (c.label) {
        label = document.createElement('div');
        label.className = 'label';
        // read bottom to top rather than upside down
        const angle = c.label.angle > 80 ? c.label.angle - 180 : c.label.angle;
        label.style.left = `${c.x + c.label.x}px`;
        label.style.top = `${c.y + c.label.y}px`;
        label.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
        label.textContent = c.name;
      }

      this.items.push({ id, el, army, label, x: c.x, y: c.y, w: el.naturalWidth, h: el.naturalHeight, alpha, area, dist,
        deepest: { x: c.x + spot.x, y: c.y + spot.y }, marker: { x: c.x + spot.x, y: c.y + spot.y } });
    });
    this.stage.append(
      ...this.items.map((i) => i.el),
      ...this.items.filter((i) => i.label).map((i) => i.label),
      ...this.items.map((i) => i.army),
    );
    this.edgeLabels = theme.edges.map((e) => {
      const el = document.createElement('div');
      el.className = 'edge-label';
      el.style.left = `${e.x}px`;
      el.style.top = `${e.y}px`;
      el.dataset.country = String(e.country);
      this.stage.append(el);
      return el;
    });
    if (this.names) this.setNames(this.names);

    this.stage.onpointermove = (e) => this.#setHover(this.#hit(e));
    this.stage.onpointerleave = () => this.#setHover(-1);
    this.stage.onclick = (e) => {
      if (this.dragged) {
        this.dragged = false; // the gesture was a pan or a pinch, not a tap
        return;
      }
      if (this.longPressed) {
        this.longPressed = false; // the press already acted as a right click
        return;
      }
      this.#click(e, true);
    };
    this.stage.oncontextmenu = (e) => {
      e.preventDefault();
      if (e.pointerType !== 'touch' && !this.longPressed) this.#click(e, false);
    };
    // Touch screens have no right click: a long press does the same.
    this.stage.onpointerdown = (e) => {
      if (e.pointerType !== 'touch') return;
      this.longPressed = false;
      clearTimeout(this.pressTimer);
      this.pressTimer = setTimeout(() => {
        this.longPressed = true;
        navigator.vibrate?.(20);
        this.#click(e, false);
      }, 500);
    };
    const cancelPress = () => clearTimeout(this.pressTimer);
    this.stage.onpointerup = cancelPress;
    this.stage.onpointercancel = cancelPress;
    this.#fit();
    if (first && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.stage.animate({ opacity: [0, 1] }, { duration: 250, easing: 'ease-out' });
    }
  }

  /** Country names in the player's language (from the game engine). */
  setNames(names) {
    this.names = names;
    for (const it of this.items) if (it.label) it.label.textContent = names[it.id] ?? '';
    this.#placeLabels();
    for (const el of this.edgeLabels ?? []) el.textContent = `a ${names[Number(el.dataset.country)] ?? ''}`;
  }

  /**
   * Move each name that the army counter would cover to the nearest free
   * place inside its country (names differ in length between languages, so
   * this runs here and not when the theme is made).
   */
  #placeLabels() {
    const R = 11; // counter radius plus a margin, in board pixels
    for (const it of this.items) {
      const c = this.theme?.countries[it.id];
      if (!it.label || !c?.label) continue;
      const w = it.label.offsetWidth;
      const h = it.label.offsetHeight;
      if (!w) continue;
      const tilted = (c.label.angle > 80 ? c.label.angle - 180 : c.label.angle) * Math.PI / 180;
      // the counter: hand-picked, or where it and the name below it both fit, else
      // the deepest point
      const fit = c.armyAt || c.labelStyle ? null : bestSpot(it.dist, it.w, it.h, w);
      const marker = c.armyAt ? { x: c.x + c.armyAt[0], y: c.y + c.armyAt[1] }
        : fit ? { x: c.x + fit.x, y: c.y + fit.y } : it.deepest;
      it.marker = marker;
      it.army.style.left = `${marker.x}px`;
      it.army.style.top = `${marker.y}px`;
      const home = { x: c.x + c.label.x, y: c.y + c.label.y };

      // a label box: centre p, angle a, scale k
      const axes = (a) => ({ ux: Math.cos(a), uy: Math.sin(a), nx: -Math.sin(a), ny: Math.cos(a) });
      const clearOf = (p, a, k) => {
        const { ux, uy, nx, ny } = axes(a);
        const dx = marker.x - p.x, dy = marker.y - p.y;
        const along = Math.abs(dx * ux + dy * uy) - (w * k) / 2;
        const across = Math.abs(dx * nx + dy * ny) - (h * k) / 2;
        return Math.hypot(Math.max(0, along), Math.max(0, across)) >= R;
      };
      // share of the box that lies on the country's own pixels
      const inside = (p, a, k) => {
        const { ux, uy, nx, ny } = axes(a);
        let n = 0, ok = 0;
        for (let i = -2; i <= 2; i++) {
          for (const j of [-1, 0, 1]) {
            const x = Math.round(p.x + ux * i * (w * k) / 4 + nx * j * (h * k) / 2.5 - c.x);
            const y = Math.round(p.y + uy * i * (w * k) / 4 + ny * j * (h * k) / 2.5 - c.y);
            n++;
            if (x >= 0 && y >= 0 && x < it.w && y < it.h && it.alpha[(y * it.w + x) * 4 + 3] > 40) ok++;
          }
        }
        return ok / n;
      };
      // positions around the original one, nearest first
      const around = function* (a, max) {
        const { ux, uy, nx, ny } = axes(a);
        const dirs = [[nx, ny], [-nx, -ny], [ux, uy], [-ux, -uy], [nx + ux, ny + uy], [nx - ux, ny - uy], [-nx + ux, -ny + uy], [-nx - ux, -ny - uy]];
        for (let d = 2; d <= max; d += 2) {
          for (const [ax, ay] of dirs) {
            const k = d / Math.hypot(ax, ay);
            yield { x: home.x + ax * k, y: home.y + ay * k };
          }
        }
      };

      // the smallest islands (Java, Borneo, Sumatra: under 1100 board pixels; the next
      // country, Chile, has 1233)
      const tiny = it.area < 1100;
      let best = null;

      // 1. preferred: horizontal, just below the army counter, inside the country
      //    (nudged sideways or a little lower if needed)
      const below = function* () {
        for (const dy of [0, 2, 4, 6]) {
          for (const dx of [0, -3, 3, -6, 6, -9, 9, -12, 12]) {
            yield { x: marker.x + dx, y: marker.y + LABEL_GAP + h / 2 + dy };
          }
        }
      };
      if (c.labelAt) {
        // placed by hand (map editor)
        best = { p: { x: c.x + c.labelAt[0], y: c.y + c.labelAt[1] }, a: c.labelRot * Math.PI / 180, k: 1 };
      } else if (c.labelStyle === 'vertical') {
        // along the country, below the counter, read bottom to top
        best = { p: { x: marker.x, y: marker.y + LABEL_GAP + w / 2 }, a: -Math.PI / 2, k: 1 };
      } else if (c.labelStyle === 'tilted') {
        // the original angle, but below the counter like every other name
        const extent = w * Math.abs(Math.sin(tilted)) + h * Math.abs(Math.cos(tilted));
        best = { p: { x: marker.x, y: marker.y + LABEL_GAP + extent / 2 - 2 }, a: tilted, k: 1 };
      } else if (fit || c.armyAt) {
        const p = { x: marker.x, y: marker.y + LABEL_GAP + h / 2 };
        best = { p, a: 0, k: 1, outside: inside(p, 0, 1) < 0.95 };
      }
      // otherwise: fully inside first; then allowing a little of it over the border
      for (const [k, share] of best || c.labelStyle ? [] : [[1, 0.85], [0.9, 0.85]]) {
        for (const p of below()) {
          if (inside(p, 0, k) >= share) {
            best = { p, a: 0, k };
            break;
          }
        }
        if (best) break;
      }
      // 2. the smallest islands: below the counter anyway, over the sea if need be
      if (!best && tiny) best = { p: { x: marker.x, y: marker.y + LABEL_GAP + h / 2 }, a: 0, k: 1, outside: true };

      // 3. otherwise (long thin countries like Chile): the original angle, clear of the counter
      if (!best && !clearOf(home, tilted, 1)) {
        for (const k of [1, 0.85]) {
          for (const p of around(tilted, 40)) {
            if (clearOf(p, tilted, k) && inside(p, tilted, k) >= 0.9) {
              best = { p, a: tilted, k };
              break;
            }
          }
          if (best) break;
        }
      }
      const p = best?.p ?? home;
      const angle = best?.a ?? tilted;
      const k = best?.k ?? 1;
      it.label.style.left = `${p.x}px`;
      it.label.style.top = `${p.y}px`;
      it.label.style.transform = `translate(-50%, -50%) rotate(${angle * 180 / Math.PI}deg) scale(${k})`;
      it.placed = { x: p.x, y: p.y, angle: angle * 180 / Math.PI, k };
      it.label.classList.toggle('moved', Boolean(best));
      it.label.classList.toggle('outside', Boolean(best?.outside) || inside(p, angle, k) < 0.95);
    }
  }

  /** Toggle class \p cls on the countries for which \p test(country) holds. */
  mark(cls, test, snapshot) {
    for (const it of this.items) it.el.classList.toggle(cls, Boolean(test(snapshot.countries[it.id])));
  }

  countryName(id) {
    if (id < 0) return 'país oculto'; // fog of war
    return this.names?.[id] ?? this.theme?.countries[id]?.name ?? `#${id}`;
  }

  /** Redraw owners, armies and highlights from a client snapshot. */
  render(snapshot, { highlight = new Set() } = {}) {
    if (!this.items.length) return;
    const colorOf = new Map(snapshot.players.map((p) => [p.numjug, PLAYER_COLORS[p.color] ?? NEUTRAL]));
    for (const item of this.items) {
      const c = snapshot.countries[item.id];
      const color = colorOf.get(c.owner) ?? NEUTRAL;
      const placed = snapshot.placing.perCountry[item.id] ?? 0;
      item.army.textContent = c.armies === -1 ? '?' : c.armies > 0 ? String(c.armies) : '';
      item.army.style.background = color.fill;
      item.army.style.color = color.text;
      item.army.classList.toggle('placed', placed > 0);
      item.army.title = placed > 0 ? `+${placed}` : '';
      item.el.classList.toggle('selected', c.selected !== 0 || highlight.has(item.id));
      item.el.classList.toggle('src', snapshot.attack.src === item.id || snapshot.regroup.src === item.id);
      item.el.classList.toggle('dst', snapshot.attack.dst === item.id || snapshot.regroup.dst === item.id);
    }
  }

  #fit() {
    if (!this.width) return;
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const base = Math.min(cw / this.width, ch / this.height);
    const scale = base * this.zoom;
    this.scale = scale;
    // keep the board covering the view when zoomed in
    const w = this.width * scale;
    const h = this.height * scale;
    const clamp = (v, size, view) => (size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, v)));
    const x = clamp((cw - w) / 2 + this.pan.x, w, cw);
    const y = clamp((ch - h) / 2 + this.pan.y, h, ch);
    this.pan.x = x - (cw - w) / 2;
    this.pan.y = y - (ch - h) / 2;
    this.stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.resetButton.hidden = this.zoom <= 1.01;
    // zoomed in, one finger pans the map; otherwise it scrolls the page
    this.container.style.touchAction = this.zoom > 1.01 ? 'none' : 'pan-y';
  }

  /** Zoom to \p zoom keeping the container point \p at (or the centre) still. */
  #setZoom(zoom, at) {
    const z = Math.min(4, Math.max(1, zoom));
    if (at && z !== this.zoom) {
      const cw = this.container.clientWidth;
      const ch = this.container.clientHeight;
      // the point under \p at, relative to the centre of the view, scales with the zoom
      const cx = at.x - cw / 2 - this.pan.x;
      const cy = at.y - ch / 2 - this.pan.y;
      const k = z / this.zoom;
      this.pan.x -= cx * (k - 1);
      this.pan.y -= cy * (k - 1);
    }
    if (z === 1) this.pan = { x: 0, y: 0 };
    this.zoom = z;
    this.#fit();
  }

  #wireZoom() {
    const c = this.container;
    const local = (e) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    // mouse wheel / touchpad
    c.addEventListener('wheel', (e) => {
      if (!this.width) return;
      e.preventDefault();
      this.#setZoom(this.zoom * Math.exp(-e.deltaY * 0.0015), local(e));
    }, { passive: false });
    // fingers: two pinch and pan, one pans when zoomed in
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this.touches.set(e.pointerId, local(e));
      this.gestureStart = null;
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' || !this.touches.has(e.pointerId)) return;
      const before = [...this.touches.values()];
      const prev = this.touches.get(e.pointerId);
      const now = local(e);
      this.touches.set(e.pointerId, now);
      if (this.touches.size >= 2) {
        const [a, b] = [...this.touches.values()];
        const [pa, pb] = before.length >= 2 ? before : [a, b];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const prevDist = Math.hypot(pa.x - pb.x, pa.y - pb.y) || dist;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const prevMid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
        this.pan.x += mid.x - prevMid.x;
        this.pan.y += mid.y - prevMid.y;
        this.#setZoom(this.zoom * (dist / prevDist), mid);
        this.#gesture();
      } else if (this.zoom > 1.01) {
        const moved = Math.hypot(now.x - prev.x, now.y - prev.y);
        this.gestureStart ??= prev;
        if (this.dragged || Math.hypot(now.x - this.gestureStart.x, now.y - this.gestureStart.y) > 8) {
          this.pan.x += now.x - prev.x;
          this.pan.y += now.y - prev.y;
          if (moved) this.#fit();
          this.#gesture();
        }
      }
    });
    const end = (e) => {
      this.touches.delete(e.pointerId);
      if (this.touches.size === 0) {
        // the click that follows a pan or pinch is not a tap on a country
        setTimeout(() => { this.dragged = false; }, 50);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  // a pan or pinch is under way: no tap, no long press
  #gesture() {
    this.dragged = true;
    clearTimeout(this.pressTimer);
  }

  #hit(e) {
    const rect = this.stage.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.scale;
    const y = (e.clientY - rect.top) / this.scale;
    // Topmost first: later images are drawn over earlier ones.
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      const px = Math.floor(x - it.x);
      const py = Math.floor(y - it.y);
      if (px < 0 || py < 0 || px >= it.w || py >= it.h) continue;
      if (it.alpha[(py * it.w + px) * 4 + 3] > 40) return it.id;
    }
    return -1;
  }

  #setHover(id) {
    if (id === this.hover) return;
    if (this.hover >= 0) {
      this.items[this.hover].el.classList.remove('hover');
      this.dispatchEvent(Object.assign(new Event('leave'), { country: this.hover }));
    }
    this.hover = id;
    this.stage.style.cursor = id >= 0 ? 'pointer' : 'default';
    if (id >= 0) {
      this.items[id].el.classList.add('hover');
      this.dispatchEvent(Object.assign(new Event('enter'), { country: id }));
    }
  }

  #click(e, primary) {
    const id = this.#hit(e);
    if (id >= 0) this.dispatchEvent(Object.assign(new Event('country'), { country: id, primary }));
    else if (primary) this.dispatchEvent(new Event('empty')); // the sea, outside every country
  }
}
