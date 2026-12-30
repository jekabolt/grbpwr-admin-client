import { expect, it } from 'vitest';
import type { ShirtSide, ShirtSeam } from '../fixture';
import type { SeamLengthDiagnostic } from '../seam-length-check';
import { fittingRoute } from './comparison';
import { offsetImpact, seamChanges, seamReport } from './seam-report';

it('routes by ordered sides, including tails, and rejects swapped or ambiguous assemblies', () => {
  const side = (pieceId: string): ShirtSide => ({
    pieceId,
    contourId: 'cut',
    range: [0, 1],
    lengthMm: 10,
    vertexIds: ['0', '1'],
    samples: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
  });
  const seam: ShirtSeam = {
    id: 'join',
    name: 'Armhole',
    operationNumber: 42,
    direction: 'reversed',
    sideA: side('front'),
    sideATail: [side('yoke')],
    sideB: side('sleeve'),
  };
  const fixture = { seams: [seam] };
  expect(fittingRoute(fixture, seam, 'sleeve')).toEqual(['sleeve', 'front', 'yoke']);
  expect(fittingRoute(fixture, seam, 'other')).toEqual(['front', 'yoke', 'sleeve']);
  expect(fittingRoute(fixture, { ...seam, sideATail: [] }, 'front')).toEqual([]);
  expect(fittingRoute(fixture, { ...seam, sideB: seam.sideA }, 'front')).toEqual([]);
  expect(fittingRoute({ ...fixture, seams: [seam, seam] }, seam, 'front')).toEqual([]);
});
it('keeps ease, measured length and registration independent', () => {
  const row = { source: 'No target', a: 95.73, b: 97.67, differenceMm: 1.94, differencePercent: 2 };
  for (const limit of [3, 0.1]) {
    const check = seamReport(row, 'mm', limit);
    expect(check.raw).toBeCloseTo(1.94);
    expect(check.deviation).toBeUndefined();
    expect(check.status).toBe('NOT CHECKED');
  }
  const planned = {
    ...row,
    source: 'Section ease',
    target: 97.73,
    differenceMm: -0.06,
    differencePercent: -0.0614,
  };
  expect(seamReport(planned, 'mm', 0.1)).toMatchObject({ length: 'WITHIN', deviation: -0.06 });
  expect(seamReport({ ...planned, notchIssue: 'Missing notch' }, 'mm', 0.1).status).toBe(
    'CHECK NOTCHES',
  );
});
it('finds opposite errors inside a seam with equal totals', () => {
  const diagnostic = {
    notches: {
      sections: [
        { a: 50, b: 54, differenceMm: 4, differencePercent: 8 },
        { a: 50, b: 46, differenceMm: -4, differencePercent: -8 },
      ],
    },
  } as unknown as SeamLengthDiagnostic;
  const check = seamReport(
    { source: 'Equal lengths', a: 100, b: 100, differenceMm: 0, differencePercent: 0, diagnostic },
    'mm',
    3,
  );
  expect(check.raw).toBe(0);
  expect(check.sections.map((s) => s.deviation)).toEqual([4, -4]);
  expect(check.sections.every((s) => s.outside)).toBe(true);
  expect(check.status).toBe('CHECK NOTCHES');
});
it('counts each operation once, separates prior issues and retains lost links', () => {
  const row = (id: string, differenceMm: number) => ({
    seam: { id },
    lengths: [100, 100 + differenceMm],
    lengthIssue: Math.abs(differenceMm) > 3,
    notchCount: 0,
    report: seamReport(
      {
        a: 100,
        b: 100 + differenceMm,
        source: 'Equal lengths',
        differenceMm,
        differencePercent: differenceMm,
      },
      'mm',
      3,
    ),
  });
  const before = [row('left', 1), row('right', 0), row('collar', 4), row('sleeve', 6)];
  const result = seamChanges([before[0], row('right', 5), before[2], before[2]], before, [
    'left',
    'right',
  ]);
  expect(result.other).toEqual([before[2]]);
  expect(result.relevant).toHaveLength(2);
  expect(result.state.get('right')).toBe('New issue');
  expect(result.lost).toEqual([before[3]]);
  const impact = offsetImpact(result, 'right');
  expect(impact.rows.map((r) => r.seam.id)).toEqual(['right', 'left']);
  expect(impact.count).toBe(2);
  const cut = offsetImpact(seamChanges(before, before, []), 'left');
  expect(cut.rows).toEqual([before[0]]);
  expect(cut.count).toBe(0);
});

it('counts length and registration warnings once per affected seam, including a missing measurement', () => {
  const row = (id: string, issue = false, missing = false) => ({
    seam: { id },
    lengths: missing ? undefined : [100, 100],
    lengthIssue: issue,
    notchIssue: issue ? 'Check notches' : undefined,
    notchCount: 0,
    report: seamReport({ source: 'No target' }, 'mm', 3),
  });
  const changes = seamChanges(
    [row('cap', true), row('neck', false, true), row('side'), row('other', true)],
    [row('cap'), row('neck'), row('side'), row('other', true)],
    [],
  );
  const impact = offsetImpact(changes, 'side');
  expect(impact.rows.map((r) => r.seam.id)).toEqual(['side', 'cap', 'neck']);
  expect(impact.count).toBe(2);
});

it('separates re-sampling from a new bend and a shifted mark at the same length', () => {
  const point = (x: number, y = 0) => ({ x, y });
  const row = (samples: ReturnType<typeof point>[], at: number) => ({
    seam: { id: 'side' },
    lengths: [10, 10],
    notchCount: 1,
    lengthIssue: false,
    report: seamReport({ a: 10, b: 10, source: 'No target' }, 'mm', 3),
    stitching: [[{ pieceId: 'back', samples }]],
    notchSides: [
      {
        spans: [{ pieceId: 'back', cutStations: samples }],
        notches: [{ spanIndex: 0, point: point(at) }],
      },
    ],
  });
  const a = row([point(0), point(5), point(10)], 2);
  const b = row([point(0), point(3), point(10)], 2);
  expect(seamChanges([a], [b], []).relevant).toHaveLength(0);
  expect(seamChanges([row([point(0), point(3, 4), point(6)], 2)], [b], []).state.get('side')).toBe(
    'Shape changed',
  );
  expect(seamChanges([row([point(0), point(10)], 3)], [b], []).state.get('side')).toBe(
    'Notches changed',
  );
});
