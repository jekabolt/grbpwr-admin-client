import { applyShirtCustomSeams, seamSpanFromSide } from './sewing';
import { checkDxf, inspectPattern } from './studio-check';
import { cascade } from './studio-solve';
import { readFile } from 'node:fs/promises';
import { it, describe, beforeAll, expect } from 'vitest';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import {
  waistIntake,
  construct,
  material,
  matchFold,
  rankCorrections,
  seeSeam,
  landmarks,
  trueEnd,
  balance,
  type Task,
} from './desk-fit';
import { beginDesk, travelDesk, restoreDesk, draftResult } from './contour-session';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from './workspace-pieces';
import { insertContourStations } from './contour-insert';
import { materialMotion, stitchPiece } from './contour-stitch';
import { appendContourMove } from './contour-geometry';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdits } from './piece-edits';
import type { ContourPlan } from './contour-review';

const path = process.env.LEKALO_SHIRT_TEST_DXF ?? 'public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf';
describe('Fitting on the shirt stitch line', () => {
  let raw: ShirtFixture;
  beforeAll(async () => {
    raw = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(path!)).buffer);
  }, 60000);
  function plan(
    geometry: WorkspacePatternGeometry = { pieces: [], removed: [] },
    edits: ShirtPieceEdits = {},
  ): ContourPlan {
    const base = applyWorkspacePattern(raw, geometry);
    const candidate = applyShirtPieceEdits(base, edits);
    const edit = (id: string) =>
      edits[id] ?? {
        name: id,
        ...shirtPieceDimensions(base.pieces.find((p) => p.pieceId === id)!),
        moves: [],
      };
    const state: ContourPlan = {
      geometry,
      edits,
      candidate,
      apply: () => {
        throw Error('unexpected write');
      },
      propose: (id, p) =>
        plan(geometry, {
          ...edits,
          [id]: appendContourMove(edit(id), materialMotion(candidate, id, p.move)),
        }),
      adjust: (step) => {
        if ('repair' in step) throw Error('notch');
        return state.propose!(step.pieceId, step);
      },
      operate: (id, op) => {
        if (op.kind === 'allowance')
          return plan(geometry, { ...edits, [id]: { ...edit(id), allowanceProfile: op.profile } });
        if (op.kind !== 'reshape') throw Error('unsupported');
        const piece = candidate.pieces.find((v) => v.pieceId === id)!;
        const displayed = op.sewing ? stitchPiece(candidate, piece)! : piece;
        const c = insertContourStations(
          raw,
          base,
          geometry,
          displayed,
          edit(id),
          displayed.contours[0].vertices.findIndex((v) => v.vertexId === op.start),
          op,
          op.sewing,
          op.seed,
        );
        return plan(c.nextState, { ...edits, [id]: c.edit });
      },
    };
    return state;
  }
  const start = () => beginDesk(raw, plan());
  it('requires explicit roles on imports and resolves only the armhole side', () => {
    const seam = raw.seams.find(
      (s) => /armhole/i.test(s.name) && [s.sideA, s.sideB].some((side) => side.pieceId === 'BP_1'),
    )!;
    const imported = { ...raw, canonicalShirt: false, gradedShirt: false, seams: [seam] };
    expect(landmarks(imported, 'BP_1', 'armhole')).toEqual([]);
    const a = seam.sideA.pieceId === 'BP_1';
    const confirmed = applyShirtCustomSeams(imported, [
      {
        id: seam.id,
        name: 'Join 4',
        direction: seam.direction,
        constructionRole: a ? 'armhole-a' : 'armhole-b',
        preserveBaseGeometry: true,
        a: seamSpanFromSide(seam.sideA),
        b: seamSpanFromSide(seam.sideB),
      },
    ]);
    expect(landmarks(confirmed, 'BP_1', 'armhole')).toHaveLength(1);
    expect(landmarks(confirmed, (a ? seam.sideB : seam.sideA).pieceId, 'armhole')).toHaveLength(0);
    expect(
      inspectPattern({ ...plan(), candidate: { ...imported, seams: [] } }, new Set(), {
        unit: 'mm',
        limit: 3,
      }).some((v) => v.title === 'Assembly not checked'),
    ).toBe(true);
  });
  it('writes and reads all cut outlines after a real armhole move', async () => {
    const action = construct(start(), 'BP_1', 'armhole', 8, landmarks(raw, 'BP_1', 'armhole')[0]);
    const report = inspectPattern(action.next.plan, new Set(), { unit: 'mm', limit: 3 });
    expect(report.some((v) => v.level === 'check' && v.seam)).toBe(true);
    const count = checkDxf(action.next.plan.candidate, {
      bytes: Uint8Array.from(await readFile(path)).buffer,
      fileName: 'shirt.dxf',
    });
    expect(count).toBe(raw.pieces.length);
  }, 60000);
  it('replays linked fixes together with the initiating edit', () => {
    const initial = start(),
      id = 'FP_L';
    const action = construct(initial, id, 'armhole', 8, landmarks(raw, id, 'armhole')[0]);
    const skipped = new Set(raw.seams.filter((s) => s.name !== 'Left side').map((s) => s.id));
    const fixed = cascade(initial, action.next, id, skipped, { unit: 'mm', limit: 3 });
    expect(fixed.changes).toContain('Left side');
    expect(material(fixed.next.plan.candidate, id).ring).toEqual(
      material(action.next.plan.candidate, id).ring,
    );
    expect(fixed.next.past.length).toBe(1);
    replay(fixed.next);
  }, 60000);
  function replay(next: ReturnType<typeof start>) {
    const result = draftResult(next.plan);
    const saved = JSON.stringify({
      active: 'FP_L',
      version: 'a',
      past: next.past,
      future: [],
      result,
    });
    expect(draftResult(restoreDesk(saved, raw, next.root, 'a').state.plan)).toEqual(result);
    const undo = travelDesk(next, false);
    expect(undo.past.length).toBe(next.past.length - 1);
    expect(draftResult(travelDesk(undo, true).plan)).toBe(result);
  }
  for (const [id, task, delta] of [
    ['FP_L', 'armhole', 8],
    ['BP_1', 'armhole', 8],
    ['FP_R', 'neck', 4],
    ['BP_1', 'hem', 10],
    ['FP_L', 'shoulder', 2],
    ['SL_R', 'sleeve', 12],
    ['SL_R', 'sleeveLength', 15],
    ['SL_L', 'sleeveLength', -8],
    ['FP_L', 'shoulderLength', 7],
    ['BP_1', 'waist', -10],
    ['BP_1', 'chest', 20],
  ] as [string, Task, number][]) {
    it(
      task + ' ' + id,
      () => {
        const result = construct(start(), id, task, delta, landmarks(raw, id, task)[0]);
        expect(Math.abs(result.after - result.before - delta)).toBeLessThan(0.051);
        replay(result.next);
      },
      60000,
    );
  }
  it('changes shoulder span along the original slope and holds the neck point', () => {
    const id = 'FP_L';
    const refs = landmarks(raw, id, 'shoulderLength')[0]!;
    const out = construct(start(), id, 'shoulderLength', 7, refs);
    const ends = (f: ShirtFixture) => {
      const ring = material(f, id).ring;
      const at = (key: string) => ring.find((n) => n.vertexId === key)!.pointMm;
      const a = at(refs.from),
        b = at(refs.to);
      return {
        a,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        length: Math.hypot(b.x - a.x, b.y - a.y),
      };
    };
    const before = ends(raw),
      after = ends(out.next.plan.candidate);
    expect(after.length - before.length).toBeCloseTo(7, 2);
    expect(after.angle).toBeCloseTo(before.angle, 4);
    expect(after.a.x).toBeCloseTo(before.a.x, 3);
    expect(after.a.y).toBeCloseTo(before.a.y, 3);
  });
  it('rejects invalid targets and preserves the original state', () => {
    const s = start(),
      id = 'FP_L',
      refs = landmarks(raw, id, 'armhole')[0]!;
    for (const n of [0, Infinity, NaN, -201, 201])
      expect(() => construct(s, id, 'armhole', n, refs)).toThrow();
    expect(() => construct(s, id, 'depth', 3, { from: refs.to, to: refs.to })).toThrow();
    expect(() => construct(s, id, 'width', 3, { from: 'missing', to: refs.to })).toThrow();
    expect(() => construct(s, id, 'waist', -3, undefined, 99999)).toThrow();
    expect(s.past).toHaveLength(0);
  });
  it('subtracts the dart width where the level crosses the legs and rejects overlap', () => {
    const tip = { x: 50, y: 100 };
    const dart = {
      dart: {
        id: 'd',
        pieceId: 'BP_1',
        kind: 'edge',
        style: 'take-in',
        widthMm: 20,
        startId: 'a',
        endId: 'b',
        mouth: 0.5,
        tip,
      },
      guide: [tip],
      drills: [],
      lengthMm: 100,
      left: [{ x: 40, y: 0 }, tip],
      right: [{ x: 60, y: 0 }, tip],
    } as const;
    const at = (y: number, twice = false) =>
      waistIntake(
        { ...raw, authoredDarts: twice ? [dart, dart] : [dart] },
        'BP_1',
        { x: 0, y },
        { x: 120, y },
      );
    expect(at(50)).toBeCloseTo(10);
    expect(at(25)).toBeCloseTo(15);
    expect(at(105)).toBe(0);
    expect(() => at(50, true)).toThrow('overlap');
  });
  it('keeps the stitch line of the back when only the front receives the chest change', () => {
    const result = construct(start(), 'BP_1', 'chest', 12, undefined, undefined, 'first');
    expect(result.after - result.before).toBeCloseTo(12, 1);
    expect(material(result.next.plan.candidate, 'BP_1').ring).toEqual(material(raw, 'BP_1').ring);
    replay(result.next);
  });
  it('does not widen the cuff', () => {
    const id = 'SL_R';
    const cuff = (f: ShirtFixture) =>
      material(f, id).ring.reduce((a, b) => (a.pointMm.y < b.pointMm.y ? a : b));
    const before = cuff(raw);
    const after = construct(start(), id, 'sleeve', 12, landmarks(raw, id, 'sleeve')[0]);
    expect(cuff(after.next.plan.candidate).pointMm).toEqual(before.pointMm);
  });
  it('keeps a locked point through direct and grouped edits', () => {
    const s = start(),
      id = 'FP_L',
      refs = landmarks(raw, id, 'armhole')[0]!;
    const p = material(raw, id).ring.find((v) => v.vertexId === refs.to)!.pointMm;
    s.plan.rules = [
      {
        id: 'p',
        pieceId: id,
        label: 'Underarm',
        spec: { kind: 'point', sewing: true, at: refs.to },
        values: [p.x, p.y],
      },
    ];
    expect(() => construct(s, id, 'armhole', 8, refs)).toThrow(/Underarm|fixed/);
    expect(s.past).toHaveLength(0);
  });
  for (const mode of ['keep-a', 'keep-b'] as const)
    it('holds the chosen side · ' + mode, () => {
      const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
      const locked = mode === 'keep-a' ? seam.sideA.pieceId : seam.sideB.pieceId;
      const r = trueEnd(start(), seam.id, 'start', mode, 25);
      expect(material(r.next.plan.candidate, locked).ring).toEqual(material(raw, locked).ring);
      expect(r.after).toBeLessThan(1);
      replay(r.next);
    });
  it('refuses to rebuild the whole imported cut to fix a corner', () => {
    const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
    expect(() => matchFold(start(), seam.id, 'end', 'BP')).toThrow(/another edge/);
  });
  it('folds the shoulder on a panel with an authored allowance and restores it', () => {
    const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
    const configured = plan().operate!('BP', {
      kind: 'allowance',
      profile: { defaultMm: 5, edges: [], corners: [] },
    });
    const result = matchFold(beginDesk(configured.candidate, configured), seam.id, 'end', 'BP');
    expect(result.before).toBeGreaterThan(0.05);
    expect(result.after).toBeLessThanOrEqual(0.05);
    replay(result.next);
  });
  for (const end of ['start', 'end'] as const)
    it(
      'trues shoulder ' + end,
      () => {
        const id = raw.seams.find((v) => v.name === 'Right shoulder')!.id;
        const result = trueEnd(start(), id, end, 'blend', 25);
        expect(result.after).toBeLessThan(1);
        replay(result.next);
      },
      60000,
    );
  for (const side of ['first', 'second', 'both'] as const)
    it(
      'offers correction ' + side,
      () => {
        const id = 'FP_L',
          seam = raw.seams.find((v) => v.name === 'Left side')!.id;
        const initial = construct(start(), id, 'armhole', 8, landmarks(raw, id, 'armhole')[0]);
        const before = draftResult(initial.next.plan);
        const tolerance = { unit: 'mm' as const, limit: 3 };
        const result = balance(initial.next, id, seam, side, new Set(), tolerance);
        const verified = seeSeam(result.next, id, seam, new Set(), tolerance).change!.row!;
        expect(draftResult(initial.next.plan)).toEqual(before);
        expect(result.correction!.ease).toBeCloseTo(verified.expectedB - verified.a, 5);
        expect(result.correction!.residual).toBeCloseTo(
          Math.abs(verified.b - verified.expectedB),
          5,
        );
        expect(result.correction!.newGaps).toBe(result.correction!.adjacent.length);
        const highRisk = {
          ...result,
          correction: { ...result.correction!, risk: result.correction!.risk + 1 },
        };
        expect(rankCorrections({ first: highRisk, second: result })[0]?.choice).toBe('second');
        expect(result.after).toBeLessThan(0.05);
        expect(rankCorrections({ [side]: result })[0]?.movement).toBeGreaterThan(0);
        if (side === 'both')
          expect(result.correction!.changes.every((n) => Math.abs(n) > 0.05)).toBe(true);
        replay(result.next);
      },
      60000,
    );
});
