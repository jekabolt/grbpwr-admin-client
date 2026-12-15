import type { FashionCraftInput } from './fashioncraft-input';
import { stationWeldMm } from './mesh-station';
import { dist, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { sameRunLen } from 'lib/seams/resolve';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamSpacingMm } from './folded-seam';
import {
  layerGuidePath,
  surfaceStitchPoints,
  validateLayerGuides,
  type ShirtLayerGuide,
} from './layer-guides';
import { toPieceFraction } from './pattern-marks';
import { seamChains } from './seam-chain';
import type { SheetLayers } from './sheet-layers';
import { shortArc } from './sheet-band-joins';
import { shirtStitchingContour } from './sewing';
import type { RunEnds } from './sheet-walk';

const near = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) <= PATIMPORT.snapMm;

type Station = { strip: ShirtPoint; host: ShirtPoint; pieceId: string };

// A seam can meet either or both sides of a junction. Take just one
// side of the already sewn pair. Never sew across a pocket opening.
export function crossingAt(
  junction: readonly Station[],
  seam: ShirtSeam,
  hem: readonly ShirtPoint[],
  stitches: readonly ShirtPoint[],
) {
  const opposite = pathOf(hem, false);
  if (!opposite || seam.zipper || seam.stitchOn !== 'sewing') return;
  const starts = seamChains(seam).flatMap((chain) =>
    chain.flatMap((side) => {
      const points = side.fitSewingSamples;
      if (!points || points.length < 2) return [];
      return junction.flatMap(({ strip, host, pieceId }) => {
        if (pieceId !== side.pieceId) return [];
        const start = near(points[0]!, host),
          end = near(points.at(-1)!, host);
        if (start === end) return [];
        const path = pathOf(start ? points : [...points].reverse(), false);
        return path ? [{ strip, path, pieceId }] : [];
      });
    }),
  );
  const first = starts[0];
  if (!first || starts.some((s) => !near(s.strip, first.strip))) return;
  const { strip, path, pieceId } = first;
  const { s, d } = project(opposite, strip);
  if (d < 1 || d > path.total || s <= PATIMPORT.snapMm || opposite.total - s <= PATIMPORT.snapMm)
    return;
  // Land on the nearest existing stitch of the opposite edge. A
  // second fixed point a fraction of a pitch away splits the same
  // mesh edge twice, leaving a sliver when the strip is remeshed.
  const foot = pointAt(opposite, s);
  const candidates = stitches
    .filter((p) => project(opposite, p).d <= PATIMPORT.snapMm)
    .sort((a, b) => dist(a, foot) - dist(b, foot));
  const end = candidates[0];
  if (
    !end ||
    dist(end, foot) > seamSpacingMm / 2 ||
    near(end, opposite.pts[0]!) ||
    near(end, opposite.pts.at(-1)!)
  )
    return;
  const length = dist(strip, end);
  if (length > path.total) return;
  const a = [strip, end];
  const b = path.pts.filter((_, i) => path.cum[i]! < length).concat(pointAt(path, length));
  const stations = 1 + Math.ceil(length / seamSpacingMm);
  if (surfaceStitchPoints(a, b, stations)) return { a, b, pieceId, stations };
}

