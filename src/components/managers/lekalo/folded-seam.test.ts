import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { prepareLekaloShirtFixture } from './fixture';
import { savedClothFolds, type ClothFoldLine } from './cloth-fold';
import { readShirtConstructionEdits, sampleProject } from './shirt-construction-edits';
import { foldedJoints, foldedSpan } from './folded-seam';
import { planAuthoredYoke } from './fashioncraft-authored-yoke';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
const run = (length: number) => ({
  cutStations: [
    { x: 0, y: 0 },
    { x: length / 2, y: 0 },
    { x: length, y: 0 },
  ],
  sewingContour: [
    { x: 0, y: 0 },
    { x: length, y: 0 },
    { x: length, y: 30 },
    { x: 0, y: 30 },
  ],
});
const turn = (x: number, toward: 'inside' | 'outside'): ClothFoldLine => ({
  id: String(x),
  pieceId: 'a',
  path: [
    { x, y: 0 },
    { x, y: 30 },
  ],
  fold: { angle: 180, toward, side: 1, beforeSewing: true, preFold: true },
});
const marks = [30, 40, 50, 80, 90, 100].map((x) => ({ x, y: 0 }));
it('leaves the join unaltered until the two opposite turns match the missing length', () => {
  const folds = [turn(50, 'inside'), turn(40, 'outside')];
  for (const pair of [[], [folds[0]!], [turn(50, 'inside'), turn(40, 'inside')]])
    expect(foldedSpan(run(100), run(120), marks, pair, 14)).toBeUndefined();
  expect(foldedSpan(run(50), run(120), marks, folds, 14)).toBeUndefined();
  expect(foldedSpan(run(100), run(120), marks.slice(1), folds, 14)).toBeUndefined();
  expect(
    foldedSpan(
      run(100),
      run(120),
      marks,
      [folds[0]!, { ...folds[1]!, fold: { ...folds[1]!.fold, angle: 90 } }],
      14,
    ),
  ).toBeUndefined();
  const plan = foldedSpan(run(100), run(120), marks, folds, 14)!;
  expect(plan.lengthsM).toEqual([0.1, 0.1]);
  expect(plan.pairs.filter((p) => p.a.arcMm === 30).map((p) => p.b.arcMm)).toEqual([30, 50]);
});
it('rejects invalid spacing and leaves unrelated ambiguous projections to normal sewing', () => {
  const turns = [turn(50, 'inside'), turn(40, 'outside')];
  expect(() => foldedSpan(run(100), run(120), marks, turns, 0)).toThrow('spacing');
  const collapsed = {
    ...run(120),
    cutStations: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
  };
  expect(foldedSpan(run(100), collapsed, marks, turns, 14)).toBeUndefined();
});
it('joins two separate returns on the same run without stitching their interiors', () => {
  const plan = foldedSpan(
    run(80),
    run(120),
    marks,
    [turn(30, 'outside'), turn(40, 'inside'), turn(100, 'inside'), turn(90, 'outside')],
    14,
  )!;
  expect(
    plan.pairs
      .filter((p, i, list) => i > 0 && p.a.arcMm === list[i - 1]!.a.arcMm)
      .map((p) => p.b.arcMm),
  ).toEqual([50, 100]);
  expect(plan.lengthsM).toEqual([0.08, 0.08]);
  expect(plan.runs.map((r) => r.lengthMm)).toEqual([30, 30, 20]);
  expect(plan.guides.map((g) => [g.from.x, g.to.x, g.catchPoint.x])).toEqual([
    [50, 30, 30],
    [80, 100, 60],
  ]);
});
it.skipIf(!source)(
  'sews the real pattern using only the two saved creases and existing seam spans',
  async () => {
    const raw = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source!)).buffer);
    vi.stubGlobal('localStorage', { getItem: () => null });
    try {
      const fixture = { ...raw, archiveId: sampleProject };
      const turns = savedClothFolds(fixture, readShirtConstructionEdits(fixture).marks);
      const legacy = planAuthoredYoke(fixture, {
        yoke: 'BP',
        back: 'BP_1',
        facing: 'BP_2',
      })!.joints;
      const plain = {
        ...fixture,
        canonicalShirt: false,
        gradedShirt: false,
        exactShirtSource: false,
      };
      expect(foldedJoints(plain, [], 14).size).toBe(0);
      const next = foldedJoints(plain, turns, 14);
      expect([...next.keys()]).toEqual([...legacy.keys()]);
      const foldId = [...next].find(([, v]) => v.backing)![0];
      const seam = plain.seams.find((s) => s.id === foldId)!;
      const swapped = foldedJoints(
        {
          ...plain,
          seams: [{ ...seam, sideA: seam.sideB, sideB: seam.sideA }],
        },
        turns,
        14,
      ).get(foldId)!;
      const first = next.get(foldId)!;
      expect(swapped.backing!.side).toBe(1 - first.backing!.side);
      const foldedLength = (join: typeof first) =>
        join.backing!.runs.reduce((sum, r) => sum + r.lengthMm, 0);
      expect(foldedLength(swapped)).toBeCloseTo(foldedLength(first), 8);
      expect(foldedLength(first)).toBeCloseTo(
        first.chainMetrics.lengthsM[first.backing!.side]! * 1000,
        8,
      );
      const ends = (join: typeof first) =>
        join.backing!.runs.flatMap(({ samples }) => [samples[0]!, samples.at(-1)!]);
      ends(first).forEach(({ x, y }, i) => {
        expect(ends(swapped)[i]!.x).toBeCloseTo(x, 8);
        expect(ends(swapped)[i]!.y).toBeCloseTo(y, 8);
      });
      for (const [id, value] of legacy) {
        const joint = next.get(id)!;
        expect(joint.chainMetrics).toEqual(value.chainMetrics);
        expect(joint.pairs).toEqual(value.pairs);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  },
  30000,
);
