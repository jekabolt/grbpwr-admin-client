import { v4 as uuid } from 'uuid';
import { bboxOf, pointInRing, distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { shift, transformLine, unbind } from './internal-geometry';
import type { Item, Marks } from './internal-model';
import { markPath, patternReferences, type PatternMark } from './pattern-marks';

function crosses(a: Point, b: Point, c: Point, d: Point) {
  const side = (a: Point, b: Point, p: Point) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const overlap = (a: number, b: number, c: number, d: number) =>
    Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d));
  return (
    overlap(a.x, b.x, c.x, d.x) &&
    overlap(a.y, b.y, c.y, d.y) &&
    side(a, b, c) * side(a, b, d) <= 0 &&
    side(c, d, a) * side(c, d, b) <= 0
  );
}
export function inSelection(path: readonly Point[], stroke: readonly Point[], lasso: boolean) {
  if (!path.length || stroke.length < 2) return false;
  const a = stroke[0]!,
    b = stroke.at(-1)!;
  const inside = (q: Point) => (q.x - a.x) * (q.x - b.x) <= 0 && (q.y - a.y) * (q.y - b.y) <= 0;
  if (!lasso && a.x <= b.x) return path.every(inside);
  const ring = lasso ? stroke : [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  if (lasso && ring.length < 3) return false;
  return path.some(
    (q, i) =>
      (lasso ? pointInRing(q, ring) || distanceToPolyline(q, ring, true) < 1e-6 : inside(q)) ||
      (i > 0 && ring.some((r, j) => crosses(path[i - 1]!, q, r, ring[(j + 1) % ring.length]!))),
  );
}
export function expandSelection(items: Item[], ids: string[]) {
  const groups = new Set(
    items.flatMap((o) =>
      ids.includes(o.mark.id) && o.mark.selectionGroup ? [o.mark.selectionGroup] : [],
    ),
  );
  return [
    ...new Set([
      ...ids,
      ...items
        .filter((o) => !o.lock && o.mark.selectionGroup && groups.has(o.mark.selectionGroup))
        .map((o) => o.mark.id),
    ]),
  ];
}
export function movable(items: Item[]) {
  return items.map((o) => {
    if (o.lock) throw Error(o.lock);
    return o.mark;
  });
}
export function translateSelection(f: ShirtFixture, marks: Marks, delta: Point) {
  const ids = new Set(marks.map((m) => m.id));
  return marks.map((m) => {
    const refs = patternReferences(m);
    if (refs.length && refs.every((r) => r.kind === 'mark' && ids.has(r.markId))) {
      if (m.pointBindings?.some((b) => b.translate) || m.internalRecipe?.kind === 'topstitch')
        return m;
      // Bound nodes follow their parent. Free nodes must receive the translation once.
      const moved = shift(f, { ...m, pointBindings: undefined }, { kind: 'whole' }, delta);
      return { ...moved, pointBindings: m.pointBindings };
    }
    if (m.stationPair) throw Error('Move the paired row with Row spacing.');
    return shift(f, m, { kind: 'whole' }, delta);
  });
}
export function duplicateSelection(f: ShirtFixture, marks: Marks, delta: Point) {
  const ids = new Map(marks.map((m) => [m.id, uuid()]));
  // Include rows generated from the copied line, but do not clone external pair links.
  const children =
    f.authoredPatternMarks?.filter((m) => {
      const r = m.internalRecipe;
      return (
        r?.kind === 'topstitch' &&
        r.reference.kind === 'mark' &&
        ids.has(r.reference.markId) &&
        !ids.has(m.id)
      );
    }) ?? [];
  const groups = new Map<string, string>();
  function fresh(k: string) {
    if (!groups.has(k)) groups.set(k, uuid());
    return groups.get(k)!;
  }
  return [...marks, ...children].map((original) => {
    const r = original.internalRecipe;
    const common = {
      id: ids.get(original.id) ?? uuid(),
      internalSource: undefined,
      stationPair: undefined,
      selectionGroup: original.selectionGroup ? fresh(original.selectionGroup) : undefined,
    };
    if (r?.kind === 'topstitch' && r.reference.kind === 'mark' && ids.has(r.reference.markId))
      return {
        ...original,
        ...common,
        internalRecipe: {
          ...r,
          group: fresh(r.group),
          reference: { ...r.reference, markId: ids.get(r.reference.markId)! },
        },
      };
    const m = unbind(f, original);
    const moved = shift(f, { ...m, ...common }, { kind: 'whole' }, delta);
    const links = original.pointBindings?.flatMap((b) => {
      if (b.reference.kind !== 'mark' || !ids.has(b.reference.markId)) return [];
      const other = b.level?.reference;
      if (other && (other.kind !== 'mark' || !ids.has(other.markId))) return [];
      return [
        {
          ...b,
          reference: { ...b.reference, markId: ids.get(b.reference.markId)! },
          level:
            b.level && other?.kind === 'mark'
              ? { ...b.level, reference: { ...other, markId: ids.get(other.markId)! } }
              : undefined,
        },
      ];
    });
    return { ...moved, pointBindings: links?.length ? links : undefined };
  });
}
export type Arrange = 'min' | 'middle' | 'max' | 'space';
export function arrangeSelection(f: ShirtFixture, marks: Marks, axis: 'x' | 'y', how: Arrange) {
  if (marks.length < (how === 'space' ? 3 : 2)) throw Error('Select more objects.');
  if (marks.some((m) => patternReferences(m).length || m.stationPair))
    throw Error('Arrange free lines only. Anchored lines already follow their reference.');
  const spans = marks
    .map((m) => {
      const b = bboxOf(markPath(f, m));
      const lo = axis === 'x' ? b.minX : b.minY,
        hi = axis === 'x' ? b.maxX : b.maxY;
      return { m, lo, hi, width: hi - lo };
    })
    .sort((a, b) => a.lo - b.lo);
  const min = spans[0]!.lo,
    max = Math.max(...spans.map((s) => s.hi));
  const gap = (max - min - spans.reduce((n, s) => n + s.width, 0)) / (spans.length - 1);
  if (how === 'space' && gap < 0) throw Error('Make more space between the outer objects first.');
  let pos = min;
  return spans.map(({ m, lo, hi, width }) => {
    const d =
      how === 'min'
        ? min - lo
        : how === 'max'
          ? max - hi
          : how === 'middle'
            ? (max + min - lo - hi) / 2
            : pos - lo;
    pos += width + gap;
    return shift(f, m, { kind: 'whole' }, axis === 'x' ? { x: d, y: 0 } : { x: 0, y: d });
  });
}
export function selectionPivot(f: ShirtFixture, marks: Marks) {
  const b = bboxOf(marks.flatMap((m) => markPath(f, m)));
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}
export function transformSelection(
  f: ShirtFixture,
  marks: Marks,
  pivot: Point,
  angle: number,
  scale: number,
  mirror = false,
) {
  if (!Number.isFinite(angle) || !Number.isFinite(scale) || scale <= 0)
    throw Error('Enter a positive scale.');
  const changes = marks.map((m) => transformLine(f, m, angle, mirror, pivot, scale));
  if (mirror) {
    const ids = new Set(marks.map((m) => m.id));
    for (const m of f.authoredPatternMarks ?? []) {
      const r = m.internalRecipe;
      if (r?.kind === 'topstitch' && r.reference.kind === 'mark' && ids.has(r.reference.markId))
        changes.push({ ...m, internalRecipe: { ...r, distance: -r.distance } });
    }
  }
  return changes;
}
