import { expect, it } from 'vitest';
import { formatRul, parseRul } from 'lib/pattern-import/adapters/rul';
import { SPEC_RUL } from '../../../../../scripts/pattern-import/rul-fixture';
import { auditAssignments, compareRuleTables } from './rule-comparison';
import { compareSavedVersions, ruleKey, type RuleCatalog } from './rule-catalog';
import type { GradeSheet } from './document';

const parse = (s: string) => parseRul(new TextEncoder().encode(s).buffer);

it('compares saved offsets by size in either direction without overwriting either version', () => {
  const first = {
    base: 'M',
    offsets: [
      { size: 'S', x: 0, y: 0 },
      { size: 'L', x: -7.3, y: 0 },
      { size: 'XL', x: 1, y: 2 },
    ],
  };
  const last = {
    base: 'M',
    offsets: [
      { size: 'XL', x: 1 + 1e-8, y: 2 },
      { size: 'L', x: -6.8, y: 0 },
      { size: 'XXL', x: 0, y: 0 },
    ],
  };
  const saved = JSON.stringify([first, last]);
  const { sameBase, rows } = compareSavedVersions(first, last);
  expect(sameBase).toBe(true);
  expect(rows.map((r) => [r.size, r.a?.x, r.b?.x])).toEqual([
    ['L', -7.3, -6.8],
    ['XXL', undefined, 0],
    ['S', 0, undefined],
  ]);
  expect(compareSavedVersions(last, first).rows.find((r) => r.size === 'L')?.a?.x).toBe(-6.8);
  expect(compareSavedVersions(last, last).rows).toEqual([]);
  expect(JSON.stringify([first, last])).toBe(saved);
});

it('does not imply a movement across different bases or reused height codes', () => {
  const version = (height: number) => ({
    base: 'M',
    offsets: [
      { size: 'L', x: 3, y: 0 },
      { size: 'H', x: 1, y: 0 },
    ],
    heightGrid: { primary: 170, heights: [170, height], cells: [{ key: 'H', size: 'M', height }] },
  });
  const from = version(176);
  const to = version(182);
  const { rows } = compareSavedVersions(from, to);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ first: 'M/176', second: 'M/182', comparable: false });
  const changedBase = compareSavedVersions(from, { ...to, base: 'S' });
  expect(changedBase.sameBase).toBe(false);
  expect(changedBase.rows.map((r) => r.comparable)).toEqual([false, false]);
  expect(compareSavedVersions(from, { ...from, heightGrid: undefined }).sameBase).toBe(false);
});

it('compares physical values after converting units and resolves BREAK labels against logical sizes', () => {
  const metric = parse(
    SPEC_RUL.replace('RULE: DELTA 1', 'BREAK: 38\r\nBREAK: 48 38 900\r\nRULE: DELTA 1'),
  );
  expect(metric.breaks).toEqual([2, 7]);
  expect(metric.warnings).toContain('Unknown BREAK size 900');
  const english = parse(
    formatRul({
      author: 'A',
      product: 'B',
      date: new Date(0),
      sizes: metric.sizes,
      sample: metric.sample,
      name: 'Changed',
      units: 'english',
      digits: 9,
      rules: new Map(
        [...metric.rules].map(([id, steps]) => [
          id,
          steps.map(({ dx, dy }) => ({ dx: dx / 25.4, dy: dy / 25.4 })),
        ]),
      ),
    }),
  );
  expect(compareRuleTables(metric, english)).toEqual([
    { label: 'Table name', before: 'B9000', after: 'Changed' },
    { label: 'Units', before: 'mm', after: 'in' },
    { label: 'Break sizes', before: '38, 48', after: 'None' },
    { label: 'Unverified breaks', before: 'Unknown BREAK size 900', after: 'None' },
  ]);
  english.rules.get(2)![3].dy += 1;
  expect(compareRuleTables(metric, english).at(-1)).toEqual({
    label: 'Rule #2',
    moves: [{ size: '40', mm: 25.4 }],
    before: '40 · -14 / 0 mm',
    after: '40 · -14 / 25.4 mm',
  });
  expect(compareRuleTables(metric, english, true)).toHaveLength(4);
});

function sheet(ids: string[], x = 0): GradeSheet {
  return {
    pieceId: 'Front',
    base: 'M',
    locked: [],
    rows: [],
    sizes: ['M', 'L'],
    anchors: ids.map((ruleId, index) => ({
      id: 'P' + (index + 1),
      links: ['M', 'L'].map((size, j) => ({
        index,
        size,
        at: { x: x + index * 20, y: j * 10 },
        source: 'exact' as const,
        ruleId,
      })),
    })),
  };
}

const check = (original: GradeSheet, next: GradeSheet, lib?: RuleCatalog) =>
  auditAssignments(
    new Map([['Front', original]]),
    new Map([['Front', next]]),
    { Front: { dx: 8, dy: 0 } },
    'M',
    lib,
  );

it('reports splits, merges, and lost named assignments even when every position matches', () => {
  const original = sheet(['4', '4', '7', '9']);
  original.anchors[0].links[1].exception = true;
  const rule = {
    garment: 'Shirt',
    name: 'Shoulder',
    versions: [{ base: 'M', offsets: [{ size: 'L', x: 0, y: 10 }] }],
  };
  const library: RuleCatalog = {
    rules: [rule, { ...rule, name: 'Cuff' }],
    assignments: [
      {
        pieceId: 'Front',
        point: 'P1',
        baseVertex: 'a',
        rule: ruleKey(rule),
        mode: 'link',
        version: 1,
      },
    ],
  };
  const result = check(original, sheet(['1', '2', '2', '9'], 8), library);
  expect(result.checked).toBe(4);
  expect(result.uncertain).toBe(0);
  expect(result.changes).toEqual(
    expect.arrayContaining([
      { label: 'Rule split', before: '#4', after: '#1, #2' },
      { label: 'Rules merged', before: '#4, #7', after: '#2' },
      { label: 'Front · Exceptions', before: 'P1/L', after: 'Values only' },
      { label: 'Shirt · Shoulder', before: 'Front / P1 · link v1', after: 'Values only' },
      { label: 'Shirt · Cuff', before: 'Not assigned', after: 'Project only' },
    ]),
  );
});

it('does not verify a shared witness, a missing link, or a size with another rule', () => {
  const original = sheet(['1', '2', '3', '4', '5']);
  original.anchors[1].links[0].at.x = 0;
  original.anchors[2].links.pop();
  const next = sheet(['1', '2', '3', '4', '5'], 8);
  next.anchors[3].links[1].ruleId = '1';
  const review = check(original, next);
  expect(review.uncertain).toBe(4);
  expect(review.checked).toBe(1);
  expect(review.points.filter((p) => p.status.includes('positions verified'))).toHaveLength(1);
  expect(review.points[0].status).toContain('ambiguous');
  expect(review.points[2].status).toContain('check L');
});

it('requires a distinct base witness and consistent positions in all sizes to resolve nearby points', () => {
  const original = sheet(['4', '5']),
    next = sheet(['6', '7'], 8);
  for (const link of original.anchors[1].links) link.at.x = 0.025;
  for (const link of next.anchors[1].links) link.at.x = 8.025;
  expect(check(original, next).checked).toBe(2);
  next.anchors[1].links[1].at.x += 0.01;
  expect(check(original, next).uncertain).toBe(2);
  next.anchors[1].links[1].at.x = 8.025;
  next.anchors[1].links[0].at.x = 8.0001;
  expect(check(original, next).uncertain).toBe(2);
});
