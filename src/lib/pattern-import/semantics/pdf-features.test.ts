import { expect, it } from 'vitest';
import type { ChainSet, NotchFeature, PieceCandidate, PtMm, Sheet } from '../types';
import { classifyFeatures, siblingOutlineCheck } from './features';
import { tileFeatureExclusions } from './tile-feature-exclusions';

const pt = (x: number, y: number): PtMm => ({ x, y });
const cand: PieceCandidate = {
  seed: 0,
  rank: 0,
  outcome: 'closed',
  outer: [pt(0, 0), pt(80, 0), pt(80, 80), pt(0, 80)],
  inside: [],
  walls: [],
  textsInside: [],
  bbox: { minX: 0, maxX: 80, minY: 0, maxY: 80 },
  areaMm2: 6400,
  p95Mm: 0,
  sourceCoverage: 1,
};
function features(lines: PtMm[][], closed = false) {
  const chains = lines.map((pts, id) => ({
    id,
    pts,
    closed,
    style: 0,
    motif: null,
    ranges: [{ path: id, from: 0, to: 1 }],
    lengthMm: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
  }));
  const set: ChainSet = { chains, classes: [], bundles: [], orphans: [], warnings: [] };
  return classifyFeatures(cand, set).filter((f): f is NotchFeature => f.kind === 'notch');
}
it('writes one notch at the apex projection and preserves both source legs', () => {
  const marks = features([
    [pt(18, 0), pt(20, 3)],
    [pt(20, 3), pt(22, 0)],
    [pt(30, 0), pt(30, 3)],
    [pt(32, 0), pt(32, 3)],
  ]);
  expect(marks.map((m) => m.at)).toEqual([pt(20, 0), pt(30, 0), pt(32, 0)]);
  expect(marks[0].ranges.map((r) => r.path)).toEqual([0, 1]);
  expect(marks[0].depthMm).toBe(3);
});
it('recognizes the same triangle drawn as an open V or a closed path', () => {
  const v = [pt(18, 0), pt(20, 3), pt(22, 0)];
  for (const closed of [false, true])
    expect(features([v], closed).map((n) => n.at)).toEqual([pt(20, 0)]);
});

it('keeps close but unconnected legs separate', () => {
  expect(
    features([
      [pt(18, 0), pt(20, 3)],
      [pt(20.3, 3), pt(22, 0)],
    ]),
  ).toHaveLength(2);
});

it('recognizes tile numbers from repeated glyphs, preserving the same shapes inside the drawing', () => {
  const sheet: Sheet = {
    id: 0,
    poses: [],
    pairs: [],
    missing: [],
    bbox: cand.bbox,
    paths: [],
    texts: [],
    rasters: [],
    styles: [],
    warnings: [],
  };
  const numbers: number[] = [],
    marks: number[] = [],
    keep: number[] = [];
  for (let page = 0; page < 24; page++) {
    const off = page * 100;
    sheet.poses.push({
      file: 'x',
      page,
      widthMm: 100,
      heightMm: 150,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: off, f: 0 },
      residualMm: 0,
    });
    const add = (clip: string, pts: PtMm[], closed: boolean, op: number) => {
      const id = sheet.paths.length;
      sheet.styles.push({
        id,
        fill: false,
        strokeRgb: null,
        layer: null,
        widthMm: 0.1,
        dash: null,
        clip,
      });
      sheet.paths.push({ id, style: id, closed, pts, src: { file: 'x', page, op, sub: 0 } });
      return id;
    };
    for (const [i, digit] of [...String(page + 1)].entries()) {
      const x = off + 45 + i * 6;
      const shape = [pt(x, 3), pt(x + 1 + Number(digit) / 4, 9), pt(x + 4, 3)];
      numbers.push(add(`f1:${off + 40},1,${off + 60},12`, shape, true, i));
      keep.push(
        add(
          `f2:${off + 40},61,${off + 60},72`,
          shape.map((p) => pt(p.x, p.y + 60)),
          true,
          i,
        ),
      );
    }
    marks.push(add(`f3:${off},0,${off + 8},8`, [pt(off, 0), pt(off, 8)], false, 10));
    keep.push(add(`f3:${off},0,${off + 8},8`, [pt(off + 2, 1), pt(off + 4, 5)], false, 11));
  }
  const ids = tileFeatureExclusions(sheet);
  expect([...numbers, ...marks].every((id) => ids.has(id))).toBe(true);
  expect(keep.some((id) => ids.has(id))).toBe(false);
});

it('omits only fully identified size ink following the outline from internal lines', () => {
  const chains = [
    [pt(10, 0.1), pt(25, 0.1)],
    [pt(10, 0.1), pt(10, 20)],
    [pt(30, 79.9), pt(50, 79.9)],
    [pt(0, 20), pt(20, 0)],
    [pt(0, 30), pt(4, 30)],
  ].map((pts, id) => ({
    id,
    pts,
    closed: false,
    style: 0,
    motif: null,
    ranges: [{ path: id, from: 0, to: 1 }],
    lengthMm: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
  }));
  chains[2].ranges.push({ path: 7, from: 0, to: 1 });
  const set: ChainSet = { chains, classes: [], bundles: [], orphans: [], warnings: [] };
  const result = classifyFeatures({ ...cand, inside: [0, 1, 2, 3, 4] }, set, undefined, {
    sizePaint: new Set([0, 1, 2, 3, 4]),
  });
  expect(result.flatMap((f) => (f.kind === 'internal' ? [f.chain] : []))).toEqual([1, 2, 3]);
  expect(result.some((f) => f.kind === 'notch' && f.ranges[0].path === 4)).toBe(true);
});

it('requires the complete chain to follow every named sibling, including a ready size', () => {
  const check = siblingOutlineCheck(
    [
      { ...cand, guard: { status: 'ready', issues: [] } },
      { ...cand, rank: 1, guard: { status: 'held', issues: [] } },
    ],
    {
      encoding: 'declared-dash',
      evidence: [],
      sizes: ['S', 'M', 'L'].map((label, rank) => ({ label, rank, classId: rank, file: null })),
    },
    new Map([
      [10, 'S'],
      [11, 'M'],
      [12, 'L'],
    ]),
  );
  const ranges = [10, 11].map((path) => ({ path, from: 0, to: 1 }));
  const samples = [pt(10, 0.1), pt(15, 0.1), pt(20, 0.1)];
  expect(check(2, ranges, samples)).toBe(true);
  expect(check(1, ranges, samples)).toBe(false);
  expect(check(2, ranges.slice(1), samples)).toBe(false);
  expect(check(2, ranges, [samples[0], pt(15, 4), samples[2]])).toBe(false);
  expect(check(2, [...ranges, { path: 99, from: 0, to: 1 }], samples)).toBe(false);
});
