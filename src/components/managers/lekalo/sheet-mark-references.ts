import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import type { LayerCard } from './sheet-layers';
import type { SavedSewingSide } from './pair-sewing-paths';
import { shirtConstructionFeatures } from './sewing';
import { seamChains } from './seam-chain';

type Side = 'a' | 'b';
type Kind = NonNullable<LayerCard['seams'][number]['markReferences']>[number];
type Positions = {
  joins: { side: Side; a: number; b: number }[];
  a?: (number | undefined)[];
  b?: (number | undefined)[];
  directed?: (boolean[] | undefined)[];
};
export type MarkReference = {
  kind: Kind;
  side: Side;
  at: number;
  offset: number;
  split?: { a: number; b: number };
};

// An opening has no stitch across its mouth. Two corner seams attach
// the upper pieces at opposite ends of the same lower edge. Walk the
// complete edges above the opening up to their common joining seam.
function openingReference(
  f: ShirtFixture,
  live: readonly ShirtSeam[],
  part: ShirtSide,
  at: number,
) {
  const edges = f.sheetLayers?.edgeSections;
  const edge = part.fitSewingSamples && edges?.get(part.fitSewingSamples);
  if (!edges || !edge || Math.abs(edge.to - edge.from) !== edge.length) return;
  const corners = live
    .flatMap((s) => {
      if (s.sideATail?.length || s.sideBTail?.length || !s.proportional) return [];
      const lower = s.sideA.pieceId === part.pieceId ? s.sideA : s.sideB;
      const upper = lower === s.sideA ? s.sideB : s.sideA;
      const a = lower.fitSewingSamples && edges.get(lower.fitSewingSamples);
      const b = upper.fitSewingSamples && edges.get(upper.fitSewingSamples);
      if (
        !a ||
        !b ||
        a.run !== edge.run ||
        Math.abs(a.to - a.from) >= edge.length ||
        Math.abs(Math.abs(a.to - a.from) - Math.abs(b.to - b.from)) > PATIMPORT.snapMm
      )
        return [];
      return [
        { id: upper.pieceId, lo: Math.min(a.from, a.to), hi: Math.max(a.from, a.to), mm: b.length },
      ];
    })
    .sort((a, b) => a.lo - b.lo);
  if (corners.length !== 2) return;
  const left = corners[0]!,
    right = corners[1]!;
  if (left.hi >= at || right.lo <= at || left.id === right.id) return;
  const connects = live.filter(
    (s) =>
      !s.sideATail?.length &&
      !s.sideBTail?.length &&
      ((s.sideA.pieceId === left.id && s.sideB.pieceId === right.id) ||
        (s.sideB.pieceId === left.id && s.sideA.pieceId === right.id)),
  );
  if (connects.length !== 1) return;
  return Math.max(Math.abs(at - left.mm), Math.abs(edge.length - at - right.mm));
}

