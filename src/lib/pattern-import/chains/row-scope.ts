// An edge in the assembled drawing has a source and two actual endpoints. Chain and row
// numbers can change on the next read. An edge through a gap has no PDF range to record.
import type { ChainSet, LineClass, PathRange, RowScope, Sheet, SourceFileInfo } from '../types';

type ScopeFile = Pick<SourceFileInfo, 'id' | 'sha256'>;
type Span = RowScope['paths'][number];

const sourceKey = (sha: string, page: number, op: number, sub: number) =>
  [sha, page, op, sub].join('/');
export async function rowSources(
  sheet: Sheet,
  files: readonly ScopeFile[],
  select: PathRange[] | RowScope,
) {
  const paths = new Map(sheet.paths.map((p) => [p.id, p]));
  const hashes = new Map(files.map((f) => [f.id, f.sha256]));
  const identities = new Map<number, string>();
  const byId = Array.isArray(select) ? new Set(select.map((r) => r.path)) : null;
  const bySource = Array.isArray(select)
    ? null
    : new Set(select.paths.map(([s]) => s.slice(0, s.lastIndexOf('/'))));
  const pending = sheet.paths.filter((p) => {
    const sha = hashes.get(p.src.file);
    return (
      sha &&
      files.filter((f) => f.sha256 === sha).length === 1 &&
      (byId ? byId.has(p.id) : bySource?.has(sourceKey(sha, p.src.page, p.src.op, p.src.sub)))
    );
  });
  const encoder = new TextEncoder();
  for (let start = 0; start < pending.length; start += 128) {
    await Promise.all(
      pending.slice(start, start + 128).map(async (p) => {
        const prefix = sourceKey(hashes.get(p.src.file)!, p.src.page, p.src.op, p.src.sub);
        const bytes = encoder.encode(JSON.stringify([p.closed, p.pts.map((q) => [q.x, q.y])]));
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        identities.set(
          p.id,
          prefix + '/' + Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''),
        );
      }),
    );
  }
  function spans(ranges: readonly PathRange[]) {
    const out: Span[] = [];
    for (const r of ranges) {
      const key = identities.get(r.path),
        p = paths.get(r.path);
      if (!key || !p || r.from < 0 || r.to <= r.from || r.to > p.pts.length - (p.closed ? 0 : 1))
        return null;
      out.push([key, r.from, r.to]);
    }
    return out;
  }
  const limits = new Map([...identities].map(([id, k]) => [k, paths.get(id)!.pts.length]));
  return { spans, limits };
}

export function captureRow(
  sources: Awaited<ReturnType<typeof rowSources>>,
  ranges: readonly PathRange[][],
): RowScope | null {
  const paths: Span[] = [];
  if (!ranges.length) return null;
  for (const r of ranges) {
    if (!r.length) return null;
    const spans = sources.spans(r);
    if (!spans) return null;
    paths.push(...spans);
  }
  return { v: 1, paths };
}

export function membersOf(
  scope: RowScope,
  sources: Awaited<ReturnType<typeof rowSources>>,
  set: ChainSet,
) {
  const edges = new Map<string, Set<number>>();
  const unmatchedSources = new Set<string>();
  for (const [key, a, b] of scope.paths) {
    if (!sources.limits.has(key) || b > sources.limits.get(key)!) {
      unmatchedSources.add(key.slice(0, key.lastIndexOf('/')));
      continue;
    }
    const ids = edges.get(key) ?? new Set<number>();
    for (let i = a; i < b; i++) ids.add(i);
    edges.set(key, ids);
  }
  const whole = new Set<number>(),
    partial = new Set<number>();
  const seen = new Map<string, Set<number>>();
  for (const c of set.chains) {
    let hit = false,
      missing = !c.ranges.length;
    for (const r of c.ranges) {
      const s = sources.spans([r])?.[0];
      if (s && unmatchedSources.has(s[0].slice(0, s[0].lastIndexOf('/')))) {
        hit = true;
        missing = true;
      }
      if (!s || !edges.has(s[0])) {
        missing = true;
        continue;
      }
      const found = seen.get(s[0]) ?? new Set<number>();
      for (let i = r.from; i < r.to; i++) {
        if (edges.get(s[0])!.has(i)) {
          hit = true;
          found.add(i);
        } else missing = true;
      }
      seen.set(s[0], found);
    }
    if (hit) (missing ? partial : whole).add(c.id);
  }
  const lost =
    unmatchedSources.size > 0 ||
    [...edges].some(([key, ids]) => (seen.get(key)?.size ?? 0) < ids.size);
  return { whole, partial, lost };
}

export function holdForReview(
  set: ChainSet,
  ids: Set<number>,
  message: string,
  rows: number[] = [],
): ChainSet {
  const classes = set.classes.map((c) => trimRow(c, ids, set));
  return {
    ...set,
    classes,
    orphans: [...new Set([...set.orphans, ...ids])],
    warnings: [...set.warnings, message],
    ambiguities: [
      ...(set.ambiguities ?? []),
      { kind: 'unassigned', at: null, classes: rows, chains: [...ids], message },
    ],
  };
}

function trimRow(c: LineClass, ids: Set<number>, set: ChainSet) {
  const chains = c.chains.filter((id) => !ids.has(id));
  return chains.length === c.chains.length
    ? c
    : { ...c, chains, totalLengthMm: chains.reduce((n, id) => n + set.chains[id].lengthMm, 0) };
}

// Recreate the selected physical group before the normal role edit and line-level overrides.
export function scopedRow(
  set: ChainSet,
  original: LineClass | undefined,
  ids: Set<number>,
  edit: { sig?: string; role: LineClass['role']; sizeLabel: string | null },
  confirm: boolean,
): ChainSet {
  if (!ids.size) return set;
  const full = original && original.chains.every((id) => ids.has(id));
  const id = full ? original.id : Math.max(-1, ...set.classes.map((c) => c.id)) + 1;
  const chains = [...ids];
  const row: LineClass = {
    ...(original ?? { evidence: [] }),
    id,
    role: edit.role,
    sizeLabel: edit.role === 'size' ? edit.sizeLabel : null,
    confidence: 1,
    chains,
    totalLengthMm: chains.reduce((n, i) => n + set.chains[i].lengthMm, 0),
    sig: full ? original.sig : (edit.sig ?? '#row') + '/physical',
  };
  const classes = set.classes.map((c) => (c.id === id ? row : trimRow(c, ids, set)));
  if (!full) classes.push(row);
  return {
    ...set,
    classes,
    orphans: set.orphans.filter((i) => !ids.has(i)),
    ambiguities: set.ambiguities?.filter(
      (a) => !(full && (confirm || original.role !== edit.role) && a.classes.includes(id)),
    ),
  };
}
