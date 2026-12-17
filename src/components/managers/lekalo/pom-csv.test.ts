import { expect, it } from 'vitest';
import { exportPomCsv, importPomCsv } from './pom-csv';
import type { ShirtPom } from './points-of-measure';

const makeId = () => 'new-id';
const point: ShirtPom = {
  id: 'existing',
  code: 'A',
  name: 'Front',
  parts: [],
  pin: { kind: 'inside', pieceId: 'Front', at: { x: 0.4, y: 0.5 } },
};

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
