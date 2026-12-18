import { pairedGlyphCorner } from './paired-glyph-corner';
import { autoMend } from './auto-mend';
import { shownBase } from '../accept-outline';
import { symbolicRectangle } from './symbolic-rectangle';
import { restoreNativePolygon } from './native-polygon';
import { ringSelfIntersects } from 'lib/fusing-dxf/spline';
import { regionSpans, splicePrintedSpans } from './printed-spans';
import { inBox, ownPerimeter } from './own-perimeter';
import { restoreDottedSpur } from './dotted-spur';
import { restoreRetracedCorner } from './retraced-corner';
import { printedCrossings, restoreCrossingMarks } from './crossing-marks';
import { restoreNativeTurns } from './native-turns';
import { selfIntersects } from '../gfit/checks';
import { interiorFoldEdges, printedFoldGuides } from './fold-guide';
import {
  PATIMPORT,
  type BoxMm,
  type ChainId,
  type ChainSet,
  type PieceFamily,
  type Sheet,
  type SizeRun,
  type SizeMap,
  type Seed,
  type PtMm,
  type PieceCandidate,
  type PieceEdit,
} from '../../types';
import { bboxOf, pointInPoly, quantile, resample, signedArea } from '../geom';
import { scopePrintedSizes } from '../printed-size-scope';
import { deriveAdjacent } from '../gfit/adjacent';
import { affectedSeedsNear, isWallEdit } from '../operator';
import { isMonotone } from '../fill';
import { holeGuard } from '../holes';
import { prepareGuard } from '../guard';
import {
  readPdfLayers,
  contourSources,
  solidSourceStrokes,
  type GuardPage,
} from '../guard/pdf-ink';
import { LineIndex } from '../tails';
import { prepareContourBuilder, type Outline } from './build';

import { nearbyRows, bracketedRowRepair } from './bracketed-row';
import { printedTurnRestorer } from './printed-turn';
import { replayCornerChoices, type CornerBase } from './corner';
import { orderedRuns, restoreOrderedStroke } from './ordered';

/** Cache the horizontal ray's candidate edges for each strip of a dense contour. */
function containsPoint(ring: PtMm[]) {
  const bins = new Map<number, number[]>();
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    if (a.y === b.y) continue;
    for (let k = Math.floor(Math.min(a.y, b.y) / 8); k <= Math.floor(Math.max(a.y, b.y) / 8); k++) {
      const bucket = bins.get(k);
      if (bucket) bucket.push(i);
      else bins.set(k, [i]);
    }
  }
  return (p: PtMm) => {
    let inside = false;
    for (const i of bins.get(Math.floor(p.y / 8)) ?? []) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y))
        inside = !inside;
    }
    return inside;
  };
}

/** Per 0.5 mm sample of the closed ring, the nearest indexed line within 3 mm. */
function ringHits(outer: PtMm[], index: LineIndex) {
  return resample(outer, 0.5, true).map((p) => index.nearest(p, 3));
}

/** The chains the ring runs on: those a sample lies within `snap` of. */
function wallsOnHits(hits: { d: number; chain: ChainId }[], snap: number): ChainId[] {
  return [...new Set(hits.filter((h) => h.d <= snap).map((h) => h.chain))];
}

/**
 * The walls of a ring on the print of its own size: the chains of the size's own class and the
 * common class it runs on within `snap` — the calculation `candidate` makes for a printed ring.
 * The gate measures a ring the operator set (a corner fix, an accepted assembly, a size derived
 * from its neighbours) against them (`semantics/build.ts` `wallsOf`); empty = no print of its
 * size under it.
 */
export function ringWalls(
  outer: PtMm[],
  set: ChainSet,
  classId: number | null,
  snap: number,
): ChainId[] {
  const byId = new Map(set.chains.map((c) => [c.id, c]));
  const index = new LineIndex(
    set.classes
      .filter((cl) => cl.role === 'common' || cl.id === classId)
      .flatMap((cl) => cl.chains)
      .flatMap((id) => {
        const chain = byId.get(id);
        return chain ? [{ chain: id, pts: chain.pts, closed: chain.closed }] : [];
      }),
  );
  return wallsOnHits(ringHits(outer, index), snap);
}

