import { expect, it } from 'vitest';
import { fitSheetViewportBoxToAspect, sheetCameraBounds } from './sheet-viewport';

it('reuses the requested view across a shorter status area and a portrait canvas', () => {
  const initial = { x: 821.125, y: -385.25, w: 617.75, h: 433.5 };
  const { x, y, w, h } = initial;
  const bounds = sheetCameraBounds({ dataset: { sheetCamera: [x, y, w, h].join(' ') } })!;
  const restored = {
    x: bounds.minX,
    y: -bounds.maxY,
    w: bounds.maxX - bounds.minX,
    h: bounds.maxY - bounds.minY,
  };
  const display = (box: typeof initial) => fitSheetViewportBoxToAspect(box, 1136, 788);
  const withAlert = fitSheetViewportBoxToAspect(initial, 1136, 772);
  expect(display(withAlert)).not.toEqual(display(initial));
  expect(display(restored)).toEqual(display(initial));
  expect(fitSheetViewportBoxToAspect(restored, 820, 1050)).toEqual(
    fitSheetViewportBoxToAspect(initial, 820, 1050),
  );
});

it('retains automatic fit when a camera is absent or invalid', () => {
  expect(sheetCameraBounds(null)).toBeUndefined();
  for (const sheetCamera of [undefined, '0 NaN 12 12', '0 1 4', '0 1 -2 0'])
    expect(sheetCameraBounds({ dataset: { sheetCamera } })).toBeUndefined();
});
