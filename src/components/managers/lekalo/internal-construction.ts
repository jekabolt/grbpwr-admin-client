import { v4 as uuid } from 'uuid';
import { dist } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { resolveFoldAxis } from './cloth-fold';
import { dartEdge, projectDart, shirtDartsSchema, type ShirtDart } from './darts';
import { add, bind, sub, times, type Piece } from './internal-geometry';
import { newLine, put, type Marks } from './internal-model';
import { type PatternMark, toPieceFraction, patternBindingReference } from './pattern-marks';
import { type PointLineReference, resolvePointLineBinding } from './point-line-binding';
import { pairStations } from './internal-pairs';
import { stitchOffset } from './internal-recipe';
import { shownPrecisionCut } from './precision-pattern-preview';

export type PickedLine = {
  pieceId: string;
  reference: PointLineReference;
  source?: PatternMark;
  fromEnd?: boolean;
};
export function materialize(marks: Marks, ...picked: PickedLine[]) {
  return put(
    marks,
    ...picked.flatMap((r) =>
      r.source && !marks.some((m) => m.id === r.source!.id) ? [r.source] : [],
    ),
  );
}
function station(f: ShirtFixture, r: PickedLine, mm: number, offsetMm = 0) {
  const ref = patternBindingReference(f, r.pieceId, r.reference);
  const rule = {
    index: 0,
    station: { unit: 'mm' as const, value: mm },
    offsetMm,
    reference: r.reference,
    fromEnd: r.fromEnd ? (true as const) : undefined,
  };
  const geometry = resolvePointLineBinding(ref, rule);
  if (!geometry) throw Error('Choose a distance that fits the selected line.');
  return { rule, geometry };
}
export function balancePair(f: ShirtFixture, first: PickedLine, second: PickedLine, mm: number) {
  if (first.pieceId === second.pieceId) throw Error('Choose the matching piece.');
  const make = (r: PickedLine) => {
    const p = f.pieces.find((o) => o.pieceId === r.pieceId)!;
    const { geometry, rule } = station(f, r, mm);
    return {
      ...bind(newLine(p, [geometry.target], 'drill'), rule),
      beginsOnEdge: true,
      placementKind: 'landmark' as const,
    };
  };
  return pairStations([make(first)], [make(second)], 'balance');
}

export function pocketShape(
  f: ShirtFixture,
  r: PickedLine,
  mm: number,
  offset: number,
  width: number,
  height: number,
  corner: number,
  angle: number,
): PatternMark {
  if (width <= 0 || height <= 0 || corner < 0 || corner > Math.min(width / 2, height))
    throw Error('Check pocket width, height and corner size.');
  const piece = f.pieces.find((p) => p.pieceId === r.pieceId)!;
  const { geometry, rule } = station(f, r, mm, offset);
  const a = (angle * Math.PI) / 180;
  const points = [
    [0, 0],
    [width, 0],
    ...(corner
      ? [
          [width, height - corner],
          [width - corner, height],
          [corner, height],
          [0, height - corner],
        ]
      : [
          [width, height],
          [0, height],
        ]),
  ]
    .filter(([x, y], i, all) => !i || all[i - 1]![0] !== x || all[i - 1]![1] !== y)
    .map(([x = 0, y = 0]) =>
      add(geometry.target, {
        x: x * Math.cos(a) + y * Math.sin(a),
        y: x * Math.sin(a) - y * Math.cos(a),
      }),
    );
  return {
    ...bind(newLine(piece, points, 'polygon'), { ...rule, translate: true }),
    internalRecipe: { kind: 'pocket', width, height, corner, angle },
  };
}

export function stitchRows(
  f: ShirtFixture,
  r: PickedLine,
  gap: number,
  pitch: number,
  rows: number,
  spacing: number,
  group = uuid(),
): PatternMark[] {
  if (!(pitch >= 1 && pitch <= 10)) throw Error('Use a stitch length from 1 to 10 mm.');
  if (!Number.isInteger(rows) || rows < 1 || rows > 8 || (rows > 1 && spacing <= 0))
    throw Error('Use 1–8 rows with positive spacing.');
  const p = f.pieces.find((o) => o.pieceId === r.pieceId)!;
  const points = patternBindingReference(f, p.pieceId, r.reference)?.points;
  if (!points) throw Error('Reference line unavailable.');
  return Array.from({ length: rows }, (_, order) => {
    const distance = gap + Math.sign(gap || 1) * order * spacing;
    const path = stitchOffset(points, distance);
    if (path.length < 2) throw Error('Offset crosses itself. Reduce the distance or change sides.');
    return {
      ...newLine(p, path, 'line'),
      stitchMm: pitch,
      internalRecipe: { kind: 'topstitch', distance, reference: r.reference, group, order },
    };
  });
}

export function knifePleat(
  f: ShirtFixture,
  piece: Piece,
  a: Point,
  b: Point,
  depth: number,
  side: 1 | -1,
  group = uuid(),
): PatternMark[] {
  if (dist(a, b) < 2 || depth <= 0) throw Error('Choose a longer axis and a positive depth.');
  const cut = shownPrecisionCut(f, piece);
  const v = sub(b, a),
    d = times({ x: -v.y, y: v.x }, (side * depth) / dist(a, b));
  return [0, 1, 2].map((order): PatternMark => {
    const delta = times(d, order);
    const pts = [add(a, delta), add(b, delta)];
    if (!resolveFoldAxis(pts, cut))
      throw Error('The pleat extends outside this piece. Flip or reduce the depth.');
    return {
      ...newLine(piece, pts, 'line'),
      clothFold:
        order < 2 ? { side, toward: order === 0 ? 'inside' : 'outside', angle: 175 } : undefined,
      internalRecipe: { kind: 'pleat', depth, group, order, side },
    };
  });
}

export function makeDart(
  f: ShirtFixture,
  piece: Piece,
  a: Point,
  b: Point,
  widthMm: number,
  edge: boolean,
  rounded: boolean,
  widest: number,
  previous?: ShirtDart,
): ShirtDart {
  const common = { id: previous?.id ?? 'dart-' + uuid(), pieceId: piece.pieceId, widthMm };
  let dart: ShirtDart;
  if (edge) {
    const ring = piece.contours[0].vertices.map((v) => v.pointMm);
    const { q, seg, d } = closestOnPolyline(a, ring, true);
    if (d > 20) throw Error('Start on the cut edge, then place the dart tip.');
    dart = {
      ...(previous?.kind === 'edge' ? previous : {}),
      ...common,
      kind: 'edge',
      style: previous?.kind === 'edge' ? previous.style : 'take-in',
      ...dartEdge(piece, seg, q, true),
      tip: toPieceFraction(piece, b),
    };
  } else
    dart = {
      ...common,
      kind: 'fish-eye',
      widest,
      profile: rounded ? 'rounded' : 'straight',
      top: toPieceFraction(piece, a),
      bottom: toPieceFraction(piece, b),
    };
  if (!shirtDartsSchema.safeParse([dart]).success)
    throw Error('Use at least 2 mm intake. Position the waist between 10% and 90%.');
  projectDart(f, dart);
  return dart;
}
export function pinPocket(
  f: ShirtFixture,
  mark: PatternMark,
  r: PickedLine,
  mm: number,
  offset: number,
  index = 0,
) {
  const { rule } = station(f, r, mm, offset);
  return bind(mark, { ...rule, index, translate: true });
}
