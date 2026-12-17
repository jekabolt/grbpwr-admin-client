#!/usr/bin/env node
// Sentry gets no operator identity: no setUser anywhere in src, sendDefaultPii off, and the
// transport scrubber masks an email that reaches an envelope through any other field.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.(ts|tsx|js|jsx)$/.test(name)) yield path;
  }
}

const identity = [];
for (const path of sources(join(root, 'src'))) {
  const text = readFileSync(path, 'utf8');
  if (/\bsetUser\s*\(|\bsetUser\b\s*[,}]/.test(text)) identity.push(path.slice(root.length + 1));
}
assert.deepEqual(identity, [], `Sentry setUser must not be called (operator identity): ${identity}`);

const sentry = readFileSync(join(root, 'src/lib/observability/sentry.ts'), 'utf8');
assert.match(sentry, /sendDefaultPii:\s*false/, 'sendDefaultPii must stay false');
assert.doesNotMatch(sentry, /\buser\s*:\s*\{/, 'no user object in the Sentry scope');

const out = await build({
  entryPoints: [join(root, 'src/lib/observability/scrub.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  external: ['@sentry/react'],
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const envelope = [
  {},
  [
    [
      { type: 'event' },
      {
        user: { email: 'operator@example.com', username: 'op' },
        message: 'failed for operator@example.com at https://admin.example/x?email=a%40b.co',
      },
    ],
  ],
];
const [, [[, event]]] = mod.scrubEnvelope(envelope);
const flat = JSON.stringify(event);
assert.ok(!flat.includes('operator@example.com'), `email left the tab: ${flat}`);
assert.ok(!flat.includes('a%40b.co'), `query email left the tab: ${flat}`);
console.log('sentry-privacy-probe: ok');
