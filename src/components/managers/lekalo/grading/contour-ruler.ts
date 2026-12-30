import { dist, pathOf } from 'lib/grade-map/geom';
import { edgeLengthSpan } from '../edge-length';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { notchCutSpan } from '../pattern-marks';
import { shirtStitchingContour } from '../sewing';
import { locateOnRun } from '../contour-relative';
import { resolveContourPoint } from './contour-jump';
import { alongRun, type RulerOrigin } from './front-ruler';
import { correspondingRuns } from './inspection-hints';
import type { PieceGrading } from './operations';

export type RulerReading = { side: 'before' | 'after'; stitching: boolean; mm: number };
type Path = readonly ShirtPoint[];
const same = (a: Path, b: Path) =>
  a.length === b.length && a.every((p, i) => dist(p, b[i]!) <= 1e-6);

// Keep the signed direction of the measurement separate from the winding of the
// physical piece. Both endpoints must be actual linked corners of this size.
export function contourRuler(
  model: PieceGrading,
  fixture: ShirtFixture,
  size: string,
  origins: RulerOrigin[],
  start: RulerOrigin,
  reading: RulerReading,
  expected: ShirtPoint,
) {
  const { sheet } = model;
  const piece = fixture.pieces.find((p) => p.pieceId === sheet.pieceId);
  if (!piece || size !== (sheet.projectSize ?? sheet.base) || size !== fixture.projection.sizeToken)
    throw Error('Open the working size to edit this line.');
  const route = start[reading.side];
  const matches = origins.flatMap((o) =>
    (['before', 'after'] as const).flatMap((side) =>
      o[side].name === route.name &&
      o[side].cut[0] === route.cut.at(-1) &&
      o[side].cut.at(-1) === route.cut[0]
        ? [{ o, side }]
        : [],
    ),
  );
  if (matches.length !== 1) throw Error('Check the other end of this line.');
  const { o: end, side } = matches[0]!;
  const vertex = (o: RulerOrigin) =>
    resolveContourPoint(model, piece, size, { point: o.id }).vertex;
  const a = vertex(start),
    b = vertex(end);
  const vertices = piece.contours[0].vertices;
  const spans = ([false, true] as const).flatMap((fromEnd) => {
    const ends: [string, string] = fromEnd ? [b, a] : [a, b];
    const stations = edgeLengthSpan(vertices, ...ends);
    if (!stations) return [];
    const cut = notchCutSpan(fixture, piece, ends);
    if (!cut || !same(cut, fromEnd ? [...route.cut].reverse() : route.cut)) return [];
    return [{ fromEnd, stations, cut }];
  });
  if (spans.length !== 1) throw Error('The cut changed. Check this line on the pattern.');
  const { fromEnd, stations, cut } = spans[0]!;
  const sewing = shirtStitchingContour(fixture, piece.pieceId);
  // Nearest projection of a cut corner can land inside the stitching run.
  // Use the same mutually matched pair of corners as the grading ruler.
  const paired =
    sewing &&
    correspondingRuns(
      vertices.map((v) => v.pointMm),
      sewing,
    )?.find(([p]) => same(cut, p))?.[1];
  const stitch =
    paired && route.sewing && same(paired, fromEnd ? [...route.sewing].reverse() : route.sewing)
      ? pathOf(paired, false)
      : undefined;
  const arc = reading.stitching ? stitch : pathOf(cut, false);
  const location = arc && locateOnRun(vertices, stations, arc, fromEnd, reading.mm);
  if (!location || !(reading.mm > 0) || dist(location.point, expected) > 1e-5)
    throw Error('The measured position changed. Check the line and starting corner.');
  const first = { name: start.name, vertex: a, side: reading.side };
  const last = { name: end.name, vertex: b, side };
  return {
    name: route.name,
    notchAt: location.precise ? location.cut : undefined,
    notchMiss: location.miss,
    ids: stations.map((v) => v.vertexId),
    fromEnd,
    reading,
    start: fromEnd ? last : first,
    end: fromEnd ? first : last,
    stitch: stitch ?? undefined,
  };
}
export type ContourRuler = ReturnType<typeof contourRuler>;

// The paired run is already oriented like the cut. The DXF stitching
// vertices may start elsewhere and wind in the opposite direction.
export function stitchCorner(
  line: Pick<ContourRuler, 'start' | 'end' | 'stitch'>,
  vertex: string,
  sewing: readonly { vertexId: string; pointMm: ShirtPoint }[],
  cut: readonly { vertexId: string }[],
) {
  const pts = line.stitch?.pts;
  if (!pts?.length || line.start.vertex === line.end.vertex) return;
  const at =
    vertex === line.start.vertex ? pts[0] : vertex === line.end.vertex ? pts.at(-1) : undefined;
  if (!at) return;
  const hits = sewing.filter((p) => dist(p.pointMm, at) < 1e-6);
  if (hits.length !== 1) return;
  const key = hits[0]!.vertexId;
  if (cut.some((p) => p.vertexId === key) || sewing.filter((p) => p.vertexId === key).length !== 1)
    return;
  return hits[0];
}

// A draft may have been created by an older editor, or another notch may
// have been added after measuring. Never caption a different notch with
// the last distance that happened to be visible.
export function rulerAtNotch(
  model: PieceGrading,
  fixture: ShirtFixture,
  origins: RulerOrigin[],
  point: string,
  reading: RulerReading,
  notch: ShirtPoint,
) {
  const start = origins.find((o) => o.id === point);
  if (!start) return;
  const route = start[reading.side];
  const path = reading.stitching ? route.sewing : route.cut;
  if (!path) return;
  try {
    const measured = alongRun(path, reading.mm);
    const link = contourRuler(
      model,
      fixture,
      fixture.projection.sizeToken,
      origins,
      start,
      reading,
      measured.at,
    );
    if (!link.notchAt || dist(link.notchAt, notch) > 1e-5) return;
    return { trace: measured.points, start: start.name, reading, name: route.name };
  } catch {
    return;
  }
}
