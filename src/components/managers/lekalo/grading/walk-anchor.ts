import { dist, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { stitchStations } from '../contour-stitch';
import { shirtWorkspaceIdentity, type ShirtFixture } from '../fixture';
import { seamChains } from '../seam-chain';
import { seamWalkSliderPosition, type SeamWalkPlan } from '../seam-walk';
import { shirtSeamCheckGeometry } from '../sewing';
import { locateOnWalk, type GradeWalk } from './walk-model';
import type { WalkAxis } from './walk-join';

export type WalkLocation = { walk: GradeWalk; progress: number; axis: WalkAxis };

function edgeIdentity(walk: GradeWalk) {
  const { walkSource: fixture, diagnostic, size } = walk.row;
  if (!fixture || !diagnostic || fixture.projection.sizeToken !== size) return;
  const seam = diagnostic.seam;
  return JSON.stringify([
    shirtWorkspaceIdentity(fixture),
    size,
    seam.id,
    seam.direction,
    seamChains(seam).map((chain) =>
      chain.map((s) => [
        s.pieceId,
        s.contourId,
        s.vertexIds[0],
        s.vertexIds.at(-1),
        !!s.walkBackward,
        s.trim,
      ]),
    ),
  ]);
}

// Only the order and identity of the two marks matter for a stop. Its
// percentage of the total seam may change even if neither mark was edited.
function stopKey(plan: SeamWalkPlan, i: number) {
  if (i === 0) return 'start';
  if (i === plan.sections.length) return 'end';
  if (!plan.stops[i].notch) return;
  return JSON.stringify([plan.sections[i - 1].key, plan.sections[i].key]);
}

function stitchPath(walk: GradeWalk, axis: WalkAxis) {
  const { row, plan } = walk;
  const fixture = row.walkSource;
  const seam = row.diagnostic?.seam;
  if (!fixture || !plan || !seam || row.pleat) return;
  const chain = shirtSeamCheckGeometry(fixture, seam)?.sides[axis === 'a' ? 0 : 1];
  if (chain?.length !== 1) return;
  const samples = [...chain[0].samples];
  if (samples.length < 2) return;
  const start = plan.sections[0][axis][0].stations[0].pointMm;
  if (dist(start, samples[0]) > 1e-5) samples.reverse();
  const path = pathOf(samples, false);
  const total = plan.sections.reduce((sum, s) => sum + (axis === 'a' ? s.aMm : s.bMm), 0);
  if (!path || dist(start, samples[0]) > 1e-5 || Math.abs(path.total - total) > 1e-5) return;
  return { path, piece: chain[0].pieceId };
}

function stations(fixture: ShirtFixture, id: string) {
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  if (piece) return stitchStations(fixture, piece);
}

// Resolve the material point on the original stitch polyline, never on the
// coarser animation samples. The two bracketing vertices must stay neighbours.
export function walkMaterial({ walk, axis, progress }: WalkLocation) {
  const plan = walk.plan;
  if (!plan || !Number.isFinite(progress) || progress < 0 || progress > 1) return;
  const edge = stitchPath(walk, axis);
  if (!edge) return;
  const pos = seamWalkSliderPosition(plan, progress);
  const distance = plan.sections.reduce(
    (sum, s, i) => sum + Math.max(0, Math.min(1, pos - i)) * (axis === 'a' ? s.aMm : s.bMm),
    0,
  );
  const point = pointAt(edge.path, distance);
  const ring = stations(walk.row.walkSource!, edge.piece);
  if (!ring) return;
  const full = pathOf(
    [...ring, ring[0]].map((s) => s.pointMm),
    false,
  );
  if (!full || full.pts.length !== ring.length + 1) return;
  const hit = project(full, point);
  if (hit.d > 1e-5) return;
  const end = full.cum.findIndex((s, i) => i > 0 && s >= hit.s);
  if (end <= 0) return;
  const i = end - 1,
    k = end % ring.length;
  return {
    pieceId: edge.piece,
    from: ring[i].vertexId,
    to: ring[k].vertexId,
    t: (hit.s - full.cum[end - 1]) / (full.cum[end] - full.cum[end - 1]),
    count: ring.length,
  };
}
export function materialPoint(
  fixture: ShirtFixture,
  mark: NonNullable<ReturnType<typeof walkMaterial>>,
) {
  const ring = stations(fixture, mark.pieceId);
  if (!ring || (mark.from.startsWith('stitch:') && ring.length !== mark.count)) return;
  const i = ring.findIndex((s) => s.vertexId === mark.from);
  const j = ring.findIndex((s) => s.vertexId === mark.to);
  if (i < 0 || j < 0 || ![1, ring.length - 1].includes(Math.abs(i - j))) return;
  const a = ring[i].pointMm,
    b = ring[j].pointMm;
  if (dist(a, b) < 1e-6) return;
  return { x: a.x + (b.x - a.x) * mark.t, y: a.y + (b.y - a.y) * mark.t };
}

export function resumeWalk(location: WalkLocation, next: GradeWalk) {
  const { walk, axis, progress } = location;
  const a = walk.plan,
    b = next.plan;
  if (!a || !b || !Number.isFinite(progress) || progress < 0 || progress > 1) return;
  if (walk.row === next.row) return progress;
  const id = edgeIdentity(walk);
  if (!id || id !== edgeIdentity(next)) return;
  const stop = a.stops.findIndex((s) => Math.abs(s.progress - progress) < 1e-8);
  if (stop >= 0) {
    const key = stopKey(a, stop);
    if (!key) return;
    const matches = b.stops.filter((_, i) => stopKey(b, i) === key);
    return matches.length === 1 ? matches[0].progress : undefined;
  }
  const mark = walkMaterial(location);
  const edge = stitchPath(next, axis);
  if (!mark || !edge || mark.pieceId !== edge.piece) return;
  const point = materialPoint(next.row.walkSource!, mark);
  if (!point) return;
  const hit = project(edge.path, point);
  if (hit.d > 1e-5) return;
  return locateOnWalk(b, axis, 0, hit.s);
}
