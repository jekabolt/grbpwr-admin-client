import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceFamily, Sheet, ChainSet } from '../types';
import { automaticDrafts } from './automatic-draft';
import { waitsForOperator } from './accept-outline';
import { cutOf, unconfirmedStretches } from './operator-cut';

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
  it('retains the verified bridge and the original runs when the remaining gap takes a template', () => {
    const bridge = { x: 20.25, y: 10 };
    const middle = { x: 8, y: 20.1 };
    const candidate = {
      ...c,
      outcome: 'leak',
      stretchLine: {
        template: { rank: 2, ring },
        runs: [
          [ring[0], ring[1]],
          [ring[2], middle, ring[3]],
        ],
        gaps: [
          {
            i: 0,
            from: ring[1],
            to: ring[2],
            grade: { from: [0, 2] },
            proof: { key: 'bridge' },
            closed: { by: 'system', pts: [ring[1], bridge, ring[2]] },
          },
          { i: 1, from: ring[3], to: ring[0] },
        ],
      },
    } as unknown as PieceCandidate;
    const draft = run(candidate);
    expect(draft.outer).toEqual([ring[0], ring[1], bridge, ring[2], middle, ring[3]]);
    expect(draft.systemDraft).toMatchObject({
      method: 'local-stretches',
      from: [0, 2],
      stretches: [
        { start: 1, end: 3, method: 'verified-bridge', proofKey: 'bridge' },
        { start: 5, end: 0, method: 'template', from: [2] },
      ],
    });
    expect(unconfirmedStretches(draft)).toEqual([[ring[3], ring[0]]]);
    expect(draft.systemAccepted).toBeUndefined();
    expect(draft.operatorCorner).toBeUndefined();
    const bridgeGap = candidate.stretchLine!.gaps[0];
    bridgeGap.closed = undefined;
    expect(run(candidate)).toBe(candidate);
    bridgeGap.proof = undefined;
    expect(run(candidate).systemDraft?.method).not.toBe('local-stretches');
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
