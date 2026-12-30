import { v4 as uuidv4 } from 'uuid';
import type { ShirtFixture } from './fixture';
import {
  planSeamWalk,
  seamWalkContact,
  seamWalkPosition,
  seamWalkSliderPosition,
  type SeamWalkPlan,
} from './seam-walk';
import { dist, pointAt, project } from 'lib/grade-map/geom';
import type { HandPair } from './contour-session';
import { linePath, minus, normalAt, dot, plus, scale, type ShapeEdit } from './hand-geometry';
import { editableSeamSpan } from './contour-seam-span';
import { stitchStations } from './contour-stitch';
import { edgeLengthSpan } from './edge-length';

function checkedWalk(fixture: ShirtFixture, id: string) {
  const seam = fixture.seams.find((s) => s.id === id);
  if (!seam) throw new Error('The seam is missing.');
  const plan = planSeamWalk(fixture, seam);
  if (plan.status !== 'ready') throw new Error(plan.message);
  if (plan.staleEase || !plan.sections.length) throw new Error('Review the planned ease first.');
  return plan;
}

export function pairedNotch(plan: SeamWalkPlan, progress: number, seamId: string): HandPair {
  const { section, fraction } = seamWalkPosition(plan, seamWalkSliderPosition(plan, progress));
  if (plan.staleEase || section.easeMm !== undefined)
    throw new Error('Split the planned section ease in Walk before adding a pair.');
  if (Math.min(fraction, 1 - fraction) * Math.min(section.aMm, section.bMm) < 2)
    throw new Error('Place the pair at least 2 mm from a notch or end.');
  function mark(side: 'a' | 'b') {
    const contact = seamWalkContact(section[side], fraction);
    if (!contact) throw new Error('Select a position on both edges.');
    return {
      pieceId: contact.run.pieceId,
      operation: { kind: 'notch' as const, id: uuidv4(), at: contact.at },
    };
  }
  const a = mark('a'),
    b = mark('b');
  if (a.pieceId === b.pieceId) throw new Error('Choose a seam between two pieces.');
  return { pieceId: a.pieceId, seamId, pair: [a, b] };
}

// Work in the seam's sewing order, even when either DXF boundary is reversed.
// Paired sculpting is explicit and restricted to a verified one-to-one run.
export function pairedRun(fixture: ShirtFixture, seamId: string, id: string) {
  const seam = fixture.seams.find((s) => s.id === seamId);
  if (
    !seam ||
    seam.sideATail?.length ||
    seam.sideBTail?.length ||
    seam.zipper ||
    seam.equalLength ||
    seam.foldPly ||
    seam.joinedPlyOf
  )
    return;
  const side = (isA: boolean) => {
    const edge = isA ? seam.sideA : seam.sideB;
    const piece = fixture.pieces.find((p) => p.pieceId === edge.pieceId);
    const span = editableSeamSpan(fixture, seam, edge, isA);
    if (!piece || !span) return;
    const sew = stitchStations(fixture, piece);
    const stations = edgeLengthSpan(sew ?? piece.contours[0].vertices, span.start, span.end);
    if (!stations) return;
    return {
      ...span,
      pieceId: piece.pieceId,
      sewing: !!sew,
      path: linePath(stations.map((v) => v.pointMm)),
    };
  };
  const a = side(seam.sideA.pieceId === id),
    b = side(seam.sideA.pieceId !== id);
  if (!a || !b || a.pieceId !== id || b.pieceId === id) return;
  const plan = checkedWalk(fixture, seamId);
  const stops = plan.sections.reduce<[number, number][]>(
    (out, s) => {
      const [x, y] = out.at(-1)!;
      out.push([x + (a.isA ? s.aMm : s.bMm), y + (a.isA ? s.bMm : s.aMm)]);
      return out;
    },
    [[0, 0]],
  );
  // Use the same notch intervals in both directions. The peer must not
  // be resampled outside the two pins, especially on a dense imported curve.
  const convert = (value: number, inverse: boolean) => {
    const from = inverse ? a : b,
      to = inverse ? b : a;
    const i = inverse ? 0 : 1,
      j = inverse ? 1 : 0;
    const total = stops.at(-1)!;
    const pos =
      Math.max(
        0,
        Math.min(1, from.reverse ? 1 - value / from.path.total : value / from.path.total),
      ) * total[i];
    const end = Math.max(
      1,
      stops.findIndex((stop) => stop[i] >= pos),
    );
    const u = stops[end - 1]!,
      v = stops[end]!;
    const t = (pos - u[i]) / (v[i] - u[i] || 1);
    const f = (u[j] + (v[j] - u[j]) * t) / total[j];
    return to.path.total * (to.reverse ? 1 - f : f);
  };
  const map = (s: number) => convert(s, false);
  const inverse = (s: number) => convert(s, true);
  return { a, b, map, inverse, seamId };
}

