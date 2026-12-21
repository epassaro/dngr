import { execSync } from 'node:child_process';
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

export default defineConfig({
  // relative paths so the build works from any folder (e.g. GitHub Pages)
  base: './',
  // 'assets/' holds the original TEG artwork copied from public/
  build: { target: 'es2022', assetsDir: 'static' },
  server: { host: true },
  define: { __BUILD__: JSON.stringify(build()) },
});