// Only registered sheet operations may use construction references.
// Never turn an unmatched mark into a notch pair. If a single source,
// path, corner or reference is ambiguous, keep the original warning.
export function checkMarkReferences(
  f: ShirtFixture,
  live: readonly ShirtSeam[],
  seam: ShirtSeam,
  paths: { a: SavedSewingSide; b: SavedSewingSide },
  positions: Positions,
  lengths: readonly [number, number],
) {
  const sheets = f.sheetLayers;
  const record = sheets?.notchPlans?.get(seam.id);
  const end = record?.turn;
  if (
    end &&
    (seam.sideA !== record.seam.sideA ||
      seam.sideB !== record.seam.sideB ||
      seam.direction !== record.seam.direction ||
      !live.some((s) => s.id === seam.id && s.notchPlan === record.plan) ||
      ![end.waist, end.cover].every((s) =>
        live.some(
          (m) =>
            m.id === s.id &&
            s.sideA === m.sideA &&
            s.sideB === m.sideB &&
            s.direction === m.direction,
        ),
      ))
  )
    return;
  const key =
    end?.waist.id ?? sheets?.foldedEdges?.find((e) => e.secondId === seam.id)?.seamId ?? seam.id;
  const row = sheets?.card?.seams.find((s) => s.seam_key === key);
  const allow = row?.markReferences;
  if (
    !allow?.length ||
    row?.stale ||
    row?.review ||
    row?.status !== 'confirmed' ||
    !live.some((s) => s.id === seam.id) ||
    !seam.proportional ||
    seam.stitchOn !== 'sewing' ||
    seam.sectionEase ||
    seam.plannedRatio !== undefined ||
    seam.notchSections ||
    seam.zipper
  )
    return;
  const result: MarkReference[] = [];
  for (const [k, side] of (['a', 'b'] as const).entries()) {
    const reverse = side === 'b' && seam.direction === 'reversed';
    const raw = paths[side].notches ?? [];
    const marks = reverse ? [...raw].reverse() : raw;
    const readings = positions[side];
    if (!readings || readings.length !== marks.length || positions.directed?.[k]?.some(Boolean))
      return;
    const chain = seamChains(seam)[k]!;
    for (const [i, mark] of marks.entries()) {
      const at = readings[i];
      const part = chain[mark.spanIndex];
      const samples = part?.fitSewingSamples;
      if (
        !part ||
        !samples ||
        (!sheets?.edgeSections?.has(samples) && !end) ||
        at === undefined ||
        !Number.isFinite(at)
      )
        return;
      const features = shirtConstructionFeatures(f, part.pieceId);
      const source = features?.notches.filter(
        (n) =>
          n.origin === 'detected' &&
          !n.markId &&
          !n.authoredGroup &&
          dist(n.seamSourceAt ?? n.at, mark.point) < 1e-4,
      );
      if (source?.length !== 1 || mark.matchKey) return;
      const path = pathOf(samples, false);
      if (!path) return;
      const span = reverse ? chain.length - 1 - mark.spanIndex : mark.spanIndex;
      const transitions = positions.joins.filter((j) => j.side === side);
      const start = span ? transitions[span - 1]?.[side] : 0;
      if (start === undefined) return;
      const local = !!part.walkBackward !== reverse ? path.total - (at - start) : at - start;
      if (local < -1e-4 || local > path.total + 1e-4) return;
      const corner = Math.min(Math.abs(local), Math.abs(path.total - local));
      if (allow.includes('corner') && corner < 1e-4) {
        result.push({ kind: 'corner', side, at, offset: corner });
        continue;
      }
      if (end) return;
      const joins = positions.joins.filter(
        (j) => j.side !== side && Math.abs(j[side] - at) <= PATIMPORT.snapMm,
      );
      if (allow.includes('join') && joins.length === 1) {
        const j = joins[0]!;
        const split = { a: side === 'a' ? at : j.a, b: side === 'b' ? at : j.b };
        if (result.some((r) => r.split)) return;
        result.push({ kind: 'join', side, at, offset: Math.abs(j[side] - at), split });
        continue;
      }
      const onEdge = pointAt(path, local);
      const ends =
        features?.internal.flatMap((line) =>
          line.origin === 'detected' && !line.closed && line.pts.length > 1
            ? [line.pts[0]!, line.pts.at(-1)!]
            : [],
        ) ?? [];
      const near = ends.map((p) => dist(p, onEdge)).filter((d) => d <= PATIMPORT.snapMm);
      if (allow.includes('line') && near.length === 1) {
        result.push({ kind: 'line', side, at, offset: near[0]! });
        continue;
      }
      if (!allow.includes('opening')) return;
      const edge = sheets?.edgeSections?.get(samples);
      if (!edge) return;
      const offset = openingReference(
        f,
        live,
        part,
        edge.from < edge.to ? local : edge.length - local,
      );
      if (offset === undefined || offset > PATIMPORT.snapMm) return;
      result.push({ kind: 'opening', side, at, offset });
    }
  }
  if (
    !result.length ||
    result.some(
      ({ split }) =>
        split && (split.a <= 0 || split.a >= lengths[0] || split.b <= 0 || split.b >= lengths[1]),
    )
  )
    return;
  return result;
}
