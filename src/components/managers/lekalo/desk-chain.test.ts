import { it, expect, describe } from 'vitest';
import { balance, seeSeam } from './desk-fit';
import { prepareWalk } from './desk-align';
import { chainContacts, chooseSpans, orderedSpans, verifySpans } from './desk-chain';
import { applyWorkspacePattern } from './workspace-pieces';
import { readShirtDraftProject } from './draft-project';
import { applyShirtCustomSeams } from './sewing';
import { appendContourMove } from './contour-geometry';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdits } from './piece-edits';
import { measured, type ContourPlan } from './contour-review';
import { applyShirtDrawnMarks } from './pattern-marks';
import { inspectSeam, locateShift, validateShift } from './contour-seams';
import { beginDesk, draftResult, travelDesk, restoreDesk, type DeskState } from './contour-session';
import { pairEdit } from './production-pair';
import { repairTarget, tryRepair } from './desk-repair';
import { inspectPattern } from './studio-check';
const skipped = new Set<string>(),
  tolerance = { unit: 'mm' as const, limit: 3 };
const read = (state: DeskState) => seeSeam(state, 'b', 'join', skipped, tolerance).change!.row!;
async function table(lock = false, both = false) {
  const { fixture } = await readShirtDraftProject({
    id: '00000000-0000-0000-0000-000000000041',
    kind: 'draft',
    name: 'Match sections',
    size: 'M',
  });
  const base = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: ['a', 'b', 'c', 'd'].map((id, i) => {
      const y = [both ? 102 : 212, 94, 105, 110][i]!;
      return {
        id,
        name: id,
        outline: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y },
          { x: 0, y },
        ],
      };
    }),
  });
  const edge = (pieceId: string) => ({ pieceId, from: pieceId + ':cut:1', to: pieceId + ':cut:2' });
  function plan(edits: ShirtPieceEdits): ContourPlan {
    const candidate = applyShirtCustomSeams(applyShirtPieceEdits(base, edits), [
      {
        id: 'join',
        name: 'Sleeve',
        direction: 'reversed',
        plannedRatio: 1.02,
        notchSections: true,
        equalLength: lock ? true : undefined,
        a: edge('a'),
        aTail: both ? [edge('d')] : undefined,
        b: edge('b'),
        bTail: [{ ...edge('c'), walkBackward: true }],
      },
    ]);
    function previous(id: string) {
      return (
        edits[id] ?? {
          name: id,
          ...shirtPieceDimensions(base.pieces.find((p) => p.pieceId === id)!),
          moves: [],
        }
      );
    }
    return {
      candidate,
      edits,
      base,
      adjust(step) {
        if (!('move' in step)) throw Error('Unexpected mark');
        return plan({
          ...edits,
          [step.pieceId]: appendContourMove(previous(step.pieceId), step.move),
        });
      },
      operate(id, op) {
        if (op.kind !== 'production' || op.repair.action !== 'pair')
          throw Error('Unexpected operation');
        return plan({ ...edits, [id]: pairEdit(base, candidate, id, previous(id), op.repair) });
      },
      apply() {
        throw Error('Unexpected commit');
      },
    };
  }
  const root = plan({});
  return beginDesk(root.candidate, root);
}
function replay(s: DeskState) {
  const raw = JSON.stringify({
    active: 'c',
    version: 'one',
    past: s.past,
    future: s.future,
    result: draftResult(s.plan),
  });
  return restoreDesk(raw, s.source, s.root, 'one').state;
}
describe('Edit Contour production and compound joins', () => {
  it('walks reversed chains and respects the reversal of a single run', async () => {
    const row = read(await table());
    expect(orderedSpans(row, 1).map((p) => [p.span.pieceId, p.lo, p.hi, p.reverse])).toEqual([
      ['c', 0, 105, false],
      ['b', 105, 199, true],
    ]);
    expect(chooseSpans(row.seam, 'a')).toEqual([0, 1]);
    expect(chooseSpans(row.seam, 'b')).toEqual([0, 0]);
  });
  it('connects each of the three overlapping sections on a four-piece walk', async () => {
    let state = await table(false, true);
    for (const id of ['a', 'b', 'c', 'd']) {
      const row = inspectPattern(state.plan, skipped, tolerance).find(
        (r) => r.id === id && r.title === 'Stitch line',
      )!;
      const target = repairTarget(state, row)!;
      state = tryRepair(state, target, {
        kind: 'production',
        repair: { action: 'pair', mode: 'zero', mm: 0 },
      }).next;
    }
    const walk = prepareWalk(state.plan.candidate, 'join');
    if (walk.status !== 'ready') throw Error(walk.message);
    const links = chainContacts(walk);
    expect(links.map(({ a, b }) => [a.run.pieceId, b.run.pieceId])).toEqual([
      ['a', 'c'],
      ['d', 'c'],
      ['d', 'b'],
    ]);
    expect(links.every(({ a, b }) => Number.isFinite(a.at.y + b.at.y))).toBe(true);
  });
  it.each([
    ['c', 1, 105],
    ['b', 0, 94],
  ] as const)(
    'moves a paired notch only on the chosen run %s, in sewing direction',
    async (piece, index, length) => {
      const start = (await table()).plan.candidate;
      const sample = (fraction: number) =>
        applyShirtDrawnMarks(
          start,
          ['a', piece].map((pieceId) => ({
            id: pieceId + '-n',
            pieceId,
            mode: 'notch',
            points: [],
            edges: [pieceId + ':cut:1', pieceId + ':cut:2'],
            edgeFraction: pieceId === 'a' ? (piece === 'b' ? 0.75 : 0.25) : fraction,
          })),
        );
      const current = sample(0.55);
      const before = measured(sample(0.5), skipped).rows.get('join')!;
      const after = measured(current, skipped).rows.get('join')!;
      const { level } = inspectSeam(before, after, tolerance);
      expect(level.kind).toBe('notch');
      const address = { side: 1 as const, index };
      const restore = locateShift(current, piece, before, after, level, undefined, address);
      expect(restore.repair?.id).toBe(piece + '-n');
      expect(restore.repair?.at.y).toBeCloseTo(length * 0.5);
      expect(() => validateShift(before, restore.repair!)).not.toThrow();
      expect(
        locateShift(current, piece, before, after, level, 100, address).repair,
      ).toBeUndefined();
      expect(
        locateShift(current, piece === 'c' ? 'b' : 'c', before, after, level, undefined, {
          side: 1,
          index: 1 - index,
        }).repair,
      ).toBeUndefined();
    },
  );
  it.each(['first', 'second', 'both'] as const)(
    'balances %s over the complete join as one undoable edit',
    async (choice) => {
      const s = await table();
      const before = read(s);
      const { next } = balance(s, 'c', 'join', choice, skipped, tolerance, 'free', [0, 1]);
      const after = read(next);
      expect(Math.abs(after.b - 1.02 * after.a)).toBeLessThan(0.02);
      expect(after.sides[1][0]!.lengthMm).toBe(before.sides[1][0]!.lengthMm);
      expect(next.past).toHaveLength(1);
      expect(s.past).toEqual([]);
      expect(read(travelDesk(next, false)).b).toEqual(before.b);
      expect(read(travelDesk(replay(travelDesk(next, false)), true)).a).toBeCloseTo(after.a);
      expect(read(replay(next)).b).toBeCloseTo(after.b);
    },
  );
  it('supports tails on both sides, rejects changed neighbors and implicit assignments', async () => {
    const s = await table(false, true);
    const next = balance(s, 'd', 'join', 'both', skipped, tolerance, 'free', [1, 1]).next;
    expect(read(next).differenceMm).toBeCloseTo(0, 1);
    expect(() => verifySpans(read(s), read(next), [0, 0], 'both')).toThrow('Another section');
    expect(() => balance(s, 'd', 'join', 'both', skipped, tolerance)).toThrow('section');
    expect(() => balance(s, 'd', 'join', 'first', skipped, tolerance, 'free', [9, 1])).toThrow();
    const locked = await table(true);
    expect(() =>
      balance(locked, 'b', 'join', 'second', skipped, tolerance, 'free', [0, 0]),
    ).toThrow('unlocked');
  });
  it('previews a cut, keeps explicit zero distinct, replays a size-specific operation', async () => {
    const s = await table();
    const finding = inspectPattern(s.plan, skipped, tolerance).find(
      (r) => r.id === 'b' && r.title === 'Stitch line',
    )!;
    const target = repairTarget(s, finding)!;
    expect(target.kind).toBe('pair');
    for (const [mode, mm] of [
      ['outside', 8],
      ['zero', 0],
      ['inside', 5],
    ] as const) {
      const t = tryRepair(s, target, { kind: 'production', repair: { action: 'pair', mode, mm } });
      expect(t.paths[0]!.length).toBeGreaterThan(3);
      expect(s.past.length).toBe(0);
      expect(draftResult(replay(t.next).plan)).toBe(draftResult(t.next.plan));
      expect(draftResult(travelDesk(t.next, false).plan)).toBe(draftResult(s.plan));
    }
    expect(() =>
      tryRepair(s, target, {
        kind: 'production',
        repair: { action: 'pair', mode: 'outside', mm: 0 },
      }),
    ).toThrow();
  });
});
