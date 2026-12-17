import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { dist, pathOf, project, pointInRing as inside } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { validateLayerGuides, type ShirtLayerGuide } from './layer-guides';
import { toPieceFraction } from './pattern-marks';
import { shirtStitchingContour } from './sewing';
import { seamChains } from './seam-chain';
import type { SheetLayers } from './sheet-layers';

type Bridge = NonNullable<SheetLayers['splitBridge']>;

// A rectangular insert on the inside of a split. The short edges are
// centred across the depth of the two facings. Neither long edge closes
// the opening. The local operation must identify the insert and both turns.
export function bridgeRectangle(outline: readonly ShirtPoint[]) {
  const ring = pathOf(outline, true);
  if (!ring) return;
  const xs = ring.pts.map((p) => p.x),
    ys = ring.pts.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  if (!(w > h && h > PATIMPORT.snapMm)) return;
  const ends = [x, x + w].map((x) => [
    { x, y },
    { x, y: y + h },
  ]);
  if (
    Math.abs(ring.total - 2 * (w + h)) > PATIMPORT.snapMm ||
    ends.flat().some((p) => project(ring, p).d > PATIMPORT.snapMm) ||
    ring.pts.some((p) => Math.min(p.x - x, x + w - p.x, p.y - y, y + h - p.y) > PATIMPORT.snapMm)
  )
    return;
  return { ends, w, h, cx: x + w / 2, cy: y + h / 2 };
}

export function sheetSplitBridge(f: ShirtFixture, prior: ShirtLayerGuide[]): Bridge | undefined {
  const card = f.sheetLayers?.card;
  const ops = card?.operations.filter((op) => op.bridgeTurns);
  const op = ops?.[0];
  if (!card || ops?.length !== 1 || !op?.bridgeTurns || op.pieceLineKeys?.length !== 1) return;
  const panels = f.pieces.filter(
    (p) => f.sheetLayers?.lineByPiece.get(p.pieceId) === op.pieceLineKeys![0],
  );
  const panel = panels[0];
  if (
    !panel ||
    panels.length !== 1 ||
    f.seams.some((s) =>
      seamChains(s)
        .flat()
        .some((p) => p.pieceId === panel.pieceId),
    ) ||
    prior.some((g) => g.a.pieceId === panel.pieceId || g.b.pieceId === panel.pieceId)
  )
    return;
  const shape = bridgeRectangle(shirtStitchingContour(f, panel.pieceId) ?? []);
  if (!shape) return;
  const key = 'bridge-' + op.operationNumber;
  const turns = op.bridgeTurns.map((id) => card.seams.find((row) => row.seam_key === id));
  if (!turns[0]?.finishAt || turns[0].finishAt !== turns[1]?.finishAt) return;
  const earlier = f.seams.filter((s) => op.bridgeTurns!.includes(s.id));
  const last = earlier.at(-1);
  if (earlier.length !== 2 || !last) return;
  const ordered = (s: ShirtSide) => {
    const path = [...(s.fitSewingSamples ?? [])];
    return s.walkBackward ? path.reverse() : path;
  };
  const hostIds = new Set<string>();
  const guides: ShirtLayerGuide[] = [];
  let depth = 0;
  for (const id of op.bridgeTurns) {
    const steps = card.operations.filter((o) => o.seamKeys?.includes(id));
    if (steps.length !== 1 || steps[0]!.operationNumber >= op.operationNumber) return;
    const waist = f.seams.find((s) => s.id === id + '-inside');
    const split = f.seams.find((s) => s.id === id + '-inside-split');
    if (!waist || !split || waist.sideB.pieceId !== split.sideB.pieceId) return;
    const host = f.pieces.find((p) => p.pieceId === split.sideB.pieceId);
    if (!host || hostIds.has(host.pieceId)) return;
    hostIds.add(host.pieceId);
    const line = ordered(waist.sideB),
      edge = ordered(split.sideB);
    if (line.length < 2 || edge.length < 2) return;
    const start = edge[0]!,
      tip = edge.at(-1)!;
    if (dist(start, line.at(-1)!) <= PATIMPORT.snapMm) line.reverse();
    if (dist(start, line[0]!) > PATIMPORT.snapMm) return;
    const dx = line[1]!.x - start.x,
      dy = line[1]!.y - start.y;
    if (Math.abs(dx) <= Math.abs(dy)) return;
    const c = dx / Math.hypot(dx, dy),
      s = dy / Math.hypot(dx, dy);
    const height = Math.sign(c) * (c * (tip.y - start.y) - s * (tip.x - start.x));
    if (height < shape.h || (depth > 0 && Math.abs(depth - height) > PATIMPORT.snapMm)) return;
    depth = height;
    const k = c > 0 ? 1 : 0;
    const a = shape.ends[k]!;
    if (guides.some((g) => g.id === key + '-' + k)) return;
    // The tip abuts the centre seam. Offset by half of the full
    // insert width from that tip, independently on each side.
    const b = [-1, 1].map((r) => {
      const along = shape.w / 2,
        normal = (Math.sign(c) * (r * shape.h - height)) / 2;
      return { x: tip.x + along * c - normal * s, y: tip.y + along * s + normal * c };
    });
    const ring = pathOf(shirtStitchingContour(f, host.pieceId) ?? [], true);
    if (!ring || b.some((p) => !inside(p, ring.pts))) return;
    guides.push({
      id: key + '-' + k,
      name: 'Inside split',
      afterSeamId: last.id,
      a: { pieceId: panel.pieceId, points: a.map((p) => toPieceFraction(panel, p)) },
      b: { pieceId: host.pieceId, points: b.map((p) => toPieceFraction(host, p)) },
      // This panel has no other seam to hold it before the first short end.
      stations: 2,
      fullSpan: true,
      stageA: true,
    });
  }
  try {
    validateLayerGuides(f, [...prior, ...guides]);
  } catch {
    return;
  }
  return { key, pieceId: panel.pieceId, cx: shape.cx, cy: shape.cy, depth, guides };
}

