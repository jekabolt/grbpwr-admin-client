import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { corners } from './iron';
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

// Only an explicit flat press of this two-piece unit seeds the toolbox
// iron. A seam by itself leaves both panels free away from their edge.
export function sheetIronMarks(stacks: readonly Stack[], pieces: ReadonlyMap<string, Panel>) {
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
    const iron = { upper: area(upper), lower: area(lower), side: 1 as const };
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
