import {
  bboxOf,
  pathOf,
  pointAt,
  pointInRing,
  project,
  signedArea,
  type Path,
} from 'lib/grade-map/geom';
import assembly from './assembly.json';
import { mapCutSpanToSewing } from './authored-yoke';
import type { shirtCutOnFold } from './cut-on-fold';
import { draftMLowerHem } from './draft-m-lower-hem';
import { threadOnInside } from './display-stitches';
import { edgeFinishCatalog, type ShirtEdgeFinish } from './edge-finishing';
import {
  isThreadedEdge,
  projectEdgeTreatments,
  type EdgeFinishStroke,
} from './edge-treatment-geometry';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import type { ShirtClothFrame } from './simulation';
import { initialStitchSettings } from './stitch-finish';

type Piece = ShirtFixture['pieces'][number];
type Hem = {
  path: Path;
  width: number;
  rows: number;
  biasTurns?: number;
  original?: boolean;
  replacesMm?: number;
};
const lowerEdges = new Map(Object.entries(assembly.patternViews.hem.riseMm));

// Use only edges marked as hems in the pattern views. An ordinary
// allowance on an unmarked edge is not evidence of a finished hem.
function patternHem(fixture: ShirtFixture, pieceId: string) {
  let points: readonly ShirtPoint[] = draftMLowerHem(fixture, pieceId);
  const rise = lowerEdges.get(pieceId);
  if (rise !== undefined && (fixture.exactShirtSource || fixture.gradedShirt)) {
    const ring: readonly ShirtPoint[] | undefined = shirtStitchingContour(fixture, pieceId);
    if (!ring?.length) return;
    const limit = ring.reduce<number>((min, p) => Math.min(p.y, min), Infinity) + rise;
    const start = ring.findIndex((p, i) => p.y <= limit && ring.at(i - 1)!.y > limit);
    if (start < 0) return;
    const ordered = [...ring.slice(start), ...ring.slice(0, start)];
    points = ordered.slice(
      0,
      ordered.findIndex((p) => p.y > limit),
    );
  }
  if (points.length < 2) return;
  const path = pathOf(points, false);
  const outline =
    shirtConstructionFeatures(fixture, pieceId)?.seamAllowance?.cut ??
    fixture.pieces.find((p) => p.pieceId === pieceId)?.contours[0].vertices.map((v) => v.pointMm);
  const cut = outline && pathOf(outline, true);
  if (!path || !cut) return;
  // Measure away from the mitres, as in the technical drawing.
  const widths = [0.2, 0.35, 0.65, 0.8]
    .map((t) => project(cut, pointAt(path, t * path.total)).d)
    .sort((a, b) => a - b);
  const width = (widths[1]! + widths[2]!) / 2;
  if (width >= 2 && width <= 100) return { path, width: Math.round(width * 100) / 100, rows: 1 };
}

function edgeRuns(piece: Piece, finishes: readonly ShirtEdgeFinish[]) {
  const edges = piece.contours[0].vertices;
  const selected = new Map(finishes.map((f) => [f.from, f]));
  const runs: { finish: ShirtEdgeFinish; points: ShirtPoint[] }[] = [];
  const continues = (i: number) => {
    const a = selected.get(edges.at(i - 1)!.vertexId),
      b = selected.get(edges[i]!.vertexId);
    return a && b && a.to === b.from && a.kind === b.kind && a.widthMm === b.widthMm;
  };
  const start = Math.max(
    0,
    edges.findIndex((_, i) => !continues(i)),
  );
  for (let k = 0; k < edges.length; k++) {
    const i = (start + k) % edges.length,
      edge = edges[i]!,
      next = edges[(i + 1) % edges.length]!;
    const finish = selected.get(edge.vertexId);
    if (!finish || finish.to !== next.vertexId) continue;
    if (!runs.length || !continues(i)) runs.push({ finish, points: [edge.pointMm] });
    runs.at(-1)!.points.push(next.pointMm);
  }
  return runs;
}

