import { expect, it } from 'vitest';
import { exportPomCsv, importPomCsv } from './pom-csv';
import { compareMeasurementRevision } from './pom-revision';
import type { ShirtPom } from './points-of-measure';

const makeId = () => 'new-id';
const point: ShirtPom = {
  id: 'existing',
  code: 'A',
  name: 'Front',
  parts: [],
  pin: { kind: 'inside', pieceId: 'Front', at: { x: 0.4, y: 0.5 } },
};

it('compares explicit targets by code and mapped height without altering either revision', () => {
  const archived = {
    rows: [{ ...point, specMm: { M: 270.45, MH176: 290 }, upperMm: 3 }],
    sizes: ['M', 'MH176'],
    labels: ['M/170', 'M/176'],
  };
  const current = {
    rows: [{ ...point, code: 'a', specMm: { M: 278.45, Long: 290 }, upperMm: 4 }],
    sizes: ['M', 'Long'],
    labels: ['M/170', 'M/176'],
  };
  expect(compareMeasurementRevision(archived, current)).toEqual([
    expect.objectContaining({
      status: 'CHANGED',
      details: ['Tol + · 3 → 4 mm'],
      changes: [{ size: 'M/170', from: 270.45, to: 278.45 }],
    }),
  ]);
  expect(compareMeasurementRevision(archived, archived)).toEqual([]);
  expect(archived.rows[0].specMm.M).toBe(270.45);
  expect(() =>
    compareMeasurementRevision(archived, { ...current, labels: ['M/170', 'M/170'] }),
  ).toThrow(/Ambiguous/);
});

it('imports specifications in the declared units and preserves existing geometry', () => {
  const csv =
    'Code,Measurement,M (cm),L (in),Tol − (mm),Tol + (mm),How to measure\n' +
    'A,"Front, across",53.5,23,4,6,"Lay flat.\nUse the fold."';
  const imported = importPomCsv(csv, [point], ['M'], 'mm', makeId);
  expect(imported.sizes).toEqual(['M', 'L']);
  expect(imported.rows[0]).toMatchObject({
    id: 'existing',
    pin: point.pin,
    specMm: { M: 535, L: expect.closeTo(584.2, 8) },
    lowerMm: 4,
    upperMm: 6,
    instructions: 'Lay flat.\nUse the fold.',
  });
  expect(imported).toMatchObject({ added: 0, updated: 1 });
});

it('round trips CSV escapes and omits excluded rows from exports', () => {
  const rows = [
    { pom: { ...point, name: '= QA "point"', instructions: 'line 1\nline 2' }, values: [27.5] },
    { pom: { ...point, code: 'B', excluded: true as const }, values: [35] },
  ];
  const imported = importPomCsv(exportPomCsv(rows, ['M']), [], ['M'], 'cm', makeId);
  expect(imported.rows).toHaveLength(1);
  expect(imported.rows[0]).toMatchObject({
    name: '= QA "point"',
    instructions: 'line 1\nline 2',
    specMm: { M: 27.5 },
  });
});

it('rejects invalid CSV without changing the existing row', () => {
  expect(() =>
    importPomCsv('Code,Measurement,M\nA,Front,-100', [point], ['M'], 'mm', makeId),
  ).toThrow('Invalid length');
  expect(point.name).toBe('Front');
});

it('matches only explicit height labels, reads units by column, row and fallback and preserves gaps', () => {
  const csv = 'Code;Measurement;Unit;M/176;L (in);M;Tol +;Tol -;Memo\nA;Front;cm;27,845;2;;0,3;;ok';
  const previous = { ...point, specMm: { M: 260, MH176: 270 }, lowerMm: 2 };
  const result = importPomCsv(csv, [previous], ['M', 'MH176', 'L'], 'mm', makeId, {
    labels: ['M/170', 'M/176', 'L/170'],
    mapping: new Map([[8, '']]),
  });
  expect(result.sizes).toEqual(['MH176', 'L', 'M']);
  expect(result.rows[0]).toMatchObject({
    specMm: { M: 260, MH176: expect.closeTo(278.45, 5), L: 50.8 },
    lowerMm: 2,
    upperMm: 3,
  });
  expect(result.changes[0].values[2]).toEqual({ size: 'M', from: 260, to: undefined });
  expect(previous.specMm).toEqual({ M: 260, MH176: 270 });
});

it('requires explicit handling for unmatched columns and disallows two columns targeting one size', () => {
  const csv = 'Code,Measurement,M,Other\nA,Front,25,30';
  const apply = (mapping: Map<number, string>) =>
    importPomCsv(csv, [point], ['M'], 'cm', makeId, { labels: ['M'], mapping });
  expect(() => apply(new Map())).toThrow(/Match or skip/);
  expect(() => apply(new Map([[3, 'M']]))).toThrow(/listed twice/);
  expect(apply(new Map([[3, '']])).rows[0].specMm).toEqual({ M: 250 });
  expect(apply(new Map([[3, 'OTHER']])).rows[0].specMm).toEqual({ M: 250, OTHER: 300 });
});

it('refuses ambiguous units, duplicate codes and measurements with ambiguous names', () => {
  const parse = (csv: string) => importPomCsv(csv, [point], ['M'], 'mm', makeId);
  expect(() => parse('Measurement,Units,M\nFront,ft,10')).toThrow(/Unknown unit/);
  expect(() => parse('Measurement,Units,Unit,M\nFront,in,cm,10')).toThrow(/Repeated/);
  expect(() => parse('Code,Measurement,M\nA,Front,10\na,Back,20')).toThrow(/twice/);
  expect(() => parse('Measurement,M\nFront,10\nfront,20')).toThrow(/distinct codes/);
});
