import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceEdit, PtMm } from '../../types';
import type { Fault } from '../guard/geometry';
import type { ChainSet, SizeRun } from '../../types';
import { judgeMend, ownPrint, undone } from './auto-mend';

// 6f, 8 Dec — the program mends a place itself when the ready fix (a) removes the fault, (b) adds
// none, (c) stays within CUT_TOLERANCE_MM (0.5) of the size's print, or where it leaves the print,
// of the neighbours' shape.
const p = (x: number, y: number): PtMm => ({ x, y });
const spur: Fault = { kind: 'spur', at: p(50, 0) };
const print = [[p(0, 0), p(100, 0)]];
const along = [p(40, 0), p(60, 0)]; // on the print
const off = [p(40, 0), p(50, 0.8), p(60, 0)]; // 0.8 mm off the print at the middle
const noShape = () => null;

describe('the program mends a place itself (6f, 8 Dec)', () => {
  it('a fix on the print that removes the fault and adds none is applied', () => {
    expect(judgeMend(spur, [spur], [], along, print, noShape)).toBe('print');
  });

  it('a fix that leaves the print by more than 0.5 mm with no second witness is not', () => {
    expect(judgeMend(spur, [spur], [], off, print, noShape)).toBeNull();
  });

  it('…but is, when the neighbours’ shape runs within 0.5 mm of where it leaves the print', () => {
    const shape = [p(0, 0.6), p(100, 0.6), p(100, 10), p(0, 10), p(0, 0.6)];
    expect(judgeMend(spur, [spur], [], off, print, () => shape)).toBe('shape');
    const far = [p(0, 2), p(100, 2), p(100, 10), p(0, 10), p(0, 2)];
    expect(judgeMend(spur, [spur], [], off, print, () => far)).toBeNull();
  });

  it('a fix after which the guard finds something new is not applied', () => {
    const jog: Fault = { kind: 'jog', at: p(70, 0), mm: 1.2 };
    expect(judgeMend(spur, [spur], [jog], along, print, noShape)).toBeNull();
  });

  it('a fix that leaves the fault in place is not applied', () => {
    expect(judgeMend(spur, [spur], [spur], along, print, noShape)).toBeNull();
  });

  it('a corner fix is measured to the two sides continued to the printed crossing', () => {
    // print stops 2 mm short of the corner v = (0, 0) on both sides; the fix runs to v
    const sides = [
      [p(2, 0), p(30, 0)],
      [p(0, 2), p(0, 30)],
    ];
    const corner: Fault = { kind: 'corner_miss', at: p(0, 0), mm: 0.7 };
    const fix = [p(30, 0), p(0, 0), p(0, 30)];
    expect(judgeMend(corner, [corner], [], fix, sides, noShape)).toBe('print');
  });

  it('the blanks of the size’s own dash are print; a wider break is not', () => {
    // a dash of 9 mm ink and 5 mm blank (declared), a break of 12 mm between 40 and 52
    const run = { sizes: [{ rank: 0, label: '32', classId: 1 }] } as unknown as SizeRun;
    const set = {
      classes: [
        { id: 1, role: 'size', chains: [], evidence: [{ kind: 'declared-dash', dash: [9, 5] }] },
      ],
      chains: [],
      printedInk: [
        {
          classId: 1,
          lines: [
            [p(0, 0), p(9, 0)],
            [p(14, 0), p(23, 0)],
            [p(28, 0), p(40, 0)],
            [p(52, 0), p(60, 0)],
          ],
        },
      ],
    } as unknown as ChainSet;
    const own = ownPrint(set, run, 0);
    const across = { kind: 'spur' as const, at: p(18, 0) };
    expect(judgeMend(across, [across], [], [p(0, 0.2), p(23, 0.2)], own, noShape)).toBe('print');
    expect(judgeMend(across, [across], [], [p(28, 0.2), p(60, 0.2)], own, noShape)).toBeNull();
  });

  it('undo makes the place a question again; undoing the undo lets the mend apply', () => {
    const c = { seed: 3, rank: 1 } as PieceCandidate;
    const back: PieceEdit = { kind: 'mend-undo', seed: 3, rank: 1, fault: 'spur', at: p(50.1, 0) };
    expect(undone([back], c, spur)).toBe(true);
    expect(undone([back, { ...back, undo: true }], c, spur)).toBe(false);
    expect(undone([{ ...back, rank: 2 }], c, spur)).toBe(false);
  });
});
