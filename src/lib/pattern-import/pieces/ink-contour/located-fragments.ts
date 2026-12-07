import { apply, invert } from '../../adapters/raster/affine';
import { srcKey } from '../../clean';
import { visibleEdges } from '../source-visibility';
import {
  PATIMPORT,
  type BoxMm,
  type ChainSet,
  type PieceFamily,
  type PtMm,
  type Seed,
  type SizeRun,
  type Sheet,
} from '../../types';
import { COORD_IDENTITY_MM, pointInPoly } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';

/** Show possible size strokes in an unambiguously located piece.
 * Keeping pen lifts separate is essential: a legend identifies ink, not the route across a gap. */
export function locatePrintedFragments(
  families: PieceFamily[],
  seeds: Seed[],
  run: SizeRun,
  set: ChainSet,
  sheet: Sheet,
  pages: GuardPage[],
) {
  if (!families.some((f) => f.candidates.some((c) => !c.outer.length && c.outcome === 'leak')))
    return families;
  const openRanks = new Map(
    families.map((f) => [
      f.seed,
      new Set(
        f.candidates
          .filter((c) => !c.outer.length && c.outcome === 'leak' && !c.hole && !c.operatorCorner)
          .map((c) => c.rank),
      ),
    ]),
  );
  const regionFor = (f: PieceFamily) => {
    const seed = seeds.find((s) => s.id === f.seed);
    if (!seed?.text || seed.origin !== 'text') return;
    const boxes = f.candidates
      .filter((c) => c.outcome === 'closed' && c.outer.length >= 3 && pointInPoly(seed.at, c.outer))
      .map((c) => c.bbox);
    if (f.printedSearchBox) boxes.push(f.printedSearchBox);
    if (!boxes.length) return;
    const box = {
      minX: Math.min(...boxes.map((b) => b.minX)),
      minY: Math.min(...boxes.map((b) => b.minY)),
      maxX: Math.max(...boxes.map((b) => b.maxX)),
      maxY: Math.max(...boxes.map((b) => b.maxY)),
    };
    return { seed: f.seed, file: seed.text.src.file, box };
  };
  const regions = families.flatMap((f) => {
    const r = regionFor(f);
    return r ? [r] : [];
  });
  const inside = (p: PtMm, b: BoxMm) =>
    p.x >= b.minX - PATIMPORT.snapMm &&
    p.x <= b.maxX + PATIMPORT.snapMm &&
    p.y >= b.minY - PATIMPORT.snapMm &&
    p.y <= b.maxY + PATIMPORT.snapMm;
  const fragments = new Map<number, Map<string, PtMm[][]>>();
  function location(file: string, line: PtMm[]) {
    if (!line.length) return;
    const owner = regions.find((r) => r.file === file && line.every((p) => inside(p, r.box)));
    if (
      !owner ||
      regions.some(
        (r) =>
          r !== owner &&
          r.file === file &&
          (line.some((p) => inside(p, r.box)) ||
            (line.length > 1 && visibleEdges(line, r.box, false))),
      )
    )
      return;
    return owner;
  }
  // A PDF may draw one line several times (palto page 13: size 72 in up to five copies of the same
  // path, placed through different transforms, so the copies differ by float noise under 1 µm). A
  // stroke is one stroke however often it is drawn: it enters a size's fragments once.
  const NOISE_MM = COORD_IDENTITY_MM;
  const drawn = new Map<string, PtMm[][]>();
  const cell = (seed: number, label: string, p: PtMm, dx = 0, dy = 0) =>
    `${seed}|${label}|${Math.round(p.x / NOISE_MM) + dx},${Math.round(p.y / NOISE_MM) + dy}`;
  const near = (a: PtMm, b: PtMm) =>
    Math.abs(a.x - b.x) <= NOISE_MM && Math.abs(a.y - b.y) <= NOISE_MM;
  const sameStroke = (a: PtMm[], b: PtMm[]) =>
    a.length === b.length &&
    (a.every((p, i) => near(p, b[i])) || a.every((p, i) => near(p, b[b.length - 1 - i])));
  function drawnBefore(seed: number, label: string, line: PtMm[]) {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        if (drawn.get(cell(seed, label, line[0], dx, dy))?.some((l) => sameStroke(l, line)))
          return true;
    for (const end of [line[0], line[line.length - 1]]) {
      const k = cell(seed, label, end);
      drawn.set(k, [...(drawn.get(k) ?? []), line]);
    }
    return false;
  }
  function add(region: (typeof regions)[number], rank: number, label: string, line: PtMm[]) {
    if (!openRanks.get(region.seed)?.has(rank)) return;
    if (drawnBefore(region.seed, label, line)) return;
    const bySize = fragments.get(region.seed) ?? new Map<string, PtMm[][]>();
    fragments.set(region.seed, bySize);
    const lines = bySize.get(label);
    if (lines) lines.push(line);
    else bySize.set(label, [line]);
  }
  const files = new Set(sheet.poses.map((p) => p.file));
  const layers = set.printedInk ?? [];
  const eligible = run.sizes.filter(
    (size) =>
      regions.some((r) => openRanks.get(r.seed)?.has(size.rank)) &&
      run.sizes.filter((s) => s.classId === size.classId).length === 1 &&
      set.classes.some((c) => c.id === size.classId && c.role === 'size'),
  );
  if (!eligible.length) return families;
  const file = files.size === 1 ? sheet.poses[0].file : undefined;
  const fromInk = new Map(
    eligible
      .filter(
        (s) =>
          file !== undefined &&
          (!s.file || s.file === file) &&
          layers.some((l) => l.classId === s.classId && l.lines.length),
      )
      .map((s) => [s.classId, s]),
  );
  if (file !== undefined && fromInk.size) {
    const hits = new Map<string, { classId: number; region: (typeof regions)[number]; p: PtMm }>();
    // Only index points that might be displayed. Matching points in another
    // size layer are ambiguous even if the PDF split that layer differently.
    for (const layer of layers) {
      const size = fromInk.get(layer.classId);
      if (!size) continue;
      for (const line of layer.lines)
        for (const p of line) {
          const region = location(file, [p]);
          if (region && openRanks.get(region.seed)?.has(size.rank))
            hits.set(p.x + ',' + p.y, { classId: layer.classId, region, p });
        }
    }
    for (const layer of layers)
      for (const line of layer.lines)
        for (const p of line) {
          const key = p.x + ',' + p.y,
            hit = hits.get(key);
          if (hit && hit.classId !== layer.classId) hits.delete(key);
        }
    for (const { classId, region, p } of hits.values()) {
      const size = fromInk.get(classId)!;
      add(region, size.rank, size.label, [p]);
    }
  }
  const fallback = eligible.filter((s) => !fromInk.has(s.classId));
  const wantedChains = new Map<number, number>();
  for (const size of fallback)
    for (const id of set.classes.find((c) => c.id === size.classId)!.chains)
      wantedChains.set(id, 0);
  for (const cls of set.classes)
    for (const id of cls.chains)
      if (wantedChains.has(id)) wantedChains.set(id, wantedChains.get(id)! + 1);
  const chains = new Map(
    set.chains.filter((c) => wantedChains.get(c.id) === 1).map((c) => [c.id, c]),
  );
  const wantedPaths = new Set([...chains.values()].flatMap((c) => c.ranges.map((r) => r.path)));
  const candidatePaths = new Set<number>();
  const disputedPaths = new Set<number>();
  // A class may have its own chain ID yet share an original path with another
  // class. Keep that ambiguous path out of every review overlay. A line the operator or the program
  // set aside (role 'ignore') claims nothing: it may not take a stroke from a size (6f, 7 Dec — palto
  // piece 5: 72's dashes shared their paths with an ignore chain and «участок» found 43 of its mm).
  const relevantChains = new Map<number, number[]>();
  if (wantedPaths.size)
    for (const chain of set.chains) {
      const refs = chain.ranges.map((r) => r.path).filter((id) => wantedPaths.has(id));
      if (refs.length) relevantChains.set(chain.id, refs);
    }
  for (const cls of set.classes) {
    if (cls.role === 'ignore') continue;
    const ownPaths = new Set<number>();
    for (const id of cls.chains)
      for (const path of relevantChains.get(id) ?? []) ownPaths.add(path);
    for (const path of ownPaths) {
      if (candidatePaths.has(path)) disputedPaths.add(path);
      candidatePaths.add(path);
    }
  }
  const paths = new Map(
    sheet.paths
      .filter((p) => wantedPaths.has(p.id) && !disputedPaths.has(p.id))
      .map((p) => [p.id, p]),
  );
  const wantedSources = new Set([...paths.values()].map((p) => srcKey(p.src)));
  const sources = new Map<string, { pg: GuardPage; st: GuardPage['strokes'][number] }>();
  if (wantedSources.size)
    for (const pg of pages)
      for (const st of pg.strokes) {
        const key = srcKey(st.src);
        if (wantedSources.has(key)) sources.set(key, { pg, st });
      }
  for (const size of fallback) {
    const cls = set.classes.find((c) => c.id === size.classId)!;
    function append(file: string, line: PtMm[]) {
      const region = location(file, line);
      if (region) add(region, size.rank, size.label, line);
    }
    for (const id of cls.chains) {
      if (wantedChains.get(id) !== 1) continue;
      for (const r of chains.get(id)?.ranges ?? []) {
        const path = paths.get(r.path);
        if (
          !path ||
          path.background ||
          path.unknownPaint ||
          (path.printedSize &&
            path.printedSize !==
              (layers.find((l) => l.classId === cls.id)?.sourceLabel ?? size.label)) ||
          (size.file && path.src.file !== size.file)
        )
          continue;
        const style = sheet.styles[path.style];
        const src = sources.get(srcKey(path.src));
        if (
          !src?.st.clip ||
          src.st.masks?.length ||
          !style?.strokeRgb ||
          style.fill ||
          style.dash?.length
        )
          continue;
        const inverse = invert(src.pg.pose.toSheet);
        const limit = Math.min(r.to, path.pts.length - (path.closed ? 0 : 1));
        for (let i = r.from; i < limit; i++) {
          const a = path.pts[i],
            b = path.pts[(i + 1) % path.pts.length];
          const spans = visibleEdges(
            [apply(inverse, a.x, a.y), apply(inverse, b.x, b.y)],
            src.st.clip,
            false,
          );
          if (spans === true) append(path.src.file, [a, b]);
          else
            for (const [lo, hi] of spans ?? []) {
              const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
              append(path.src.file, [at(lo), at(hi)]);
            }
        }
      }
    }
  }
  return families.map((f) => {
    const located = fragments.get(f.seed);
    if (!located) return f;
    const candidates = f.candidates.map((c) => {
      // a held closed size keeps its strokes too: «участок» opens on it by the operator's word
      // (stretch.ts heldOpened); nothing else reads them on a closed size
      const held = c.outcome === 'closed' && (c.guard ?? c.cornerBase?.guard)?.status === 'held';
      if ((!held && (c.outcome === 'closed' || c.outer.length)) || c.hole || c.operatorCorner)
        return c;
      const size = run.sizes.find((s) => s.rank === c.rank);
      if (!size) return c;
      const lines = located.get(size.label);
      return lines?.length ? { ...c, printedFragments: lines } : c;
    });
    return candidates.some((c, i) => c !== f.candidates[i]) ? { ...f, candidates } : f;
  });
}
