import { describe, expect, it } from 'vitest';
import { chestShares, chestProtection, blockedChestShare, verifyChestWidths } from './chest-review';
import type { WorkspacePatternGeometry } from '../workspace-pieces';

describe('half chest across two fronts and a full back', () => {
  const fronts = [{ pieceId: 'R' }, { pieceId: 'L' }];
  it('converts the requested share to widths and back to the half measurement', () => {
    for (const delta of [10, -8.5, 0.2])
      for (const percent of [0, 33.3, 60, 100]) {
        const { widths, front, back } = chestShares(delta, percent);
        expect(widths[0]).toBeCloseTo(front);
        expect(widths[1]).toBeCloseTo(front);
        expect(widths[2]).toBeCloseTo(2 * back);
        expect(widths.reduce((sum, n) => sum + n, 0) / 2).toBeCloseTo(delta);
      }
    expect(chestShares(10, 60).widths).toEqual([6, 6, 8]);
  });
  it('keeps the residual on the protected part until the operator changes the share', () => {
    const panels = [...fronts, { pieceId: 'B', protection: 'Protected' }];
    expect(blockedChestShare(panels, 10, 60)?.residual).toBe(4);
    expect(blockedChestShare(panels, 10, 100)).toBeUndefined();
    expect(
      blockedChestShare(
        [{ pieceId: 'R', protection: 'Protected' }, { pieceId: 'L' }, { pieceId: 'B' }],
        -10,
        60,
      )?.residual,
    ).toBe(-3);
    for (const share of [-1, 101, NaN]) expect(() => chestShares(5, share)).toThrow();
  });
  it('honours locks by size, renames and an existing shape override', () => {
    const state: WorkspacePatternGeometry = {
      pieces: [],
      removed: [],
      grading: {
        version: 1,
        sheets: [
          {
            pieceId: 'R',
            base: 'M',
            sizes: ['M', 'L', 'XL', '2XL'],
            anchors: [],
            locked: ['L'],
            rows: [
              { size: '2XL', sourceSize: 'XXL' },
              {
                size: 'XL',
                override: [
                  { x: 0, y: 0 },
                  { x: 1, y: 0 },
                  { x: 0, y: 1 },
                ],
              },
            ],
          },
        ],
      },
    };
    expect(chestProtection(state, 'L', 'R')).toBe('Protected');
    expect(chestProtection(state, 'L', 'B')).toBeUndefined();
    expect(chestProtection(state, 'XL', 'R')).toBe('Review grade edit');
    expect(chestProtection(state, 'XXL', 'R')).toBe('Check size mapping');
    expect(chestProtection(state, '2XL', 'R')).toBe('Check size mapping');
  });
  it('detects opposite errors in the two fronts even when the sum is correct', () => {
    const measure = (widths: number[]) => ({
      frames: widths.map((width, i) => ({ pieceId: ['R', 'L', 'B'][i], width })),
    });
    verifyChestWidths(measure([300, 300, 600]), measure([306, 306, 608]), 10, 60);
    expect(() =>
      verifyChestWidths(measure([300, 300, 600]), measure([305, 307, 608]), 10, 60),
    ).toThrow('R');
  });
});
