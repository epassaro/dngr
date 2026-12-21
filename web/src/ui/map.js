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
  { fill: '#ff82ab', text: '#000', name: 'rosa' },
  { fill: '#27b03a', text: '#000', name: 'verde' },
];
const NEUTRAL = { fill: '#bebebe', text: '#000' };

const loadImage = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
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
      });
    }
  }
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
    dice: [1, 2, 3, 4, 5, 6].map((n) => `${base}/dice-${n}.png`),
    cards: { 16: card('jocker'), 8: card('balloon'), 4: card('cannon'), 1: card('ship') },
  };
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
    new ResizeObserver(() => this.#fit()).observe(container);
  }

  async setTheme(theme) {
    this.theme = theme;
    this.stage.replaceChildren();
    this.items = [];

    const board = await loadImage(theme.board);
    const boardEl = document.createElement('img');
    boardEl.src = theme.board;
    boardEl.className = 'board';
    boardEl.style.left = `${theme.boardX}px`;
    boardEl.style.top = `${theme.boardY}px`;
    this.stage.append(boardEl);
    this.width = theme.width || board.naturalWidth;
    this.height = theme.height || board.naturalHeight;
    this.stage.style.width = `${this.width}px`;
    this.stage.style.height = `${this.height}px`;
    this.container.style.setProperty('--board-ratio', `${this.width} / ${this.height}`);

    const images = await Promise.all(theme.countries.map((c) => loadImage(c.file)));
    images.forEach((img, id) => {
      const c = theme.countries[id];
      const el = document.createElement('img');
      el.src = c.file;
      el.className = 'country';
      el.draggable = false;
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      el.alt = c.name;

      const army = document.createElement('div');
      army.className = 'army';
      army.style.left = `${c.x + (img.naturalWidth + c.armyX) / 2}px`;
      army.style.top = `${c.y + (img.naturalHeight + c.armyY) / 2}px`;

      // Alpha mask for exact hit testing on the irregular shapes.
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const alpha = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

      this.items.push({ id, el, army, x: c.x, y: c.y, w: img.naturalWidth, h: img.naturalHeight, alpha });
    });
    this.stage.append(...this.items.map((i) => i.el), ...this.items.map((i) => i.army));

    this.stage.onpointermove = (e) => this.#setHover(this.#hit(e));
    this.stage.onpointerleave = () => this.#setHover(-1);
    this.stage.onclick = (e) => {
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
  }

  countryName(id) {
    if (id < 0) return 'país oculto'; // fog of war
    return this.theme?.countries[id]?.name ?? `#${id}`;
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
    const scale = Math.min(cw / this.width, ch / this.height);
    this.scale = scale;
    const dx = (cw - this.width * scale) / 2;
    const dy = (ch - this.height * scale) / 2;
    this.stage.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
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
  }
}