// Locate each requested crossing in the sewing plan. A cut-edge offset
// or a fraction of the waistband would move it away from its notch
// when a panel is graded, mirrored or replaced by a facing.
export function stitchTurnedBands(
  f: ShirtFixture,
  stacks: NonNullable<SheetLayers['stackedEdges']>,
  reviewed: ReadonlySet<string>,
  unavailable: string[],
) {
  const card = f.sheetLayers?.card;
  const guides: ShirtLayerGuide[] = [];
  if (!card?.seams.some((r) => r.stitchAcross)) return guides;
  function read(key?: string) {
    const row = card?.seams.find((r) => r.seam_key === key);
    if (!key || !row || row.stale || row.review || row.status !== 'confirmed' || reviewed.has(key))
      return;
    return f.seams.find((s) => s.id === key);
  }
  for (const row of card.seams) {
    if (!row.stitchAcross) continue;
    const group = row.seam_key + '-across';
    const stack = stacks.find((s) => s.seamId === row.seam_key);
    const waist = read(row.turnUnderAt),
      edge = read(row.seam_key);
    const panel = stack && f.pieces.find((p) => p.pieceId === stack.upper);
    const hem =
      edge &&
      seamChains(edge)
        .flat()
        .find((s) => s.pieceId === panel?.pieceId)?.fitSewingSamples;
    const added: ShirtLayerGuide[] = [];
    if (
      waist &&
      panel &&
      hem &&
      edge &&
      edge.operationNumber < waist.operationNumber &&
      new Set(row.stitchAcross).size === row.stitchAcross.length
    ) {
      const plan = pairShirtPatternSeam(f, waist, seamSpacingMm);
      const far = pairShirtPatternSeam(f, edge, seamSpacingMm);
      if (plan.status === 'matched' && far.status === 'matched') {
        const stitches = far.pairs.flatMap(({ a, b }) =>
          [a, b].filter((p) => p.pieceId === panel.pieceId).map((p) => p.pointMm),
        );
        const points = plan.pairs.flatMap(({ a, b }) => {
          const [strip, host] = a.pieceId === panel.pieceId ? [a, b] : [b, a];
          return strip.pieceId === panel.pieceId && host.pieceId !== panel.pieceId
            ? [{ strip: strip.pointMm, host: host.pointMm, pieceId: host.pieceId }]
            : [];
        });
        for (const key of row.stitchAcross) {
          const seam = read(key);
          if (!seam || seam.operationNumber >= waist.operationNumber) break;
          const path = crossingAt(points, seam, hem, stitches);
          const base = path && f.pieces.find((p) => p.pieceId === path.pieceId);
          if (!path || !base) break;
          added.push({
            id: group + '-' + added.length,
            name: 'Stitch in seam · #' + seam.operationNumber,
            afterSeamId: waist.id,
            fullSpan: true,
            stations: path.stations,
            a: { pieceId: panel.pieceId, points: path.a.map((p) => toPieceFraction(panel, p)) },
            b: { pieceId: base.pieceId, points: path.b.map((p) => toPieceFraction(base, p)) },
          });
        }
      }
    }
    try {
      validateLayerGuides(f, added);
    } catch {
      added.length = 0;
    }
    if (added.length === row.stitchAcross.length) guides.push(...added);
    else unavailable.push(group);
  }
  return guides;
}

export function coverAcrossFacing(
  fixture: ShirtFixture,
  waist: ShirtSeam,
  guide: ShirtLayerGuide,
  partial: ReadonlyMap<ShirtSide, RunEnds>,
  edgePortion: (id: string, points: ShirtPoint[], reverse: boolean) => ShirtSide | undefined,
) {
  const pairs = [];
  const cover = layerGuidePath(fixture, guide.b),
    facing = layerGuidePath(fixture, guide.a);
  for (const chain of seamChains(waist))
    for (const [i, host] of chain.entries()) {
      if (host.pieceId !== guide.b.pieceId || !host.fitSewingSamples) continue;
      const rest = [...partial].find(([s]) => s.fitSewingSamples === host.fitSewingSamples)?.[1];
      const free = rest?.from ?? rest?.to;
      if (!free || (rest?.from && rest.to)) continue;
      const contour = shirtStitchingContour(fixture, host.pieceId);
      for (const j of [i - 1, i + 1]) {
        const mate = chain[j];
        if (!contour || mate?.pieceId !== guide.a.pieceId || !mate.fitSewingSamples) continue;
        const start = host.fitSewingSamples.at(j < i !== !!host.walkBackward ? 0 : -1)!;
        const corner = mate.fitSewingSamples.at(j < i !== !!mate.walkBackward ? -1 : 0)!;
        if (![0, -1].some((k) => near(cover.at(k)!, start) && near(facing.at(k)!, corner)))
          continue;
        const arc = shortArc(contour, start, free),
          next = pathOf(mate.fitSewingSamples, false);
        if (!arc || !next || !sameRunLen(arc.length, next.total)) continue;
        const sideA = edgePortion(host.pieceId, arc.points, arc.backward);
        if (sideA)
          pairs.push({
            sideA,
            sideB: mate,
            direction: j < i ? ('reversed' as const) : ('same' as const),
          });
      }
    }
  return pairs.length === 1 ? pairs[0] : undefined;
}

// The first stitch is normally shared with the attachment seam. It
// already has an activation step in the solver. Do not pack the same
// pair again, even if the UI walks the two panels in opposite order.
export function startsOnSeam(
  mesh: Pick<FashionCraftInput, 'vertices' | 'seams' | 'panels'>,
  id: string,
  a: ShirtPoint,
  b: ShirtPoint,
  strip: string,
  host: string,
) {
  const match = (v: number, panel: string, p: ShirtPoint) => {
    const owner = mesh.panels.find((q) => q.id === panel);
    if (!owner || v < owner.vertexStart || v >= owner.vertexStart + owner.vertexCount) return false;
    const [x, y] = mesh.vertices[v]!.flat;
    return Math.hypot(x * 1000 - p.x, y * 1000 - p.y) <= stationWeldMm;
  };
  return mesh.seams.some(
    (s) =>
      s.id === id &&
      s.pairs.some(
        ([i, j]) =>
          (match(i, strip, a) && match(j, host, b)) || (match(j, strip, a) && match(i, host, b)),
      ),
  );
}
