import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ShirtPlacement } from './simulation';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import { seamChains } from './seam-chain';
import type { Cdt2dPoint, Cdt2dEdge } from 'cdt2d';
import { triangulatePanel } from './panel-triangulation';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtPoint, ShirtFixture } from './fixture';
import { fromPieceFraction, markPath, type PatternMark } from './pattern-marks';
import { foldBandWidth } from './gpu-fit/fold-terms';
import { FoldStackError, fullTurnBands, arcStops } from './gpu-fit/stack-bands';
import { normalizedTurn, previewSection, turnPoint, type Turn } from './gpu-fit/pre-fold-start';
import { SELF_GAP, DEFAULT_SCENE_FABRIC } from './gpu-fit/gpu-fit-shared';
import { guideTranslation, pairedFoldSpan } from './pre-fold-guides';
import { sampleFoldLine } from './cloth-fold';

type PreviewTurn = Turn & {
  frame?: (p: Vector3) => Vector3;
  offset?: number;
  anchor?: { pieceId: string; dx: number; dy: number };
};
type Contour = { vertices: readonly { pointMm: ShirtPoint }[] };

type Placement = Pick<
  ShirtPlacement,
  'pieceId' | 'sourceOriginM' | 'rotationRowMajor' | 'translationM'
>;
type Support = { at: Vector3; target: Vector3 };

// Use the same normal as laySewnPair, oriented away from the seam partner.
// This is a rigid change of frame for both plies in the flat layout. Keep
// their clearance and the original picking / artwork charts intact.
export function attachmentFrame(line: Turn, supports: readonly Support[]) {
  if (supports.length < 2) return;
  const [x, y] = line.path[0]!,
    [u, v] = line.path.at(-1)!;
  const axis = new Vector3(u - x, v - y, 0).normalize();
  if (!axis.lengthSq()) return;
  const center = new Vector3();
  let rise = 0;
  for (const { at, target } of supports) {
    center.add(at);
    rise += at.z - target.z;
  }
  if (!rise) return;
  center.divideScalar(supports.length);
  const rotate = new Quaternion().setFromAxisAngle(
    axis,
    (line.side * Math.sign(rise) * Math.PI) / 2,
  );
  return (p: Vector3) => p.sub(center).applyQuaternion(rotate).add(center);
}

function sewingFrame(
  fixture: ShirtFixture,
  placements: readonly Placement[],
  outer: string,
  inner: string,
  line: Turn,
  dx: number,
  dy: number,
) {
  const members = new Set([outer, inner]);
  const base = placements.find((p) => p.pieceId === outer);
  if (!base) return;
  const matrix = (p: Placement) => {
    const [a, b, c, d, e, f, g, h, i] = p.rotationRowMajor;
    const [ox, oy, oz] = p.sourceOriginM;
    return new Matrix4()
      .set(a, b, c, 0, d, e, f, 0, g, h, i, 0, 0, 0, 0, 1)
      .setPosition(...p.translationM)
      .multiply(new Matrix4().makeTranslation(-ox, -oy, -oz));
  };
  const toLocal = matrix(base).invert();
  const supports: Support[] = [];
  for (const seam of fixture.seams) {
    if (seam.stitchOn === 'cut') continue;
    const spans = seamChains(seam).flat();
    if (!spans.some((s) => members.has(s.pieceId)) || spans.every((s) => members.has(s.pieceId)))
      continue;
    const stations = pairShirtPatternSeam(
      fixture,
      seam,
      1000 * Math.max(SELF_GAP, line.widthM),
      'sewing',
      useFittingNotches(fixture, seam),
    );
    if (stations.status !== 'matched') continue;
    for (const { a, b } of stations.pairs) {
      if (members.has(a.pieceId) === members.has(b.pieceId)) continue;
      const [edge, partner] = members.has(a.pieceId) ? [a, b] : [b, a];
      const pose = placements.find((p) => p.pieceId === partner.pieceId);
      if (!pose) continue;
      const at = new Vector3(edge.pointMm.x / 1000, edge.pointMm.y / 1000, 0);
      if (edge.pieceId === inner) at.sub(new Vector3(dx, dy, 0));
      if (previewSection([at.x, at.y], line).d >= 0) continue;
      const target = new Vector3(partner.pointMm.x / 1000, partner.pointMm.y / 1000, 0)
        .applyMatrix4(matrix(pose))
        .applyMatrix4(toLocal);
      supports.push({ at, target });
    }
  }
  return attachmentFrame(line, supports);
}