function candidate(
  c: PieceCandidate,
  outline: { points: PtMm[]; source?: Outline['source'] },
  areaMm2: number,
  guard: NonNullable<PieceCandidate['guard']>,
  sheet: Sheet,
  set: ChainSet,
  index: LineIndex,
  snap: number,
): PieceCandidate {
  const outer = outline.points;
  const bbox = bboxOf(outer),
    contains = containsPoint(outer);
  const hits = ringHits(outer, index);
  const walls = new Set(outline.source ? wallsOnHits(hits, snap) : c.walls);
  return {
    seed: c.seed,
    rank: c.rank,
    outcome: 'closed',
    outer,
    areaMm2,
    bbox,
    guard,
    contourSource: outline.source,
    walls: [...walls],
    p95Mm: quantile(
      hits.map((h) => h.d),
      0.95,
    ),
    sourceCoverage: hits.filter((h) => h.d <= snap).length / Math.max(1, hits.length),
    inside: set.chains
      .filter(
        (ch) =>
          !walls.has(ch.id) &&
          ch.pts.length > 1 &&
          ch.pts.every(
            (p) =>
              p.x >= bbox.minX &&
              p.x <= bbox.maxX &&
              p.y >= bbox.minY &&
              p.y <= bbox.maxY &&
              contains(p),
          ),
      )
      .map((ch) => ch.id),
    textsInside: sheet.texts
      .filter((t) =>
        contains({ x: (t.bbox.minX + t.bbox.maxX) / 2, y: (t.bbox.minY + t.bbox.maxY) / 2 }),
      )
      .map((t) => t.id),
  };
}

