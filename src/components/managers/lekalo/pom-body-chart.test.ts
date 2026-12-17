import { expect, it } from 'vitest';
import { shirtBodyRows, suggestPomBodyLinks } from './pom-body-chart';
import type { ShirtPom } from './points-of-measure';

const chest: ShirtPom = { id: 'a', code: 'A', name: 'Chest width', parts: [], manual: true };
it('matches only available body measurements and scales a flat width to the body girth', () => {
  const rows = shirtBodyRows([{ name: 'BODY_MEASUREMENT_NAME_CHEST', valueMm: 936 }], 'M', [
    {
      key: 'BODY_MEASUREMENT_NAME_CHEST',
      label: 'Chest',
      valuesMm: { L: 1000 },
    },
  ]);
  expect(rows[0].valuesMm).toEqual({ M: 936, L: 1000 });
  expect(suggestPomBodyLinks([{ pom: chest, values: [550] }], rows, 'M', 0)[0].grade).toMatchObject(
    { type: 'linked', key: 'BODY_MEASUREMENT_NAME_CHEST', scale: 0.5, baseSize: 'M' },
  );
  expect(suggestPomBodyLinks([{ pom: chest, values: [550] }], rows, 'S', 0)).toEqual([]);
  expect(suggestPomBodyLinks([{ pom: chest, values: [undefined] }], rows, 'M', 0)).toEqual([]);
});
