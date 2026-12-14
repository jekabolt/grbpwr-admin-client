import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  pairSewingPaths,
  sewingNotchDistances,
  sewingNotchReadings,
  sewingPathStops,
  type PairedSewingPaths,
  type SavedSewingSide,
} from './pair-sewing-paths';

const point = (x: number, y = 0) => ({ x, y });
const line = (pieceId: string, a: number, b: number, y = 0) => ({
  pieceId,
  cutStations: [point(a, y), point(b, y)],
});
const side = (pieceId: string, a: number, b: number): SavedSewingSide => ({
  spans: [line(pieceId, a, b)],
});
function matched(value: PairedSewingPaths) {
  if (value.status !== 'matched') assert.fail(JSON.stringify(value));
  return value;
}
function hasCode(value: PairedSewingPaths, code: string) {
  assert.equal(value.status, 'ambiguous');
  if (value.status === 'ambiguous') assert.equal(value.code, code);
  assert.ok(!('pairs' in value));
}
const close = (actual: number, expected: number, eps = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} ≠ ${expected}`);
const metric = (result: ReturnType<typeof matched>) => {
  const values = result.chainMetrics;
  assert.ok(values.weightsM.every((w) => w > 0));
  close(
    values.weightsM.reduce((a, b) => a + b, 0),
    (values.lengthsM[0] + values.lengthsM[1]) / 2,
  );
};

test('reads one recorded direction at a tied projection without changing the paired walk', () => {
  const span = { ...line('p', -10, 10), sewingPath: [point(-10, 1), point(0, 11), point(10, 1)] };
  const b: SavedSewingSide = {
    spans: [span],
    notches: [{ spanIndex: 0, point: point(0), on: 'cut' }],
  };
  const read = (x: number, y: number, reverse = false, s = b) =>
    sewingNotchReadings('b', s, reverse, () => point(x, y))?.[0];
  assert.equal(sewingNotchDistances('b', b, false), undefined);
  assert.equal(read(1, 1)?.directed, true);
  close(read(1, 1)!.mm, 15.5 * Math.SQRT2);
  close(read(1, 1, true)!.mm, 4.5 * Math.SQRT2);
  close(read(-1, 1)!.mm, 4.5 * Math.SQRT2);
  assert.equal(read(0, 1), undefined);
  assert.equal(read(1, -1), undefined);
  assert.equal(read(0, 0), undefined);
  const twice = { ...span, sewingPath: [...span.sewingPath, point(10, 20)] };
  assert.equal(read(1, 1, false, { ...b, spans: [twice] }), undefined);
  hasCode(pairSewingPaths({ a: b, b, direction: 'same' }), 'notch-location');
});

test('reads marks at both ends of a join without relaxing the notch order for sewing', () => {
  const b = {
    spans: [line('first', 0, 60), line('second', 130, 170)],
    notches: [
      { spanIndex: 0, point: point(10) },
      { spanIndex: 0, point: point(60) },
      { spanIndex: 1, point: point(130) },
    ],
  };
  assert.deepEqual(sewingNotchDistances('b', b, true), [40, 40, 90]);
  assert.deepEqual(sewingNotchDistances('b', b, false), [10, 60, 60]);
  assert.equal(
    sewingNotchDistances('a', { ...b, notches: [{ spanIndex: 2, point: point(0) }] }, false),
    undefined,
  );
  hasCode(pairSewingPaths({ a: side('a', 0, 100), b, direction: 'reversed' }), 'notch-order');
});

test('maps the saved cut spans to authored interior and anchors asymmetric notch stations', () => {
  const a = {
    spans: [
      {
        ...line('yoke', 0, 100),
        sewingContour: [point(-10, 10), point(110, 10), point(110, 50), point(-10, 50)],
      },
    ],
    notches: [
      { spanIndex: 0, point: point(30), matchKey: 'n1' },
      { spanIndex: 0, point: point(70), matchKey: 'n2' },
    ],
  };
  const b = {
    spans: [{ ...line('back', 0, 160), sewingPath: [point(0, -8), point(160, -8)] }],
    notches: [
      { spanIndex: 0, point: point(85), matchKey: 'n1' },
      { spanIndex: 0, point: point(125, -8), matchKey: 'n2', on: 'sewing' as const },
    ],
  };
  const result = matched(pairSewingPaths({ a, b, spacingMm: 10 }));
  assert.ok(result.pairs.every((row) => row.a.source === 'sewing' && row.b.source === 'sewing'));
  const knots = result.pairs.filter((row) => row.notch);
  assert.deepEqual(
    knots.map((row) => [row.a.pointMm, row.b.pointMm]),
    [
      [point(30, 10), point(85, -8)],
      [point(70, 10), point(125, -8)],
    ],
  );
  const after = result.pairs.find((row) => Math.abs(row.a.pointMm.x - 50) < 1e-8);
  assert.ok(after);
  close(after.b.pointMm.x, 105);
  metric(result);
});

test('falls back to cut only where no authored sewing source exists', () => {
  const a = side('raw', 0, 100);
  const b = {
    spans: [{ ...line('with-inner', 0, 100), sewingPath: [point(0, 13), point(100, 13)] }],
  };
  const result = matched(pairSewingPaths({ a, b }));
  assert.deepEqual(
    result.geometry.a.map((span) => span.source),
    ['cut'],
  );
  assert.deepEqual(
    result.geometry.b.map((span) => span.source),
    ['sewing'],
  );
  assert.ok(result.pairs.every((row) => row.b.pointMm.y === 13));
  hasCode(
    pairSewingPaths({ a, b: { spans: [{ ...b.spans[0]!, sewingPath: [] }] } }),
    'inner-span-ambiguous',
  );
});

test('keeps reversed chains and per-span traversal coherent with notch identities', () => {
  const a = { ...side('A', 0, 100), notches: [{ spanIndex: 0, point: point(30), matchKey: 'x' }] };
  const b = {
    spans: [{ ...line('B0', 315, 375), walkBackward: true }, line('B1', 550, 590)],
    notches: [{ spanIndex: 1, point: point(560), matchKey: 'x' }],
  };
  const r = matched(pairSewingPaths({ a, b, direction: 'reversed' }));
  assert.equal(r.pairs[0]!.b.pieceId, 'B1');
  assert.deepEqual(r.pairs[0]!.b.pointMm, point(590));
  assert.deepEqual(r.pairs.at(-1)!.b.pointMm, point(375));
  const active = r.pairs.find((row) => row.notch)!;
  close(active.a.arcMm, 30);
  close(active.b.arcMm, 30);
  metric(r);
});

test('a free stitch clears a join on a continuous edge in either direction', () => {
  const a = side('one', 0, 30);
  const b = { spans: [line('first', 0, 10.25), line('second', 50, 69.75)] };
  for (const direction of ['same', 'reversed'] as const) {
    const r = matched(pairSewingPaths({ a, b, direction, spacingMm: 10 }));
    const expected =
      direction === 'same' ? [0, 5.125, 10.25, 10.25, 20, 30] : [0, 10, 19.75, 19.75, 24.875, 30];
    assert.equal(r.pairs.length, expected.length);
    r.pairs.forEach((v, i) => {
      close(v.a.arcMm, expected[i]!);
      close(v.b.arcMm, expected[i]!);
    });
    const ends = r.pairs.slice(2, 4).map((v) => v.b.pieceId);
    assert.deepEqual(ends, direction === 'same' ? ['first', 'second'] : ['second', 'first']);
    metric(r);
  }
  const swapped = matched(pairSewingPaths({ a: b, b: a, spacingMm: 10 }));
  close(swapped.pairs[1]!.b.arcMm, 5.125);
});

test('preserves exact joins, close fixed stops and two composite edges', () => {
  const a = side('one', 0, 30);
  const split = (n: number) => ({ spans: [line('left', 0, n), line('right', n, 30)] });
  const walk = (b: SavedSewingSide, first = a) =>
    matched(pairSewingPaths({ a: first, b, spacingMm: 10 })).pairs.map((v) => v.b.arcMm);
  assert.deepEqual(walk(split(10)), [0, 10, 10, 20, 30]);
  const tight = { spans: [line('x', 0, 9.75), line('y', 0, 0.5), line('z', 10.25, 30)] };
  assert.ok(walk(tight).includes(10));
  assert.ok(walk(split(10.25), split(17)).includes(10));
  assert.ok(walk(split(10.75)).includes(10));
});

test('tail joints carry both local material limits and no world distance', () => {
  const a = { spans: [line('A0', 0, 30), line('A1', 1024, 1074)] };
  const b = side('B', 0, 100);
  const value = matched(pairSewingPaths({ a, b, spacingMm: 17 }));
  const join = value.pairs.filter((row) => row.a.arcMm === 30);
  assert.equal(join.length, 2);
  assert.deepEqual(
    join.map((row) => [row.a.pieceId, row.a.pointMm.x, row.b.pointMm.x]),
    [
      ['A0', 30, 37.5],
      ['A1', 1024, 37.5],
    ],
  );
  assert.deepEqual(value.chainMetrics.lengthsM, [0.08, 0.1]);
  metric(value);
});

test('reports mismatched count, identity, order, and ambiguous geometric projection', () => {
  const make = (...notches: [number, string?][]) => ({
    ...side('cloth', 0, 100),
    notches: notches.map(([x, matchKey]) => ({ spanIndex: 0, point: point(x), matchKey })),
  });
  hasCode(pairSewingPaths({ a: make([20]), b: make() }), 'notch-count');
  hasCode(pairSewingPaths({ a: make([20, 'a']), b: make([20, 'b']) }), 'notch-identity');
  hasCode(pairSewingPaths({ a: make([40], [20]), b: make([20], [40]) }), 'notch-order');
  hasCode(pairSewingPaths({ a: make([0]), b: make([20]) }), 'notch-order');
  const crossing = {
    spans: [
      { pieceId: 'cross', cutStations: [point(0, 0), point(10, 10), point(10, 0), point(0, 10)] },
    ],
    notches: [{ spanIndex: 0, point: point(5, 5) }],
  };
  hasCode(pairSewingPaths({ a: crossing, b: make([20]) }), 'notch-location');
});

test('a matching notch at a piece junction creates one stop', () => {
  const a = {
    spans: [line('A0', 0, 30), line('A1', 1024, 1074)],
    notches: [{ spanIndex: 0, point: point(30) }],
  };
  const b = { ...side('B', 0, 100), notches: [{ spanIndex: 0, point: point(37.5) }] };
  const { pairs } = matched(pairSewingPaths({ a, b }));
  assert.equal(pairs.filter((row) => row.notch).length, 2);
  assert.deepEqual(
    sewingPathStops(pairs).map((i) => [pairs[i]!.a.arcMm, pairs[i]!.b.arcMm]),
    [
      [0, 0],
      [30, 37.5],
      [80, 100],
    ],
  );
});
