import { existsSync, readdirSync, readFileSync } from 'node:fs';

// Vite emits more than one index stylesheet. The first file may contain
// only landing page rules, with none of the shared UI or layout classes.
export function readProbeStyles() {
  const assets = new URL('../dist/assets/', import.meta.url);
  if (!existsSync(assets)) return '';
  const css = readdirSync(assets)
    .filter((name) => /^index-.*\.css$/.test(name))
    .sort()
    .map((name) => readFileSync(new URL(name, assets), 'utf8'))
    .join('\n');
  if (css && !css.includes('.ui-hit')) {
    throw new Error('Missing shared controls in dist/assets. Rebuild before running UI probes.');
  }
  return css;
}
