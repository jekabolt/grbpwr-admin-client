import type { ShirtLayerGuide } from './layer-guides';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { corners, regionTest, type LayerPress } from './iron';
import type { PatternMark } from './pattern-marks';
import type { LayerCard, SheetLayers } from './sheet-layers';

type Panel = ShirtFixture['pieces'][number];
type Stack = NonNullable<SheetLayers['stackedEdges']>[number];

// Two layers placed on top of one another in the same operation can
// share an entire edge. Check the actual stitch paths, not the cut boxes
// or just their lengths. Both endpoints and all breakpoints must agree.
function coincident(a: Panel, b: Panel, seam: ShirtSeam) {
  const run = (p: Panel, s: ShirtSide) => {
    const pts = s.fitSewingSamples?.map((q) => ({
      x: q.x - p.sourceCenterMm.x,
      y: q.y - p.sourceCenterMm.y,
    }));
    return pts && pathOf(s.walkBackward ? pts.reverse() : pts, false);
  };
  const u = run(a, seam.sideA),
    v = run(b, seam.sideB);
  if (!u || !v || !sameRunLen(u.total, v.total)) return false;
  const stations = [...u.cum.map((x) => x / u.total), ...v.cum.map((x) => x / v.total)];
  return (
    stations.every((t) => sameRunLen(dist(pointAt(u, t * u.total), pointAt(v, t * v.total)), 0)) &&
    !sameRunLen(dist(u.pts[0]!, v.pts.at(-1)!), 0)
  );
}

export function sheetStacks(
  card: LayerCard,
  byLine: Map<string, Panel>,
  seams: readonly ShirtSeam[],
) {
  const stacks: Stack[] = [];
  const rows = new Map(
    card.seams.filter((r) => !r.stale && r.status === 'confirmed').map((r) => [r.seam_key, r]),
  );
  const steps = [...card.operations].sort((a, b) => a.operationNumber - b.operationNumber);
  for (const step of steps) {
    const inputs = step.inputKeys;
    if (inputs?.length !== 2 || !step.outputUnitKey) continue;
    const parts = step.seamKeys?.flatMap((key) => rows.get(key) ?? []) ?? [];
    const poses = parts.filter((r) => r.kind === 'pose');
    const edges = parts.filter((r) => r.kind !== 'pose');
    if (poses.length !== 1 || edges.length !== 1 || edges[0]!.kind !== 'edge') continue;
    const row = edges[0]!,
      pose = poses[0]!;
    if (row.side_a.length !== 1 || row.side_b.length !== 1) continue;
    const a = row.side_a[0]!,
      b = row.side_b[0]!;
    if (a.layer === b.layer || a.piece_line_key === b.piece_line_key) continue;
    const keys = [a.piece_line_key, b.piece_line_key];
    if (
      ![inputs, [...pose.side_a, ...pose.side_b].map((p) => p.piece_line_key)].every(
        (pair) => pair.length === 2 && keys.every((k) => pair.includes(k)),
      )
    )
      continue;
    const at = pose.side_a[0]?.placement;
    if (!at || at.flip || at.rot_deg % 360 || !sameRunLen(Math.hypot(at.x_mm, at.y_mm), 0))
      continue;
    const left = byLine.get(keys[0]!),
      right = byLine.get(keys[1]!);
    const seam = seams.find((s) => s.id === row.seam_key);
    if (
      !left ||
      !right ||
      !seam ||
      seam.sideATail ||
      seam.sideBTail ||
      !coincident(left, right, seam)
    )
      continue;
    const [upper, lower] =
      a.layer === 'over' || b.layer === 'under' ? [left, right] : [right, left];
    const next = steps.find(
      (s) => s.operationNumber > step.operationNumber && s.inputKeys?.includes(step.outputUnitKey!),
    );
    const pressed =
      next?.inputKeys?.length === 1 && next.pressAction === 'TECH_CARD_PRESS_ACTION_PRESS_FLAT';
    stacks.push({ seamId: seam.id, upper: upper.pieceId, lower: lower.pieceId, pressed });
  }
  return stacks;
}

// A press of the assembled pair that precedes the turn belongs
// to the flat unit. Wait for a unique assembly step for each end
// of that interval, leaving an edited or unconfirmed turn alone.
function beforeTurn(card: LayerCard | undefined, id: string) {
  if (!card) return false;
  const source = card.seams.find((row) => row.seam_key === id);
  const target = source?.turnUnderAt;
  if (!target || source.review || source.stale || source.status !== 'confirmed') return false;
  if (
    !card.seams.some(
      (row) => row.seam_key === target && row.status === 'confirmed' && !row.stale && !row.review,
    )
  )
    return false;
  const pressed = flatAfterJoin(card, id);
  const turned = card.operations.filter((op) => op.seamKeys?.includes(target));
  return (
    !!pressed &&
    turned.length === 1 &&
    !!turned[0]!.inputKeys?.includes(pressed.unit) &&
    pressed.operation < turned[0]!.operationNumber
  );
}

// Only an explicit flat press of this two-piece unit seeds the toolbox
// iron. A seam by itself leaves both panels free away from their edge.
export function sheetIronMarks(
  stacks: readonly Stack[],
  pieces: ReadonlyMap<string, Panel>,
  card?: LayerCard,
) {
  const area = (pieceId: string) => ({
    pieceId,
    kind: 'area' as const,
    points: corners({ x: 0, y: 0 }, { x: 1, y: 1 }),
  });
  const marks: PatternMark[] = [];
  for (const { seamId, upper, lower, pressed } of stacks) {
    if (!pressed) continue;
    const a = pieces.get(upper),
      b = pieces.get(lower);
    if (
      !a ||
      !b ||
      a.rotationRad.some((r, i) => r !== b.rotationRad[i]) ||
      a.positionM[0] !== b.positionM[0] ||
      a.positionM[1] !== b.positionM[1]
    )
      continue;
    const iron = {
      upper: area(upper),
      lower: area(lower),
      side: 1 as const,
      ...(beforeTurn(card, seamId) && { beforePlay: true as const }),
    };
    marks.push({
      id: 'press-' + seamId,
      pieceId: upper,
      mode: 'line',
      text: 'iron',
      guideline: true,
      points: iron.upper.points,
      iron,
    });
  }
  return marks;
}