export function previewTurns(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  placements: readonly Placement[] = [],
) {
  const byPiece = new Map<string, PreviewTurn[]>();
  for (const mark of marks) {
    const settings = mark.clothFold;
    if (!settings?.preFold) continue;
    const fold = normalizedTurn(settings);
    const guide = markPath(fixture, mark);
    const path = guide.map(({ x, y }) => [x / 1000, y / 1000] as const);
    if (!fold.angle || path.length < 2) continue;
    const widthM = foldBandWidth(
      { thicknessM: DEFAULT_SCENE_FABRIC.thicknessMm / 1000, gapM: SELF_GAP },
      fold.innerLayer ? 2 : 1,
      (fold.angle * Math.PI) / 180,
      0,
    );
    const offset = fold.innerLayer
      ? ((fold.toward === 'outside' ? 1 : -1) *
          (DEFAULT_SCENE_FABRIC.thicknessMm / 1000 + SELF_GAP)) /
        2
      : 0;
    let frame: PreviewTurn['frame'];
    if (fold.innerLayer) {
      const layer = fold.innerLayer;
      const piece = fixture.pieces.find((p) => p.pieceId === layer.pieceId);
      if (piece) {
        const points = layer.points.map((p) => fromPieceFraction(piece, p));
        const match = guideTranslation(guide, points);
        if (match?.reversed) points.reverse();
        const mate = points.map(({ x, y }) => [x / 1000, y / 1000] as const);
        const dx = mate[0]![0] - path[0]![0],
          dy = mate[0]![1] - path[0]![1];
        frame = sewingFrame(
          fixture,
          placements,
          mark.pieceId,
          piece.pieceId,
          { path, angle: fold.angle, side: fold.side, toward: fold.toward, widthM },
          dx,
          dy,
        );
        const offsetVector = new Vector3(dx, dy, 0);
        const transform = frame;
        byPiece.set(piece.pieceId, [
          ...(byPiece.get(piece.pieceId) ?? []),
          {
            path: mate,
            angle: fold.angle,
            side: fold.side,
            toward: fold.toward,
            widthM,
            offset: -offset,
            frame: transform && ((p) => transform(p.sub(offsetVector)).add(offsetVector)),
            anchor: { pieceId: mark.pieceId, dx, dy },
          },
        ]);
      }
    }
    byPiece.set(mark.pieceId, [
      ...(byPiece.get(mark.pieceId) ?? []),
      { path, angle: fold.angle, side: fold.side, toward: fold.toward, widthM, offset, frame },
    ]);
  }
  return byPiece;
}

// Match the pattern join tolerance and the solver's minimum contour edge.
const edgeMm = 0.1;

// The three stations of a turn must appear on the outline as well.
// Otherwise a triangle can straddle the bend next to a free edge.
type Stops = Map<PreviewTurn, number[]>;
function splitAtTurns(points: ShirtPoint[], turns: readonly PreviewTurn[], stops: Stops) {
  const paired = turns.filter((t) => t.offset || stops.has(t));
  if (!paired.length) return points;
  const heights = paired.map((line) =>
    points.map((p) => previewSection([p.x / 1000, p.y / 1000], line).d),
  );
  return points.flatMap((p, i) => {
    const j = (i + 1) % points.length,
      q = points[j]!;
    const dx = q.x - p.x,
      dy = q.y - p.y,
      length = Math.hypot(dx, dy);
    const cuts: number[] = [];
    for (const [k, line] of paired.entries()) {
      const row = heights[k]!,
        a = row[i]!,
        b = row[j]!;
      if (a === b) continue;
      for (const stop of stops.get(line) ?? [-line.widthM / 2, 0, line.widthM / 2]) {
        const u = (stop - a) / (b - a);
        if (u * length >= edgeMm && (1 - u) * length >= edgeMm) cuts.push(u);
      }
    }
    const result = [p];
    let last = 0;
    for (const u of cuts.sort((a, b) => a - b)) {
      if ((u - last) * length < edgeMm) continue;
      result.push({ x: p.x + u * dx, y: p.y + u * dy });
      last = u;
    }
    return result;
  });
}

