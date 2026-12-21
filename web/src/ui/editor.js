// Map layout editor (open the page with ?editar): drag each army counter and
// country name where it reads best, rotate names with the mouse wheel, and
// copy the result as the TWEAKS table of web/scripts/clean-theme.py.

const round = (v) => Math.round(v);

export function startEditor(board, toast) {
  const theme = board.theme;
  const edits = new Map(); // country id -> { army: [x, y], label: [x, y], angle }

  // Start from what the page shows now, for every country.
  const current = (it) => {
    const c = theme.countries[it.id];
    return {
      army: [round(it.marker.x - c.x), round(it.marker.y - c.y)],
      label: it.placed ? [round(it.placed.x - c.x), round(it.placed.y - c.y)] : null,
      angle: it.placed ? round(it.placed.angle) : 0,
    };
  };
  // countries already tweaked by hand keep their values in the output
  for (const it of board.items) {
    const c = theme.countries[it.id];
    if (c.armyAt || c.labelStyle || c.labelAt) edits.set(it.id, current(it));
  }

  board.stage.classList.add('editing');
  const toBoard = (e) => {
    const r = board.stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / board.scale, y: (e.clientY - r.top) / board.scale };
  };

  const apply = (it) => {
    const c = theme.countries[it.id];
    const e = edits.get(it.id);
    it.marker = { x: c.x + e.army[0], y: c.y + e.army[1] };
    it.army.style.left = `${it.marker.x}px`;
    it.army.style.top = `${it.marker.y}px`;
    if (it.label && e.label) {
      it.label.style.left = `${c.x + e.label[0]}px`;
      it.label.style.top = `${c.y + e.label[1]}px`;
      it.label.style.transform = `translate(-50%, -50%) rotate(${e.angle}deg)`;
    }
    it.army.classList.add('edited');
  };
  const editOf = (it) => {
    if (!edits.has(it.id)) edits.set(it.id, current(it));
    return edits.get(it.id);
  };

  // Drag counters and names.
  for (const it of board.items) {
    for (const [el, key] of [[it.army, 'army'], [it.label, 'label']]) {
      if (!el) continue;
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const e = editOf(it);
        const c = theme.countries[it.id];
        const start = toBoard(ev);
        const from = [...(e[key] ?? [0, 0])];
        el.setPointerCapture(ev.pointerId);
        const move = (mv) => {
          const p = toBoard(mv);
          e[key] = [round(from[0] + p.x - start.x), round(from[1] + p.y - start.y)];
          apply(it);
          info(it);
        };
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        info(it);
        void c;
      });
    }
    // Rotate a name with the wheel (Shift: 1°).
    it.label?.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const e = editOf(it);
      e.angle = round(e.angle + Math.sign(ev.deltaY) * (ev.shiftKey ? 1 : 5));
      if (e.angle > 90) e.angle -= 180;
      if (e.angle < -90) e.angle += 180;
      apply(it);
      info(it);
    }, { passive: false });
  }

  // Side panel: instructions, the selected country, the output.
  const panel = document.createElement('div');
  panel.className = 'editor-panel';
  panel.innerHTML = `
    <h2>Editor del mapa</h2>
    <p>Arrastrá el <b>contador</b> y el <b>nombre</b> de cada país. Rueda del mouse sobre un nombre: rotarlo
      de a 5° (con Shift, de a 1°).</p>
    <p id="editor-info" class="muted small">Tocá un contador o un nombre.</p>
    <div class="row">
      <button id="editor-copy" class="primary">Copiar ajustes</button>
      <button id="editor-reset">Descartar cambios</button>
    </div>
    <p class="muted small">Pegale el texto copiado a Claude para guardarlo en el tema
      (<code>web/scripts/clean-theme.py</code>).</p>`;
  document.body.append(panel);

  const info = (it) => {
    const e = edits.get(it.id);
    panel.querySelector('#editor-info').textContent =
      `${board.countryName(it.id)}: contador ${e.army.join(', ')} · nombre ${e.label?.join(', ') ?? '—'} · ${e.angle}°`;
  };

  const output = () => {
    const lines = [...edits.entries()]
      .sort(([a], [b]) => a - b)
      .map(([id, e]) => {
        const name = theme.countries[id].name;
        const label = e.label ? `, 'label_at': (${e.label.join(', ')}), 'label_angle': ${e.angle}` : '';
        return `    '${name}': {'army_at': (${e.army.join(', ')})${label}},`;
      });
    return `TWEAKS = {\n${lines.join('\n')}\n}\n`;
  };
  panel.querySelector('#editor-copy').onclick = async () => {
    const text = output();
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copiados los ajustes de ${edits.size} países.`);
    } catch {
      // no clipboard (e.g. plain http on another host): show it to copy by hand
      const area = document.createElement('textarea');
      area.value = text;
      area.className = 'editor-output';
      panel.append(area);
      area.select();
    }
  };
  panel.querySelector('#editor-reset').onclick = () => location.reload();
}
