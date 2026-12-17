import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { attachmentFrame, previewMesh } from './pre-fold-preview';

const contour = {
  vertices: [
    [-60, -19],
    [60, -19],
    [60, 26],
    [-60, 26],
  ].map(([x, y]) => ({ pointMm: { x: x!, y: y! } })),
};
describe('pre-fold geometry before Play', () => {
  it('cuts each outline at both tangencies and the crease of an inset guide', () => {
    const pitch = 0.002;
    const widthM = Math.PI * pitch;
    for (const offset of [-pitch / 2, pitch / 2]) {
      const shown = previewMesh(
        [contour],
        [
          {
            path: [
              [-0.05, 0],
              [0.05, 0],
            ],
            angle: 180,
            side: 1,
            toward: 'inside',
            offset,
            widthM,
          },
        ],
      )!;
      const outline = shown.boundary[0]!.map((i) => shown.flat[i]!);
      for (const x of [-60, 60]) {
        const ys = outline.filter((p) => p[0] === x).map((p) => p[1]);
        for (const y of [-500 * widthM, 0, 500 * widthM])
          expect(ys.some((v) => Math.abs(v - y) < 1e-8)).toBe(true);
      }
      const point = (k: number) => new Vector3().fromArray(shown.placed[shown.indices[k]!]!);
      for (let i = 0; i < shown.indices.length; i += 3) {
        const a = point(i),
          b = point(i + 1),
          c = point(i + 2);
        expect(b.sub(a).cross(c.sub(a)).lengthSq()).toBeGreaterThan(0);
      }
    }
  });
  it('turns the pair away from the seam partner without changing the layer spacing', () => {
    for (const sign of [-1, 1]) {
      const frame = attachmentFrame(
        {
          path: [
            [-1, 0],
            [1, 0],
          ],
          side: 1,
          angle: 180,
          widthM: 0.006,
          toward: 'outside',
        },
        [-1, 1].map((x) => ({
          at: new Vector3(x, -0.02, 0),
          target: new Vector3(x, -0.02, -sign),
        })),
      )!;
      expect(frame(new Vector3(1, -0.02, 0)).distanceTo(new Vector3(1, -0.02, 0))).toBeCloseTo(0);
      const a = frame(new Vector3(0, 0, 0.001));
      const b = frame(new Vector3(0, 0, -0.001));
      expect(a.distanceTo(b)).toBeCloseTo(0.002, 8);
      expect(a.z).toBeCloseTo(sign * 0.02, 8);
    }
  });
  it('keeps the original arrangement when no operation is present', () => {
    expect(previewMesh([contour], [])).toBeUndefined();
  });
});
