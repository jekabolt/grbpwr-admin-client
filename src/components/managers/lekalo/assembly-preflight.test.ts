import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { AssemblyError } from './assembly-error';
import {
  loosePiecePreflight,
  placementPreflight,
  seamPreflight,
  unlistedPlayFailure,
} from './assembly-preflight';
import { readShirtDraftProject } from './draft-project';
import { fallenPiecesError } from './fallen-pieces';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import * as patternSeams from './fashioncraft-pattern-seams';
import { fittingAssembly } from './fitting-operations';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';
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
let trio: ShirtFixture;
let shirt: ShirtFixture;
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
  trio = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: ['front', 'back', 'pocket'].map((id) => ({
      id,
      name: id,
      outline: box(0, 100),
      sewing: box(10, 90),
    })),
  });
  const sample = fileURLToPath(
    new URL('../../../../public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf', import.meta.url),
  );
  shirt = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile(sample)).buffer,
    'allsizes-l-m-s-xl-xs.dxf',
  );
}, 30_000);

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

describe('loosePiecePreflight', () => {
  const sewn = (fixture: ShirtFixture) =>
    applyShirtCustomSeams(fixture, [
      {
        id: 'bottom',
        name: 'Bottom',
        direction: 'same',
        stitchOn: 'sewing',
        a: side('front', 0, 1),
        b: side('back', 0, 1),
      },
    ]);
  const fit = (fixture: ShirtFixture) => loosePiecePreflight(fittingAssembly(fixture, new Set()));

  it('names a piece nothing sews or holds, and not the sewn pair', () => {
    const problems = fit(sewn(trio));
    expect(problems.map(({ kind, what, target, fixes }) => [kind, what, target, fixes])).toEqual([
      ['placement', 'not sewn', { pieceId: 'pocket', pieceIds: ['pocket'] }, ['hold-out']],
    ]);
    expect(problems[0]!.message).toContain('pocket');
    expect(fit(seams())).toEqual([]);
  });

  it('lists the piece again once its only seam is skipped in 3D', () => {
    expect(loosePiecePreflight(fittingAssembly(seams(), new Set(['bottom'])))).toHaveLength(2);
  });

  it('keeps a pinned, frozen, interfacing or held-out piece off the list', () => {
    const base = sewn(trio);
    const pinned = { ...base, authoredPins: [{ pieceId: 'pocket', points: box(20, 30) }] };
    const frozen = { ...base, pieceHolds: { pocket: { frozen: true as const } } };
    const fused = { ...base, patternSlots: new Map([['pocket', PURPOSE.interfacing]]) };
    const heldOut = {
      ...base,
      authoredPatternMarks: [
        {
          id: 'hold',
          pieceId: 'pocket',
          mode: 'line',
          points: [],
          guideline: true,
          skipFitting: true,
        } as PatternMark,
      ],
    };
    for (const fixture of [pinned, frozen, fused, heldOut]) expect(fit(fixture)).toEqual([]);
  });

  it('finds nothing loose on the sample shirt', () => {
    expect(shirt.pieces.length).toBeGreaterThan(2);
    expect(shirt.seams.length).toBeGreaterThan(0);
    expect(fit(shirt)).toEqual([]);
  });

  it('drops the pieces a not-sewn row lists from the Play «fell off» row', () => {
    const rows = fit(sewn(trio));
    expect(unlistedPlayFailure(rows, fallenPiecesError(['pocket']))).toBeUndefined();
    const rest = unlistedPlayFailure(rows, fallenPiecesError(['pocket', 'back']));
    expect([rest?.what, rest?.target?.pieceIds]).toEqual(['fell off', ['back']]);
    const other = fallenPiecesError(['front']);
    expect(unlistedPlayFailure(rows, other)).toBe(other);
  });
});