// The DXF keeps the stitching on the cut. Where the fitted surface
// ends earlier, run the same stitch construction on its visible contour.
// Leave the source, pattern marks and simulation input untouched.
export function fittedEdgeThreads(fixture: ShirtFixture) {
  if (!fixture.authoredEdgeStitches?.size || !fixture.authoredFinishes?.size) return;
  const display = new Map(fixture.authoredEdgeStitches);
  let changed = false;
  for (const piece of fixture.pieces) {
    const { pieceId } = piece;
    const finishes = fixture.authoredFinishes.get(pieceId);
    const strokes = display.get(pieceId);
    if (!finishes?.length || !strokes?.length) continue;
    const contour = shirtStitchingContour(fixture, pieceId);
    if (!contour?.length || strokes.every((s) => s.points.every((p) => pointInRing(p, contour))))
      continue;
    const outline = [...contour];
    const winding = Math.sign(signedArea(outline));
    if (!winding) continue;
    const projected: EdgeFinishStroke[] = [];
    for (const { finish, points } of edgeRuns(piece, finishes)) {
      if (!isThreadedEdge(finish.kind)) continue;
      const closed = points[0] === points.at(-1);
      let path: readonly ShirtPoint[];
      let side = winding;
      if (closed) path = [...outline, outline[0]!];
      else {
        try {
          const run = mapCutSpanToSewing({ cutStations: points, sewingContour: contour });
          path = run.sewingPath;
          side *= run.direction;
        } catch {
          // A collapsed span has no unique path on the sewn edge.
          continue;
        }
      }
      const edges: Parameters<typeof projectEdgeTreatments>[0][number][] = [];
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        const x = b.x - a.x,
          y = b.y - a.y;
        const length = Math.hypot(x, y);
        if (length > 1e-6) edges.push({ a, b, unit: { x: x / length, y: y / length }, finish });
      }
      if (!edges.length) continue;
      // The construction loops over a full perimeter. An open span
      // must break at its ends even when it also goes around a corner.
      if (!closed) edges.push({ a: path.at(-1)!, b: path[0]!, unit: { x: 0, y: 0 } });
      projected.push(...projectEdgeTreatments(edges, outline, side).strokes);
    }
    if (projected.length) {
      display.set(pieceId, projected);
      changed = true;
    }
  }
  return changed ? { ...fixture, authoredEdgeStitches: display } : undefined;
}

function pieceHems(fixture: ShirtFixture, piece: Piece) {
  const { pieceId } = piece;
  const hems: Hem[] = [];
  let native: Hem | undefined = patternHem(fixture, pieceId);
  const finishes = fixture.authoredFinishes?.get(pieceId);
  if (finishes?.length) {
    const contour = shirtStitchingContour(fixture, pieceId);
    for (const { finish, points } of edgeRuns(piece, finishes)) {
      let path = pathOf(points, false);
      if (!path) continue;
      if (contour?.length && points[0] === points.at(-1)) {
        path = pathOf([...contour, contour[0]!], false);
      } else if (contour?.length) {
        // A saved edge belongs to the cutting contour. The fitted cloth
        // normally ends one allowance earlier, on the stitching contour.
        try {
          path = pathOf(
            mapCutSpanToSewing({ cutStations: points, sewingContour: contour }).sewingPath,
            false,
          );
        } catch {
          // A collapsed span has no unique line to display. Keep Play available.
          continue;
        }
      }
      if (!path) continue;
      // A finish selected on a single cut segment need not cover the
      // whole lower run. Preserve the original hem beyond its endpoints.
      let replacesMm: number | undefined;
      if (native && project(native.path, pointAt(path, path.total / 2)).d < 0.5) {
        const { pts } = native.path;
        if (project(path, pts[0]!).d < 0.5 && project(path, pts.at(-1)!).d < 0.5)
          native = undefined;
        else {
          replacesMm = native.width;
          native.original = true;
        }
      }
      const { kind, widthMm } = finish;
      const spec = edgeFinishCatalog[kind];
      const biasTurns = kind === 'bias-single' || kind === 'bias-double' ? spec.turns : 0;
      if (!widthMm || (!biasTurns && spec.group !== 'Hems' && kind !== 'turned')) {
        // A raw segment also replaces the old finish, only on that segment.
        if (replacesMm) hems.push({ path, width: 0, rows: 0, replacesMm });
        continue;
      }
      const rows =
        kind === 'coverstitched-hem' || kind === 'wide-coverstitch' ? 2 : spec.stitch ? 1 : 0;
      hems.push({ path, width: widthMm, rows, biasTurns, replacesMm });
    }
  }
  if (native) hems.push(native);
  for (const hem of hems) {
    // An authored row already has its own thread. The editor can trim
    // up to a quarter of the run at either end (see pattern-marks).
    // A reinforcement or a crossing cannot replace the entire row.
    const margin = hem.path.total / 4;
    if (
      fixture.authoredTopstitches?.some((t) => {
        if (
          t.pieceId !== pieceId ||
          t.points.length < 2 ||
          threadOnInside(t.finish) ||
          t.finish?.technique === 'Bartack' ||
          t.finish?.technique === 'Quilting'
        )
          return false;
        let first = hem.path.total,
          last = 0;
        for (const point of t.points) {
          const { s, d } = project(hem.path, point);
          if (d > hem.width + 0.5) return false;
          first = Math.min(first, s);
          last = Math.max(last, s);
        }
        return first <= margin && last >= hem.path.total - margin;
      })
    )
      hem.rows = 0;
  }
  return hems;
}

