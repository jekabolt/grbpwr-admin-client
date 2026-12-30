import { createHash } from 'node:crypto';

const ranks = {
  archive: 0,
  preview: 1,
  opened: 2,
  saved: 3,
  import: 0,
  export: 1,
  reopen: 2,
  roundtrip: 3,
};
const stamp = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

// Do not store paths, customer labels or the text of private file diagnostics.
export function expectation(r) {
  return [
    r.stage,
    r.pieces ?? null,
    r.range?.length ?? 0,
    r.blocked ?? null,
    r.seams ?? null,
    stamp([r.size, r.range, r.appliedRul]),
    stamp(r.outlineChanges ? [r.error, r.reasons, r.outlineChanges] : [r.error, r.reasons]),
  ];
}
export function compare(r, baseline) {
  const [stage, pieces, sizes, blocked, seams, run, diagnostics] = baseline ?? [];
  if (!(r.stage in ranks) || ['reopen', 'opened', 'archive'].includes(r.stage))
    return 'incomplete check';
  if (r.error && !/^(Error|UnsupportedFormat):/.test(r.error)) return 'unexpected exception';
  if (!stage) return 'new';
  if (ranks[r.stage] < ranks[stage]) return 'stage regressed';
  if (pieces != null && pieces !== r.pieces) return 'piece count changed';
  if (sizes && sizes !== r.range?.length) return 'size count changed';
  if (seams != null && seams !== r.seams) return 'seam count changed';
  if (blocked != null && r.blocked > blocked) return 'more blocked checks';
  const current = expectation(r);
  if (run && sizes && run !== current[5]) return 'size tokens or applied RUL changed';
  if (ranks[r.stage] > ranks[stage] || r.blocked < blocked) return 'improved';
  if (diagnostics && diagnostics !== current[6]) return 'different failure or blocked piece';
  return 'stable';
}
