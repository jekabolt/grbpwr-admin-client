import { expect, it } from 'vitest';
import { resultRows } from './result-rows';

it('joins what reads the same and leaves out zeros', () => {
  const skipped = { VECTOR: 4, BOOLEAN_OPERATION: 2, INSTANCE: 1, SOMETHING_NEW: 3 };
  expect(resultRows({ board: { objectCount: 10 }, missingPictures: 0, skipped })).toEqual([
    ['objects', 10],
    ['skipped icons', 6],
    ['skipped components', 1],
    ['skipped other', 3],
  ]);
});
