import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { contactFrame, prepareWalk } from './desk-align';
import { seamWalkContact } from './seam-walk';
import { walkAlignment } from './walk-pattern-geometry';
import {
  editablePath,
  lineControls,
  tangents,
  sub,
  vector,
  add,
  closed,
} from './internal-geometry';
import { newLine } from './internal-model';
import { penVectors } from './internal-pen';
import type { PatternMark } from './pattern-marks';

// Use the same notch intervals and sewing direction as Walk. A single isometry
// keeps the drawn line and all of its handles in millimetres on the other piece.
export function seamTransfer(f: ShirtFixture, m: PatternMark, seamId: string, anchor = 0) {
  if (
    m.linkedMirror ||
    m.stationPair ||
    !['line', 'polygon', 'curve', 'ellipse', 'rectangle'].includes(m.mode)
  )
    throw Error('Choose a path.');
  const source = editablePath(f, m);
  const pts = lineControls(f, source);
  const q = pts[anchor];
  if (!q) throw Error('Select a point for alignment.');
  const plan = prepareWalk(f, seamId);
  if (plan.status !== 'ready' || plan.staleEase)
    throw Error('Review the seam and its ease in Walk.');
  const hits = plan.sections
    .flatMap((section) =>
      (['a', 'b'] as const).flatMap((side) => {
        const runs = section[side],
          start = runs[0]?.stations[0]?.arcMm,
          end = runs.at(-1)?.stations.at(-1)?.arcMm;
        if (start === undefined || end === undefined || end <= start) return [];
        return runs
          .filter((run) => run.pieceId === m.pieceId)
          .flatMap((run) =>
            run.stations.slice(1).flatMap((b, i) => {
              const a = run.stations[i]!,
                v = sub(b.pointMm, a.pointMm),
                w = sub(q, a.pointMm);
              const len = v.x * v.x + v.y * v.y;
              if (len < 1e-10) return [];
              const t = Math.max(0, Math.min(1, (v.x * w.x + v.y * w.y) / len));
              const arc = a.arcMm + (b.arcMm - a.arcMm) * t;
              const ratio = Math.max(0, Math.min(1, (arc - start) / (end - start)));
              const first = seamWalkContact(runs, ratio);
              const second = seamWalkContact(section[side === 'a' ? 'b' : 'a'], ratio);
              if (
                !first ||
                !second ||
                first.run.pieceId !== m.pieceId ||
                second.run.pieceId === m.pieceId
              )
                return [];
              return [{ first, second, gap: dist(first.at, q) }];
            }),
          );
      }),
    )
    .sort((a, b) => a.gap - b.gap);
  const hit = hits[0];
  if (!hit) throw Error('The seam has no matching section on this piece.');
  if (
    hits.some(
      (h) => Math.abs(h.gap - hit.gap) < 1e-5 && h.second.run.pieceId !== hit.second.run.pieceId,
    )
  )
    throw Error('Pick a point away from the join between pieces.');
  const a = contactFrame(f, hit.first),
    b = contactFrame(f, hit.second);
  const { movePoint } = walkAlignment(a.at, a.tangent, b.at, b.tangent, a.side !== b.side);
  const before = f.pieces.find((p) => p.pieceId === m.pieceId)!,
    after = f.pieces.find((p) => p.pieceId === b.id)!;
  const { incoming, outgoing } = tangents(source);
  const grip = (v: Point | null | undefined) =>
    v ? sub(movePoint(add(a.at, vector(before, v, true))), b.at) : undefined;
  const transformed = pts.map(movePoint);
  const copy: PatternMark = {
    ...newLine(after, transformed, closed(m) ? 'polygon' : 'line'),
    ...penVectors(
      after,
      pts.map((_, i) => ({ incoming: grip(incoming[i]), outgoing: grip(outgoing[i]) })),
    ),
    stitchMm: m.stitchMm,
    guideline: m.guideline,
  };
  return { copy, gap: hit.gap, from: a.at, to: b.at };
}
