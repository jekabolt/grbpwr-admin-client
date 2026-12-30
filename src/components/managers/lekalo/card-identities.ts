import { identityProblem, sizeTokenTest } from 'lib/pattern-import/manifest/identity';
import type { WriteJob } from 'lib/pattern-import/types';

// Only the physical card blocks use these names. Keep the editor keys for seam,
// grade and mark bindings, and persist the exact mapping in the DXF manifest.
export function cardIdentities(job: WriteJob): WriteJob {
  const isSizeToken = sizeTokenTest(job.sizes.map((s) => s.token));
  const reserved = new Set(job.pieces.map((p) => p.identity));
  if (reserved.size !== job.pieces.length) throw Error('Duplicate editor piece identity.');
  const aliases = new Map<string, string>();
  for (const key of [...reserved].sort()) {
    if (!identityProblem(key, { isSizeToken }) && !key.includes('#')) continue;
    const base = key
      .normalize('NFKD')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 18);
    const stem = 'LK' + (base || 'PIECE');
    let alias = stem;
    for (let n = 2; reserved.has(alias); n++) alias = stem + n;
    reserved.add(alias);
    aliases.set(key, alias);
  }
  if (!aliases.size) return job;
  return {
    ...job,
    pieces: job.pieces.map((p) => {
      const alias = aliases.get(p.identity);
      return alias
        ? { ...p, identity: alias, sourceIdentity: p.identity, code: alias, mods: [] }
        : p;
    }),
  };
}