// Keep the chart for artwork; bend only the displayed vertices, never the source pattern.
export function previewMesh(contours: readonly Contour[], turns?: readonly PreviewTurn[]) {
  if (!turns?.length) return;
  const stops: Stops = new Map();
  let bands: ReturnType<typeof fullTurnBands>;
  if (!turns.some((line) => line.offset)) {
    try {
      const outline = contours.flatMap((c) =>
        c.vertices.map(({ pointMm: { x, y } }) => [x / 1000, y / 1000] as const),
      );
      bands = fullTurnBands(turns, outline);
      bands?.forEach((band, i) => stops.set(turns[i]!, arcStops(band, edgeMm / 1000)));
    } catch (error) {
      // Keep the flat piece editable. The fit reports the missing clearance.
      if (error instanceof FoldStackError) return;
      throw error;
    }
  }
  const flat: Cdt2dPoint[] = [],
    edges: Cdt2dEdge[] = [];
  const index = new Map<string, number>();
  const node = (x: number, y: number) => {
    const key = x + ',' + y;
    const i = index.get(key);
    if (i !== undefined) return i;
    index.set(key, flat.length);
    return flat.push([x, y]) - 1;
  };
  const width = Math.max(SELF_GAP, Math.min(...turns.map((line) => line.widthM))) * 1000;
  const rings: ShirtPoint[][] = [];
  const boundary = contours.map(({ vertices }) => {
    const points = vertices.map((v) => v.pointMm);
    if (!points.length) return [];
    const ring = splitAtTurns(
      sampleFoldLine([...points, points[0]!], width).slice(0, -1),
      turns,
      stops,
    );
    rings.push(ring);
    const ids = ring.map(({ x, y }) => node(x, y));
    for (const [i, a] of ids.entries()) {
      const b = ids[(i + 1) % ids.length]!;
      if (a !== b) edges.push([a, b]);
    }
    return ids;
  });
  for (const line of turns) {
    const guide = line.path.map(([x, y]) => ({ x: x * 1000, y: y * 1000 }));
    const span =
      line.offset && contours[0]
        ? pairedFoldSpan(
            guide,
            contours[0].vertices.map(({ pointMm }) => pointMm),
          )
        : guide;
    const path = sampleFoldLine(span, width);
    for (const [i, p] of path.entries()) {
      const a = path[Math.max(0, i - 1)]!,
        b = path[Math.min(path.length - 1, i + 1)]!;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy);
      if (!len) continue;
      for (const stop of stops.get(line) ?? [-line.widthM / 2, 0, line.widthM / 2]) {
        const d = (stops.has(line) ? line.side : 1) * stop * 1000;
        const x = p.x - (d * dy) / len,
          y = p.y + (d * dx) / len;
        if (
          (line.offset || stops.has(line)) &&
          rings.some((ring) => distanceToPolyline({ x, y }, ring, true) < edgeMm)
        )
          continue;
        node(x, y);
      }
    }
  }
  const triangles = triangulatePanel(flat, edges, { exterior: false });
  const pair = turns.find((t) => t.offset);
  const placed = flat.map(([x, y]) => {
    const p = turnPoint([x / 1000, y / 1000], turns, pair?.offset, previewSection, bands ?? []);
    return (pair?.frame ? pair.frame(p) : p).toArray();
  });
  return { flat, placed, indices: triangles.flat(), boundary, anchor: pair?.anchor };
}
