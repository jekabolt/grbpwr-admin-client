import { foldsFromWire } from 'lib/folds/wire';
import { resolveFolds } from 'lib/folds/resolve';
import { fromUV } from 'lib/folds/geom';
import { sideOf } from 'lib/folds/folded';
import { coincidentGroups } from 'lib/folds/coincide';
import { frameOf } from 'lib/seams/frame';
import { sameRunLen } from 'lib/seams/resolve';
import type { AnchorHit } from 'lib/seams/types';
import type { Pt2 } from 'lib/assembly-skeleton/types';
import type { ShirtFixture } from './fixture';
import type { LayerCard } from './sheet-layers';
import { toPieceFraction, type PatternMark } from './pattern-marks';
import { sewingRun, type resolveSheetRuns } from './sheet-runs';

type Runs = ReturnType<typeof resolveSheetRuns>;
type Panel = ShirtFixture['pieces'][number];

type InnerLine = { closed?: boolean; pts: readonly { x: number; y: number }[] };

// Require the entire DXF line on this size. Neither a nearby notch, a
// short line along the same axis nor two coincident candidates suffice.
export function exactFoldAxis(lines: readonly InnerLine[], a: Pt2, b: Pt2) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  const precision = 0.001; // millimetres
  if (!(length > precision)) return;
  const near = (p: InnerLine['pts'][number], q: Pt2) =>
    Math.hypot(p.x - q[0], p.y - q[1]) <= precision;
  const candidates = lines.filter(({ closed, pts }) => {
    if (closed || pts.length < 2) return false;
    const reverse = near(pts[0]!, b);
    if (!near(pts[0]!, reverse ? b : a) || !near(pts.at(-1)!, reverse ? a : b)) return false;
    let last = -Infinity;
    for (const p of pts) {
      const x = p.x - a[0],
        y = p.y - a[1];
      const along = ((dx * x + dy * y) / length) * (reverse ? -1 : 1);
      if (!(Math.abs(x * dy - y * dx) <= precision * length && along >= last)) return false;
      last = along;
    }
    return true;
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

type Axis = { a: Readonly<Pt2>; b: Readonly<Pt2>; side: 1 | -1 };

// A simultaneous set of pre-folds is evaluated in material coordinates.
// On each side of the fixed strip, an outer turn inherits the frame of the
// turn nearer that strip. Preserve the slots of the two independent sides.
export function turnTraversal<T extends Axis>(axes: readonly T[]) {
  const first = axes[0];
  if (!first) return [];
  const dx = first.b[0] - first.a[0],
    dy = first.b[1] - first.a[1];
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const offset = (p: Readonly<Pt2>) =>
    ((p[1] - first.a[1]) * dx - (p[0] - first.a[0]) * dy) / length;
  const sides: [T[], T[]] = [[], []];
  const slots: number[] = [];
  for (const axis of axes) {
    const along = (axis.b[0] - axis.a[0]) * dx + (axis.b[1] - axis.a[1]) * dy;
    if (!along || Math.abs(offset(axis.a) - offset(axis.b)) > 0.001) return;
    const slot = along * axis.side > 0 ? 1 : 0;
    slots.push(slot);
    sides[slot].push(axis);
  }
  const [left, right] = sides;
  left.sort((a, b) => offset(b.a) - offset(a.a));
  right.sort((a, b) => offset(a.a) - offset(b.a));
  const sorted = [...left].reverse().concat(right);
  if (sorted.some((axis, i) => i > 0 && offset(axis.a) - offset(sorted[i - 1]!.a) <= 0.001)) return;
  return slots.map((slot) => sides[slot]!.shift()!);
}

export function sheetFolds(
  card: LayerCard,
  byLine: Map<string, Panel>,
  runs: Runs,
  internal: (pieceId: string) => readonly InnerLine[],
) {
  const { folds } = foldsFromWire(card.pieceFolds?.map((row) => ({ ...row, note: '' })));
  const requested = new Set(card.verifyFoldKeys);
  const candidates = folds.map((row) =>
    row.stale && row.edge && requested.has(row.foldKey) ? { ...row, stale: false } : row,
  );
  const resolved = resolveFolds(candidates, [...runs.byKey.values()], { grainDeg: runs.grainDeg });
  const frame = (key: string) => frameOf(runs.byKey.get(key)!, runs.grainDeg.get(key));
  // An ordered set of turns on one panel must survive as a unit.
  const checked = new Set<string>();
  const traversal = new Map<string, number>();
  for (const [key, piece] of byLine) {
    const rows = card.pieceFolds?.filter((row) => row.pieceLineKey === key);
    if (!rows?.some((row) => row.stale && requested.has(row.foldKey)) || !runs.byKey.has(key))
      continue;
    const axes = frame(key),
      lines = internal(piece.pieceId);
    const used = new Set<InnerLine>();
    if (new Set(rows.map((r) => r.foldKey)).size !== rows.length) continue;
    const members: (Axis & { id: string; seq: number })[] = [];
    if (
      !rows.every((row) => {
        const fold = resolved.folds[key]?.find((f) => f.seq === row.seq);
        if (
          !fold ||
          !resolved.via[row.foldKey] ||
          (fold.kind !== 'inward' && fold.kind !== 'outward')
        )
          return false;
        const a = fromUV(axes, fold.a),
          b = fromUV(axes, fold.b);
        const match = exactFoldAxis(lines, a, b);
        if (!match || used.has(match)) return false;
        used.add(match);
        members.push({
          a,
          b,
          side: sideOf(a, b, fromUV(axes, fold.flipAt)),
          id: row.foldKey,
          seq: row.seq,
        });
        return true;
      })
    )
      continue;
    const steps = card.operations.filter((op) => members.some((f) => op.foldKeys?.includes(f.id)));
    if (steps.length !== 1 || !members.every((f) => steps[0]!.foldKeys!.includes(f.id))) continue;
    const order = turnTraversal(members.sort((a, b) => a.seq - b.seq));
    if (!order) continue;
    checked.add(key);
    order.forEach((f, index) => traversal.set(f.id, index));
  }
  const marks: PatternMark[] = [];
  const active = folds.flatMap((row) => {
    if (row.stale && !(requested.has(row.foldKey) && row.edge && checked.has(row.pieceKey)))
      return [];
    const piece = byLine.get(row.pieceKey);
    const fold = resolved.folds[row.pieceKey]?.find((f) => f.seq === row.seq);
    if (
      !piece ||
      !fold ||
      !resolved.via[row.foldKey] ||
      (fold.kind !== 'inward' && fold.kind !== 'outward')
    )
      return [];
    const axes = frame(row.pieceKey);
    const a = fromUV(axes, fold.a),
      b = fromUV(axes, fold.b);
    const side = sideOf(a, b, fromUV(axes, fold.flipAt));
    marks.push({
      id: row.foldKey,
      pieceId: piece.pieceId,
      mode: 'line',
      text: 'pre-fold',
      guideline: true,
      foldGuide: true,
      points: [a, b].map(([x, y]) => toPieceFraction(piece, { x, y })),
      clothFold: {
        preFold: true,
        beforeSewing: true,
        angle: 180,
        side,
        toward: fold.kind === 'inward' ? 'inside' : 'outside',
        pressWeight: 1,
      },
    });
    return [{ ...row, line: [fold.a, fold.b] as typeof row.line }];
  });

  // Only arrange the newly imported marks. Keep the saved operation
  // sequence, fold metadata and any manually edited marks untouched.
  for (const key of checked) {
    const piece = byLine.get(key)!;
    const slots = marks.flatMap((m, i) => (m.pieceId === piece.pieceId ? [i] : []));
    const order = slots
      .map((i) => marks[i]!)
      .sort((a, b) => traversal.get(a.id)! - traversal.get(b.id)!);
    slots.forEach((slot, i) => {
      marks[slot] = order[i]!;
    });
  }

  // Two opposite edges of a folded panel can be sewn to a single edge.
  // The card editor counts these only once in the length of the seam.
  function stacked(key: string, side: readonly AnchorHit[], mate: readonly AnchorHit[]) {
    if (side.length !== 2 || mate.length !== 1 || !active.length) return false;
    const step = card.operations.find((o) => o.seamKeys?.includes(key));
    if (!step) return false;
    const before = active.filter((f) =>
      card.operations.some(
        (o) => o.foldKeys?.includes(f.foldKey) && o.operationNumber < step.operationNumber,
      ),
    );
    if (!before.length) return false;
    const parts = side.map((hit, i) => {
      const piece = hit.anchor.piece;
      const pts =
        sewingRun(runs.byKey.get(piece)!, hit, false)?.map(({ x, y }): Pt2 => [x, y]) ?? [];
      return { id: String(i), piece, pts, lenMm: hit.lenMm };
    });
    if (!parts.every((p) => p.pts.length > 1 && sameRunLen(p.lenMm, mate[0]!.lenMm))) return false;
    return coincidentGroups(parts, before, frame).length === 1;
  }
  return { marks, stacked };
}