// On a flared edge, the line at stitch depth runs farther than the rim.
// Extend at real corners only. A stop partway along a straight side must
// stay put. A whole stitch of padding keeps the phase at the first hole.
function endPadding(ring: Path | null, end: ShirtPoint, into: ShirtPoint, width: number) {
  if (!ring) return 0;
  const { s, d } = project(ring, end);
  if (d > 0.1) return 0;
  const x = into.x - end.x,
    y = into.y - end.y;
  const length = Math.hypot(x, y);
  const reach = Math.min(1, ring.total / 8);
  const cosine = (p: ShirtPoint) => ((p.x - end.x) * x + (p.y - end.y) * y) / (length * reach);
  const c = Math.min(cosine(pointAt(ring, s - reach)), cosine(pointAt(ring, s + reach)));
  if (c >= -0.01 || c < -0.95) return 0;
  const pitch = initialStitchSettings.stitchMm;
  const extra = (-c * width) / Math.sqrt(1 - c * c);
  return pitch * Math.ceil((extra + 0.5) / pitch - 1e-6);
}

// Extended stations keep the ends square, even if a large triangle runs
// past the last needle. Clip those ends per fragment, not per vertex.
function station(path: Path, p: ShirtPoint) {
  const { s, d } = project(path, p);
  if (s > 1e-6 && s < path.total - 1e-6) return [d, s] as const;
  const first = s < 1e-6;
  const a = first ? path.pts[0]! : path.pts.at(-2)!;
  const b = first ? path.pts[1]! : path.pts.at(-1)!;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const x = (b.x - a.x) / length,
    y = (b.y - a.y) / length;
  const u = p.x - a.x,
    v = p.y - a.y;
  return [Math.abs(u * y - v * x), (first ? 0 : path.total - length) + u * x + v * y] as const;
}

