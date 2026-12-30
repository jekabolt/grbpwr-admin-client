import { bboxOf, dist, pathOf, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSeam } from '../fixture';
import {
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtStitchingContour,
} from '../sewing';
import { moveStations } from '../contour-geometry';
import { contourDependencies } from '../contour-dependencies';
import { planSeamWalk, type SeamWalkPlan } from '../seam-walk';
import { piecePreview } from './piece-preview';
import { compareEnds } from './seam-ends';
import { edgeHistory } from './edge-history';
import { previewContourOffset } from './contour-preview';
import type { BeginOffset } from './seam-offset';
export function inspect(fixture: ShirtFixture, seam: ShirtSeam, plan: SeamWalkPlan, end: boolean) {
  const geometry = shirtSeamCheckGeometry(fixture, seam);
  if (!geometry) return;
  const parts = geometry.sides.map((chain, i) => {
    if (chain.length !== 1) return;
    const edge = chain[0];
    const drawing = piecePreview(fixture, edge.pieceId);
    const pts = [...edge.samples];
    if (!drawing || pts.length < 2) return;
    const axis = i === 0 ? 'a' : 'b';
    const start = plan.sections[0][axis][0].stations[0];
    const finish = plan.sections.at(-1)![axis].at(-1)!.stations.at(-1)!;
    if (start.pieceId !== edge.pieceId || finish.pieceId !== edge.pieceId) return;
    if (dist(pts[0], start.pointMm) > 1e-5) pts.reverse();
    if (dist(pts[0], start.pointMm) > 1e-5 || dist(pts.at(-1)!, finish.pointMm) > 1e-5) return;
    return {
      piece: edge.pieceId,
      drawing,
      seam: end ? pts.reverse() : pts,
      cut: drawing.cut,
      sewing: drawing.sewing,
    };
  });
  const [one, two] = parts;
  if (!one || !two) return;
  const read = compareEnds(one, two);
  if (!read) return;
  const extent = bboxOf([...one.cut, ...two.cut.map(read.pose.movePoint)]);
  const span = Math.max(extent.maxX - extent.minX, extent.maxY - extent.minY);
  return { one, two, ...read, extent, pad: span * 0.06 };
}

export type BeginLevel = (piece: string) => ReturnType<BeginOffset>;

// Move the cut along the seam tangent, so the intersection keeps the
// same barycentric position on its segment even when blending the move.
export function levelCut(
  source: ShirtFixture,
  seam: ShirtSeam,
  plan: SeamWalkPlan,
  end: boolean,
  fixed: 0 | 1,
  begin: BeginLevel,
) {
  const before = inspect(source, seam, plan, end);
  if (!before || Math.abs(before.step) < 0.005) throw Error('Check the cut step again.');
  const moving = fixed === 0 ? before.b : before.a;
  const piece = fixed === 0 ? before.two.piece : before.one.piece;
  const session = begin(piece);
  const history = edgeHistory(session, seam.id);
  if (history.read()) throw Error('Resume or discard the saved edge draft first.');
  if ('root' in session ? session.root.edits?.[piece]?.lockMovement : session.locked?.has(piece))
    throw Error('Unlock this piece first.');
  const vertices = source.pieces.find((p) => p.pieceId === piece)?.contours[0].vertices;
  const shell =
    vertices &&
    pathOf(
      vertices.map((v) => v.pointMm),
      true,
    );
  if (
    !vertices ||
    !shell ||
    source.authoredHems?.has(piece) ||
    source.authoredFinishes?.has(piece) ||
    source.allowanceProfiles?.has(piece) ||
    source.authoredDartCuts?.has(piece)
  )
    throw Error('Review the cut and its finishing in Contour Edit.');
  const q = moving.end.point;
  const hit = project(shell, q);
  const i = shell.cum.findIndex((s, k) => k > 0 && s >= hit.s);
  if (hit.d > 1e-5 || i < 1) throw Error('This edge has a separate cutting outline.');
  const p0 = shell.pts[i - 1],
    p1 = shell.pts[i % shell.pts.length];
  const t = (hit.s - shell.cum[i - 1]) / (shell.cum[i] - shell.cum[i - 1]);
  const station = (p: typeof p0) => vertices.find((v) => dist(v.pointMm, p) < 1e-6);
  const v0 = station(p0),
    v1 = station(p1);
  if (!v0 || !v1) throw Error('The corner was removed.');
  const center = t <= 0.5 ? v0 : v1;
  const target = fixed === 0 ? before.a : before.b;
  const gap = target.end.length - moving.end.length;
  if (target.end.length < 0.1 || dist(center.pointMm, q) > 30)
    throw Error('Choose a corner closer to the end of the seam.');
  const reach = { before: 30, after: 30 };
  const ids = [center.vertexId];
  const basis = moveStations(vertices, ids, { x: 1, y: 0 }, reach);
  const weight = (key: string) => basis.offsets?.find((o) => o.vertexId === key)?.dx ?? 0;
  const amount = gap / ((1 - t) * weight(v0.vertexId) + t * weight(v1.vertexId));
  if (!Number.isFinite(amount)) throw Error('The cut cannot reach this end.');
  const shift = { x: -moving.into.x * amount, y: -moving.into.y * amount };
  let candidate: ShirtFixture, apply: () => void;
  if ('root' in session) {
    if (!session.root.propose) throw Error('Reopen the base cut.');
    const next = session.root.propose(piece, {
      move: moveStations(vertices, ids, shift, reach),
      preserveDrawing: true,
    });
    candidate = next.candidate;
    apply = () => {
      session.check?.();
      next.apply();
    };
  } else {
    const next = previewContourOffset(session.doc, {
      piece,
      size: source.projection.sizeToken,
      line: 'cut',
      vertices: ids,
      mm: amount,
      reach,
      pointShift: shift,
    });
    if (!next || next.seams.lost.length) throw Error('A seam would lose its connection.');
    candidate = next.fixture;
    apply = () => session.save(piece, next);
  }
  const problem = contourDependencies(
    source,
    candidate,
    'doc' in session ? session.doc.poms : [],
  ).find((c) => c.blocked);
  if (problem) throw Error(problem.label);
  for (const p of source.pieces) {
    const id = p.pieceId;
    const updated = candidate.pieces.find((other) => other.pieceId === id);
    if (
      !updated ||
      (shirtConstructionFeatures(source, id)?.notches?.length ?? 0) !==
        (shirtConstructionFeatures(candidate, id)?.notches?.length ?? 0) ||
      (piece !== id && JSON.stringify(p.contours) !== JSON.stringify(updated.contours)) ||
      JSON.stringify(shirtStitchingContour(source, id)) !==
        JSON.stringify(shirtStitchingContour(candidate, id))
    )
      throw Error('The change would move another piece or its stitching.');
  }
  const nextSeam = candidate.seams.find((s) => s.id === seam.id);
  const walk = nextSeam && planSeamWalk(candidate, nextSeam);
  const after =
    nextSeam &&
    walk?.status === 'ready' &&
    !walk.staleEase &&
    inspect(candidate, nextSeam, walk, end);
  if (
    !after ||
    Math.abs(after.step) >= 0.005 ||
    dist((fixed === 0 ? after.a : after.b).end.point, target.end.point) > 1e-5 ||
    Math.abs(after.angle - before.angle) > 1e-5
  )
    throw Error('The selected end cannot be levelled without changing the join.');
  return {
    after,
    fixed,
    gap,
    apply() {
      history.check();
      apply();
    },
  };
}
