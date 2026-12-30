// Index local copies only. No shell expansion, uploads or credentials.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';

const roots = process.argv.slice(2);
if (!roots.length) throw Error('Pass one or more local pattern directories.');
const dest = process.env.LEKALO_MANIFEST || 'test-results/20d/in.json';
const cases = new Map();
const known = JSON.parse(readFileSync(new URL('./before-20d.json', import.meta.url)));
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
function visit(root) {
  const entries = readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const rules = new Map();
  for (const e of entries)
    if (e.isFile() && /\.rul$/i.test(e.name)) {
      const key = e.name.slice(0, -4).toLowerCase();
      if (rules.has(key)) throw Error('Ambiguous RUL for ' + join(root, key));
      rules.set(key, join(root, e.name));
    }
  for (const entry of entries) {
    const name = entry.name;
    const path = join(root, name);
    if (entry.isDirectory()) {
      visit(path);
      continue;
    }
    if (!entry.isFile() || !/\.(zip|dxf)$/i.test(name)) continue;
    const zip = extname(name).toLowerCase() === '.zip';
    if (zip) {
      let project = false;
      unzipSync(readFileSync(path), {
        filter: (entry) => {
          if (entry.name === 'project.json') project = true;
          return false;
        },
      });
      if (!project) continue;
    }
    const short = digest(path).slice(0, 14);
    const rul = !zip && rules.get(name.slice(0, -4).toLowerCase());
    if (!rul || known[short]) cases.set(short, { id: short, path, name });
    if (rul) {
      const id = short + '-' + digest(rul).slice(0, 10);
      cases.set(id, { id, path, name, rul });
    }
  }
}
for (const root of roots) visit(resolve(root));
if (!cases.size) throw Error('No projects or DXFs found.');
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify([...cases.values()], null, 2), { flag: 'wx', mode: 0o600 });
console.log(
  cases.size +
    ' cases. Missing from original collection: ' +
    Object.keys(known).filter((id) => !cases.has(id)).length,
);