// Apply only the next treatment of this exact output. A press on a
// larger assembly cannot identify which faces were under the iron.
function flatAfterSurface(card: Pick<LayerCard, 'seams' | 'operations'>, guideId: string) {
  const match = card.seams.filter(
    (r) =>
      r.kind === 'surface' &&
      r.status === 'confirmed' &&
      !r.review &&
      !r.stale &&
      r.side_b.length === 1 &&
      r.seam_key + '-0' === guideId,
  );
  if (match.length !== 1) return false;
  return !!flatAfterJoin(card, match[0]!.seam_key);
}

function flatAfterJoin(card: Pick<LayerCard, 'operations'>, seamId: string) {
  const joins = card.operations.filter((op) => op.seamKeys?.includes(seamId));
  if (joins.length !== 1) return;
  const join = joins[0]!,
    unit = join.outputUnitKey;
  if (!unit || card.operations.some((s) => s !== join && s.outputUnitKey === unit)) return;
  const uses = card.operations
    .filter((op) => op.operationNumber > join.operationNumber && op.inputKeys?.includes(unit))
    .sort((a, b) => a.operationNumber - b.operationNumber);
  const next = uses[0];
  if (
    next &&
    next.operationNumber !== uses[1]?.operationNumber &&
    next.inputKeys?.length === 1 &&
    next.operationType === 'TECH_CARD_OPERATION_TYPE_PRESS' &&
    next.pressAction === 'TECH_CARD_PRESS_ACTION_PRESS_FLAT'
  )
    return { unit, operation: next.operationNumber };
}

// A registered return runs around a corner of the facing. Limit the
// existing two-layer iron to that footprint on both pattern pieces.
export function facingIron(card: LayerCard, guide: ShirtLayerGuide): PatternMark | undefined {
  if (!flatAfterSurface(card, guide.id)) return;
  const area = ({ pieceId, points }: typeof guide.a) => {
    if (points.some((p) => p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1)) return;
    const x = points.map((p) => p.x),
      y = points.map((p) => p.y);
    const start = { x: Math.min(...x), y: Math.min(...y) };
    const stop = { x: Math.max(...x), y: Math.max(...y) };
    if (start.x >= stop.x || start.y >= stop.y) return;
    return { pieceId, kind: 'area' as const, points: corners(start, stop) };
  };
  const lower = area(guide.a),
    upper = area(guide.b);
  if (!lower || !upper || lower.pieceId === upper.pieceId) return;
  return {
    id: 'press-' + guide.id,
    pieceId: upper.pieceId,
    mode: 'line',
    text: 'iron',
    guideline: true,
    points: upper.points,
    iron: { upper, lower, side: 1, beforePlay: true },
  };
}

// The iron samples vertices on the upper ply. If a free edge enters
// a painted area between vertices, sample inside the overlap, leaving
// the overhanging tip free. The mesher merges nearby fold and seam
// stations. The iron still checks the other ply after placement.
export function pressEdgeCuts(
  piece: Pick<Panel, 'pieceId'>,
  p: ShirtPoint,
  q: ShirtPoint,
  presses: readonly LayerPress[],
): number[] {
  const x = q.x - p.x,
    y = q.y - p.y;
  if (!x && !y) return [];
  const along = (v: ShirtPoint) => (Math.abs(x) > Math.abs(y) ? (v.x - p.x) / x : (v.y - p.y) / y);
  const side = (v: ShirtPoint) => x * (v.y - p.y) - y * (v.x - p.x);
  const cuts = new Set<number>();
  for (const { upper, beforePlay } of presses) {
    if (!beforePlay || upper.kind !== 'area' || upper.pieceId !== piece.pieceId) continue;
    const stops = [0, 1];
    const boundary: [number, number][] = [];
    const add = (t: number) => {
      if (t > Number.EPSILON && t < 1 - Number.EPSILON) stops.push(t);
    };
    for (const [i, a] of upper.points.entries()) {
      const b = upper.points[(i + 1) % upper.points.length]!;
      const u = side(a),
        v = side(b);
      // Include ends of collinear segments and count a shared vertex once.
      if (u === 0) {
        add(along(a));
        if (v === 0) boundary.push([along(a), along(b)]);
      } else if (u * v < 0) add(along(a) + ((along(b) - along(a)) * u) / (u - v));
    }
    if (stops.length === 2) continue;
    stops.sort((a, b) => a - b);
    const inside = regionTest(upper);
    // A tangent or a subdivided polygon edge need not change membership.
    let start: number | undefined;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1]!,
        b = stops[i]!;
      if (a === b) continue;
      const t = (a + b) / 2;
      const onEdge = boundary.some(([lo, hi]) => (t - lo) * (t - hi) <= 0);
      if (onEdge || inside({ x: p.x + t * x, y: p.y + t * y })) start ??= a;
      else if (start !== undefined) {
        cuts.add((start + a) / 2);
        start = undefined;
      }
    }
    if (start !== undefined && start > 0) cuts.add((start + 1) / 2);
  }
  return [...cuts].sort((a, b) => a - b);
}
