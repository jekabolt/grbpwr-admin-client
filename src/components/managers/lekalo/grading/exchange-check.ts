import type { PieceSizeSpec } from 'lib/pattern-import/types';
import { dist } from 'lib/grade-map/geom';
import { polylineLength } from 'lib/pattern-import/write/geom';
import { outlineDistance } from './outline-distance';
import type { GradeArtwork, ShirtPoint } from '../fixture';

type Ring = readonly ShirtPoint[];
type Offset = { dx: number; dy: number };
type Feature = { path: Ring; closed?: boolean; note?: string };
export type MarkDifference = { kind: string; original?: Feature; incoming?: Feature };
const tolerance = 0.05;

// Retain the unmatched drawings, in the coordinates of their own file.
// If several same-kind marks differ there is no stable identity to pair
// them by. Report each separately rather than zipping them in file order.
function record(out: MarkDifference[], kind: string, original: Feature[], incoming: Feature[]) {
  if (original.length === 1 && incoming.length === 1)
    out.push({ kind, original: original[0], incoming: incoming[0] });
  else {
    for (const mark of original) out.push({ kind, original: mark });
    for (const mark of incoming) out.push({ kind, incoming: mark });
  }
}

function sameLine(a: Ring, b: Ring, closed: boolean) {
  if (
    a.length < (closed ? 3 : 2) ||
    b.length < (closed ? 3 : 2) ||
    Math.abs(polylineLength(a, closed) - polylineLength(b, closed)) > tolerance
  )
    return false;
  return outlineDistance(a, b, tolerance, closed).within;
}

// Revision intake only updates cuts. Compare both sets of marks in the
// base registration, including the absence of a feature in either file.
export function changedArtwork(
  before: GradeArtwork | undefined,
  incoming: GradeArtwork | undefined,
  offset: Offset,
  drawings: MarkDifference[] = [],
) {
  const f = incoming?.features;
  const issues = checkConstruction(
    {
      notches: f?.notches ?? [],
      drills: f?.drills ?? [],
      internal: f?.internal ?? [],
      fold: f?.fold ?? null,
      grain: f?.grain ?? null,
      pointMarks: f?.pointMarks,
      textMarks: f?.textMarks,
    },
    offset,
    before,
    drawings,
  );
  const a = before?.sewing,
    b = incoming?.sewing;
  if (
    a && b
      ? !sameLine(
          a,
          b.map((p) => ({ x: p.x + offset.dx, y: p.y + offset.dy })),
          true,
        )
      : !!a !== !!b
  ) {
    issues.push('sewing line');
    drawings.push({
      kind: 'sewing line',
      original: a && { path: a, closed: true },
      incoming: b && { path: b, closed: true },
    });
  }
  return issues;
}

export function checkConstruction(
  size: Pick<
    PieceSizeSpec,
    'notches' | 'drills' | 'internal' | 'grain' | 'fold' | 'textMarks' | 'pointMarks'
  >,
  offset: Offset,
  art?: GradeArtwork,
  drawings?: MarkDifference[],
) {
  const issues: string[] = [];
  const place = (p: ShirtPoint) => ({ x: p.x + offset.dx, y: p.y + offset.dy });
  const near = (a: ShirtPoint, b: ShirtPoint) => dist(place(a), b) <= tolerance;
  const f = art?.features;
  function compare<T>(
    kind: string,
    expected: readonly T[],
    actual: readonly T[],
    same: (a: T, b: T) => boolean,
    feature: (item: T) => Feature,
  ) {
    if (!drawings && expected.length !== actual.length) {
      issues.push(kind);
      return;
    }
    const pool = actual.slice();
    const unmatched: T[] = [];
    for (const a of expected) {
      const index = pool.findIndex((b) => same(a, b));
      if (index < 0) unmatched.push(a);
      else pool.splice(index, 1);
    }
    if (!pool.length && !unmatched.length) return;
    issues.push(kind);
    if (drawings) record(drawings, kind, pool.map(feature), unmatched.map(feature));
  }
  compare(
    'notches',
    size.notches,
    f?.notches ?? [],
    (a, b) =>
      near(a.at, b.at) &&
      near(a.seg[1], b.seg[1]) &&
      a.authoredGroup?.shape === b.authoredGroup?.shape &&
      a.authoredGroup?.index === b.authoredGroup?.index,
    (n) => ({ path: [n.at, n.seg[1]], note: n.authoredGroup?.shape }),
  );
  compare(
    'drills',
    size.drills,
    f?.drills ?? [],
    (a, b) =>
      near(a.at, b.at) &&
      (a.form ?? 'square') === (b.form ?? 'square') &&
      (a.form !== 'circle' || Math.abs((a.sizeMm ?? 0) - (b.sizeMm ?? 0)) < tolerance),
    (d) => ({
      path: [d.at],
      note: (d.form ?? 'square') + (d.sizeMm ? ' · ' + d.sizeMm + ' mm' : ''),
    }),
  );
  compare(
    'internal lines',
    size.internal,
    f?.internal ?? [],
    (a, b) => a.closed === b.closed && sameLine(a.pts.map(place), b.pts, a.closed),
    (m) => ({ path: m.pts, closed: m.closed, note: m.label }),
  );
  const segment = (s: { a: ShirtPoint; b: ShirtPoint }) => ({ path: [s.a, s.b] });
  if (size.fold || drawings)
    compare(
      'fold',
      size.fold ? [size.fold] : [],
      f?.fold ? [f.fold] : [],
      (a, b) => sameLine([place(a.a), place(a.b)], [b.a, b.b], false),
      segment,
    );
  const axis = (a: ShirtPoint, b: ShirtPoint) => Math.atan2(b.y - a.y, b.x - a.x);
  if (size.grain || drawings)
    compare(
      'grain direction',
      size.grain ? [size.grain] : [],
      f?.grain ? [f.grain] : [],
      (a, b) => Math.abs(Math.sin(axis(a.a, a.b) - axis(b.a, b.b))) <= 0.001,
      segment,
    );
  compare(
    'text',
    size.textMarks ?? [],
    f?.textMarks ?? [],
    (a, b) => near(a.at, b.at) && a.text === b.text,
    (m) => ({ path: [m.at], note: m.text }),
  );
  compare(
    'points',
    size.pointMarks ?? [],
    f?.pointMarks ?? [],
    (a, b) => near(a.at, b.at) && a.kind === b.kind,
    (m) => ({ path: [m.at], note: m.kind }),
  );
  return issues;
}
