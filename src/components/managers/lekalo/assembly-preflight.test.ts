import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AssemblyError } from './assembly-error';
import { placementPreflight, seamPreflight } from './assembly-preflight';
import { readShirtDraftProject } from './draft-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import * as patternSeams from './fashioncraft-pattern-seams';
import type { ShirtFixture } from './fixture';
import { applyShirtCustomSeams } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

const box = (low: number, high: number) => [
  { x: low, y: low },
  { x: high, y: low },
  { x: high, y: high },
  { x: low, y: high },
];
const side = (pieceId: string, a: number, b: number) => ({
  pieceId,
  from: pieceId + ':cut:' + a,
  to: pieceId + ':cut:' + b,
});

let panels: ShirtFixture;
beforeAll(async () => {
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Assembly preflight',
    size: 'M',
  });
  panels = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: ['front', 'back'].map((id) => ({
      id,
      name: id,
      outline: box(0, 100),
      sewing: box(10, 90),
    })),
  });
});

const seams = (extra: Parameters<typeof applyShirtCustomSeams>[1] = []) =>
  applyShirtCustomSeams(panels, [
    {
      id: 'bottom',
      name: 'Bottom',
      direction: 'same',
      stitchOn: 'sewing',
      a: side('front', 0, 1),
      b: side('back', 0, 1),
    },
    ...extra,
  ]);

describe('seamPreflight', () => {
  it('finds nothing on seams the build pairs', () => {
    expect(seamPreflight(seams())).toEqual([]);
  });

  it('lists every broken seam with its own target, as the build would stop on the first', () => {
    const broken = seams([
      {
        id: 'left',
        name: 'Left',
        direction: 'same',
        stitchOn: 'sewing',
        a: side('front', 3, 0),
        b: side('back', 3, 0),
      },
      {
        id: 'right',
        name: 'Right',
        direction: 'same',
        stitchOn: 'sewing',
        a: side('front', 1, 2),
        b: side('back', 1, 2),
      },
    ]);
    const pair = patternSeams.pairShirtPatternSeam;
    const spy = vi
      .spyOn(patternSeams, 'pairShirtPatternSeam')
      .mockImplementation((fixture, seam, ...rest) =>
        seam.id === 'bottom'
          ? pair(fixture, seam, ...rest)
          : { status: 'ambiguous', code: 'path-invalid', message: 'Select a span on each side.' },
      );
    try {
      const problems = seamPreflight(broken);
      expect(problems.map(({ target }) => target?.seamId)).toEqual(['left', 'right']);
      expect(problems.every((problem) => problem.kind === 'seam')).toBe(true);
      expect(problems.every((problem) => problem.fixes.includes('skip'))).toBe(true);
      const body = {
        bodyPositionsM: new Float32Array(48 * 3).map((_, i) => (i % 7) / 10),
        bodyTriangles: new Uint32Array(12 * 3).map((_, i) => i % 48),
      };
      let thrown: unknown;
      try {
        prepareFashionCraftInput(broken, initialFashionCraftPlacements(broken), body);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(AssemblyError);
      expect((thrown as AssemblyError).message).toBe(problems[0]!.message);
      expect((thrown as AssemblyError).target?.seamId).toBe('left');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('placementPreflight', () => {
  it('names each piece without a usable placement', () => {
    const fixture = seams();
    const placements = initialFashionCraftPlacements(fixture);
    const [front, ...rest] = placements;
    const problems = placementPreflight(fixture, [
      { ...front!, translationM: [Number.NaN, 0, 0] },
      ...rest.filter(({ pieceId }) => pieceId !== 'back'),
    ]);
    expect(problems.map(({ what, target }) => [what, target?.pieceId])).toEqual([
      ['bad placement', front!.pieceId],
      ['no placement', 'back'],
    ]);
    expect(placementPreflight(fixture, placements)).toEqual([]);
  });
});
