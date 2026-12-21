import { defineConfig } from 'vite';

export default defineConfig({
  // relative paths so the build works from any folder (e.g. GitHub Pages)
  base: './',
  // 'assets/' holds the original TEG artwork copied from public/
  build: { target: 'es2022', assetsDir: 'static' },
  server: { host: true },
});
