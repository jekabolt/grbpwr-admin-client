import { expect, it } from 'vitest';
import { wrappedContacts, type WrappedLayers } from './wrapped-contacts';

const layers: WrappedLayers = {
  inner: ['a'],
  outer: ['b'],
  axisM: [
    [2, 3, 4],
    [2, 3, 5],
  ],
};
const panels = [
  { id: 'a', vertexStart: 0, vertexCount: 3 },
  { id: 'b', vertexStart: 3, vertexCount: 3 },
];
function layout(x: number) {
  return {
    positions: Float32Array.of(
      1,
      0,
      0,
      0,
      0,
      1,
      1,
      0,
      0,
      1,
      0,
      0,
      x,
      -2,
      0,
      0,
      x,
      -2,
      1,
      0,
      x,
      2,
      1,
      0,
    ),
    origin: [2, 3, 4],
    indices: [0, 1, 2, 3, 4, 5],
  };
}
it('detects an open gap even with a projected edge of zero length', () => {
  expect(wrappedContacts(layout(2), panels, [layers])).toEqual([layers]);
});
it('rejects a face cutting through the layer even if its vertices clear it', () => {
  expect(wrappedContacts(layout(0.5), panels, [layers])).toEqual([]);
  const through = layout(2);
  through.positions.set([-2, 0, 1, 0], 16);
  expect(wrappedContacts(through, panels, [layers])).toEqual([]);
});
it('names missing geometry instead of deriving it from the piece name', () => {
  expect(() => wrappedContacts(layout(2), panels.slice(0, 1), [layers])).toThrow(
    'missing wrapped panel b',
  );
});
