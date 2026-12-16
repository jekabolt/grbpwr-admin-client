import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceFamily, PtMm } from '../types';
import { fitStretch, localGrade } from './local-grade';

const p = (x: number, y: number) => ({ x, y });
function family() {
  const shape = (d: number) => [
    p(0, 0),
    p(90 + d, 0),
    p(103 + d, 16),
    p(85 + d, 107 + d),
    p(-4, 82 + d),
  ];
  const closed = (rank: number) =>
    ({
      seed: 1,
      rank,
      outcome: 'closed',
      outer: shape(rank * 2),
      guard: { status: 'ready', issues: [] },
    }) as unknown as PieceCandidate;
  const c = {
    seed: 1,
    rank: 1,
    outer: [],
    outcome: 'leak',
    gradeHint: { pred: shape(2), from: [0, 2], refusals: [] },
    printedFragmentSources: [
      { src: { file: 'one', page: 0, op: 1, sub: 0 }, from: 0, to: 1, line: [p(15, 0), p(20, 0)] },
    ],
  } as unknown as PieceCandidate;
  const f = { seed: 1, candidates: [closed(0), c, closed(2)] } as PieceFamily;
  return { c, f };
}
describe('grading one missing stretch between the actual printed ends', () => {
  it('uses the same interval on both bracketing sizes and refuses the other way round', () => {
    const { c, f } = family(),
      transfer = localGrade(f, c)!;
    const a = p(20, 0.1),
      b = p(35, -0.1);
    const grade = transfer(a, b)!;
    expect(grade.from).toEqual([0, 2]);
    expect(grade.points[0]).toEqual(a);
    expect(grade.points.at(-1)).toEqual(b);
    expect(Math.max(...grade.points.map((p) => Math.abs(p.y)))).toBeLessThan(0.11);
    expect(transfer(b, a)).toBeUndefined();
    expect(transfer(a, a)).toBeUndefined();
    expect(
      localGrade(f, { ...c, gradeHint: { ...c.gradeHint!, extrapolated: true } }),
    ).toBeUndefined();
    expect(localGrade({ ...f, candidates: f.candidates.slice(1) }, c)).toBeUndefined();
    expect(c.outer).toEqual([]);
  });
  it('keeps the incoming and outgoing endpoints even when the template projects both to one vertex', () => {
    const from = p(3, 10),
      to = p(8, 12),
      flat: PtMm[] = [p(5, 5), p(5, 5)];
    expect(fitStretch(flat, from, to)).toEqual([from, to]);
  });
});
