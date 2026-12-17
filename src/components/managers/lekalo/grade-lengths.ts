import type { FuseInternalLine } from 'lib/fusing-dxf/dxf';
import { edgeRunsOf, polylineLength } from 'lib/fusing-dxf/edge-runs';
import { ringSelfIntersects, ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { zoneGrade } from 'lib/fusing-dxf/zone-grade';
import { dist, distanceToPolyline, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath } from './pattern-marks';
import { evaluateShirtPom, pomInternalAnchor, pomOutlineAnchor, pomOutlinePoints, type PomPart } from './points-of-measure';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';

type Piece = ShirtFixture['pieces'][number];
export type GradedLengthRole = 'cut' | 'sewing';

export type GradedLengthEdge = Readonly<{
  key: string;
  label: string;
  points: readonly ShirtPoint[];
  mm: number;
  pieceId: string;
}> & (
  | Readonly<{ kind: 'outline'; role: GradedLengthRole; part: PomPart }>
  | Readonly<{ kind: 'authored'; part: PomPart }>
  | Readonly<{ kind: 'imported'; line: FuseInternalLine }>
);

function closedPoints(points: readonly ShirtPoint[], closed: boolean) {
  return closed ? [...points, points[0]!] : points;
}

function sameLine(a: readonly ShirtPoint[], b: readonly ShirtPoint[], closed: boolean, tolerance = 0.1) {
  return Math.abs(polylineLength(closedPoints(a, closed)) - polylineLength(closedPoints(b, closed))) < tolerance &&
    a.every((point) => distanceToPolyline(point, b, closed) < tolerance) &&
    b.every((point) => distanceToPolyline(point, a, closed) < tolerance);
}

function importedLines(fixture: ShirtFixture, id: string): FuseInternalLine[] {
  return (shirtConstructionFeatures(fixture, id)?.internal ?? [])
    .filter(({ pts }) => pts.length >= 2).map(({ label, closed, pts }) => ({
      layer: label || 'Internal', closed, points: [...pts],
    }));
}

export function gradedLengthEdges(fixture: ShirtFixture, piece: Piece) {
  const pieceId = piece.pieceId;
  const role: GradedLengthRole = shirtStitchingContour(fixture, pieceId) ? 'sewing' : 'cut';
  const outline = pomOutlinePoints(fixture, piece, role);
  const direction = outline && signedArea(outline) < 0 ? 'backward' : 'forward';
  const runs = outline ? edgeRunsOf(outline) : [];
  const edgeKeyBySegment = new Map<number, string>();
  const edges: GradedLengthEdge[] = runs.map((run) => {
    const key = 'edge-' + run.index;
    for (const index of run.segmentIndices) edgeKeyBySegment.set(index, key);
    return {
      pieceId, kind: 'outline', role, key,
      label: run.closed ? 'Perimeter' : 'Edge ' + (run.index + 1),
      points: run.points,
      mm: run.length,
      part: {
        a: pomOutlineAnchor(fixture, piece, role, run.points[0]!),
        b: pomOutlineAnchor(fixture, piece, role, run.points.at(-1)!),
        mode: 'along',
        direction: run.closed ? 'around' : direction,
      },
    };
  });

  const authored: { points: readonly ShirtPoint[]; closed: boolean }[] = [];
  const cut = role === 'sewing' ? pomOutlinePoints(fixture, piece, 'cut') : undefined;
  const contourCopy = (points: readonly ShirtPoint[], closed: boolean) =>
    [outline, cut].some((ring) => ring && (closed
      ? sameLine(points, ring, true)
      : points.every((point) => distanceToPolyline(point, ring, true) < 0.06)));

  for (const mark of fixture.authoredPatternMarks ?? []) {
    if (mark.pieceId !== pieceId || mark.stitchMm ||
        !['line', 'curve', 'polygon', 'rectangle', 'ellipse'].includes(mark.mode)) continue;
    const points = markPath(fixture, mark);
    if (points.length < 2) continue;
    const closed = mark.mode !== 'line' && mark.mode !== 'curve';
    if (contourCopy(points, closed)) continue;
    const a = pomInternalAnchor(fixture, pieceId, mark.id, points[0]!);
    const b = closed ? a : pomInternalAnchor(fixture, pieceId, mark.id, points.at(-1)!);
    if (!a || !b) continue;
    const path = closedPoints(points, closed);
    const mm = polylineLength(path);
    if (!Number.isFinite(mm) || mm < 1e-6) continue;
    authored.push({ points, closed });
    edges.push({
      pieceId, kind: 'authored', key: 'internal-' + mark.id,
      label: !mark.text || /^internal( line)?$/i.test(mark.text) ? 'Internal line ' + authored.length : mark.text,
      points: path, mm, part: { a, b, mode: 'along', direction: closed ? 'around' : undefined },
    });
  }

  for (const [index, line] of importedLines(fixture, pieceId).entries()) {
    if (contourCopy(line.points, line.closed) ||
        authored.some(({ points, closed }) => closed === line.closed && sameLine(points, line.points, closed)))
      continue;
    const points = closedPoints(line.points, line.closed);
    const mm = polylineLength(points);
    if (Number.isFinite(mm) && mm > 1e-6) edges.push({
      pieceId, kind: 'imported', key: 'imported-' + index,
      label: /^internal( line)?$/i.test(line.layer) ? 'Internal line ' + (index + 1) : line.layer,
      points, mm, line,
    });
  }
  return { role, outline, edges, edgeKeyBySegment };
}

function pairImportedLine(
  baseCut: readonly ShirtPoint[],
  gradeCut: readonly ShirtPoint[],
  baseLines: readonly FuseInternalLine[],
  selected: FuseInternalLine,
  target: readonly FuseInternalLine[],
) {
  const relevant = baseLines.filter(({ layer, closed }) => layer === selected.layer && closed === selected.closed);
  const remainingBase = relevant.filter((line) => !target.some((other) =>
    sameLine(line.points, other.points, line.closed)));
  const remainingTarget = target.filter((line) => !relevant.some((other) =>
    sameLine(line.points, other.points, line.closed)));
  const field = zoneGrade(baseCut, gradeCut, { base: remainingBase, target: remainingTarget });
  const path = pathOf(selected.points, selected.closed);
  if (!path) return;
  for (const fraction of [0.5, 0.25, 0.75]) {
    const pair = field.linePair(pointAt(path, path.total * fraction));
    if (pair && sameLine(selected.points, pair.from, pair.closed))
      return remainingTarget.find(({ points, closed }) => sameLine(points, pair.to, closed));
  }
}

function nativeLineForArchiveMark(
  edge: Extract<GradedLengthEdge, { kind: 'authored' }>,
  source: readonly FuseInternalLine[],
) {
  const closed = edge.part.direction === 'around';
  const lines = source.filter((line) => line.closed === closed);
  const exact = lines.filter(({ points }) => sameLine(points, edge.points, closed));
  const candidates = exact.length || closed ? exact : lines.filter(({ points }) => {
    return [points, [...points].reverse()].some((ordered) => {
      let prior = -1;
      for (const [index, point] of edge.points.entries()) {
        const station = ordered.findIndex((other, i) => i > prior && dist(point, other) < 0.01);
        if (station < 0 || (index === 0 && station !== 0)) return false;
        prior = station;
      }
      return prior === ordered.length - 1 &&
        ordered.every((point) => distanceToPolyline(point, edge.points, false) < 0.5);
    });
  });
  const first = candidates[0];
  return first && candidates.every(({ points }) => sameLine(points, first.points, closed)) ? first : undefined;
}

type GradedLengthRow =
  | { size: string; mm: number; points: readonly ShirtPoint[]; projected?: true; unavailable?: undefined }
  | { size: string; mm?: undefined; points?: undefined; projected?: undefined; unavailable: 'No grade' | 'No match' };

export type { GradedLengthRow };

export function gradedLengthRows(
  fixture: ShirtFixture,
  edge: GradedLengthEdge,
  sizes: readonly string[],
): GradedLengthRow[] {
  const base = fixture.projection.sizeToken;
  const { pieceId } = edge;
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  const baseCut = piece?.contours[0].vertices.map(({ pointMm }) => pointMm);
  const sources = fixture.gradedFusingSources.get(pieceId);
  const baseLines = sources?.get(base)?.internals ?? importedLines(fixture, pieceId);
  const selectedLine = edge.kind === 'imported' ? edge.line : edge.kind === 'authored'
    ? nativeLineForArchiveMark(edge, sources?.get(base)?.internals ?? [])
    : undefined;
  return sizes.map((size) => {
    if (size === base) {
      const points = selectedLine ? closedPoints(selectedLine.points, selectedLine.closed) : edge.points;
      return { size, mm: selectedLine ? polylineLength(points) : edge.mm, points };
    }
    const gradeCut = fixture.gradeContours.get(pieceId)?.get(size);
    if (!gradeCut) return { size, unavailable: 'No grade' };
    const native = sources?.get(size);
    if (selectedLine && baseCut && native?.internals?.length) {
      const target = native.internals.filter(({ layer, closed }) =>
        layer === selectedLine.layer && closed === selectedLine.closed);
      const fixed = target.find(({ points, closed }) => sameLine(points, selectedLine.points, closed));
      const measuredLine = fixed ?? pairImportedLine(baseCut, gradeCut, baseLines, selectedLine, target);
      if (measuredLine) {
        const points = closedPoints(measuredLine.points, measuredLine.closed);
        return { size, mm: polylineLength(points), points };
      }
    }
    if (edge.kind !== 'imported' && (edge.kind !== 'outline' || edge.role !== 'sewing' || native?.sewing ||
        fixture.authoredAllowances?.has(pieceId))) {
      const measured = evaluateShirtPom(fixture, { parts: [edge.part] }, size);
      if (measured) return {
        size, mm: measured.mm, points: measured.segments[0]!.points,
        projected: edge.kind === 'authored' ? true : undefined,
      };
    }
    if (!baseCut || !piece) return { size, unavailable: 'No match' };
    if (edge.kind === 'outline' && edge.role === 'sewing' && !native?.sewing) {
      const sewing = shirtStitchingContour(fixture, pieceId);
      const field = zoneGrade(baseCut, gradeCut);
      if (field.match && sewing && ringStrictlyInside(sewing, baseCut)) {
        const outline = sewing.map(field.carry);
        if (!ringSelfIntersects(outline) && ringStrictlyInside(outline, gradeCut)) {
          const points = edge.points.map(field.carry);
          const mm = polylineLength(points);
          if (Number.isFinite(mm) && mm > 1e-6) return { size, mm, points, projected: true };
        }
      }
    }
    return { size, unavailable: 'No match' };
  });
}
