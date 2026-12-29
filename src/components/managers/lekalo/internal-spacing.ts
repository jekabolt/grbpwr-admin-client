import { pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture } from './fixture';
import { markPath, canReferencePatternLine, type PatternMark } from './pattern-marks';
import { rowAlong, type Item, newLine } from './internal-model';
import { bind } from './internal-geometry';

export type Row = ReturnType<typeof rowAlong>;
export type Track = { line: PatternMark; row: Row; reverse: boolean };

export function rowsOnPiece(f: ShirtFixture, items: Item[]) {
  const drills = items.filter((o) => o.mark.mode === 'drill' && !o.lock);
  if (!drills.length) return [];
  return items
    .filter((o) => !o.lock && canReferencePatternLine(o.mark))
    .map((o) => ({ line: o.mark, row: rowAlong(f, o.mark, drills) }))
    .filter((t) => t.row.length > 1);
}
export function measuredTrack(f: ShirtFixture, t: Track) {
  const points = markPath(f, t.line);
  const path = pathOf(t.reverse ? [...points].reverse() : points, false);
  if (!path) throw Error('Choose a line with a measurable length.');
  const row = t.reverse ? [...t.row].reverse() : t.row;
  return { ...t, path, row, stations: row.map((r) => (t.reverse ? path.total - r.mm : r.mm)) };
}
export type Measured = ReturnType<typeof measuredTrack>;
export function evenSpacing(first: number, last: number, count: number) {
  if (!Number.isInteger(count) || count < 2 || count > 256) return [];
  return Array.from({ length: count }, (_, i) => first + ((last - first) * i) / (count - 1));
}
export function rowError(mm: number[], length: number) {
  if (mm.length < 2 || mm.some((x) => !Number.isFinite(x)))
    return 'Enter a spacing and at least two marks.';
  if (mm[0]! < 0) return 'First mark is before the start.';
  for (let i = 1; i < mm.length; i++)
    if (mm[i]! - mm[i - 1]! < 0.01) return 'Marks must stay in order.';
  if (mm.at(-1)! > length + 1e-6)
    return 'Last mark exceeds the line by ' + (mm.at(-1)! - length).toFixed(1) + ' mm.';
}
export function applySpacing(f: ShirtFixture, t: Measured, mm: number[]) {
  const error = rowError(mm, t.path.total);
  if (error) throw Error(error);
  if (t.row.length >= 2 && mm.length !== t.row.length)
    throw Error('The number of marks has changed.');
  const piece = f.pieces.find((p) => p.pieceId === t.line.pieceId)!;
  return [
    t.line,
    ...mm.map((value, i) =>
      bind(t.row.length >= 2 ? t.row[i]!.mark : newLine(piece, [t.path.pts[0]!], 'drill'), {
        index: 0,
        station: { unit: 'mm', value: Math.min(t.path.total, value) },
        offsetMm: 0,
        fromEnd: t.reverse || undefined,
        reference: { kind: 'mark', markId: t.line.id },
      }),
    ),
  ];
}
export function moveStation(stations: number[], index: number, value: number) {
  if (index === 0 || index === stations.length - 1)
    return evenSpacing(
      index === 0 ? value : stations[0]!,
      index === 0 ? stations.at(-1)! : value,
      stations.length,
    );
  return stations.map((x, i) => (i === index ? value : x));
}