export function bridgeInPlace(f: ShirtFixture) {
  const insert = f.sheetLayers?.splitBridge;
  if (!insert) return;
  const guides: ShirtLayerGuide[] = [];
  for (const g of insert.guides) {
    const active = f.layerGuides?.find((t) => t.id === g.id);
    if (
      !active ||
      (active.stations !== g.stations && !active.keepEnds) ||
      active.afterSeamId !== g.afterSeamId ||
      !active.fullSpan ||
      !f.seams.some((s) => s.id === active.afterSeamId)
    )
      return;
    for (const side of ['a', 'b'] as const) {
      const original = g[side],
        now = active[side];
      if (
        original.pieceId !== now.pieceId ||
        original.points.length !== now.points.length ||
        original.points.some((p, i) => dist(p, now.points[i]!) > Number.EPSILON)
      )
        return;
    }
    guides.push(active);
  }
  return { ...insert, guides };
}

type EndStitch = { a: FashionCraftAttachment; b: FashionCraftAttachment; afterOperation?: number };

// An insert with no other joins falls away while waiting for the
// panels to close. When both short ends already follow the turn,
// assemble this subunit from the start using its own stitches.
export function startRegisteredBridge(
  f: ShirtFixture,
  mesh: Pick<FashionCraftInput, 'vertices'>,
  exact: ReadonlyMap<string, readonly EndStitch[]>,
) {
  const insert = bridgeInPlace(f);
  if (
    !insert ||
    insert.guides.length !== 2 ||
    f.panelLayout ||
    f.layerByPiece?.size ||
    f.pieceHolds ||
    f.authoredPins?.length ||
    f.authoredLayers?.length ||
    f.authoredHems?.size
  )
    return;
  if (
    f.layerGuides?.some(
      (g) =>
        !insert.guides.includes(g) &&
        (g.a.pieceId === insert.pieceId || g.b.pieceId === insert.pieceId),
    )
  )
    return;
  const coordinate = (p: FashionCraftAttachment, axis: 0 | 1 | 2) =>
    p.vertices.reduce((sum, i, j) => sum + p.weights[j]! * mesh.vertices[i]!.world[axis], 0);
  const registered: EndStitch[] = [];
  for (const guide of insert.guides) {
    const row = exact.get(guide.id);
    if (!guide.stageA || guide.holdBacking || !row || row.length !== guide.stations) return;
    for (const stitch of row) {
      const delta = (axis: 0 | 1 | 2) => coordinate(stitch.a, axis) - coordinate(stitch.b, axis);
      // The insert is on the body side of the rear facing, one
      // placement pitch away. The turn also shortens the inner arc.
      const pitch = 2 * SELF_GAP;
      if (
        !(
          delta(2) > 0 &&
          delta(2) <= pitch &&
          Math.abs(delta(0)) <= pitch &&
          Math.abs(delta(1)) * 1000 <= PATIMPORT.snapMm
        )
      )
        return;
      registered.push(stitch);
    }
  }
  for (const stitch of registered) stitch.afterOperation = undefined;
}
