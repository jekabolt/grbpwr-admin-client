import { describe, expect, it } from 'vitest';
import type { Chain, PieceFamily, PtMm, Style } from '../types';
import { lookSig } from '../chains/make';
import type { Signature } from '../chains/motif';
import { withOperatorPens } from './guard/pdf-ink';
import { dashPen, outlinesOn, penPick, piecesOn } from './size-pen';
import {
  answersDroppedByRescope,
  legendRevOf,
} from 'components/managers/tech-card/components/pattern-import/answers';

const style = (id: number, dash: number[] | null, widthMm = 0.35): Style => ({
  id,
  strokeRgb: [35, 31, 32],
  widthMm,
  dash,
  layer: null,
  fill: false,
  clip: null,
});
const line = (id: number, st: number, x: number): Chain => ({
  id,
  pts: [
    { x, y: 0 },
    { x, y: 50 },
    { x, y: 100 },
  ],
  closed: false,
  ranges: [],
  motif: null,
  style: st,
  lengthMm: 100,
});
const sig = (vec: number[], reliable = true) =>
  ({ vec: Float64Array.from(vec), reliable }) as unknown as Signature;

describe('stage 3: show me the line of size N', () => {
  it('a PDF dash: the clicked stroke is the key, every stroke of that pen is lit', () => {
    const styles = [style(1, [3, 1]), style(2, [4.5, 1.5]), style(3, [5, 1, 1, 1])];
    const chains = [line(0, 1, 0), line(1, 2, 10), line(2, 3, 20), line(3, 1, 300)];
    const got = penPick({ chains }, styles, [{ id: 0, d: 0.2 }], '4')!;
    expect(got.mode).toBe('dash');
    expect(got.pen).toEqual({ size: '4', dash: [3, 1], width: 0.35 });
    // the scaled twin [4.5,1.5] is the same proportion — the legend pen reads it the same way
    expect(got.chains.sort()).toEqual([0, 1, 3]);
    // limited to one piece's region
    const box = { minX: -5, minY: -5, maxX: 50, maxY: 105 };
    expect(penPick({ chains }, styles, [{ id: 0, d: 0.2 }], '4', box)!.chains.sort()).toEqual([
      0, 1,
    ]);
    expect(dashPen(style(9, null), '4')).toBeUndefined();
    // a period with a trailing zero pair (Tansy) still lights its own strokes
    const zs = [style(1, [9.88, 1.06, 0.35, 1.06, 0, 0])];
    const z = penPick({ chains: [line(0, 1, 0), line(1, 1, 10)] }, zs, [{ id: 0, d: 0 }], '4')!;
    expect(z.chains.sort()).toEqual([0, 1]);
  });

  it('a rhythm of sub-paths (one PDF style for all sizes): the look of the clicked line', () => {
    const styles = [style(1, null)];
    const chains = [line(0, 1, 0), line(1, 1, 10), line(2, 1, 20), line(3, 1, 30)];
    lookSig.set(chains[0].pts, sig([1, 0, 0]));
    lookSig.set(chains[1].pts, sig([0.95, 0.31, 0])); // cos 0.95 — same look
    lookSig.set(chains[2].pts, sig([0, 1, 0])); // another size's rhythm
    lookSig.set(chains[3].pts, sig([0.9, 0.43, 0], false)); // unreliable: needs attachCos 0.93
    const got = penPick({ chains }, styles, [{ id: 0, d: 0.1 }], '72')!;
    expect(got.mode).toBe('rhythm');
    expect(got.pen).toBeUndefined();
    expect(got.chains.sort()).toEqual([0, 1]);
    // a line with no look and no dash gives nothing
    const bare = [line(0, 1, 0)];
    expect(penPick({ chains: bare }, styles, [{ id: 0, d: 0 }], '72')).toBeUndefined();
  });

  it('the preview names the pieces and the closed outlines of other sizes on those lines', () => {
    const chains = [line(0, 1, 0), line(1, 1, 500)];
    const ring: PtMm[] = [
      { x: -10, y: -10 },
      { x: 10, y: -10 },
      { x: 10, y: 110 },
      { x: -10, y: 110 },
    ];
    const fam = {
      seed: 7,
      candidates: [
        { rank: 0, outcome: 'leak', outer: [], walls: [] },
        { rank: 1, outcome: 'closed', outer: ring, walls: [0] },
      ],
    } as unknown as PieceFamily;
    expect(piecesOn({ chains }, [fam], [0])).toEqual([7]);
    expect(piecesOn({ chains }, [fam], [1])).toEqual([]);
    expect(outlinesOn([fam], [0], 0)).toEqual([{ seed: 7, rank: 1 }]);
    expect(outlinesOn([fam], [0], 1)).toEqual([]);
  });

  it('a pen shown for N replaces the legend key of N and any key drawn with the same pen', () => {
    const legend = {
      dashes: [
        { size: '4', dash: [2, 2], width: 0.3 },
        { size: '5', dash: [3, 1], width: 0.35 },
        { size: '6', dash: [1, 1], width: 0.3 },
      ],
      tiles: [],
    };
    const pen = { size: '4', dash: [3, 1], width: 0.35 };
    expect(withOperatorPens(legend, []).dashes).toBe(legend.dashes);
    expect(withOperatorPens(legend, [pen]).dashes).toEqual([
      { size: '6', dash: [1, 1], width: 0.3 },
      pen,
    ]);
  });

  it('a pen is a new reading (another answer scope); undo gives the old reading back', () => {
    const base = { legend: [], legendConfirmed: [], chainAssign: [] };
    const rhythm = {
      size: '72',
      by: 'operator' as const,
      mode: 'rhythm' as const,
      scope: 'all' as const,
      rank: 0,
      lines: 2,
      lengthMm: 200,
      assign: [{ sheet: 0, keys: ['k1', 'k2'], to: { rank: 0 } }],
    };
    const dash = {
      ...rhythm,
      mode: 'dash' as const,
      assign: undefined,
      pens: [{ size: '72', dash: [3, 1], width: 0.35 }],
    };
    const none = legendRevOf({ ...base, sizePens: [] });
    expect(none).toBeUndefined();
    const r1 = legendRevOf({ ...base, sizePens: [rhythm] });
    const r2 = legendRevOf({ ...base, sizePens: [rhythm, dash] });
    expect(r1).toBeDefined();
    expect(r2).not.toBe(r1);
    // undo = the last pen dropped: the reading is the one before it
    expect(legendRevOf({ ...base, sizePens: [rhythm, dash].slice(0, -1) })).toBe(r1);
    // the same line answer given by LINEFIX is the same reading
    expect(legendRevOf({ ...base, chainAssign: rhythm.assign })).toBe(r1);
  });

  it('counts the details answers a new reading drops', () => {
    expect(
      answersDroppedByRescope({
        fileAllowance: null,
        foldListChecked: ['a'],
        confirmedNames: [1, 2],
        editedNames: [],
        confirmedQuantities: { 3: 'q' },
        overrides: {},
        operatorGrain: {},
        operatorFold: {},
        assignment: null,
        answerCtx: null,
      }),
    ).toBe(4);
  });
});
