import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState } from '../size-range';
import { planSeamWalk } from '../seam-walk';
import { inspect, levelCut } from './level-cut';
import { readEnd } from './seam-ends';
import { hemAt } from './hem-join';
import { sizeOffsetProject } from './offset-project';
import { seamEndNames } from './edge-names';
import { dist } from 'lib/grade-map/geom';
const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rules || !existsSync(rules))(
  'checks the hem of L and levels only the selected cut after preview',
  async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const { fixture: owner } = await readShirtPatternSource(files, 'M');
    const { fixture: raw } = await readShirtPatternSource(files, 'L');
    const doc = readShirtSizeState(raw);
    const f = doc.fixture;
    const right = f.seams.find((s) => s.name === 'Right side')!;

    const sleeve = f.seams.find((s) => s.name === 'R sleeve underarm')!;
    for (const seam of [right, sleeve]) {
      const plan = planSeamWalk(f, seam);
      if (plan.status !== 'ready') throw Error(plan.message);
      const ends = seamEndNames(f, seam)!;
      const inspectHem = inspect(f, seam, plan, ends[1] === 'Hem')!;
      for (const [r, part] of [
        [inspectHem.a, inspectHem.one],
        [inspectHem.b, inspectHem.two],
      ] as const) {
        const once = hemAt(r, part.cut, part.sewing!, 1)!;
        const twice = hemAt(r, part.cut, part.sewing!, 2)!;
        expect(once.height).toBeCloseTo(10, 1);
        expect(twice.height).toBeCloseTo(5, 1);
        expect(dist(once.folded, r.origin)).toBeCloseTo(r.end.length, 6);
        expect(dist(twice.folded, r.origin)).toBeCloseTo(r.end.length / 2, 6);
      }
    }
    const plan = planSeamWalk(f, sleeve);
    if (plan.status !== 'ready') throw Error(plan.message);
    let undo: () => void, redo: () => void;
    const save = sizeOffsetProject(
      owner,
      doc,
      {},
      (a, b, write) => {
        write(b);
        undo = () => write(a);
        redo = () => write(b);
      },
      () => {},
    );
    const before = [...store];
    const begin = () => ({ doc, save });
    const original = inspect(f, sleeve, plan, true)!;
    const sidePlan = planSeamWalk(f, right);
    if (sidePlan.status !== 'ready') throw Error(sidePlan.message);
    for (const fixed of [0, 1] as const) {
      const adjusted = levelCut(
        f,
        right,
        sidePlan,
        seamEndNames(f, right)![1] === 'Armhole',
        fixed,
        begin,
      );
      expect(adjusted.after.step).toBeCloseTo(0, 4);
      expect([...store]).toEqual(before);
    }
    for (const fixed of [0, 1] as const) {
      const preview = levelCut(f, sleeve, plan, true, fixed, begin);
      expect(preview.after.step).toBeCloseTo(0, 4);
      expect(preview.after.angle).toBeCloseTo(original.angle, 6);
      expect(preview.after.a.end.length).toBeCloseTo(
        (fixed === 0 ? original.a : original.b).end.length,
        5,
      );
      expect([...store]).toEqual(before);
    }
    expect(() =>
      levelCut(f, sleeve, plan, true, 0, () => ({ doc, save, locked: new Set(['SL_R']) })),
    ).toThrow(/Unlock/);
    const next = levelCut(f, sleeve, plan, true, 0, begin);
    next.apply();
    const saved = [...store];
    expect(saved).not.toEqual(before);
    const read = () => {
      const current = readShirtSizeState(raw).fixture;
      return inspect(current, current.seams.find((s) => s.id === sleeve.id)!, plan, true)!.step;
    };
    expect(read()).toBeCloseTo(0, 4);
    undo!();
    expect([...store]).toEqual(before);
    expect(read()).toBeCloseTo(original.step, 5);
    redo!();
    expect(read()).toBeCloseTo(0, 4);
    undo!();
  },
);

it('uses the saved crease and turn count even when the sewing corner is inset', () => {
  const p = (x: number, y: number) => ({ x, y });
  const sewing = [p(0, 0), p(80, 0), p(80, 90), p(0, 90)];
  const cut = [p(-10, -10), p(90, -10), p(90, 100), p(-10, 100)];
  const r = readEnd({ sewing, cut, seam: [sewing[0], sewing[3]] })!;
  const fold = { cut: [cut[0], cut[1]], sewing: [p(0, 6), p(80, 6)], turns: 2 } as const;
  const result = hemAt(r, cut, sewing, 1, [fold]);
  expect(result).toMatchObject({
    height: 8,
    turns: 2,
    root: p(0, 6),
    folded: p(0, 14),
    saved: true,
  });
  expect(hemAt(r, cut, sewing, 1)).toMatchObject({
    height: 10,
    turns: 1,
    folded: p(0, 10),
    saved: false,
  });
  expect(hemAt(r, cut, sewing, 1, [fold, fold])).toBeUndefined();
  expect(hemAt(r, cut, sewing, 1, [{ ...fold, waistbandId: 'waist' }])).toBeUndefined();
  expect(hemAt(r, cut, sewing, 1, [{ ...fold, cut: [cut[1], cut[2]] }])).toBeUndefined();
  expect(hemAt(r, cut, sewing, 1, [{ ...fold, sewing: [p(10, 6), p(80, 6)] }])).toBeUndefined();
  expect(hemAt(r, [cut[0], p(2, -10), p(6, -6), ...cut.slice(1)], sewing, 1)).toBeUndefined();
});
