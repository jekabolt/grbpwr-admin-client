import { expect, it } from 'vitest';
import { preparePreview, stitchingPreview } from './piece-preview';
import { inspectionHints } from './inspection-hints';

const p = (x: number, y: number) => ({ x, y });
const cut = [p(0, 0), p(100, 0), p(100, 130), p(0, 130)];
const sewing = [p(10, 10), p(90, 10), p(90, 120), p(10, 120)];

it('does not infer an allowance from a missing or incomplete stitching ring', () => {
  for (const path of [undefined, sewing.slice(0, 2), [...sewing, p(NaN, 1)]])
    expect(stitchingPreview(preparePreview('front', cut, { sewing: path }))).toBeUndefined();
});

it('measures a notch on the selected perimeter without changing the source cut or the approved station', () => {
  const source = preparePreview('front', cut, {
    sewing,
    features: {
      pieceLabel: 'Front',
      materialLabel: null,
      quantity: 1,
      grain: null,
      fold: null,
      drills: [],
      internal: [],
      notches: [
        {
          kind: 'notch',
          origin: 'operator',
          at: p(100, 70),
          seg: [p(100, 70), p(96, 70)],
          ranges: [],
          confidence: 1,
          depthMm: 4,
          reviewedStation: true,
          seamSourceAt: p(90, 68),
        },
      ],
    },
  });
  const saved = JSON.stringify(source);
  const visible = stitchingPreview(source)!;
  expect(visible.cut).toBe(sewing);
  expect(visible.sewing).toBeUndefined();
  expect(visible.features?.notches[0].seg).toEqual([p(90, 68), p(86, 68)]);
  const result = inspectionHints([visible, visible], [[], []], '');
  expect(result[0].boundaries.find((line) => line.target)?.peer?.mm).toBe(52);
  expect(JSON.stringify(source)).toBe(saved);
});
