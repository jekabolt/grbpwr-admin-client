import { expect, it } from 'vitest';
import type { NotchFeature, Style, SizeRun, LineClass, ClassEvidence } from '../types';
import { assignDrawnNotches, legendPathRanks } from './notch-owners';

function mark(path: number, x: number, from = 0, to = 1): NotchFeature {
  const at = { x, y: 0 };
  return {
    kind: 'notch',
    at,
    seg: [at, { x, y: 3 }],
    origin: 'detected',
    depthMm: 3,
    confidence: 1,
    ranges: [{ path, from, to }],
  };
}
it('keeps the independent drawn marks of eighteen overlapping sizes', () => {
  const rows = Array.from({ length: 18 }, (_, rank) => ({
    rank,
    features: Array.from({ length: 18 }, (_, path) => mark(path, path / 2)),
  }));
  assignDrawnNotches(rows, new Map(rows.map(({ rank }) => [rank, rank])));
  for (const { rank, features } of rows)
    expect(features.map((f) => f.ranges[0].path)).toEqual([rank]);
});
it('preserves shared, unclaimed, differently segmented and operator marks', () => {
  const shared = mark(1, 0),
    own = mark(2, 30),
    fragment = mark(1, 29, 2, 3),
    unknown = mark(3, 29),
    operator: NotchFeature = { ...mark(1, 30), origin: 'operator' };
  const rows = [
    { rank: 0, features: [shared] },
    { rank: 1, features: [shared, own, fragment, unknown, operator] },
  ];
  assignDrawnNotches(
    rows,
    new Map([
      [1, 0],
      [2, 1],
    ]),
  );
  expect(rows[1].features).toEqual([shared, own, fragment, unknown, operator]);
});

it('preserves a compound mark whose two ranges were never read together on the other size', () => {
  const first = mark(1, 10),
    second = mark(2, 12),
    compound = { ...first, ranges: [...first.ranges, ...second.ranges] };
  const local = mark(3, 10);
  const rows = [
    { rank: 0, features: [first, second] },
    { rank: 1, features: [local, compound] },
  ];
  assignDrawnNotches(
    rows,
    new Map([
      [1, 0],
      [2, 0],
      [3, 1],
    ]),
  );
  expect(rows[1].features).toEqual([local, compound]);
});

it('requires a distinct printed sample for every size before assigning source paths', () => {
  const styles: Style[] = [2, 4].map((dash, id) => ({
    id,
    strokeRgb: [0, 0, 0],
    widthMm: 0.4,
    dash: [dash, 1],
    layer: null,
    fill: false,
    clip: null,
  }));
  const paths = styles.map(({ id }) => ({
    id,
    style: id,
    closed: false,
    pts: [],
    src: { file: 'a', page: 0, op: id, sub: 0 },
  }));
  const chains = paths.map(({ id }) => ({
    id,
    style: id,
    pts: [],
    ranges: [],
    closed: false,
    lengthMm: 2,
    motif: null,
  }));
  const sizes = styles.map(({ id }) => ({ label: String(id), rank: id, classId: id, file: null }));
  const run: SizeRun = { sizes, encoding: 'declared-dash', evidence: [] };
  const sample = (id: number): Extract<ClassEvidence, { kind: 'legend-sample' }> => ({
    kind: 'legend-sample',
    label: String(id),
    chain: id,
    at: { x: 0, y: 0 },
    textAt: { x: 0, y: 0 },
    distanceMm: 0,
    score: 1,
    second: 1,
    alike: [],
    nestingOnly: false,
  });
  const classes: LineClass[] = sizes.map(({ rank, label }) => ({
    id: rank,
    role: 'size',
    sizeLabel: label,
    chains: [rank],
    evidence: [sample(rank)],
    totalLengthMm: 2,
    confidence: 1,
  }));
  const read = () => legendPathRanks({ styles, paths }, { classes, chains }, run);
  expect([...read()]).toEqual([
    [0, 0],
    [1, 1],
  ]);
  classes[1].evidence = [{ ...sample(1), chain: 0 }];
  expect(read().size).toBe(0);
  classes[1].evidence = [{ ...sample(1), alike: ['0'] }];
  expect(read().size).toBe(0);
  classes[1].evidence = [{ ...sample(1), nestingOnly: true }];
  expect(read().size).toBe(0);
  classes[1].evidence = [];
  expect(read().size).toBe(0);
});
