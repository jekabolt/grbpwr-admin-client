import { describe, expect, it } from 'vitest';
import type { PieceCandidate } from 'lib/pattern-import/types';
import { bridgeResult } from './bridge-result';

const line = (pts: number[]) => new Float32Array(pts);
const previews = [line([0, 0, 0, 100]), line([200, 0, 200, 100])];
const cand = (c: Partial<PieceCandidate>) => c as PieceCandidate;

describe('bridgeResult (6f, 7 Dec: a drawn stretch is never answered with silence)', () => {
  it('a leak with an end off every line rings that end and says how far it is', () => {
    const b = { from: { x: 0, y: 50 }, to: { x: 192, y: 50 } };
    const got = bridgeResult(cand({ outcome: 'leak' }), b, previews, new Set());
    expect(got?.text).toBe(
      'Drawn, but the size still leaks — the end did not land on a line (8 mm away).',
    );
    expect(got?.ring).toEqual({ x: 192, y: 50 });
  });

  it('a leak with both ends on lines says it leaks elsewhere, no ring', () => {
    const b = { from: { x: 0, y: 50 }, to: { x: 200, y: 50 } };
    const got = bridgeResult(cand({ outcome: 'leak' }), b, previews, new Set());
    expect(got?.text).toMatch(/both ends are on lines/);
    expect(got?.ring).toBeUndefined();
  });

  it('an ignored line is not a landing', () => {
    const b = { from: { x: 0, y: 50 }, to: { x: 200, y: 50 } };
    const got = bridgeResult(cand({ outcome: 'leak' }), b, previews, new Set([1]));
    expect(got?.ring).toEqual({ x: 200, y: 50 });
  });

  it('a closed size along a stretch longer than the file check allows is told so', () => {
    const b = { from: { x: 0, y: 50 }, to: { x: 200, y: 50 } };
    const c = cand({
      outcome: 'closed',
      derived: [{ kind: 'operator-bridge', pts: [b.from, b.to] }],
    });
    expect(bridgeResult(c, b, previews, new Set())?.text).toBe(
      'Drawn — 200 mm with no print under it; the file check allows 32 mm. It will stop the file on Check.',
    );
  });

  it('a closed size within the allowance, or not along the stretch, keeps the usual hint', () => {
    const short = { from: { x: 0, y: 50 }, to: { x: 20, y: 50 } };
    const used = cand({
      outcome: 'closed',
      derived: [{ kind: 'operator-bridge', pts: [short.from, short.to] }],
    });
    expect(bridgeResult(used, short, previews, new Set())).toBeNull();
    const long = { from: { x: 0, y: 50 }, to: { x: 200, y: 50 } };
    expect(bridgeResult(cand({ outcome: 'closed' }), long, previews, new Set())).toBeNull();
  });
});
