// Copies the original TEG artwork (themes, icons) into public/ so the page
// can load it. The files stay in ../teg as the single source.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const teg = join(web, '..', 'teg', 'client');
const out = join(web, 'public', 'assets');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// "ilustrado" is derived from TEG's "TEG" theme by scripts/clean-theme.py
// (lettering and logo removed); it lives in web/themes.
const themes = [['m2', join(teg, 'themes', 'm2')], ['teg_classic', join(teg, 'themes', 'teg_classic')],
  ['ilustrado', join(web, 'themes', 'ilustrado')]];
for (const [theme, src] of themes) {
  const keep = (f) => !/\.(c|txt|am|in|build)$/.test(f) && !f.startsWith('Makefile');
  for (const f of readdirSync(src).filter(keep)) {
    cpSync(join(src, f), join(out, 'themes', theme, f));
  }
}
for (const f of readdirSync(join(teg, 'teg_pix')).filter((f) => f.endsWith('.png'))) {
  cpSync(join(teg, 'teg_pix', f), join(out, 'pix', f));
}
console.log(`assets copied to ${out}`);
