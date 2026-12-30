import { signedArea, dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  planSeamWalk,
  seamWalkContact,
  seamWalkPosition,
  seamWalkSliderPosition,
  type SeamWalkPlan,
} from './seam-walk';
import { walkAlignment, walkPath, walkTangent, projectWalkPoint } from './walk-pattern-geometry';
import { inspectTrueCurve, type TrueSeamEnd } from './curve-truing';
import { shirtStitchingContour } from './sewing';

export type AlignmentView = { progress: number; stop?: string; mirror: boolean; turn: number };
export const initialAlignment: AlignmentView = {
  progress: 0,
  stop: 'start',
  mirror: false,
  turn: 0,
};
type Contact = NonNullable<ReturnType<typeof seamWalkContact>>;

export function prepareWalk(f: ShirtFixture, id: string) {
  const seam = f.seams.find((s) => s.id === id);
  if (!seam) return { status: 'blocked' as const, message: 'Choose a linked seam.' };
  try {
    return planSeamWalk(f, seam);
  } catch {
    return {
      status: 'blocked' as const,
      message: 'Check the stitching lines and notch pairs first.',
    };
  }
}
export function contactFrame(f: ShirtFixture, c: Contact) {
  const id = c.run.pieceId;
  const ring =
    shirtStitchingContour(f, id) ??
    f.pieces.find((p) => p.pieceId === id)?.contours[0].vertices.map((v) => v.pointMm);
  const path = ring && walkPath(ring);
  if (!ring || !path) throw Error('Missing stitching boundary.');
  const stations = c.run.stations,
    first = stations[0]!,
    last = stations.at(-1)!;
  const line = walkPath(stations.map((s) => s.pointMm));
  if (!line) throw Error('Missing sewing path.');
  // Follow the sewing order. Sample inside the run to avoid a bisector
  // pointing across a corner when the contact is at an endpoint.
  const hit = projectWalkPoint(line, c.at);
  const length = last.arcMm - first.arcMm;
  const within = stations.findIndex((s, i) => i > 0 && s.arcMm - first.arcMm >= length / 2);
  const a = stations[within - 1]!.pointMm,
    b = stations[within]!.pointMm;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const o = projectWalkPoint(path, mid).offset;
  const s = path.segments.find((v) => v.offset + v.size > o) ?? path.segments.at(-1)!;
  const dot = (s.b.x - s.a.x) * (b.x - a.x) + (s.b.y - s.a.y) * (b.y - a.y);
  const side = Math.sign(dot * signedArea(ring));
  if (!side) throw Error('Ambiguous seam direction.');
  // walkPath closes its input. Never sample through its closing segment.
  const tangent =
    hit.offset > 1.5 && hit.offset < length - 1.5 ? walkTangent(line, hit.offset) : c.tangent;
  if (Math.hypot(tangent.x, tangent.y) < 1e-8) throw Error('Missing seam direction.');
  return { id, side, at: c.at, tangent };
}
function rotate(t: Point, degrees: number) {
  const theta = (degrees * Math.PI) / 180,
    cos = Math.cos(theta),
    sin = Math.sin(theta);
  return { x: t.x * cos - t.y * sin, y: t.y * cos + t.x * sin };
}
export function checkEnd(f: ShirtFixture, id: string, end: TrueSeamEnd) {
  const seam = f.seams.find((s) => s.id === id);
  if (!seam) return;
  try {
    return inspectTrueCurve(f, seam, end, 25);
  } catch {
    return;
  }
}
export function alignSeam(
  f: ShirtFixture,
  id: string,
  plan: SeamWalkPlan,
  active: string,
  view: AlignmentView,
) {
  const progress =
    view.stop === undefined
      ? view.progress
      : plan.stops.find((s) => s.landmark === view.stop)?.progress;
  if (progress === undefined) throw Error('Notch changed. Choose a new position.');
  const { section, index, fraction } = seamWalkPosition(
    plan,
    seamWalkSliderPosition(plan, progress),
  );
  const a = seamWalkContact(section.a, fraction),
    b = seamWalkContact(section.b, fraction);
  if (!a || !b || a.run.pieceId === b.run.pieceId)
    throw Error('Choose a seam between two separate pieces.');
  const left = contactFrame(f, a),
    right = contactFrame(f, b);
  const [fixed, other] = left.id === active ? [left, right] : [right, left];
  if (fixed.id !== active)
    throw Error(
      'Select ' +
        (f.pieceDisplayNames.get(left.id) ?? left.id) +
        ' or ' +
        (f.pieceDisplayNames.get(right.id) ?? right.id) +
        ' at this position.',
    );
  const flip = (fixed.side === other.side) !== view.mirror;
  const transform = walkAlignment(
    other.at,
    other.tangent,
    fixed.at,
    rotate(fixed.tangent, -view.turn),
    flip,
  );
  const end: TrueSeamEnd | undefined =
    progress === 0 ? 'start' : progress === 1 ? 'end' : undefined;
  const joint = end && checkEnd(f, id, end);
  const verified = joint?.sides.every(
    (s) => dist(s.pieceId === active ? fixed.at : other.at, s.anchor) < 0.2,
  )
    ? joint
    : undefined;
  const residual =
    plan.sections.slice(0, index).reduce((sum, s) => sum + s.residualMm, 0) +
    section.residualMm * fraction;
  const paths = plan.sections.flatMap((s) =>
    [...s.a, ...s.b].map((r) => ({ id: r.pieceId, points: r.stations.map((v) => v.pointMm) })),
  );
  return {
    fixture: f,
    fixed,
    other,
    progress,
    transform,
    paths,
    joint: verified,
    end,
    longer: residual < 0 ? left.id : right.id,
    residual: plan.staleEase ? undefined : Math.abs(residual),
  };
}
export type Alignment = ReturnType<typeof alignSeam>;