export function pairedBend(
  pair: NonNullable<ReturnType<typeof pairedRun>>,
  edit: ShapeEdit,
): HandPair {
  const { a, b, map, seamId } = pair;
  if (edit.start !== a.start || edit.end !== a.end || edit.sewing !== a.sewing)
    throw new Error('Choose the linked edge.');
  const drawn = linePath(edit.points);
  const left = pair.inverse(edit.lo),
    right = pair.inverse(edit.hi);
  const lo = Math.min(left, right),
    hi = Math.max(left, right);
  if (hi - lo < 0.5) throw new Error('Move the pins farther apart on the linked edge.');
  const samples = new Set(b.path.cum.filter((s) => s > lo && s < hi));
  for (let i = 1; i < 128; i++) samples.add(lo + ((hi - lo) * i) / 128);
  const points = [lo, ...[...samples].sort((x, y) => x - y), hi].map((s) => {
    const v = map(s);
    const base = pointAt(b.path, s);
    if (s === lo || s === hi || v <= edit.lo || v >= edit.hi) return base;
    const pulled = pointAt(drawn, ((v - edit.lo) / (edit.hi - edit.lo)) * drawn.total);
    const displacement = dot(minus(pulled, pointAt(a.path, v)), normalAt(a.path, v));
    return plus(
      base,
      scale(normalAt(b.path, s), displacement * (a.reverse === b.reverse ? 1 : -1)),
    );
  });
  const second: ShapeEdit = {
    kind: 'reshape',
    sewing: b.sewing,
    start: b.start,
    end: b.end,
    lo,
    hi,
    seed: uuidv4(),
    points,
  };
  return {
    pieceId: a.pieceId,
    seamId,
    pair: [
      { pieceId: a.pieceId, operation: edit },
      { pieceId: b.pieceId, operation: second },
    ],
  };
}

export function verifyHandPair(before: ShirtFixture, after: ShirtFixture, step: HandPair) {
  const source = checkedWalk(before, step.seamId),
    next = checkedWalk(after, step.seamId);
  const notch = step.pair[0].operation.kind === 'notch';
  if (next.sections.length !== source.sections.length + (notch ? 1 : 0))
    throw new Error('Notch pairs could not be verified. Move away from the seam ends.');
  if (notch) {
    const expected = step.pair.map((s) =>
      s.operation.kind === 'notch' ? s.operation.at : undefined,
    );
    const found = next.stops.some(
      (s) =>
        s.notch &&
        [s.notch.a, s.notch.b].every((n, i) => {
          if (n.pieceId !== step.pair[i]!.pieceId) return false;
          const p = expected[i]!;
          const section = next.sections[next.stops.indexOf(s) - 1];
          const run = section?.[i ? 'b' : 'a'];
          const actual = run && seamWalkContact(run, 1);
          return actual && dist(actual.at, p) < 1;
        }),
    );
    if (!found)
      throw new Error('The projected notches moved. Choose a clearer position on both edges.');
  } else {
    for (const side of step.pair) {
      const op = side.operation;
      if (op.kind !== 'reshape') throw new Error('Check both curve changes.');
      verifyReshape(before, after, side.pieceId, op);
    }
  }
}

export function verifyReshape(
  before: ShirtFixture,
  after: ShirtFixture,
  id: string,
  op: ShapeEdit,
) {
  const read = (fixture: ShirtFixture) => {
    const piece = fixture.pieces.find((p) => p.pieceId === id);
    const ring = piece && (op.sewing ? stitchStations(fixture, piece) : piece.contours[0].vertices);
    const span = ring && edgeLengthSpan(ring, op.start, op.end);
    if (!span) throw new Error('The selected edge has changed.');
    return linePath(span.map((s) => s.pointMm));
  };
  const path = read(after);
  if (op.keepLength && Math.abs(path.total - read(before).total) > 0.1)
    throw new Error('The rebuilt edge would change its locked length.');
  if ([op.points[0]!, op.points.at(-1)!].some((p) => project(path, p).d > 0.1))
    throw new Error('A constraint moved a pin. Choose a different section.');
  if (op.points.some((p) => project(path, p).d > 0.25))
    throw new Error('A constraint changed the drawn line. Check the linked edge.');
}
