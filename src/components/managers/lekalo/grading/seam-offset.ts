import { armholeFrames, verifyDepth, type ArmholeFrame } from './armhole-depth';
import { moveStations } from '../contour-geometry';
import assembly from '../assembly.json';
import { readShirtChest } from '../chest-adjustment';
import { dist } from 'lib/grade-map/geom';
import { contourDependencies } from '../contour-dependencies';
import { editableSeamSpan } from '../contour-seam-span';
import { offsetRun } from '../contour-relative';
import type { ContourPlan } from '../contour-review';
import { stitchStations } from '../contour-stitch';
import { edgeLengthSpan } from '../edge-length';
import type { ShirtFixture } from '../fixture';
import { seamChains } from '../seam-chain';
import { shirtSeamCheckGeometry, shirtUnverifiedStitchPieces } from '../sewing';
import { checkShirtSize, type readShirtSizeState } from '../size-range';
import { previewContourOffset } from './contour-preview';
import { seamChanges } from './seam-report';
import type { SeamLengthUnit } from '../seam-length-check';
import { oppositeGuide, type EdgePosition } from './edge-position';

export type SizeDocument = ReturnType<typeof readShirtSizeState>;
// Re-evaluate the whole draft against its original assembly, including
// after Keep step or Resume. A blank limit must not restore the 3 mm default.
export function offsetChecks(
  source: ShirtFixture,
  draft: Pick<SizePreview, 'seams'> & { candidate: ShirtFixture },
  unit: SeamLengthUnit,
  limit?: number,
) {
  const prior = draft.seams.rows[0]?.report;
  if (prior && prior.unit === unit && prior.limit === limit) return draft.seams;
  return seamChanges(
    checkShirtSize(draft.candidate, unit, limit ?? NaN),
    checkShirtSize(source, unit, limit ?? NaN),
    [],
  );
}
export type SizePreview = NonNullable<ReturnType<typeof previewContourOffset>>;
export type BeginOffset = (
  fixture: ShirtFixture,
  piece: string,
  doc?: SizeDocument,
) =>
  | { root: ContourPlan; check?: () => void }
  | {
      doc: SizeDocument;
      locked?: ReadonlySet<string>;
      save: (piece: string, preview: SizePreview) => void;
    };
type Line = 'cut' | 'stitch';

export function seamEdges(fixture: ShirtFixture, id: string) {
  const matches = fixture.seams.filter((s) => s.id === id);
  const seam = matches[0];
  if (matches.length !== 1 || !seam || shirtUnverifiedStitchPieces(fixture, seam).length)
    throw Error('Reopen the seam to check its stitching.');
  const chains = seamChains(seam);
  const current = shirtSeamCheckGeometry(fixture, seam);
  if (!current || chains.some((c) => c.length !== 1) || current.sides.some((c) => c.length !== 1))
    throw Error('Select a single continuous seam before moving an edge.');
  return chains.map(([side], index) => {
    const piece = fixture.pieces.find((p) => p.pieceId === side.pieceId);
    if (!piece || side.trim?.some(Boolean) || side.contourId !== piece.contours[0].contourId)
      throw Error('Choose a complete edge between two corners.');
    const ring = piece.contours[0].vertices;
    const cut = edgeLengthSpan(ring, side.vertexIds[0], side.vertexIds.at(-1)!);
    if (
      !cut ||
      cut.length !== side.vertexIds.length ||
      cut.length !== side.samples.length ||
      cut.some(
        (v, i) => v.vertexId !== side.vertexIds[i] || dist(v.pointMm, side.samples[i]) > 1e-5,
      )
    )
      throw Error('The saved cut no longer matches this seam.');
    const sew = stitchStations(fixture, piece);
    const span = sew && editableSeamSpan(fixture, seam, side, index === 0);
    // Contour's manual picker may snap a fractional end to a nearby corner.
    // Automatic selection must have two real, coincident endpoints.
    const run =
      sew && span && 'error' in span && span.error < 1e-5
        ? edgeLengthSpan(sew, span.start, span.end)
        : undefined;
    const path = current.sides[index][0].samples;
    const stitch =
      run &&
      [path, [...path].reverse()].some(
        (pts) =>
          dist(pts[0], run[0].pointMm) < 1e-5 && dist(pts.at(-1)!, run.at(-1)!.pointMm) < 1e-5,
      )
        ? run
        : undefined;
    return { piece: piece.pieceId, cut, stitch, path, length: current.lengths[index] };
  });
}

