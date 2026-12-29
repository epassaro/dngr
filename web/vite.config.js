import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig } from 'vite';

// Version shown in "Acerca de": the git commit, marked when there are
// uncommitted changes.
function build() {
  try {
    const commit = execSync('git rev-parse --short HEAD').toString().trim();
    const dirty = execSync('git status --porcelain').toString().trim() ? ' (con cambios)' : '';
    return `${commit}${dirty}`;
  } catch {
    return 'desconocida';
  }
}

const here = import.meta.dirname;

// A saved game is the memory of the server module: only the very same module
// can resume it. Changes to the page alone do not matter.
function serverId() {
  try {
    return createHash('sha256').update(readFileSync(join(here, 'public', 'wasm', 'teg-server.wasm'))).digest('hex').slice(0, 12);
  } catch {
    return 'desconocido';
  }
}

/** The service worker of the installable app, with the list of every file of the build. */
function pwa() {
  let out;
  return {
    name: 'teg-pwa',
    apply: 'build',
    configResolved(config) { out = join(config.root, config.build.outDir); },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js')
        .map((f) => relative(out, join(f.parentPath, f.name)).split(sep).join('/')).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const list = files.map((f) => (f === 'index.html' ? './' : f));
      writeFileSync(join(out, 'sw.js'), readFileSync(join(here, 'src', 'sw.js'), 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(list)));
    },
  };
}

export default defineConfig({
  plugins: [pwa()],
  // relative paths so the build works from any folder (e.g. GitHub Pages)
  base: './',
  // 'assets/' holds the original TEG artwork copied from public/
  build: { target: 'es2022', assetsDir: 'static' },
  server: { host: true },
  define: { __BUILD__: JSON.stringify(build()), __SERVER__: JSON.stringify(serverId()) },
});
