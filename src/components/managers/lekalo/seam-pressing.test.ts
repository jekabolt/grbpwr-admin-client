import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import {
  allowancePressConflict,
  canPressSeamAllowances,
  pairShirtPatternSeam,
} from './fashioncraft-pattern-seams';
import type { ShirtFixture } from './fixture';
import { applyShirtDrawnMarks } from './pattern-marks';
import { sewingPathStops, sewingSectionKey } from './pair-sewing-paths';
import { hasNotchWarning, seamLengthDiagnostics } from './seam-length-check';
import type { AllowancePress } from './seam-pressing';
import { planSeamWalk } from './seam-walk';
import { applyShirtCustomSeams, type ShirtCustomSeam } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

const box = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];
const join: ShirtCustomSeam = {
  id: 'join',
  name: 'Underarm',
  direction: 'same',
  stitchOn: 'sewing',
  a: { pieceId: 'front', from: 'front:cut:0', to: 'front:cut:1' },
  b: { pieceId: 'back', from: 'back:cut:0', to: 'back:cut:1' },
};
const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
const prepare = (fixture: ShirtFixture) =>
  prepareFashionCraftInput(fixture, initialFashionCraftPlacements(fixture), body);
let base: ShirtFixture;
beforeAll(async () => {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000033',
    name: 'Pressing',
    size: 'M',
  });
  base = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: [
      ['front', 140],
      ['back', 180],
      ['facing', 140],
    ].map(([id, width]) => ({
      id: String(id),
      name: String(id),
      outline: box(0, 0, Number(width), 100),
      sewing: box(10, 10, Number(width) - 20, 80),
    })),
  });
});

describe('seam allowance pressing', () => {
  it('uses the same physical seam stations and changes only the target folds on the two plies', () => {
    const run = (allowancePress?: AllowancePress) => {
      const fixture = applyShirtCustomSeams(base, [{ ...join, allowancePress }]);
      expect(canPressSeamAllowances(fixture, fixture.seams[0]!)).toBe(true);
      const input = prepare(fixture);
      const coordinates = input.seams[0]!.pairs.map((pair) =>
        pair.map((vertex) => input.vertices[vertex]!.flat),
      );
      const angles = input.panels.map(({ vertexStart, vertexCount }) => [
        ...new Set(
          input.options?.fabricFoldCreases
            ?.filter(({ edge: [a] }) => a >= vertexStart && a < vertexStart + vertexCount)
            .map(({ angleDegrees }) => angleDegrees),
        ),
      ]);
      return { angles, coordinates };
    };
    const defaultSeam = run();
    expect(defaultSeam.angles).toEqual([[], [], []]);
    expect(run('open')).toEqual({
      angles: [[164], [164], []],
      coordinates: defaultSeam.coordinates,
    });
    expect(run('toward-a')).toEqual({
      angles: [[164], [10], []],
      coordinates: defaultSeam.coordinates,
    });
    expect(run('toward-b')).toEqual({
      angles: [[10], [164], []],
      coordinates: defaultSeam.coordinates,
    });
  });

  it('ignores saved presses even on overlapping strips when fitting at the stitch line', () => {
    const run = (press?: AllowancePress) => {
      const fixture = applyShirtCustomSeams(base, [
        { ...join, allowancePress: press },
        {
          ...join,
          id: 'other',
          name: 'Other',
          allowancePress: press ? 'toward-b' : undefined,
          b: { pieceId: 'facing', from: 'facing:cut:0', to: 'facing:cut:1' },
        },
      ]);
      return prepareFashionCraftInput(fixture, initialFashionCraftPlacements(fixture), body, {
        onSewingLine: true,
      });
    };
    expect(run('toward-a')).toEqual(run());
  });

  it('detects opposite targets on one shared allowance before fitting', () => {
    const initial = applyShirtCustomSeams(base, [
      { ...join, allowancePress: 'toward-a' },
      {
        ...join,
        id: 'facing-join',
        name: 'Facing',
        b: {
          pieceId: 'facing',
          from: 'facing:cut:0',
          to: 'facing:cut:1',
        },
      },
    ]);
    const [main, facing] = initial.seams;
    expect(allowancePressConflict(initial, facing!, 'open')).toBeUndefined();
    expect(allowancePressConflict(initial, facing!, 'toward-b')).toBe(main);
    expect(() =>
      prepare({ ...initial, seams: [main!, { ...facing!, allowancePress: 'toward-b' }] }),
    ).toThrow('They share the same strip.');
  });
});

describe('section ease', () => {
  it('keeps target identity after drifting notches and reports missing or impossible section targets', () => {
    const marks = (edgeFraction: number) =>
      (['front', 'back'] as const).map((pieceId) => ({
        id: pieceId + '-mark',
        pieceId,
        mode: 'notch' as const,
        points: [],
        edges: [pieceId + ':cut:0', pieceId + ':cut:1'] as const,
        edgeFraction,
      }));
    const saved = (edgeFraction: number, sectionEase?: ShirtCustomSeam['sectionEase']) =>
      applyShirtCustomSeams(applyShirtDrawnMarks(base, marks(edgeFraction)), [
        { ...join, notchSections: true, sectionEase },
      ]);
    const original = saved(0.5);
    const plan = planSeamWalk(original, original.seams[0]!);
    if (plan.status !== 'ready') throw new Error(plan.message);
    const first = plan.sections[0]!;
    const targets = [{ section: first.key, easeMm: -40 }];
    const moved = saved(0.45, targets);
    const movedSeam = moved.seams[0]!;
    const movedPlan = planSeamWalk(moved, movedSeam);
    if (movedPlan.status !== 'ready') throw new Error(movedPlan.message);
    expect(movedPlan.staleEase).toBe(false);
    expect(movedPlan.sections[0]).toMatchObject({ key: first.key, easeMm: -40 });
    const paired = pairShirtPatternSeam(moved, movedSeam, 14);
    if (paired.status !== 'matched') throw new Error(paired.message);
    const [start, end] = sewingPathStops(paired.pairs);
    expect(sewingSectionKey(paired.pairs[start!]!, paired.pairs[end!]!)).toBe(first.key);

    const impossible = saved(0.2, targets);
    const missing = applyShirtCustomSeams(base, [
      { ...join, notchSections: true, sectionEase: targets },
    ]);
    for (const fixture of [impossible, missing]) {
      expect(planSeamWalk(fixture, fixture.seams[0]!)).toMatchObject({
        status: 'ready',
        staleEase: true,
      });
      const diagnostic = seamLengthDiagnostics(fixture).measured[0]!;
      expect(diagnostic.notches?.message).toContain('Review ease targets');
      expect(hasNotchWarning(diagnostic, 'mm', 100)).toBe(true);
    }
  });
});
