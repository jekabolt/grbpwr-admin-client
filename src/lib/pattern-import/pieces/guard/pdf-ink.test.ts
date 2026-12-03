import { expect, it } from 'vitest';
import type { Chain, IRPath, LineClass, Style } from '../../types';
import { WorkBudget } from '../../adapters/budget';
import { polygonPen, readDashInk, visibleSizeAxes, type GuardPage } from './pdf-ink';

it('follows a clipped cubic and only its aligned solid continuation, in sheet coordinates', () => {
  const pt = (x: number, y: number) => ({ x, y });
  const path = (op: number, style: number, ...pts: ReturnType<typeof pt>[]): IRPath => ({
    id: op,
    src: { file: 'a', page: 0, op, sub: 0 },
    style,
    closed: false,
    pts,
  });
  const dashed = path(0, 0, pt(0, 0), pt(10, 0));
  const style: Style = {
    id: 0,
    strokeRgb: [0, 0, 0],
    widthMm: 0.3,
    dash: [2, 1],
    clip: null,
    layer: null,
    fill: false,
  };
  const clip = { minX: 2, minY: -2, maxX: 16, maxY: 10 };
  const page: GuardPage = {
    pose: {
      file: 'a',
      page: 0,
      widthMm: 100,
      heightMm: 100,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 20, f: 0 },
    },
    styles: [style, { ...style, id: 1, dash: null }],
    strokes: [
      { ...dashed, clip, curves: [{ from: 0, to: 1, c1: pt(4, 8), c2: pt(7, 0) }] },
      { ...path(1, 1, pt(10.5, 0), pt(19, 0)), clip },
      { ...path(2, 1, pt(10, 0), pt(10, -2)), clip },
    ],
  };
  const chain: Chain = {
    id: 0,
    pts: dashed.pts,
    closed: false,
    style: 0,
    ranges: [{ path: 0, from: 0, to: 1 }],
    lengthMm: 10,
    motif: null,
  };
  const cls: LineClass = {
    id: 0,
    role: 'size',
    chains: [0],
    sizeLabel: 'S',
    confidence: 1,
    totalLengthMm: 10,
    evidence: [
      {
        kind: 'legend-sample',
        label: 'S',
        chain: 0,
        at: pt(0, 0),
        textAt: pt(0, 0),
        distanceMm: 0,
        score: 1,
        second: 1,
        alike: [],
        nestingOnly: false,
      },
    ],
  };
  const ink = readDashInk(
    [page],
    { paths: [dashed] },
    { classes: [cls], chains: [chain] },
    { sizes: [{ label: 'S', rank: 0, classId: 0, file: 'a' }] },
  ).get('S')!;
  expect(ink.some((p) => p.y > 3)).toBe(true);
  expect(ink.some((p) => p.x > 32)).toBe(true);
  expect(ink.every((p) => p.x >= 22 && p.x <= 36 && p.y >= 0)).toBe(true);
});

it('identifies the size from the whole dash period, width and a unique legend match', () => {
  const keys = [
    { size: 'S', width: 0.3, dash: [4, 2, 1, 2] },
    { size: 'M', width: 0.3, dash: [4, 1, 1, 2] },
  ];
  const pen: Style = {
    id: 0,
    strokeRgb: [0, 0, 0],
    fill: false,
    clip: null,
    layer: null,
    widthMm: 0.3,
    dash: [1, 2, 4, 2].map((n) => n * 1.44),
  };
  expect(polygonPen(pen, keys)).toBe('S');
  expect(polygonPen(pen, [...keys, { ...keys[0], size: 'L' }])).toBeUndefined();
  expect(polygonPen({ ...pen, widthMm: 0.6 }, keys)).toBeUndefined();
  expect(polygonPen({ ...pen, dash: [4, 2, 2, 1] }, keys)).toBeUndefined();
});

it('recovers an off-scale pen at a reversible turn, scoped to the connected subpath', () => {
  const pt = (x: number, y: number) => ({ x, y });
  const dir = (x: number, y: number) => [pt(x, y), pt(x + 5, y)];
  const styles: Style[] = [null, [3, 1], [2.1, 0.7]].map((dash, id) => ({
    id,
    dash,
    widthMm: 0.3,
    strokeRgb: [0, 0, 0],
    layer: null,
    fill: false,
    clip: null,
  }));
  function test(broken: boolean, twin = false) {
    const paths: IRPath[] = [
      { style: 1, pts: dir(1, 5) },
      { style: 0, pts: [pt(7, 5), pt(11, 5), pt(11, 9)] },
      { style: 2, pts: [pt(11, 10), pt(11, 18)] },
      { style: 2, pts: dir(20, 25) },
      { style: 1, pts: dir(30, 26) },
      { style: 1, pts: dir(30, 27) },
    ].map((data, id) => ({
      ...data,
      id,
      src: { file: 'a', page: 0, op: id === 3 ? 2 : id, sub: id === 3 ? 1 : 0 },
      closed: false,
    }));
    if (broken) paths[1].pts[2] = pt(10, 9);
    const clip = { minX: 0, maxX: 50, minY: 0, maxY: 50 };
    const key = { size: 'S', dash: [3, 1], width: 0.3 };
    const page: GuardPage = {
      pose: {
        file: 'a',
        page: 0,
        widthMm: 50,
        heightMm: 50,
        residualMm: 0,
        toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      },
      strokes: paths.map((p) => ({ ...p, clip })),
      styles,
      printedDashes: twin ? [key, { ...key, size: 'M' }] : [key],
      polygonPaint: { paths, straight: new Set(paths.map((p) => p.id)) },
    };
    return visibleSizeAxes(page, 'S', new WorkBudget());
  }
  expect(test(false).some((line) => line.some((p) => p.y === 18))).toBe(true);
  expect(test(false).some((line) => line.some((p) => p.y === 25))).toBe(false);
  expect(test(true).some((line) => line.some((p) => p.y === 18))).toBe(false);
  expect(test(false, true)).toEqual([]);
});
