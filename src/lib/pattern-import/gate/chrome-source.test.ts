import { expect, it } from 'vitest';
import { chromeProblems } from './checks';
import type { RawEntity } from './reader';

it('distinguishes a nearby registration mark only when the full written cut follows an independently keyed source boundary', () => {
  const pt = (x: number, y: number) => ({ x, y });
  const cut = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
  const raw: RawEntity[] = [{ type: 'POLYLINE', layer: '1', closed: true, pts: cut }];
  const mark = (x: number) => [{ mark: true, pts: [pt(x, 25), pt(x, 45)] }];
  expect(chromeProblems(raw, mark(0.16)).block).toHaveLength(1);
  expect(chromeProblems(raw, mark(0.16), false, cut).block).toEqual([]);
  expect(chromeProblems(raw, mark(0), false, cut).block).toHaveLength(1);
  expect(chromeProblems(raw, mark(0.06), false, cut).block).toHaveLength(1);
  const unrelated = [...cut];
  unrelated[1] = pt(98, 0);
  expect(chromeProblems(raw, mark(0.16), false, unrelated).block).toHaveLength(1);
  expect(chromeProblems([{ ...raw[0], layer: '14' }], mark(0.16), false, cut).block).toHaveLength(
    1,
  );
});

it('requires a single straight edge and print before, through and after the mark', () => {
  const p = (x: number, y = 0) => ({ x, y });
  const cut = [p(0), p(100), p(100, 100), p(0, 100)];
  const print = [[p(10), p(22), p(30), p(40), p(48), p(60)]];
  function check(pts = cut, ink = print, y = 0.2, layer = '1', seamAllowance?: number) {
    return chromeProblems(
      [{ type: 'POLYLINE', layer, closed: true, pts }],
      [{ mark: true, pts: [p(25, y), p(45, y)] }],
      false,
      undefined,
      { cut, print: ink, seamAllowance },
    );
  }
  expect(check().warn).toHaveLength(1);
  expect(check().block).toEqual([]);
  expect(check(cut, [[p(10), p(60)]]).block).toHaveLength(1);
  expect(check(cut, [[p(10), p(22), p(30), p(40), p(60)]]).block).toHaveLength(1);
  expect(check(cut, print, 0).block).toHaveLength(1);
  expect(check(cut, print, 0.06).block).toHaveLength(1);
  expect(check([p(0), p(24), p(25, 0.2), p(45, 0.2), p(46), ...cut.slice(1)]).block).toHaveLength(
    1,
  );
  const seam = [p(10, 10), p(90, 10), p(90, 90), p(10, 90)];
  expect(check(seam, print, 10.2, '14', 10).warn).toHaveLength(1);
  expect(check(seam, print, 10.2, '14', 9).block).toHaveLength(1);
  expect(check(seam, print, 10.2, '14').block).toHaveLength(1);
  expect(check(seam, print, 10, '14', 10).block).toHaveLength(1);
});

it('checks a derived hand against the reflected source marks before applying the layout shift', async () => {
  const { chromeByBlockFor } = await import('./index');
  const shift = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 0 };
  const reflection = { ...shift, a: -1, e: 300 };
  const detail = {
    plan: { blocks: [{ name: 'twin', identity: 'right', derivedFrom: null, rank: 2 }] },
    transforms: { twin: shift },
  } as unknown as import('../write').WriteDetail;
  const cut = [
    { x: 200, y: 0 },
    { x: 300, y: 0 },
    { x: 300, y: 100 },
    { x: 200, y: 100 },
  ];
  const mark = (x: number) => ({
    mark: true,
    pts: [
      { x, y: 25 },
      { x, y: 45 },
    ],
  });
  const raw: RawEntity[] = [
    { type: 'POLYLINE', layer: '1', closed: true, pts: cut.map((p) => ({ ...p, x: p.x + 10 })) },
  ];
  const mapped = chromeByBlockFor(
    detail,
    () => [cut],
    [mark(0), mark(200)],
    (id, rank) => (id === 'right' && rank === 2 ? reflection : undefined),
  );
  expect(mapped.twin).toEqual([mark(310)]);
  expect(chromeProblems(raw, mapped.twin).block).toHaveLength(1);
  expect(chromeByBlockFor(detail, () => [cut], [mark(0), mark(200)]).twin).toEqual([mark(210)]);
});
