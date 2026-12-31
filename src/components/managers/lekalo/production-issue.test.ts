import { describe, expect, it } from 'vitest';
import type { GateCheck, PieceSizeSpec, WriteJob } from 'lib/pattern-import/types';
import type { Plan } from 'lib/pattern-import/write';
import { gateIssue } from './production-issue';
import { gradeEvidence } from './native-release';
import { sharedCutReview } from './grading/shared-cut';

const ring = (inset = 0, dx = 0) => [
  { x: dx + inset, y: inset },
  { x: dx + 160 - inset, y: inset },
  { x: dx + 160 - inset, y: 220 - inset },
  { x: dx + inset, y: 220 - inset },
];
function size(rank: number, sizeToken: string, dx = 0) {
  return {
    rank,
    sizeToken,
    cut: ring(0, dx),
    seam: ring(10, dx),
    notches: [],
    drills: [],
    internal: [],
    grain: null,
    fold: null,
  } as unknown as PieceSizeSpec;
}
function sample() {
  const job = {
    pieces: [
      {
        identity: 'SL_R',
        sourceIdentity: 'original sleeve',
        sizes: [size(0, 'XS'), size(1, 'M'), size(2, 'L', 30)],
      },
    ],
  } as WriteJob;
  const plan = {
    offsets: { SL_R: { dx: 30, dy: 15 } },
    blocks: ['XS', 'M', 'L'].map((labelSize) => ({
      name: 'SL_R_' + labelSize,
      identity: 'SL_R',
      labelSize,
    })),
  } as unknown as Plan;
  const check = {
    id: 'G8-monotone',
    ok: false,
    severity: 'block',
    blocks: ['SL_R_XS', 'SL_R_M', 'SL_R_L'],
    note: 'check sizes',
    sizePairs: [{ identity: 'SL_R', peer: 'M', size: 'L', kind: 'collapse' }],
  } as GateCheck;
  return { job, plan, check };
}
describe('release findings sent to Grading', () => {
  it('uses the exact failing pair and original piece name even when every block is listed', () => {
    const { job, plan, check } = sample();
    const issue = gateIssue(job, plan, [check]);
    expect(issue).toMatchObject({
      code: 'G8-monotone',
      size: 'L',
      pieceId: 'original sleeve',
      gradePairs: [{ size: 'L', peer: 'M' }],
    });
    expect(issue.gradePairs?.[0].share?.proof).toHaveLength(64);
  });
  it('only places a real witness, in drawing coordinates; reciprocal turns are one pair', () => {
    const { job, plan, check } = sample();
    check.sizePairs = undefined;
    const turn = {
      identity: 'SL_R',
      size: 'L',
      peerSize: 'M',
      at: { x: 50, y: 45 },
      kind: 'extra-turn',
      located: true,
    };
    check.shapeIssues = [
      turn,
      { ...turn, size: 'M', peerSize: 'L', located: false },
    ] as GateCheck['shapeIssues'];
    expect(gateIssue(job, plan, [check]).gradePairs).toEqual([
      { size: 'L', peer: 'M', at: { x: 20, y: 30 }, kind: 'extra-turn' },
    ]);
    check.shapeIssues![0].located = false;
    expect(gateIssue(job, plan, [check]).at).toBeUndefined();
  });
  it('keeps both ranks and expires the confirmation on changed geometry, seams, drill positions or identity', () => {
    const { job } = sample();
    const p = job.pieces[0];
    const proof = sharedCutReview(p, 'M', 'L').proof!;
    const read = () =>
      gradeEvidence(job, undefined, [{ pieceId: 'original sleeve', peer: 'M', size: 'L', proof }])(
        'SL_R',
        2,
      );
    expect(gradeEvidence(job)('SL_R', 2)).toBeUndefined();
    expect(read()).toEqual({ confirmedRank: 1 });
    expect(p.sizes).toHaveLength(3);
    p.sizes[2].seam = ring(9, 30);
    expect(read()).toBeUndefined();
    p.sizes[2].seam = ring(10, 31);
    expect(read()).toBeUndefined();
    p.sizes[2] = size(2, 'L', 30);
    p.sizes[2].drills = [{ at: { x: 50, y: 50 } }] as PieceSizeSpec['drills'];
    expect(read()).toBeUndefined();
    p.sizes[2] = size(2, 'L', 30);
    p.sourceIdentity = 'other sleeve';
    expect(read()).toBeUndefined();
    p.sourceIdentity = 'original sleeve';
    p.sizes[1].cut = ring(1);
    p.sizes[2].cut = ring(1, 30);
    expect(sharedCutReview(p, 'M', 'L').proof).not.toEqual(proof);
    expect(read()).toBeUndefined();
  });
});