export function previewSeamOffset(
  session: ReturnType<BeginOffset>,
  id: string,
  side: number,
  line: Line,
  mm: number,
  blend = 0,
  depth?: ArmholeFrame['panels'][number],
  positions?: EdgePosition[],
) {
  if (!Number.isFinite(blend) || blend < 0) throw Error('Check the blend length.');
  const reach = { before: blend, after: blend };
  const source = 'root' in session ? session.root.candidate : session.doc.fixture;
  const size = source.projection.sizeToken;
  const before = seamEdges(source, id);
  const edge = before[side];
  const run = edge?.[line];
  if (!Number.isFinite(mm) || !mm || !run) throw Error('Check the selected edge and distance.');
  const piece = edge.piece;
  if (
    depth &&
    (depth.piece !== piece ||
      line !== 'stitch' ||
      !run.some((v) => v.vertexId === depth.station.vertexId))
  )
    throw Error('Choose the underarm point on this seam.');
  const vertices = depth ? [depth.station.vertexId] : run.map((v) => v.vertexId);
  const pointShift = depth ? { x: mm * depth.axis.x, y: mm * depth.axis.y } : undefined;
  if ('root' in session ? session.root.edits?.[piece]?.lockMovement : session.locked?.has(piece))
    throw Error('Unlock this piece first.');
  let next: ReturnType<BeginOffset>;
  let candidate: ShirtFixture;
  let apply: () => void;
  let seams: SizePreview['seams'];
  if ('root' in session) {
    const part = source.pieces.find((p) => p.pieceId === piece)!;
    const stations = line === 'cut' ? part.contours[0].vertices : stitchStations(source, part);
    if (!stations || !session.root.propose) throw Error('Reopen the contour editor.');
    const move = pointShift
      ? moveStations(stations, vertices, pointShift, reach)
      : offsetRun(stations, vertices, mm, reach);
    const plan = session.root.propose(piece, { move, preserveDrawing: true, positions });
    next = { ...session, root: plan };
    candidate = plan.candidate;
    apply = () => {
      session.check?.();
      plan.apply();
    };
    seams = seamChanges(checkShirtSize(candidate), checkShirtSize(source), []);
  } else {
    const plan = previewContourOffset(session.doc, {
      size,
      piece,
      line,
      vertices,
      mm,
      reach,
      pointShift,
      positions,
    })!;
    next = {
      ...session,
      doc: { ...session.doc, fixture: plan.fixture, edits: plan.edits, marks: plan.marks },
    };
    candidate = plan.fixture;
    seams = plan.seams;
    apply = () => session.save(piece, plan);
  }
  const problem = contourDependencies(source, candidate).find((c) => c.blocked);
  if (problem) throw Error(problem.label);
  const after = seamEdges(candidate, id);
  for (const entry of positions ?? []) {
    if (!entry.opposite) continue;
    const pair = oppositeGuide(after[side], entry.before.reference);
    if (!pair || pair.from !== entry.opposite.from || pair.to !== entry.opposite.to)
      throw Error('The cut or stitching changed. Select the seam again.');
  }
  const changed = after[side]?.[line];
  if (
    seams.lost.length ||
    !changed ||
    changed.length !== run.length ||
    changed.some((v, i) => v.vertexId !== run[i].vertexId) ||
    after.some((item, i) => item.piece !== before[i].piece)
  )
    throw Error('The seam end would shift. Blend the ends or reduce the distance.');
  if (line === 'cut' && Math.abs(after[side].length - edge.length) > 1e-5 && edge.stitch)
    throw Error('The stitching would move with this cut.');
  return { candidate, after, apply, seams, next };
}

export type EdgeCommand = {
  side: number;
  line: Line;
  mm: number;
  blend?: number;
  keepChest?: boolean;
  depth?: boolean;
  positions?: EdgePosition[];
};

