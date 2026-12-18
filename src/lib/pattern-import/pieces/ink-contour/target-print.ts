import {
  PATIMPORT,
  type ChainSet,
  type IRPath,
  type PtMm,
  type Sheet,
  type SizeRun,
} from '../../types';
import { segNearest } from '../geom';

type Segment = [PtMm, PtMm];
export type TargetPrint = { assigned: Segment[]; continuation: Segment[] };

/** A guide on the original print. Never take the current cut as evidence of its own target. */
export function targetPrint(
  sheet: Pick<Sheet, 'paths'>,
  set: Pick<ChainSet, 'classes' | 'chains'>,
  run: SizeRun,
  rank: number,
  at: PtMm,
  reach: number,
): TargetPrint {
  const result: TargetPrint = { assigned: [], continuation: [] };
  const size = run.sizes.find((s) => s.rank === rank);
  if (
    !size ||
    size.classId == null ||
    run.sizes.some((s) => s !== size && s.classId === size.classId)
  )
    return result;
  const paths = new Map(sheet.paths.map((p) => [p.id, p]));
  const owner = new Map<string, Set<number>>();
  const ranges = new Map<number, { from: number; to: number; id: number }[]>();
  const op = (p: IRPath) => JSON.stringify([p.src.file, p.src.page, p.src.op]);
  const chains = new Map(set.chains.map((c) => [c.id, c]));
  for (const row of set.classes.filter((c) => c.role === 'size')) {
    for (const id of row.chains)
      for (const r of chains.get(id)?.ranges ?? []) {
        const p = paths.get(r.path);
        if (!p || (size.file != null && p.src.file !== size.file)) continue;
        const key = op(p),
          ids = owner.get(key) ?? new Set<number>();
        ids.add(row.id);
        owner.set(key, ids);
        const parts = ranges.get(p.id) ?? [];
        parts.push({ ...r, id: row.id });
        ranges.set(p.id, parts);
      }
  }
  const snap = PATIMPORT.snapMm;
  const cells = new Map<string, number[]>(),
    edges: { seg: Segment; key: string }[] = [],
    reached = new Set<number>(),
    queue: number[] = [];
  const cell = (key: string, x: number, y: number) => key + '/' + x + '/' + y;
  for (const p of sheet.paths) {
    if (
      p.background ||
      p.unknownPaint ||
      p.unknownFill ||
      (size.file != null && size.file !== p.src.file)
    )
      continue;
    const key = op(p),
      owners = owner.get(key);
    if (!owners?.has(size.classId)) continue;
    for (let i = 0; i < p.pts.length - (p.closed ? 0 : 1); i++) {
      const seg: Segment = [p.pts[i], p.pts[(i + 1) % p.pts.length]];
      if (
        Array.isArray(p.visibleEdges) &&
        !p.visibleEdges.some(([lo, hi]) => lo <= i && hi >= i + 1)
      )
        continue;
      if (segNearest(at, ...seg).d > reach) continue;
      const members = ranges.get(p.id)?.filter((r) => r.from <= i && i < r.to) ?? [];
      if (members.some((r) => r.id !== size.classId)) continue;
      const assigned = members.some((r) => r.id === size.classId);
      if (assigned) result.assigned.push(seg);
      // A compound PDF operation may paint several sizes. Only extend a uniquely owned operation,
      // and only over touching source edges. Parallel marks and gaps stay separate.
      if (owners.size !== 1) continue;
      const n = edges.length;
      edges.push({ seg, key });
      if (assigned) {
        queue.push(n);
        reached.add(n);
      }
      for (const pt of seg) {
        const k = cell(key, Math.floor(pt.x / snap), Math.floor(pt.y / snap));
        const bucket = cells.get(k) ?? [];
        bucket.push(n);
        cells.set(k, bucket);
      }
    }
  }
  for (let j = 0; j < queue.length; j++) {
    const { seg, key } = edges[queue[j]];
    for (const pt of seg) {
      const x = Math.floor(pt.x / snap),
        y = Math.floor(pt.y / snap);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const n of cells.get(cell(key, x + dx, y + dy)) ?? []) {
            if (
              reached.has(n) ||
              !edges[n].seg.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) <= snap)
            )
              continue;
            reached.add(n);
            queue.push(n);
            result.continuation.push(edges[n].seg);
          }
    }
  }
  return result;
}
