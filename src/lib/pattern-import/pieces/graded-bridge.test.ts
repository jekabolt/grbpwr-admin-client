import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceEdit, PieceFamily, PtMm, SizeRun } from '../types';
import { applyStretches, foundLine } from './stretch';
import type { GuardPage } from './guard/pdf-ink';

const p = (x: number, y: number): PtMm => ({ x, y });
const src = (op: number) => ({ file: 'pdf', page: 0, sub: 0, op });
function setup() {
  const shape = (d: number) => [
    p(10, 10),
    p(90 + d, 10),
    p(103 + d, 26),
    p(85 + d, 107 + d),
    p(14, 82 + d),
  ];
  const ready = (rank: number) =>
    ({
      seed: 1,
      rank,
      outcome: 'closed',
      outer: shape(rank),
      guard: { status: 'ready', issues: [] },
    }) as unknown as PieceCandidate;
  const fragments = [[p(20, 10), p(26, 10)], [p(31, 10), p(38, 10)], [p(31, 10.05)]];
  const refs = fragments.slice(0, 2).map((line, i) => ({ src: src(i), from: 0, to: 4, line }));
  const marks = [
    ...refs.map((r) => ({ src: r.src, points: r.line })),
    { src: src(2), points: [p(28, 10)] },
    { src: src(3), points: [p(30, 10)] },
  ];
  const c = {
    seed: 1,
    rank: 1,
    outcome: 'leak',
    outer: [],
    printedFragments: fragments,
    printedFragmentSources: refs,
    printedMarkSources: marks,
    gradeHint: { pred: shape(1), from: [0, 2], refusals: [] },
  } as unknown as PieceCandidate;
  const f = { seed: 1, candidates: [ready(0), c, ready(2)] } as PieceFamily;
  const run = { sizes: [{ rank: 1, label: 'M', classId: 1 }] } as SizeRun;
  const set = {
    chains: [],
    classes: [{ id: 1, evidence: [{ kind: 'recovered-motif', motif: [6, 3] }] }],
  } as unknown as ChainSet;
  const paths = marks.map((m, id) => ({ id, style: 0, src: m.src, pts: m.points, closed: false }));
  const pg = {
    pose: {
      file: 'pdf',
      page: 0,
      widthMm: 100,
      heightMm: 110,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    polygonPaint: { paths, straight: new Set(paths.map((p) => p.id)) },
    styles: [{ strokeRgb: [0, 0, 0], widthMm: 0.3 }],
  } as unknown as GuardPage;
  return { c, f, set, run, pg };
}
describe('own printed strokes, neighbour grade and the saved bridge', () => {
  it('writes only the supported interval and reopens it after an operator undo or an evidence change', () => {
    const { c, f, set, run, pg } = setup();
    const base = foundLine(f, c, set, run, [], [pg])!;
    const gap = base.gaps.find((g) => g.mm === 5)!;
    expect(gap.proof?.sources.map((s) => s.op)).toEqual([0, 1, 2, 3]);
    const edit: PieceEdit = {
      kind: 'system-stretch',
      seed: c.seed,
      rank: c.rank,
      key: gap.proof!.key,
    };
    const read = (edits: PieceEdit[]) =>
      applyStretches([f], set, run, edits, [pg])[0].candidates[1];
    const accepted = read([edit]);
    expect(accepted.stretchLine!.gaps[gap.i].closed?.by).toBe('system');
    expect(accepted.stretchLine!.runs).toEqual(base.runs);
    expect(accepted.stretchLine!.gaps.filter((g) => g.closed)).toHaveLength(1);
    expect(accepted.operatorCorner).toBeUndefined();
    expect(accepted.outcome).toBe('leak');
    const undo: PieceEdit = {
      kind: 'stretch',
      seed: 1,
      rank: 1,
      key: base.key,
      from: gap.from,
      to: gap.to,
      pts: [],
      source: 'size',
      by: 'operator',
      undo: true,
    };
    expect(read([edit, undo]).stretchLine!.gaps[gap.i].proof).toBeUndefined();
    const path = {
      id: 99,
      src: src(99),
      style: 0,
      closed: false,
      pts: [p(27, 10.22), p(30, 10.22)],
    };
    pg.polygonPaint!.paths.push(path);
    expect(read([edit]).stretchLine!.gaps[gap.i].closed).toBeUndefined();
  });
  it('keeps the gap open when the source marks or a grade anchor are missing', () => {
    const { c, f, set, run, pg } = setup();
    pg.polygonPaint!.paths.pop();
    expect(foundLine(f, c, set, run, [], [pg])!.gaps.some((g) => g.proof)).toBe(false);
    f.candidates[2].guard!.status = 'held';
    expect(foundLine(f, c, set, run, [], [pg])!.gaps.some((g) => g.grade)).toBe(false);
  });
  it('does not fit an exterior bridge onto a parallel interior line drawn with the same pen', () => {
    const { c, f, set, run, pg } = setup();
    const points = new Set([
      ...(c.printedFragments ?? []).flat(),
      ...(c.printedMarkSources ?? []).flatMap((m) => m.points),
    ]);
    for (const point of points) point.y += 15;
    const line = foundLine(f, c, set, run, [], [pg])!;
    const gap = line.gaps.find((g) => g.mm === 5)!;
    expect(gap.grade!.outsideGradeMm).toBeGreaterThan(10);
    expect(gap.proof).toBeUndefined();
  });
});