export function sideChest(fixture: ShirtFixture, id: string) {
  const side = assembly.patternViews.sideSeams.indexOf(id);
  if (side < 0) return;
  try {
    const { frames } = readShirtChest(fixture);
    const seam = fixture.seams.find((s) => s.id === id);
    const front = frames[side],
      back = frames[2];
    const other = frames[1 - side];
    if (!front || !other || !seam || front.pieceId === back.pieceId) return;
    const ids = [seam.sideA.pieceId, seam.sideB.pieceId];
    if (!ids.includes(front.pieceId) || !ids.includes(back.pieceId)) return;
    const full = front.width + back.width + other.width;
    if (!Number.isFinite(full)) return;
    return {
      full,
      other: other.width,
      front: front.width,
      back: back.width,
      frontId: front.pieceId,
    };
  } catch {
    return;
  }
}

// An offset is normal to the selected edge, while chest width is measured
// across the garment. Rebuild and remeasure the mate, never assume equal mm.
function transferChest(
  source: ShirtFixture,
  first: ReturnType<typeof previewSeamOffset>,
  id: string,
  step: EdgeCommand,
) {
  const initial = sideChest(source, id);
  const moved = sideChest(first.candidate, id);
  const side = 1 - step.side;
  if (step.line !== 'stitch' || !initial || !moved || !first.after[side]?.stitch)
    throw Error('Choose a side seam with two verified stitch lines.');
  const delta = moved.full - initial.full;
  if (delta * step.mm <= 0 || Math.abs(initial.other - moved.other) > 1e-5)
    throw Error('Check the chest direction and linked edges before moving this seam.');
  const selected = first.after[step.side].piece;
  const key = selected === initial.frontId ? 'front' : 'back';
  if (Math.abs(moved[key] - initial[key] - delta) > 1e-5)
    throw Error('The other edge is already moving. Check its links.');
  let mm = -step.mm;
  for (let i = 0; i < 4; i++) {
    const result = previewSeamOffset(first.next, id, side, 'stitch', mm, step.blend);
    const final = sideChest(result.candidate, id);
    if (
      !final ||
      Math.abs(initial.other - final.other) > 1e-5 ||
      Math.abs(moved[key] - final[key]) > 1e-5
    )
      break;
    const change = final.full - moved.full;
    if (change * delta >= 0) break;
    if (Math.abs(final.full - initial.full) < 0.004)
      return { result, mate: { side, line: 'stitch' as const, mm, blend: step.blend } };
    const next = mm * (-delta / change);
    if (!Number.isFinite(next) || Math.abs(next) > Math.abs(step.mm) * 2) break;
    mm = next;
  }
  throw Error('Cannot keep the chest circumference. Check both edges or reduce the move.');
}
export function offsetDraft(
  plan: ReturnType<BeginOffset>,
  id: string,
  steps: readonly EdgeCommand[],
  start: ReturnType<BeginOffset> = plan,
) {
  let current = start;
  let result: ReturnType<typeof previewSeamOffset> | undefined;
  const moves: EdgeCommand[] = [];
  for (const step of steps) {
    if (step.depth) {
      const source = 'root' in current ? current.root.candidate : current.doc.fixture;
      const before = armholeFrames(source, id, seamEdges(source, id));
      if (!before || step.keepChest || step.positions?.length || step.line !== 'stitch')
        throw Error('Review both armhole edges and the shoulder.');
      if (
        !step.blend ||
        step.blend <= Math.abs(step.mm) ||
        before.panels.some((p) => step.blend! >= p.length)
      )
        throw Error('Choose a blend longer than the move and shorter than both armhole sections.');
      for (const [side, p] of before.panels.entries()) {
        result = previewSeamOffset(current, id, side, 'stitch', step.mm, step.blend, p);
        current = result.next;
        moves.push({ ...step, side });
      }
      if (!result) throw Error('Missing armhole.');
      verifyDepth(before, armholeFrames(result.candidate, id, result.after), step.mm);
      continue;
    }
    result = previewSeamOffset(
      current,
      id,
      step.side,
      step.line,
      step.mm,
      step.blend,
      undefined,
      step.positions,
    );
    moves.push(step);
    if (step.keepChest) {
      const source = 'root' in current ? current.root.candidate : current.doc.fixture;
      const transfer = transferChest(source, result, id, step);
      result = transfer.result;
      moves.push(transfer.mate);
    }
    current = result.next;
  }
  if (result && (start !== plan || moves.length > 1)) {
    const original = 'root' in plan ? plan.root.candidate : plan.doc.fixture;
    result.seams = seamChanges(checkShirtSize(result.candidate), checkShirtSize(original), []);
  }
  return result && { ...result, moves };
}
