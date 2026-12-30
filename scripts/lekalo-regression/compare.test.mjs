import { expect, it } from 'vitest';
import { compare, expectation } from './compare.mjs';
import before from './before-20e.json';
import accepted from './accepted.json';

const example = {
  stage: 'saved',
  seams: 3,
  pieces: 2,
  size: 'M',
  range: ['S', 'M'],
  blocked: 0,
  reasons: [],
  outlineChanges: ['Test panel · 100 × 200 mm → 125 × 200 mm'],
};
const baseline = expectation(example);
it('retains all original collection cases in the current reference', () => {
  expect(Object.keys(before)).toHaveLength(251);
  for (const id of Object.keys(before)) expect(accepted[id]).toBeDefined();
});
it('keeps archive warnings private and detects their disappearance', () => {
  expect(JSON.stringify(baseline)).not.toContain('Test panel');
  expect(compare(example, baseline)).toBe('stable');
  expect(compare({ ...example, outlineChanges: undefined }, baseline)).toMatch(/different/);
});
it.each([
  [{ pieces: 1 }, 'piece count changed'],
  [{ seams: 2 }, 'seam count changed'],
  [{ range: ['M'] }, 'size count changed'],
  [{ range: ['M', 'L'] }, 'size tokens or applied RUL changed'],
  [{ appliedRul: true }, 'size tokens or applied RUL changed'],
  [{ blocked: 1 }, 'more blocked checks'],
  [{ stage: 'opened' }, 'incomplete check'],
  [{ stage: 'preview' }, 'stage regressed'],
  [{ stage: 'saved', error: 'TypeError: test' }, 'unexpected exception'],
])('rejects a regression in %o', (change, result) => {
  expect(compare({ ...example, ...change }, baseline)).toBe(result);
});
it('distinguishes known DXF refusals, different failures and a successful reopen', () => {
  const dxf = { stage: 'export', error: 'Error: invalid stitch line' };
  const expected = expectation(dxf);
  expect(compare(dxf, expected)).toBe('stable');
  expect(compare({ ...dxf, error: 'Error: lost notch' }, expected)).toMatch(/different/);
  expect(compare({ stage: 'roundtrip' }, expected)).toBe('improved');
});
