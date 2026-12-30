import type { ShirtFixture, ShirtPoint } from './fixture';
import { fromPieceFraction, internalMarkModes, markPath, type PatternMark } from './pattern-marks';
import { seamCornerIndices } from './seam-span';
import { shirtConstructionFeatures, shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { distanceToPolyline, pathOf, pointAt, pointInRing } from 'lib/grade-map/geom';

export type SnapPointer = { target: EventTarget | null; clientX: number; clientY: number };
export type DrawingSnap = {
  pieceId: string;
  local: ShirtPoint;
  world: ShirtPoint;
  group: SVGGElement;
  label?: string;
};
export type FindDrawingSnap = (event: SnapPointer, pieceId?: string) => DrawingSnap | undefined;

type SnapPath = { points: readonly ShirtPoint[]; closed: boolean; label?: string };
type SnapTargets = {
  points: readonly ShirtPoint[];
  paths: readonly SnapPath[];
  pointLabels?: ReadonlyMap<ShirtPoint, string>;
};
type DrawingSnapTargets = ReadonlyMap<string, SnapTargets>;

// Reject non-overlapping segments before testing intersections. Reused by
// the pen on the sheet and on the active piece in Edit Contour.
export function lineCrossings(paths: readonly SnapPath[]) {
  const segments = paths
    .flatMap(({ points, closed }, id) =>
      points.slice(0, closed ? points.length : -1).map((a, i) => {
        const b = points[(i + 1) % points.length]!;
        return {
          id,
          a,
          b,
          left: Math.min(a.x, b.x),
          right: Math.max(a.x, b.x),
          top: Math.max(a.y, b.y),
          bottom: Math.min(a.y, b.y),
        };
      }),
    )
    .sort((a, b) => a.left - b.left);
  const found: ShirtPoint[] = [];
  for (const [i, l] of segments.entries()) {
    const { a, b } = l;
    for (let j = i + 1; j < segments.length; j++) {
      const r = segments[j]!;
      if (r.left > l.right) break;
      if (r.id === l.id || r.top < l.bottom || r.bottom > l.top) continue;
      const { a: c, b: d } = r;
      const det = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      if (Math.abs(det) < 1e-8) continue;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / det;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / det;
      if (t > 0 && t < 1 && u > 0 && u < 1)
        found.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  }
  return found;
}

export function drawingSnapTargets(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  showCut: (pieceId: string) => boolean,
  cuts: ReadonlyMap<string, readonly ShirtPoint[]>,
): DrawingSnapTargets {
  return new Map(
    fixture.pieces.map((piece) => {
      const id = piece.pieceId;
      const features = shirtConstructionFeatures(fixture, id);
      const sewing = shirtStitchingContour(fixture, id);
      const projection = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === id);
      const cut =
        cuts.get(id) ??
        features?.seamAllowance?.cut ??
        piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      const rings = [
        ...(showCut(id) || !sewing ? [cut] : []),
        ...(sewing ? [sewing] : []),
        ...(projection?.contours
          .filter(({ role }) => role === 'hole')
          .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)) ?? []),
      ];
      const paths: SnapPath[] = rings.map((points) => ({ points, closed: true }));
      const points = rings.flatMap((ring) => seamCornerIndices(ring).map((i) => ring[i]!));
      const internal = features?.internal ?? [];
      for (const { pts, closed } of internal) {
        if (pts.length < 2) continue;
        paths.push({ points: pts, closed, label: 'Internal line' });
        if (!closed) points.push(pts[0]!, pts.at(-1)!);
      }
      const fold = features?.fold;
      if (fold) {
        paths.push({ points: [fold.a, fold.b], closed: false, label: 'Fold line' });
        points.push(fold.a, fold.b);
      }
      for (const mark of marks) {
        if (mark.pieceId !== id || !mark.points.length) continue;
        if (mark.placementKind === 'landmark')
          points.push(fromPieceFraction(piece, mark.points[0]!));
        if (!internalMarkModes.some((mode) => mode === mark.mode)) continue;
        const path = markPath(fixture, mark);
        if (path.length < 2) continue;
        paths.push({ points: path, closed: false, label: 'Internal line' });
        if (mark.mode === 'ellipse') continue;
        if (mark.mode === 'rectangle') points.push(...path.slice(0, -1));
        else if (mark.mode === 'polygon')
          points.push(...mark.points.map((point) => fromPieceFraction(piece, point)));
        else points.push(path[0]!, path.at(-1)!);
      }
      const pointLabels = new Map<ShirtPoint, string>();
      for (const p of lineCrossings(paths.filter((path) => path.label))) {
        points.push(p);
        pointLabels.set(p, 'Intersection');
      }
      return [id, { points, paths, pointLabels }] as const;
    }),
  );
}

export type DartSnapScope = 'interior' | 'stitch' | 'cut';
export type FindDartSnap = (
  event: SnapPointer,
  pieceId: string,
  scope: DartSnapScope,
  accepts?: (point: ShirtPoint) => boolean,
) => DrawingSnap | undefined;

