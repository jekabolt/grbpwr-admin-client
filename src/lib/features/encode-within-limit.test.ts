import { describe, expect, it } from 'vitest';

import { canvasHasAlpha, encodeWithinLimit } from './encode-within-limit';

/** A fake canvas encoder: `bytes[type]` is how big that codec writes; `writes` maps a requested
 *  type to the one the engine really writes (Safari: webp → png). */
function encoder(bytes: Record<string, number>, writes: Record<string, string> = {}) {
  const calls: string[] = [];
  const encode = (type: string) => {
    calls.push(type);
    const real = writes[type] ?? type;
    // base64 is 4 chars per 3 bytes
    return `data:${real};base64,${'A'.repeat(Math.ceil((bytes[real] * 4) / 3))}`;
  };
  return { encode, calls };
}

const LIMIT = 28;
const head = (d: string) => d.slice(5, d.indexOf(';'));

describe('encodeWithinLimit', () => {
  it('keeps the wanted format when it fits', () => {
    const { encode } = encoder({ 'image/webp': 10 });
    expect(head(encodeWithinLimit(encode, 'image/webp', () => false, LIMIT))).toBe('image/webp');
  });

  it('Safari: webp silently written as png past the limit → jpeg for an opaque picture', () => {
    const { encode, calls } = encoder(
      { 'image/png': 33, 'image/jpeg': 9 },
      { 'image/webp': 'image/png' },
    );
    const out = encodeWithinLimit(encode, 'image/webp', () => false, LIMIT);
    expect(head(out)).toBe('image/jpeg');
    // the webp it cannot write is not asked twice
    expect(calls.filter((c) => c === 'image/webp')).toHaveLength(1);
  });

  it('Safari: webp written as png UNDER the limit → still jpeg for an opaque picture', () => {
    const { encode } = encoder({ 'image/png': 19, 'image/jpeg': 5 }, { 'image/webp': 'image/png' });
    expect(head(encodeWithinLimit(encode, 'image/webp', () => false, LIMIT))).toBe('image/jpeg');
  });

  it('Safari: webp written as png with alpha → png kept', () => {
    const { encode } = encoder({ 'image/png': 19, 'image/jpeg': 5 }, { 'image/webp': 'image/png' });
    expect(head(encodeWithinLimit(encode, 'image/webp', () => true, LIMIT))).toBe('image/png');
  });

  it('png past the limit → webp where the engine writes webp (alpha kept)', () => {
    const { encode } = encoder({ 'image/png': 40, 'image/webp': 8 });
    expect(head(encodeWithinLimit(encode, 'image/png', () => true, LIMIT))).toBe('image/webp');
  });

  it('never turns a transparent picture into jpeg', () => {
    const { encode, calls } = encoder(
      { 'image/png': 40, 'image/jpeg': 5 },
      { 'image/webp': 'image/png' },
    );
    const out = encodeWithinLimit(encode, 'image/png', () => true, LIMIT);
    expect(head(out)).toBe('image/png');
    expect(calls).not.toContain('image/jpeg');
  });

  it('nothing fits → the first write, unchanged', () => {
    const { encode } = encoder(
      { 'image/png': 90, 'image/jpeg': 50 },
      { 'image/webp': 'image/png' },
    );
    expect(head(encodeWithinLimit(encode, 'image/webp', () => false, LIMIT))).toBe('image/png');
  });
});

describe('canvasHasAlpha', () => {
  it.each([255, 254, 0])('checks even the last pixel of a board preview with alpha %i', (alpha) => {
    const width = 960;
    const height = 1281;
    const canvas = {
      width,
      height,
      getContext: () => ({
        getImageData: (_x: number, y: number, w: number, h: number) => {
          expect(y + h).toBeLessThanOrEqual(height);
          const data = new Uint8ClampedArray(w * h * 4).fill(255);
          if (y + h === height) data[data.length - 1] = alpha;
          return { data };
        },
      }),
    } as unknown as HTMLCanvasElement;
    expect(canvasHasAlpha(canvas)).toBe(alpha < 255);
  });
});
