import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Vite emits more than one index stylesheet. The first file may contain
// only landing page rules, with none of the shared UI or layout classes.
export function readProbeStyles({ inlineFonts = false } = {}) {
  const assets = process.env.DIST_DIR
    ? pathToFileURL(resolve(process.env.DIST_DIR, 'assets') + '/')
    : new URL('../dist/assets/', import.meta.url);
  if (!existsSync(assets)) return '';
  const css = readdirSync(assets)
    .filter((name) => /^index-.*\.css$/.test(name))
    .sort()
    .map((name) => readFileSync(new URL(name, assets), 'utf8'))
    .join('\n');
  if (css && !css.includes('.ui-hit')) {
    throw new Error('Missing shared controls in dist/assets. Rebuild before running UI probes.');
  }
  if (!inlineFonts) return css;
  // Component probes deny network requests. Load the same glyph metrics as the build.
  return css.replace(
    /url\(\/assets\/(FeatureMono-[\w-]+\.ttf)\)/g,
    (_, file) => 'url(data:font/ttf;base64,' + readFileSync(new URL(file, assets), 'base64') + ')',
  );
}

export function readTechCardStyles() {
  const shared = readProbeStyles({ inlineFonts: true });
  if (!shared) throw new Error('Build the client first');
  // Vite splits the tech card's command sizing into the route stylesheet.
  const assets = resolve(process.env.DIST_DIR || 'dist', 'assets');
  const card = readdirSync(assets)
    .filter((name) => name.endsWith('.css') && !name.startsWith('index-'))
    .map((name) => readFileSync(resolve(assets, name), 'utf8'))
    .find((sheet) => sheet.includes('--card-command:'));
  const css = shared + '\n' + (card ?? '');
  if (!css.includes('--card-command:')) throw new Error('Missing the tech card stylesheet');
  return css;
}
