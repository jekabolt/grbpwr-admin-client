import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceFamily, Sheet, ChainSet } from '../types';
import { automaticDrafts } from './automatic-draft';
import { waitsForOperator } from './accept-outline';
import { cutOf } from './operator-cut';

const ring = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
  { x: 0, y: 20 },
];
const guard = { status: 'held' as const, issues: [{ kind: 'corner_miss' as const, at: ring[0] }] };
const c = {
  seed: 0,
  rank: 1,
  outcome: 'closed',
  outer: ring,
  guard,
  cornerBase: { points: ring.map((p) => ({ ...p, x: p.x + 0.3 })), guard },
} as PieceCandidate;
const sheet = { texts: [] } as unknown as Sheet;
const chains = { chains: [] } as unknown as ChainSet;
function run(c: PieceCandidate) {
  return automaticDrafts([{ seed: 0, candidates: [c] } as PieceFamily], sheet, chains, [])[0]
    .candidates[0];
}
describe('unattended outline decisions', () => {
  it('uses the displayed ring and preserves its outstanding findings as a system decision', () => {
    const draft = run(c);
    expect(cutOf(draft)?.outer).toEqual(c.cornerBase!.points);
    expect(draft.systemDraft).toMatchObject({ method: 'shown', guard });
    expect(draft.operatorAccepted).toBeUndefined();
    expect(draft.systemAccepted).toBeUndefined();
    expect(waitsForOperator(draft)).toBe(false);
    expect(waitsForOperator(c)).toBe(true);
  });
  it('keeps a manual choice and refuses to invent a cut when all inputs cross themselves', () => {
    const manual = { ...c, operatorCorner: ring };
    expect(run(manual)).toBe(manual);
    const crossed = [ring[0], ring[2], ring[1], ring[3]];
    const absent = {
      ...c,
      outcome: 'leak' as const,
      outer: [],
      cornerBase: { points: crossed, guard },
      gradeHint: { pred: crossed, from: [0, 2], refusals: [] },
    } as PieceCandidate;
    expect(run(absent).systemDraft).toBeUndefined();
  });
});