export function dartDrawingSnapTargets(fixture: ShirtFixture, common: DrawingSnapTargets) {
  const targets: Record<DartSnapScope, Map<string, SnapTargets>> = {
    interior: new Map(),
    stitch: new Map(),
    cut: new Map(),
  };
  for (const piece of fixture.pieces) {
    const id = piece.pieceId;
    const features = shirtConstructionFeatures(fixture, id);
    const cut =
      shirtGeneratedCut(fixture, id) ??
      features?.seamAllowance?.cut ??
      piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const sewing = shirtStitchingContour(fixture, id);
    const contour = (ring: readonly ShirtPoint[], label: string) => {
      const corners = seamCornerIndices(ring);
      const pointLabels = new Map(corners.map((index) => [ring[index]!, 'Corner']));
      if (corners.length >= 2)
        corners.forEach((start, index) => {
          const end = corners[(index + 1) % corners.length]!;
          const points =
            end > start
              ? ring.slice(start, end + 1)
              : [...ring.slice(start), ...ring.slice(0, end + 1)];
          const run = pathOf(points, false);
          if (run) pointLabels.set(pointAt(run, run.total / 2), 'Edge midpoint');
        });
      for (const notch of features?.notches ?? []) {
        const mark = label === 'Stitch line' ? notch.seamSourceAt ?? notch.at : notch.at;
        // A notch base may belong to the other contour. Project onto this contour
        // only when the feature belongs to the current piece.
        pointLabels.set(closestOnPolyline(mark, ring, true).q, 'Notch');
      }
      return {
        points: [...pointLabels.keys()],
        paths: [{ points: ring, closed: true, label }],
        pointLabels,
      };
    };
    const cutTargets = contour(cut, 'Cut edge');
    const stitchTargets = sewing ? contour(sewing, 'Stitch line') : cutTargets;
    targets.cut.set(id, cutTargets);
    targets.stitch.set(id, stitchTargets);

    const points = new Map(stitchTargets.pointLabels);
    const paths = [
      ...stitchTargets.paths,
      ...(common.get(id)?.paths.filter((path) => path.label) ?? []),
    ];
    for (const mark of common.get(id)?.points ?? []) {
      if (pointInRing(mark, sewing ?? cut) && !points.has(mark))
        points.set(mark, 'Construction point');
    }
    for (const point of [...(features?.drills ?? []), ...(features?.pointMarks ?? [])])
      points.set(point.at, 'Construction point');
    if (features?.grain)
      paths.push({
        points: [features.grain.a, features.grain.b],
        closed: false,
        label: 'Grainline',
      });
    const ring = sewing ?? cut;
    const xs = ring.map(({ x }) => x),
      ys = ring.map(({ y }) => y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const bottom = Math.min(...ys),
      top = Math.max(...ys);
    const center = { x, y: (bottom + top) / 2 };
    if (pointInRing(center, ring)) points.set(center, 'Piece center');
    paths.push({
      points: [
        { x, y: bottom },
        { x, y: top },
      ],
      closed: false,
      label: 'Piece centerline',
    });
    targets.interior.set(id, { points: [...points.keys()], paths, pointLabels: points });
  }
  return targets;
}

/** Point and path tolerances are measured in CSS pixels. */
export function nearestDrawingSnap(
  event: SnapPointer,
  candidates: DrawingSnapTargets,
  onlyPieceId?: string,
  bounds?: readonly (readonly ShirtPoint[])[],
  accepts?: (point: ShirtPoint) => boolean,
): DrawingSnap | undefined {
  const svg =
    event.target instanceof Element &&
    event.target.closest<SVGSVGElement>('svg[data-sheet-viewport]');
  const screen = svg && svg.getScreenCTM();
  if (!svg || !screen) return;
  const toWorld = screen.inverse();
  const groups = onlyPieceId
    ? svg.querySelectorAll<SVGGElement>(
        '[data-cad-zero-connect-piece="' + CSS.escape(onlyPieceId) + '"]',
      )
    : svg.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]');
  const allows = (point: ShirtPoint) =>
    (!accepts || accepts(point)) &&
    (!bounds ||
      bounds.some((ring) => distanceToPolyline(point, ring, true) < 0.05) ||
      bounds.reduce((inside, ring) => inside !== pointInRing(point, ring), false));
  const boundaryPoints =
    bounds?.flatMap((ring) => seamCornerIndices(ring).map((i) => ring[i]!)) ?? [];
  const boundaryPaths: SnapPath[] = bounds?.map((points) => ({ points, closed: true })) ?? [];
  let pointDistance = 10;
  let pathDistance = 8;
  let pointSnap: DrawingSnap | undefined;
  let pathSnap: DrawingSnap | undefined;
  for (const group of Array.from(groups)) {
    const pieceId = group.dataset.cadZeroConnectPiece!;
    const part = candidates.get(pieceId);
    if (!part && !bounds) continue;
    const area = group.getBoundingClientRect();
    if (
      event.clientX < area.left - 10 ||
      event.clientX > area.right + 10 ||
      event.clientY < area.top - 10 ||
      event.clientY > area.bottom + 10
    )
      continue;
    const matrix = group.getScreenCTM();
    if (!matrix) continue;
    const screenPoint = (local: ShirtPoint) =>
      new DOMPoint(local.x, -local.y).matrixTransform(matrix);
    const snap = (local: ShirtPoint, cursor: DOMPoint, label?: string) => {
      const view = cursor.matrixTransform(toWorld);
      return { pieceId, local, group, world: { x: view.x, y: -view.y }, label };
    };
    for (const local of [...boundaryPoints, ...(part?.points ?? [])]) {
      const cursor = screenPoint(local);
      const distance = Math.hypot(event.clientX - cursor.x, event.clientY - cursor.y);
      if (distance >= pointDistance || !allows(local)) continue;
      pointDistance = distance;
      pointSnap = snap(local, cursor, part?.pointLabels?.get(local) ?? 'Point');
    }
    if (pointSnap) continue;
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    for (const path of [...boundaryPaths, ...(part?.paths ?? [])]) {
      const local = closestOnPolyline({ x: at.x, y: -at.y }, path.points, path.closed).q;
      const cursor = screenPoint(local);
      const distance = Math.hypot(event.clientX - cursor.x, event.clientY - cursor.y);
      if (distance >= pathDistance || !allows(local)) continue;
      pathDistance = distance;
      pathSnap = snap(local, cursor, path.label);
    }
  }
  return pointSnap ?? pathSnap;
}
