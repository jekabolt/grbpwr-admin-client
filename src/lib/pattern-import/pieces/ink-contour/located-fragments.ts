import { fragmentReview } from './fragment-review';
import { apply, invert } from '../../adapters/raster/affine';
import { srcKey } from '../../clean';
import { visibleEdges } from '../source-visibility';
import {
  PATIMPORT,
  type BoxMm,
  type ChainSet,
  type PieceFamily,
  type PieceCandidate,
  type PtMm,
  type PathRange,
  type Seed,
  type SizeRun,
  type Sheet,
} from '../../types';
import { bboxOf, COORD_IDENTITY_MM, pointInPoly, segIntersect } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';

/** The glyph reader samples inside the filled dash. Recover its visible tips on the boundary
 * of this very fill, without extending a tangent into white or to another object's support. */
function filledDashAxis(marks: PtMm[], outline: PtMm[], masks: PtMm[][], clip: BoxMm) {
  const box = bboxOf(outline);
  const reach = Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
  function tip(p: PtMm, inner: PtMm) {
    const dx = p.x - inner.x,
      dy = p.y - inner.y,
      length = Math.hypot(dx, dy);
    if (!length || !reach) return p;
    const ray = { x: p.x + (dx * reach) / length, y: p.y + (dy * reach) / length };
    const clipSpan = visibleEdges([p, ray], clip, false);
    if (!clipSpan) return p;
    let end = clipSpan === true ? 1 : clipSpan[0][1];
    let found = false;
    for (const boundary of [outline, ...masks]) {
      for (let i = 0; i < boundary.length; i++) {
        const hit = segIntersect(p, ray, boundary[i], boundary[(i + 1) % boundary.length]);
        if (hit && hit.t > 0) {
          found = true;
          end = Math.min(end, hit.t);
        }
      }
    }
    return found ? { x: p.x + (ray.x - p.x) * end, y: p.y + (ray.y - p.y) * end } : p;
  }
  return [tip(marks[0], marks[1]), ...marks, tip(marks.at(-1)!, marks.at(-2)!)].filter(
    (p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y,
  );
}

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
  type Refs = NonNullable<PieceCandidate['printedFragmentSources']>;
  const refs = new Map<number, Map<number, Refs>>();
  const markSources = new Map<string, NonNullable<PieceCandidate['printedMarkSources']>>();
  const review = fragmentReview(set);
  const bySource = new Map(sheet.paths.map((p) => [srcKey(p.src), p]));
  function addSource(
    owner: (typeof regions)[number],
    size: SizeRun['sizes'][number],
    ref: Refs[number],
  ) {
    const byRank = refs.get(owner.seed) ?? new Map<number, Refs>();
    refs.set(owner.seed, byRank);
    const ink = byRank.get(size.rank) ?? [];
    byRank.set(size.rank, ink);
    if (!ink.some((r) => r.src === ref.src && r.from === ref.from && r.to === ref.to))
      ink.push(ref);
    add(owner, size.rank, size.label, ref.line);
  }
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
    // A layer can also sample a dashed PDF path across its unpainted gaps. Only the
    // midline of one visible filled glyph establishes continuity between such marks.
    const joined = new Set<string>();
    const excluded = new Map<string, number>();
    const sampleCounts = new Map<string, number>();
    const layerSizes = new Map(
      layers.flatMap((layer) => {
        const size = fromInk.get(layer.classId);
        if (!size) return [];
        for (const line of layer.lines)
          for (const p of line) {
            const key = p.x + ',' + p.y;
            if (hits.get(key)?.classId === size.classId)
              sampleCounts.set(key, (sampleCounts.get(key) ?? 0) + 1);
          }
        return [[layer.sourceLabel ?? size.label, size] as const];
      }),
    );
    // A filled dash can lack an individual glyph vote while its unchanged chain has a
    // resolved motif bracketed by both adjacent sizes. Only a whole, uniquely claimed fill
    // inherits that answer. Its marks still come from the individual PDF object.
    const bracketedPaths = new Map<number, string>();
    const bracketedChains = set.chains.filter((chain) => chain.bracketedPen);
    const bracketedMarks = new Map<string, Set<number>>();
    if (bracketedChains.length) {
      const byId = new Map(sheet.paths.map((path) => [path.id, path]));
      const eligiblePaths = new Set(bracketedChains.flatMap((c) => c.ranges.map((r) => r.path)));
      const chainsById = new Map(set.chains.map((chain) => [chain.id, chain]));
      const owners = new Map<number, Set<number>>();
      for (const cls of set.classes) {
        for (const id of cls.chains) {
          for (const range of chainsById.get(id)?.ranges ?? []) {
            if (!eligiblePaths.has(range.path)) continue;
            const classes = owners.get(range.path) ?? new Set<number>();
            classes.add(cls.id);
            owners.set(range.path, classes);
          }
        }
      }
      for (const chain of bracketedChains) {
        const label = chain.bracketedPen!;
        const size = layerSizes.get(label);
        if (size?.classId == null) continue;
        for (const range of chain.ranges) {
          const ids = owners.get(range.path);
          const path = byId.get(range.path);
          if (
            ids?.size === 1 &&
            ids.has(size.classId) &&
            path?.closed &&
            range.from === 0 &&
            range.to === path.pts.length
          )
            bracketedPaths.set(path.id, label);
        }
      }
      for (const pg of pages) {
        if (pg.pose.file !== file) continue;
        for (const glyph of pg.glyphs ?? []) {
          const path = bySource.get(
            srcKey({ file, page: pg.pose.page, op: glyph.op, sub: glyph.sub }),
          );
          if (!path || !bracketedPaths.has(path.id)) continue;
          for (const p of glyph.marks) {
            const q = apply(pg.pose.toSheet, p.x, p.y);
            bracketedMarks.set(q.x + ',' + q.y, new Set());
          }
        }
      }
      if (bracketedMarks.size)
        for (const layer of layers)
          for (const line of layer.lines)
            for (const p of line) bracketedMarks.get(p.x + ',' + p.y)?.add(layer.classId);
    }
    for (const pg of pages) {
      if (pg.pose.file !== file) continue;
      const originalPage = pg.symbolic?.page;
      const originalFills = new Map(
        originalPage?.paths
          .filter(
            (p) =>
              p.closed && !p.background && !p.unknownPaint && originalPage.styles[p.style]?.fill,
          )
          .map((p) => [srcKey(p.src), p.pts]),
      );
      for (const glyph of pg.glyphs ?? []) {
        if (!glyph.marks.length) continue;
        const path = bySource.get(
          srcKey({ file, page: pg.pose.page, op: glyph.op, sub: glyph.sub }),
        );
        if (!path || path.background || path.unknownPaint) continue;
        const bracketed = bracketedPaths.get(path.id);
        if (bracketed && glyph.size && glyph.size !== bracketed) continue;
        const sample = glyph.size || bracketed;
        if (!sample) continue;
        const marks = glyph.marks.map((p) => apply(pg.pose.toSheet, p.x, p.y));
        const keys = marks.map((p) => p.x + ',' + p.y);
        const limit = path.pts.length - (path.closed ? 0 : 1);
        if (limit <= 0) continue;
        const original = layerSizes.get(sample);
        const classId = original?.classId;
        if (!original || classId == null) continue;
        const ownsPoint = (key: string) => hits.get(key)?.classId === original.classId;
        if (!bracketed && !keys.every(ownsPoint)) continue;
        if (
          bracketed &&
          keys.some((key) => {
            const classes = bracketedMarks.get(key);
            return classes && classes.size > 0 && (classes.size !== 1 || !classes.has(classId));
          })
        )
          continue;
        const owner = location(file, marks);
        if (!owner) continue;
        // The middle of a filled dash refers to its whole source figure. An edit
        // to only part of its perimeter cannot authorize the whole dash.
        const first = review.targets(path.id, 0, sample, file);
        const targets = first.filter(
          (label) =>
            label &&
            path.pts
              .slice(1, limit)
              .every((_, i) => review.targets(path.id, i + 1, sample, file).includes(label)),
        );
        if (!targets.includes(original.label))
          for (const key of keys) excluded.set(key, (excluded.get(key) ?? 0) + 1);
        const outline = glyph.filledOutline ?? originalFills.get(srcKey(path.src));
        if (!outline) continue;
        if (
          originalPage &&
          visibleEdges(
            glyph.marks,
            {
              minX: 0,
              minY: 0,
              maxX: originalPage.widthMm,
              maxY: originalPage.heightMm,
            },
            false,
          ) !== true
        )
          continue;
        const clip = glyph.clip ? pg.glyphClips?.[glyph.clip] : undefined;
        if (glyph.clip && !clip?.masks) continue;
        if (clip && visibleEdges(glyph.marks, clip.box, false) !== true) continue;
        const polygons = [outline, ...(clip?.masks ?? [])];
        const visible = polygons.every((poly) =>
          glyph.marks.every(
            (p, i) =>
              pointInPoly(p, poly) &&
              (i === 0 ||
                !poly.some((q, j) =>
                  segIntersect(glyph.marks[i - 1], p, q, poly[(j + 1) % poly.length]),
                )),
          ),
        );
        if (!visible) continue;
        if (
          targets.length === 1 &&
          targets[0] === original.label &&
          glyph.size === sample &&
          keys.every(ownsPoint)
        ) {
          const key = owner.seed + ':' + original.rank;
          const rows = markSources.get(key) ?? [];
          rows.push({ src: path.src, points: marks });
          markSources.set(key, rows);
        }
        if (marks.length < 2) continue;
        const frame = {
          minX: Math.max(0, clip?.box.minX ?? 0),
          minY: Math.max(0, clip?.box.minY ?? 0),
          maxX: Math.min(pg.pose.widthMm ?? Infinity, clip?.box.maxX ?? Infinity),
          maxY: Math.min(pg.pose.heightMm ?? Infinity, clip?.box.maxY ?? Infinity),
        };
        const axis = filledDashAxis(glyph.marks, outline, clip?.masks ?? [], frame).map((p) =>
          apply(pg.pose.toSheet, p.x, p.y),
        );
        if (location(file, axis) !== owner) continue;
        for (const size of eligible) {
          if (!targets.includes(size.label) || !openRanks.get(owner.seed)?.has(size.rank)) continue;
          addSource(owner, size, {
            src: path.src,
            from: 0,
            to: limit,
            line: axis,
            ...(size.label !== sample ? { sampleSize: sample } : {}),
          });
          if (size === original) for (const key of keys) joined.add(key);
        }
      }
    }
    for (const [key, { classId, region, p }] of hits) {
      if (joined.has(key) || (excluded.get(key) ?? 0) >= sampleCounts.get(key)!) continue;
      const size = fromInk.get(classId)!;
      add(region, size.rank, size.label, [p]);
    }
  }
  // With a named layer, a fallback edge needs independent native size evidence.
  // A layer point can survive on its own without authorizing the touching edge.
  const fallback = eligible;
  if (pages.some((p) => p.tableRanges?.length)) {
    for (const page of pages)
      for (const e of page.tableRanges ?? []) {
        const path = bySource.get(srcKey(e.src));
        if (
          !path ||
          path.background ||
          path.unknownPaint ||
          e.from < 0 ||
          e.to >= path.pts.length ||
          e.to <= e.from
        )
          continue;
        for (const size of eligible) {
          if (size.file && size.file !== path.src.file) continue;
          let from = e.from;
          for (let i = e.from; i <= e.to; i++) {
            if (i < e.to && review.targets(path.id, i, e.size, path.src.file).includes(size.label))
              continue;
            if (from < i) {
              const line = path.pts.slice(from, i + 1);
              const owner = location(path.src.file, line);
              if (owner && openRanks.get(owner.seed)?.has(size.rank)) {
                addSource(owner, size, {
                  src: path.src,
                  from,
                  to: i,
                  line,
                  ...(e.size !== size.label ? { sampleSize: e.size } : {}),
                });
              }
            }
            from = i + 1;
          }
        }
      }
  }
  const wantedChains = new Map<number, number>();
  for (const size of fallback)
    for (const id of set.classes.find((c) => c.id === size.classId)!.chains)
      wantedChains.set(id, 0);
  for (const id of review.sharedChains) wantedChains.set(id, 0);
  for (const cls of set.classes)
    for (const id of cls.chains)
      if (wantedChains.has(id)) wantedChains.set(id, wantedChains.get(id)! + 1);
  const assignedChains = new Set(set.assigned?.map((a) => a.chain));
  const chains = new Map(
    set.chains
      .filter(
        (c) =>
          wantedChains.get(c.id) === 1 ||
          review.sharedChains.has(c.id) ||
          (wantedChains.has(c.id) && assignedChains.has(c.id)),
      )
      .map((c) => [c.id, c]),
  );
  const wantedPaths = new Set([...chains.values()].flatMap((c) => c.ranges.map((r) => r.path)));
  const candidatePaths = new Set<number>();
  const disputedPaths = new Set<number>();
  // A class may have its own chain ID yet share an original path with another
  // class. Keep that ambiguous path out of every review overlay. A line the operator or the program
  // set aside (role 'ignore') claims nothing: it may not take a stroke from a size (6f, 7 Dec — palto
  // piece 5: 72's dashes shared their paths with an ignore chain and the stretch tool found 43 of its mm).
  const classClaims = new Map<number, Map<number, PathRange[]>>();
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
      .filter((p) => wantedPaths.has(p.id) && (!disputedPaths.has(p.id) || review.touched(p.id)))
      .map((p) => [p.id, p]),
  );
  const chainById = new Map(set.chains.map((c) => [c.id, c]));
  for (const cls of set.classes) {
    if (cls.role === 'ignore') continue;
    for (const id of cls.chains)
      for (const r of chainById.get(id)?.ranges ?? []) {
        if (!disputedPaths.has(r.path) || !review.touched(r.path)) continue;
        const owners = classClaims.get(r.path) ?? new Map<number, PathRange[]>();
        const ranges = owners.get(cls.id) ?? [];
        ranges.push(r);
        owners.set(cls.id, ranges);
        classClaims.set(r.path, owners);
      }
  }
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
    for (const id of new Set([...cls.chains, ...review.sharedChains])) {
      for (const r of chains.get(id)?.ranges ?? []) {
        const path = paths.get(r.path);
        if (
          !path ||
          path.background ||
          path.unknownPaint ||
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
          const manual = review.decision(path.id, i);
          if (manual && !manual.includes(size.label)) continue;
          if (disputedPaths.has(path.id) && !manual) {
            const ambiguous = [...(classClaims.get(path.id) ?? [])].some(
              ([owner, ranges]) =>
                owner !== cls.id && ranges.some((part) => part.from <= i && i < part.to),
            );
            if (ambiguous) continue;
          }
          if (fromInk.has(cls.id) && !path.printedSize && !manual) continue;
          if (path.printedSize && !manual) {
            const sourceLabel = layers.find((l) => l.classId === cls.id)?.sourceLabel ?? size.label;
            const belongs = review.hasBinding(path.printedSize, path.src.file)
              ? review.targets(path.id, i, path.printedSize, path.src.file).includes(size.label)
              : path.printedSize === sourceLabel;
            if (!belongs) continue;
          }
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
      // a held closed size keeps its strokes too: the stretch tool opens on it by the operator's word
      // (stretch.ts heldOpened); nothing else reads them on a closed size
      const held = c.outcome === 'closed' && (c.guard ?? c.cornerBase?.guard)?.status === 'held';
      if ((!held && (c.outcome === 'closed' || c.outer.length)) || c.hole || c.operatorCorner)
        return c;
      const size = run.sizes.find((s) => s.rank === c.rank);
      if (!size) return c;
      const lines = located.get(size.label);
      const source = refs.get(f.seed)?.get(c.rank);
      const marks = markSources.get(f.seed + ':' + c.rank);
      return lines?.length
        ? {
            ...c,
            printedFragments: lines,
            ...(marks?.length ? { printedMarkSources: marks } : {}),
            ...(source ? { printedFragmentSources: source } : {}),
          }
        : c;
    });
    return candidates.some((c, i) => c !== f.candidates[i]) ? { ...f, candidates } : f;
  });
}
