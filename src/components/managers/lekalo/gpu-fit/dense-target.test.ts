import { expect, it } from 'vitest';
import { detailedTarget } from './dense-target';
it('reserves one station per boundary edge including holes, excluding shared edges', () => {
  const triangles = [
    [0, 1, 2],
    [0, 2, 3],
    [4, 5, 6],
  ] as const;
  const target = (length: number) => detailedTarget({ vertices: { length }, triangles });
  expect(target(7)).toBe(5000);
  expect(target(5000)).toBe(5007);
  expect(target(19999)).toBe(20000);
  expect(target(20000)).toBe(20000);
  expect(() => target(20001)).toThrow('20,000');
});