export function selectPrintedContours(
  families: PieceFamily[],
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  edits: PieceEdit[],
  snap: number,
  check: () => void,
  sizeMap?: SizeMap,
  seeds: Seed[] = [],
): PieceFamily[] {
  if (!set.printedInk?.length) return families;
  // Keep the fill where a wall changed. Other ranks and pieces still use their
  // printed contours and replay their recorded corner choices.
  const walls = edits.filter(isWallEdit);
  if (walls.length) {
    const touched = new Map<PieceCandidate, typeof walls>();
    const boxes = new Map<(typeof walls)[number], BoxMm>();
    for (const edit of walls) {
      const pts =
        edit.kind === 'bridge'
          ? [edit.from, edit.to]
          : set.chains.find((chain) => chain.id === edit.chain)?.pts;
      const box = pts?.length ? bboxOf(pts) : undefined;
      if (box) boxes.set(edit, box);
      const near = box
        ? new Set(
            affectedSeedsNear(
              { families, seeds },
              box,
              edit.kind === 'bridge' ? undefined : edit.chain,
            ),
          )
        : undefined;
      for (const family of families) {
        if (
          near &&
          !near.has(family.seed) &&
          !(edit.kind === 'bridge' && edit.seed === family.seed)
        )
          continue;
        for (const candidate of family.candidates) {
          if (edit.kind === 'ignore-line' || edit.rank == null || candidate.rank === edit.rank)
            touched.set(candidate, [...(touched.get(candidate) ?? []), edit]);
        }
      }
    }
    const selected = selectPrintedContours(
      families,
      sheet,
      set,
      run,
      pages,
      edits.filter((edit) => !isWallEdit(edit)),
      snap,
      check,
      sizeMap,
      seeds,
    );
    return selected.map((family, i) => {
      const original = families[i];
      if (!original.candidates.some((c) => touched.has(c))) return family;
      const chosen = new Map(family.candidates.map((c) => [c.rank, c]));
      const candidates = original.candidates.flatMap((c) => {
        const constraints = touched.get(c);
        const printed = chosen.get(c.rank);
        if (!constraints) return printed ?? [];
        // A ready printed contour can already use the requested wall (including
        // a wall recorded before reopening an older session).
        if (
          printed &&
          constraints.every((edit) => {
            if (edit.kind === 'set-wall' && printed.walls.includes(edit.chain)) return true;
            if (edit.kind === 'bridge' && edit.seed === family.seed) return false;
            const box = boxes.get(edit);
            if (!box || !printed.outer.length) return false;
            // Refill also visits nearby open seeds. Their recovered print can
            // prove that this line is entirely outside the piece.
            const b = printed.bbox;
            return (
              b.maxX + snap < box.minX ||
              box.maxX + snap < b.minX ||
              b.maxY + snap < box.minY ||
              box.maxY + snap < b.minY
            );
          })
        )
          return printed;
        return c;
      });
      return { ...family, candidates, monotone: isMonotone(candidates) };
    });
  }
  const edited = new Set(
    edits.flatMap((e) =>
      'seed' in e && e.kind !== 'corner' && e.seed !== null
        ? [e.seed]
        : e.kind === 'merge'
          ? e.seeds
          : [],
    ),
  );
  const labels = new Map(run.sizes.map((s) => [s.classId, s.label]));
  const orderedLayers = new Map<string, PtMm[][]>();
  const layers = new Map<string, PtMm[]>(),
    renamed = new Map<string, string>();
  for (const l of set.printedInk) {
    const size = labels.get(l.classId);
    if (!size) continue;
    orderedLayers.set(size, l.lines);
    layers.set(size, l.lines.flat());
    renamed.set(l.sourceLabel ?? size, size);
  }
  const sources = contourSources(pages);
  const paths = sources.paths.map((p) => ({
    ...p,
    sizes: p.sizes.flatMap((s) => (renamed.has(s) ? [renamed.get(s)!] : [])),
  }));
  const build = prepareContourBuilder(layers, paths, sources.unnamed);
  const crossings = new Map<string, ReturnType<typeof printedCrossings>>();
  let ordered: ReturnType<typeof orderedRuns> | undefined;
  const judge = prepareGuard(sheet, set, run, orderedLayers);
  const indices = new Map<number, LineIndex>();
  const byId = new Map(set.chains.map((c) => [c.id, c]));
  const ranks = new Map(run.sizes.map((s) => [s.rank, s]));
  let restoreTurn: ReturnType<typeof printedTurnRestorer> | undefined;
  function indexChains(ids: number[]) {
    return new LineIndex(
      ids.flatMap((id) => {
        const chain = byId.get(id);
        return chain ? [{ chain: id, pts: chain.pts, closed: chain.closed }] : [];
      }),
    );
  }
  function wallIndex(rank: number, classId: number | null) {
    let index = indices.get(rank);
    if (!index) {
      index = indexChains(
        set.classes
          .filter((cl) => cl.role === 'common' || cl.id === classId)
          .flatMap((cl) => cl.chains),
      );
      indices.set(rank, index);
    }
    return index;
  }
  const cardOrder = sizeMap
    ? [
        ...sizeMap.entries.flatMap((e) =>
          e.card ? [{ card: e.card.rank, source: e.source.rank }] : [],
        ),
        ...sizeMap.unmapped.map((c) => ({ card: c.rank, source: undefined })),
      ]
        .sort((a, b) => a.card - b.card)
        .map((e) => e.source)
    : [];
  const foldGuides = printedFoldGuides(sheet, snap);
  let uniqueInk: ReturnType<typeof readPdfLayers> | undefined;
  const assembled = families.map((f) => {
    check();
    if (edited.has(f.seed)) return { family: f };
    const inputs = f.candidates.map((c) => ({
      size: ranks.get(c.rank)?.label ?? '',
      outer: c.outcome === 'closed' ? c.outer : [],
    }));
    const region = f.printedSearchBox;
    const label = seeds.find((s) => s.id === f.seed);
    const fromRegion =
      region &&
      label?.origin === 'text' &&
      label.text &&
      pages.length > 0 &&
      pages.every((p) => p.pose.file === label.text!.src.file) &&
      !edits.some((e) => e.kind === 'corner' && e.seed === f.seed) &&
      !families.some(
        (other) =>
          other.seed !== f.seed &&
          other.candidates.some(
            (c) => c.guard?.status === 'ready' && pointInPoly(label.at, c.outer),
          ),
      ) &&
      inBox(label.at, region) &&
      !seeds.some((s) => s.id !== f.seed && inBox(s.at, region)) &&
      f.candidates.length > 1 &&
      f.candidates.every(
        (c) =>
          c.outcome === 'refused' &&
          c.gradeRefusal === 'sizes-not-distinguished' &&
          !c.outer.length,
      );
    const folds = interiorFoldEdges(foldGuides, inputs, snap);
    let rings: Map<string, Outline>;
    try {
      rings = fromRegion
        ? build(inputs, check, folds, label.at, region)
        : build(inputs, check, folds);
    } catch (error) {
      // A complex family can still use every original fill verdict.
      if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
      rings = new Map();
    }
    const heldAssembly = new Map<number, CornerBase>();
    // The fragment search extends beyond the family and can pick up another
    // piece in the same pen. A failed reconstruction from those marks is not
    // a corner repair for a closed fill whose ownership is still unknown.
    const filledBounds = f.candidates
      .filter((c) => c.outcome === 'closed' && c.outer.length >= 3)
      .map((c) => bboxOf(c.outer));
    function hasFamilyInk(size: string) {
      return layers
        .get(size)
        ?.some((p) =>
          filledBounds.some(
            (b) =>
              p.x >= b.minX - snap &&
              p.x <= b.maxX + snap &&
              p.y >= b.minY - snap &&
              p.y <= b.maxY + snap,
          ),
        );
    }
    // A printed-marks assembly held only for a corner overshoot stays the outline over a fill the
    // guard does not pass either: the fill is not a better cut (6f, 11 Dec — Georgina 0/11, Memoir
    // 5/5: assemblies on their own print gave way to fills with 1–3 mm spikes past the vertex).
    function overshootOnly(
      ring: Outline,
      guard: NonNullable<PieceCandidate['guard']>,
      c: PieceCandidate,
      label: string,
    ) {
      return (
        ring.source === 'printed-marks' &&
        guard.status === 'held' &&
        guard.issues.length > 0 &&
        guard.issues.every((i) => i.kind === 'corner_over') &&
        c.outcome === 'closed' &&
        c.guard?.status !== 'ready' &&
        judge(c.outer, label).status !== 'ready'
      );
    }
    function accept(c: PieceCandidate, ring: Outline | undefined) {
      const size = ranks.get(c.rank);
      if (!size || !ring || c.hole) return c;
      // This fill already identifies both fabric and lining cuts from the PDF.
      // A single size-stroke outline carries no material identity.
      if (c.outcome === 'closed' && c.guard?.status === 'ready' && c.liningCut) return c;
      if (ring.source === 'printed-marks') {
        try {
          const points = restoreNativeTurns(ring.points, paths, size.label);
          if (
            points !== ring.points &&
            !selfIntersects(points) &&
            judge(points, size.label).status === 'ready'
          )
            ring = { ...ring, points };
          const sourceLabel =
            set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
          let runs = crossings.get(sourceLabel);
          if (!runs) {
            runs = printedCrossings(pages, sourceLabel);
            crossings.set(sourceLabel, runs);
          }
          const corrected = restoreCrossingMarks(ring.points, runs);
          if (
            corrected !== ring.points &&
            judge(ring.points, size.label).status === 'ready' &&
            judge(corrected, size.label).status === 'ready'
          )
            ring = { ...ring, points: corrected };
        } catch (error) {
          if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
        }
      }
      let area = signedArea(ring.points);
      if (Math.abs(area) < PATIMPORT.minPieceAreaMm2) return c;
      // Judge the same oriented polygon that features, gates and the writer receive.
      let outline = area < 0 ? { ...ring, points: ring.points.slice().reverse() } : ring;
      const sampled = judge(outline.points, size.label);
      // The sampling guard skips shared marks. This complete perimeter has
      // independent evidence from the source pen for every side and turn.
      let guard =
        (ring.source === 'native-polygon' || ring.source === 'symbolic-rectangle') &&
        sampled.status === 'not-judged'
          ? { status: 'ready' as const, issues: [] }
          : sampled;
      if (guard.status !== 'ready' && !fromRegion) {
        if (
          guard.status === 'held' &&
          ring.source !== 'ordered-stroke' &&
          ring.source !== 'native-polygon' &&
          ring.source !== 'symbolic-rectangle' &&
          (ring.source !== 'printed-marks' ||
            c.outcome !== 'closed' ||
            c.guard?.status !== 'not-judged' ||
            edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank) ||
            hasFamilyInk(size.label))
        )
          heldAssembly.set(c.rank, { points: outline.points, guard });
        if (!overshootOnly(ring, guard, c, size.label)) return c;
      }
      if (fromRegion) {
        if (
          outline.source !== 'printed-marks' ||
          !pointInPoly(label.at, outline.points) ||
          (outline.points.length * (outline.points.length - 1)) / 2 > 32_000_000 ||
          ringSelfIntersects(outline.points)
        )
          return c;
        try {
          const sourceLabel =
            set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
          uniqueInk ??= readPdfLayers(
            pages,
            sheet,
            set,
            {
              sizes: run.sizes.map((s) => ({
                ...s,
                label: set.printedInk?.find((l) => l.classId === s.classId)?.sourceLabel ?? s.label,
              })),
            },
            true,
          );
          const ink = uniqueInk.get(sourceLabel);
          const gaps =
            pages[0]?.printedDashes
              ?.find((k) => k.size === sourceLabel)
              ?.dash.filter((_, i) => i % 2 === 1) ?? [];
          if (!ink) return c;
          if (!ownPerimeter(ink, region, snap, gaps)(outline.points)) {
            if (!gaps.length) return c;
            const spans = regionSpans(pages, region, sourceLabel);
            const fixed = splicePrintedSpans(outline.points, spans, snap);
            if (
              !fixed.spans.length ||
              fixed.points.length ** 2 > 64_000_000 ||
              ringSelfIntersects(fixed.points) ||
              !pointInPoly(label.at, fixed.points) ||
              !ownPerimeter(
                ink,
                region,
                snap,
                gaps,
                fixed.spans.map((s) => s.points),
              )(fixed.points)
            )
              return c;
            area = signedArea(fixed.points);
            if (area < PATIMPORT.minPieceAreaMm2) return c;
            outline = { ...outline, points: fixed.points };
            guard = judge(fixed.points, size.label);
          }
          if (guard.status !== 'ready') return c;
        } catch (error) {
          if (error instanceof Error && error.name === 'InputTooLarge') return c;
          throw error;
        }
      }
      const next = candidate(
        c,
        outline,
        Math.abs(area),
        guard,
        sheet,
        set,
        wallIndex(c.rank, size.classId),
        snap,
      );
      if (
        sheet.holes?.length &&
        holeGuard([{ ...f, candidates: [next] }], set, sheet.holes)[0].candidates[0].hole
      )
        return c;
      return next;
    }
    const candidates = f.candidates.map((original) => {
      const size = ranks.get(original.rank);
      const c = accept(original, rings.get(size?.label ?? ''));
      if (
        !size ||
        c.contourSource ||
        c.outcome !== 'closed' ||
        c.guard?.status !== 'ready' ||
        c.hole ||
        c.liningCut ||
        c.operatorCorner ||
        (c.repair && !c.derived?.length) ||
        c.derived?.some((edge) => edge.pts.length < 2) ||
        edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
      )
        return c;
      const label =
        set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
      const fix = restoreRetracedCorner(
        c.outer,
        pages,
        label,
        size.file ?? undefined,
        c.derived,
        snap,
      );
      if (!fix) return c;
      const held: PieceCandidate = {
        ...c,
        guard: { ...c.guard, status: 'held', issues: [{ kind: 'spur', at: fix.at }] },
      };
      if (!fix.points) return held;
      const area = signedArea(fix.points);
      if (area * signedArea(c.outer) <= 0 || Math.abs(area) < PATIMPORT.minPieceAreaMm2)
        return held;
      const guard = judge(fix.points, size.label);
      if (guard.status !== 'ready') return held;
      const next = {
        ...c,
        ...candidate(
          c,
          { points: fix.points },
          Math.abs(area),
          guard,
          sheet,
          set,
          c.walls.length ? indexChains(c.walls) : wallIndex(c.rank, size.classId),
          snap,
        ),
      };
      if (
        sheet.holes?.length &&
        holeGuard([{ ...f, candidates: [next] }], set, sheet.holes)[0].candidates[0].hole
      )
        return held;
      return next;
    });
    const selected = candidates.some((c, i) => c !== f.candidates[i])
      ? { ...f, candidates, monotone: isMonotone(candidates) }
      : f;
    if (fromRegion) return { family: selected, located: true };
    return { family: selected, rings, accept, heldAssembly };
  });
  const scoped = scopePrintedSizes(
    assembled.map((row) => row.family),
    sheet,
    run,
    renamed,
  );
  return assembled.map(({ family, located, rings, accept, heldAssembly }, index) => {
    if (located) return scoped[index];
    if (!rings || !accept || !heldAssembly) return family;
    const scopedFamily = scoped[index];
    const preservesEdits = edits.every(
      (e) =>
        e.kind !== 'corner' ||
        e.seed !== family.seed ||
        scopedFamily.candidates.some((c) => c.rank === e.rank),
    );
    const selected = preservesEdits ? scopedFamily : family;
    const graded = cardOrder.length
      ? deriveAdjacent(
          selected,
          cardOrder,
          (ring, rank) => {
            const label = ranks.get(rank)?.label;
            const base = selected.candidates.find((c) => c.rank === rank);
            if (!label || !base) return { status: 'not-judged', issues: [] };
            if (
              sheet.holes?.length &&
              holeGuard(
                [
                  {
                    ...selected,
                    candidates: [
                      { ...base, outcome: 'closed', outer: ring, bbox: bboxOf(ring), walls: [] },
                    ],
                  },
                ],
                set,
                sheet.holes,
              )[0].candidates[0].hole
            )
              return { status: 'not-judged', issues: [] };
            return judge(ring, label);
          },
          check,
        )
      : selected;
    const restored = graded.candidates.map((c) => {
      const size = ranks.get(c.rank)?.label;
      const ring = size && rings.get(size);
      if (!size || !ring || c.hole || c.adjacentGrade || c.guard?.status === 'ready') return c;
      try {
        if (!ordered) {
          // A refused index leaves the original selection usable for every family.
          ordered = new Map();
          ordered = orderedRuns(solidSourceStrokes(pages), paths, orderedLayers);
        }
        const runs = ordered.get(size);
        if (!runs) return c;
        const points = restoreOrderedStroke(ring.points, runs, check);
        return points ? accept(c, { points, source: 'ordered-stroke' }) : c;
      } catch (error) {
        if (error instanceof Error && error.name === 'InputTooLarge') return c;
        throw error;
      }
    });
    const corrected = restored.map((c) => {
      if (
        c.outcome !== 'closed' ||
        c.guard?.status === 'ready' ||
        !c.guard ||
        c.hole ||
        c.adjacentGrade ||
        c.operatorCorner ||
        c.repair ||
        edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
      )
        return c;
      const size = ranks.get(c.rank);
      if (!size) return c;
      try {
        restoreTurn ??= printedTurnRestorer(sheet);
        const points = restoreTurn(c.outer);
        if (points === c.outer) return c;
        // Keep the recorded geometry of derived walls valid when a different
        // part of this same outline is corrected.
        if (
          c.derived?.length &&
          points.some((p, i) => {
            if (p === c.outer[i]) return false;
            const n = points.length,
              box = bboxOf([c.outer[(i + n - 1) % n], c.outer[i], p, c.outer[(i + 1) % n]]);
            return c.derived!.some((edge) => {
              const b = bboxOf(edge.pts);
              return (
                b.maxX >= box.minX - snap &&
                b.minX <= box.maxX + snap &&
                b.maxY >= box.minY - snap &&
                b.minY <= box.maxY + snap
              );
            });
          })
        )
          return c;

        const area = signedArea(points);
        if (
          Math.sign(area) !== Math.sign(signedArea(c.outer)) ||
          Math.abs(area) < PATIMPORT.minPieceAreaMm2
        )
          return c;
        const verdict = judge(points, size.label);
        if (c.guard.status === 'held' && verdict.status === 'not-judged') return c;
        const guard =
          c.guard.status === 'not-judged' && verdict.status === 'ready' ? c.guard : verdict;
        const next = {
          ...c,
          ...candidate(
            c,
            { points, source: c.contourSource },
            Math.abs(area),
            guard,
            sheet,
            set,
            !c.contourSource && c.walls.length
              ? indexChains(c.walls)
              : wallIndex(c.rank, size.classId),
            snap,
          ),
        };
        if (
          sheet.holes?.length &&
          holeGuard([{ ...family, candidates: [next] }], set, sheet.holes)[0].candidates[0].hole
        )
          return c;
        return next;
      } catch (error) {
        if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
        return c;
      }
    });
    const reviewed = corrected.map((c) => {
      if (c.guard?.status === 'ready' || c.hole || c.adjacentGrade) return c;
      const base =
        heldAssembly.get(c.rank) ??
        (c.outcome === 'closed' && c.guard?.status === 'held'
          ? { points: c.outer, guard: c.guard }
          : undefined);
      if (!base) {
        const size = ranks.get(c.rank);
        if (
          !size ||
          c.outcome !== 'closed' ||
          c.guard?.status !== 'not-judged' ||
          c.contourSource ||
          c.operatorCorner ||
          c.liningCut ||
          c.foldPanelAlternatives?.length ||
          c.derived?.some((edge) => edge.kind === 'operator-bridge') ||
          edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
        )
          return c;
        const label =
          set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
        try {
          const native = restoreNativePolygon(c.outer, pages, label, size.file ?? undefined);
          const points =
            native ??
            (!c.repair && !c.derived?.length
              ? symbolicRectangle(c.outer, pages, label, size.file ?? undefined)
              : undefined);
          if (!points) return c;
          const seed = seeds.find((s) => s.id === c.seed);
          if (
            (seed && !pointInPoly(seed.at, points)) ||
            seeds.some(
              (s) => s.id !== c.seed && pointInPoly(s.at, points) && !pointInPoly(s.at, c.outer),
            )
          )
            return c;
          const next = accept(c, {
            source: native ? 'native-polygon' : 'symbolic-rectangle',
            points,
          });
          if (next === c) return c;
          // Preserve independently identified marks for the semantics and DXF stages.
          return {
            ...next,
            features: c.features,
            notchMarks: c.notchMarks,
            placeMarks: c.placeMarks,
            materialMarkPaths: c.materialMarkPaths,
          };
        } catch (error) {
          if (error instanceof Error && error.name === 'InputTooLarge') return c;
          throw error;
        }
      }
      // Only a held mark assembly supplies the excursion. Both neighbouring
      // source sizes must already have independently accepted outlines.
      const size = ranks.get(c.rank);
      if (
        size &&
        c.outcome === 'closed' &&
        c.guard?.status === 'held' &&
        rings.get(size.label)?.source === 'printed-marks' &&
        base === heldAssembly.get(c.rank) &&
        base.guard.issues.length === 1 &&
        base.guard.issues[0].kind === 'spur' &&
        !c.derived?.length &&
        !c.repair &&
        !edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
      ) {
        const adjacent = (rank: number) =>
          corrected.find(
            (n) =>
              n.rank === rank &&
              n.guard?.status === 'ready' &&
              !n.adjacentGrade &&
              !n.operatorCorner &&
              !n.repair &&
              !n.derived?.length,
          );
        const low = adjacent(c.rank - 1),
          high = adjacent(c.rank + 1);
        const layer = set.printedInk?.find((l) => l.classId === size.classId);
        if (low && high && layer) {
          const at = base.guard.issues[0].at;
          try {
            const points = bracketedRowRepair(
              base.points,
              at,
              nearbyRows(pages, layer.sourceLabel ?? size.label, at),
              [low.outer, high.outer],
              snap,
            );
            if (points && judge(points, size.label).status === 'ready') {
              const result = accept(c, { source: 'printed-marks', points });
              if (result.guard?.status === 'ready') return result;
            }
          } catch (error) {
            if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
          }
        }
      }
      // This base was assembled independently from printed marks. A rejected
      // grade on the fill belongs to the old outline, never to the new one.
      if (
        size &&
        base === heldAssembly.get(c.rank) &&
        rings.get(size.label)?.source === 'printed-marks' &&
        base.guard.issues.length === 1 &&
        base.guard.issues[0].kind === 'spur' &&
        !c.operatorCorner &&
        !c.liningCut &&
        !c.derived?.some((edge) => edge.kind !== 'grade-draw' && edge.kind !== 'grade-fill') &&
        !edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
      ) {
        const label =
          set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
        try {
          const points = restoreDottedSpur(
            base.points,
            base.guard.issues[0].at,
            pages,
            label,
            size.file ?? undefined,
          );
          if (points && signedArea(points) > 0 && judge(points, size.label).status === 'ready') {
            const result = accept(c, { source: 'printed-marks', points });
            if (result.guard?.status === 'ready') return result;
          }
        } catch (error) {
          if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
        }
      }
      if (
        size &&
        base === heldAssembly.get(c.rank) &&
        rings.get(size.label)?.source === 'printed-marks' &&
        base.guard.issues.length === 1 &&
        base.guard.issues[0].kind === 'corner_miss' &&
        !c.operatorCorner &&
        !c.liningCut &&
        !c.repair &&
        !c.derived?.some((edge) => edge.kind !== 'grade-draw' && edge.kind !== 'grade-fill') &&
        !edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
      ) {
        const seed = seeds.find((s) => s.id === c.seed);
        const file = seed?.text?.src.file ?? size.file;
        const label =
          set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
        if (seed && file != null && (!size.file || size.file === file)) {
          try {
            const points = pairedGlyphCorner(
              base.points,
              base.guard.issues[0].at,
              pages,
              label,
              file,
              snap,
            );
            if (
              points &&
              signedArea(points) > 0 &&
              pointInPoly(seed.at, points) &&
              judge(points, size.label).status === 'ready'
            ) {
              const result = accept(c, { source: 'printed-marks', points });
              if (result.guard?.status === 'ready') return result;
            }
          } catch (error) {
            if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
          }
        }
      }
      const original = { ...c, cornerBase: base };
      const firstCorner = edits.find(
        (e) =>
          e.kind === 'corner' && e.baseKind !== 'place' && e.seed === c.seed && e.rank === c.rank,
      );
      if (firstCorner?.kind === 'corner' && firstCorner.expectedBaseKey) {
        const before = autoMend(
          graded,
          original,
          sheet,
          set,
          run,
          pages,
          edits.filter((e) => e.kind !== 'corner'),
        );
        if (before !== original) {
          const restored = replayCornerChoices(before, sheet, set, run, pages, edits);
          if (restored.operatorPatches !== before.operatorPatches) return restored;
        }
      }
      const replayed = replayCornerChoices(original, sheet, set, run, pages, edits);
      // 6f, 8 Dec: the program's own mends on the shown outline; a size they leave clean takes the
      // usual way of a printed-marks assembly the guard judges ready
      const mended = autoMend(graded, replayed, sheet, set, run, pages, edits);
      if (mended === replayed) return replayed;
      const shown = shownBase(mended, undefined);
      if (size && shown?.guard.status === 'ready' && mended.cornerBase === shown) {
        const result = accept(c, { source: 'printed-marks', points: shown.points });
        if (result.guard?.status === 'ready')
          return { ...result, programMends: mended.programMends };
      }
      return mended;
    });
    return reviewed.some((c, i) => c !== graded.candidates[i])
      ? { ...graded, candidates: reviewed, monotone: isMonotone(reviewed) }
      : graded;
  });
}
