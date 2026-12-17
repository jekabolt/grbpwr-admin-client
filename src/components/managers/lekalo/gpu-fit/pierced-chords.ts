import type { BodyField } from './body-field';

// Test the actual sampled surface before activating the GPU's
// conservative contact margin. Endpoint skin alone is not a collision.
// The CPU checks once, at rest. The GPU follows moving edges after that.
export function piercedChords(
  terms: ArrayBuffer,
  world: Float64Array,
  field: Pick<BodyField, 'boundsMin' | 'dimensions' | 'data' | 'step'>,
) {
  const {
    boundsMin,
    dimensions: [nx, ny, nz],
    data,
    step,
  } = field;
  const at = (i: number) => data[i]!;
  const words = new Uint32Array(terms);
  let count = 0;
  let deepest = 0;
  for (let o = 0; o < words.length; o += 20) {
    if (words[o + 4] !== 1 || !words[o + 5]) continue;
    const a = 3 * words[o]!,
      b = 3 * words[o + 1]!;
    const mid = (axis: number) =>
      ((world[a + axis]! + world[b + axis]!) / 2 - boundsMin[axis]!) / step;
    const x = mid(0),
      y = mid(1),
      z = mid(2);
    if (x < 0 || y < 0 || z < 0 || x > nx - 1 || y > ny - 1 || z > nz - 1) continue;
    const i = Math.min(Math.floor(x), nx - 2);
    const j = Math.min(Math.floor(y), ny - 2);
    const k = Math.min(Math.floor(z), nz - 2);
    const row = (n: number) => (1 - (x - i)) * at(n) + (x - i) * at(n + 1);
    const plane = (n: number) => (1 - (y - j)) * row(n) + (y - j) * row(n + nx);
    const start = i + nx * (j + k * ny);
    const d = (1 - (z - k)) * plane(start) + (z - k) * plane(start + nx * ny);
    if (d < 0) {
      count++;
      deepest = Math.max(deepest, -d);
    }
  }
  return { count, deepest };
}
