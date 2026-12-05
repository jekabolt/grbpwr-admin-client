import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily, PtMm } from '../types';
import { absentPairs, absentSizeEdit, applyAbsentSizes } from './absent-size';
import { waitsForOperator } from './accept-outline';

const ring: PtMm[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
];
const size = (rank: number, extra: Partial<PieceCandidate> = {}) =>
  ({ seed: 1, rank, outcome: 'closed', outer: ring, ...extra }) as PieceCandidate;
const fam = (...candidates: PieceCandidate[]) => ({ seed: 1, candidates }) as PieceFamily;

describe('stage 2: an open size the operator says is not there', () => {
  it('a leaked size marked absent waits for nobody and has no cut; undo (edit gone) reopens it', () => {
    const open = size(2, { outcome: 'leak' });
    const edit = absentSizeEdit(open, 'not-in-piece')!;
    const [f] = applyAbsentSizes([fam(size(1), open)], [edit]);
    const marked = f.candidates[1];
    expect(marked.operatorAbsent).toEqual({ reason: 'not-in-piece' });
    expect(waitsForOperator(marked)).toBe(false);
    const [back] = applyAbsentSizes([fam(size(1), open)], []);
    expect(waitsForOperator(back.candidates[1])).toBe(true);
  });

  it('a size with a cut is never absent: no edit offered, a stale mark does not apply', () => {
    expect(absentSizeEdit(size(1), 'not-in-file')).toBe(undefined);
    const rebuilt = size(2, { outcome: 'tiny', operatorCorner: ring });
    const [f] = applyAbsentSizes(
      [fam(rebuilt)],
      [{ kind: 'absent-size', seed: 1, rank: 2, reason: 'not-in-file' }],
    );
    expect(f.candidates[0]).toBe(rebuilt);
  });

  it('the latest mark wins; the manifest pairs carry each spec its tokens and reason', () => {
    const open = size(2, { outcome: 'tiny' });
    const [f] = applyAbsentSizes(
      [fam(size(1), open)],
      [
        { kind: 'absent-size', seed: 1, rank: 2, reason: 'not-in-piece' },
        { kind: 'absent-size', seed: 1, rank: 2, reason: 'not-in-file' },
      ],
    );
    const tokens: Record<number, string> = { 1: 'M', 2: 'L' };
    expect(
      absentPairs(
        [
          { identity: 'FP', seed: 1 },
          { identity: 'FL', seed: 1 },
        ],
        [f],
        (r) => tokens[r],
      ),
    ).toEqual([
      { identity: 'FP', token: 'L', reason: 'not-in-file' },
      { identity: 'FL', token: 'L', reason: 'not-in-file' },
    ]);
  });
});