// A static chart, like the weave. The shader interpolates it on the cloth
// through assembly, rest, dragging and saved fits, with no second mesh.
export function fittedHemChart(
  fixture: ShirtFixture,
  positions: Float32Array,
  ranges: ShirtClothFrame['ranges'],
  mirrors: ReturnType<typeof shirtCutOnFold>,
  showThread: boolean,
) {
  let coordinates: Float32Array | undefined, finish: Float32Array | undefined;
  let binding: Float32Array | undefined;
  let originalHem: { coordinates: Float32Array; finish: Float32Array } | undefined;
  if (!positions.length || positions.length % 6) return;
  const pieces = new Map(fixture.pieces.map((p) => [p.pieceId, p]));
  const score = new Float32Array(positions.length / 6).fill(Infinity);
  for (const range of ranges) {
    const id = range.sourcePiece?.pieceId ?? range.patternPieceId;
    if (!id || range.waistbandId) continue;
    const piece = pieces.get(id);
    if (!piece) continue;
    const hems = pieceHems(fixture, piece);
    if (!hems.length) continue;
    const ring = pathOf(
      shirtStitchingContour(fixture, id) ?? piece.contours[0].vertices.map((v) => v.pointMm),
      true,
    );
    const axis = mirrors.get(id)?.axis;
    const spans = hems.flatMap((hem) => {
      const { pts } = hem.path;
      const start = endPadding(ring, pts[0]!, pts[1]!, hem.width);
      const end = endPadding(ring, pts.at(-1)!, pts.at(-2)!, hem.width);
      const span = { ...hem, start, end };
      if (!axis) return [span];

      // A triangle may cross the centre of an unfolded piece. Join the
      // run through the fold before projecting the triangle onto it.
      const nearest = ring?.pts.reduce((min, p) => Math.min(min, axis.distance(p)), Infinity) ?? 0;
      const atFold = (p: ShirtPoint) => axis.distance(p) <= Math.max(0, nearest) + 0.1;
      const first = atFold(pts[0]!);
      if (!first && !atFold(pts.at(-1)!)) {
        const path = pathOf(pts.map(axis.reflect), false);
        return path ? [span, { ...span, path }] : [span];
      }
      if (pts.every(atFold)) return [];
      const side = first ? pts : pts.slice().reverse();
      const p = side[0]!,
        q = axis.reflect(p);
      const centre = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const outer = side.slice(1);
      const path = pathOf([...outer.map(axis.reflect).reverse(), centre, ...outer], false);
      const padding = first ? end : start;
      return path ? [{ ...hem, path, start: padding, end: padding }] : [];
    });
    const first = range.triangleOffset,
      last = first + range.triangleCount;
    for (const {
      path,
      width,
      rows,
      biasTurns = 0,
      original,
      replacesMm = 0,
      start,
      end,
    } of spans) {
      const { minX, minY, maxX, maxY } = bboxOf(path.pts);
      const reach = Math.max(width, replacesMm) + 8;
      for (let t = first; t < last; t++) {
        const i = t * 6;
        const x = positions[i]!,
          y = positions[i + 1]!,
          u = positions[i + 2]!,
          v = positions[i + 3]!;
        const a = positions[i + 4]!,
          b = positions[i + 5]!;
        if (
          Math.max(x, u, a) < minX - reach ||
          Math.min(x, u, a) > maxX + reach ||
          Math.max(y, v, b) < minY - reach ||
          Math.min(y, v, b) > maxY + reach
        )
          continue;
        const samples = [
          station(path, { x, y }),
          station(path, { x: u, y: v }),
          station(path, { x: a, y: b }),
        ];
        if (
          samples.every(([d]) => d > reach) ||
          samples.every(([, s]) => s < -start - 1) ||
          samples.every(([, s]) => s > path.total + end + 1)
        )
          continue;
        // Don't interpolate between two unrelated edges of a narrow piece.
        const distance = project(path, { x: (x + u + a) / 3, y: (y + v + b) / 3 }).d;
        const shared = original && Number.isFinite(score[t]);
        if (!shared && distance >= score[t]!) continue;
        coordinates ??= new Float32Array((positions.length / 2) * 3);
        finish ??= new Float32Array(coordinates.length);
        let location = coordinates,
          style = finish;
        if (shared) {
          // A single face can span the end of the binding. Carry both
          // charts across that face and switch at the exact cut station.
          const index = t * 9;
          const length = coordinates[index + 2]!;
          const a = coordinates[index + 1]!,
            b = coordinates[index + 4]!,
            c = coordinates[index + 7]!;
          if (Math.min(a, b, c) >= 0 && Math.max(a, b, c) <= length) continue;
          originalHem ??= {
            coordinates: new Float32Array(coordinates.length),
            finish: new Float32Array(finish.length),
          };
          location = originalHem.coordinates;
          style = originalHem.finish;
        } else {
          score[t] = distance;
          if (biasTurns) binding ??= new Float32Array(positions.length / 2);
          // A nearer edge may replace a binding on the same triangle.
          binding?.fill(biasTurns, t * 3, t * 3 + 3);
        }
        for (const [j, [d, s]] of samples.entries()) {
          const index = 9 * t + 3 * j;
          location.set([d, s + start, path.total + start + end], index);
          style.set([width, showThread ? rows : 0, initialStitchSettings.stitchMm], index);
        }
      }
    }
  }
  if (coordinates && finish) return { coordinates, finish, binding, originalHem };
}
