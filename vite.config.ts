import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const root = import.meta.dirname;
const ignored = ['dist', 'node_modules'];

// Every top-level folder that has an index.html becomes its own page:
// x64-registers/ is served at <base>/x64-registers/.
const pages = Object.fromEntries(
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !ignored.includes(entry.name))
    .map((entry) => [entry.name, resolve(root, entry.name, 'index.html')] as const)
    .filter(([, file]) => existsSync(file)),
);

// The pages draw their content with scripts. Wait for them before the first paint,
// so there is no empty frame and view transitions capture the finished page.
const renderBlockingScripts: Plugin = {
  name: 'render-blocking-scripts',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replaceAll('<script type="module"', '<script type="module" blocking="render"'),
  },
};

export default defineConfig({
  root,
  plugins: [renderBlockingScripts],
  // The site's root path. The deploy workflow sets it from the GitHub Pages settings
  // (e.g. /visualisations/). Locally the site is served from /.
  base: process.env.BASE_PATH || '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { main: resolve(root, 'index.html'), ...pages },
    },
  },
});
