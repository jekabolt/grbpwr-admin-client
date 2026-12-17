import { beforeAll, describe, expect, it, vi } from 'vitest';

// A closed 12-sided column from the floor to 1.75 m stands in for the mannequin.
const column = (() => {
  const sides = 12;
  const rings = [0, 0.6, 1.2, 1.75];
  const positions: number[] = [];
  for (const y of rings)
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * i) / sides;
      positions.push(0.16 * Math.cos(a), y, 0.12 * Math.sin(a));
    }
  const triangles: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      triangles.push(a, b + sides, b, a, a + sides, b + sides);
    }
  const bottom = positions.length / 3;
  positions.push(0, 0, 0);
  const top = positions.length / 3;
  positions.push(0, 1.75, 0);
  const last = (rings.length - 1) * sides;
  for (let i = 0; i < sides; i++)
    triangles.push(bottom, i, (i + 1) % sides, top, last + ((i + 1) % sides), last + i);
  const bodyPositionsM = Float32Array.from(positions);
  const bodyTriangles = Uint32Array.from(triangles);
  return {
    bodyPositionsM,
    bodyTriangles,
    hashes: { bodyPositionsFloat32LeSha256: 'column', bodyTrianglesUint32LeSha256: 'column' },
    counts: {
      vertexCount: bodyPositionsM.length / 3,
      triangleCount: bodyTriangles.length / 3,
      byteLength: bodyPositionsM.byteLength + bodyTriangles.byteLength,
    },
  };
})();

vi.mock(
  'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1',
  async (original) => ({
    ...((await original()) as object),
    projectCurrentModelDisplayedTriangleBodyInputV1: () => column,
    subscribeModelDisplayedTriangleBodyInputInvalidationV1: () => () => undefined,
  }),
);

type Scene = { vertices: { world: number[] }[]; seams: { chainMetrics?: unknown }[] };
// The runner replays the request's own placement, moved by `drop` metres per frame.
let drop = 0;
vi.mock('./wasm-fit/browser-fit', () => {
  return {
    fittingFetch: async (_url: URL, init: RequestInit) => {
      // Loaded on call: the fitting module imports this one.
      const { SHIRT_FITTING_ENGINES } = await import('./fashioncraft-fitting');
      const scene = JSON.parse(init.body as string) as Scene;
      const world = scene.vertices.map(({ world }) => world);
      const frame = (step: number) => ({
        type: 'frame',
        step,
        phase: 'drape',
        maxSeamGapM: 0,
        positions: world.map(([x, y, z]) => [x, y! - drop * step, z]),
      });
      const records = [
        {
          type: 'start',
          vertexCount: world.length,
          engine: SHIRT_FITTING_ENGINES.gpu.wireName,
          revision: 'test',
          chainSeams: scene.seams.filter(({ chainMetrics }) => chainMetrics).length,
          lateConstruction: true,
          collarForming: true,
          assemblySupportPoints: 1,
          pressHinges: 1,
        },
        ...[1, 2, 3, 4].map(frame),
        { type: 'done', step: 4, elapsedMs: 1, maxSeamGapM: 0 },
      ];
      return new Response(records.map((record) => `${JSON.stringify(record)}\n`).join(''), {
        headers: { 'content-type': 'application/x-ndjson', 'X-Lekalo-Fitting-Session': 'test' },
      });
    },
  };
});
vi.mock('./gpu-fit/gpu-fit', () => ({ lastClothForm: () => undefined }));

import { readShirtDraftProject } from './draft-project';
import { playLocalShirtFitting } from './fashioncraft-fitting';
import { initialFashionCraftPlacements } from './fashioncraft-input';
import {
  FALLEN_PIECE_MARGIN_M,
  fallenPieceLimitY,
  fallenPieces,
  fallenPiecesError,
} from './fallen-pieces';
import { AssemblyError, toAssemblyError } from './assembly-error';
import type { ShirtFixture } from './fixture';
import { fittingAssembly } from './fitting-operations';
import { applyWorkspacePattern } from './workspace-pieces';

describe('fallen pieces', () => {
  const panels = [
    { id: 'a', vertexStart: 0, vertexCount: 2 },
    { id: 'b-ply', sourcePieceId: 'b', vertexStart: 2, vertexCount: 2 },
    { id: 'c', vertexStart: 4, vertexCount: 1 },
  ];
  const at = (...heights: number[]) => Float32Array.from(heights.flatMap((y) => [0, y, 0.3]));

  it('sits the limit one margin under the lowest body point', () => {
    expect(
      fallenPieceLimitY([
        [0, 0.02, 0],
        [0, 1.7, 0],
        [0, 0.4, 0],
      ]),
    ).toBeCloseTo(0.02 - FALLEN_PIECE_MARGIN_M);
    expect(
      fallenPieces(at(-5), [{ id: 'a', vertexStart: 0, vertexCount: 1 }], fallenPieceLimitY([])),
    ).toEqual([]);
  });

  it('names a piece only when all of it is below the limit', () => {
    const limit = -0.1;
    // a: wholly below; b: one vertex still at the hem; c: on the body
    expect(fallenPieces(at(-0.5, -0.4, -0.3, -0.05, 1.1), panels, limit)).toEqual(['a']);
    expect(fallenPieces(at(-0.5, -0.4, -0.3, -0.2, 1.1), panels, limit)).toEqual(['a', 'b']);
    expect(fallenPieces(at(1, 1, 1, 1, 1), panels, limit)).toEqual([]);
  });

  it('skips cloth that is not active yet', () => {
    expect(fallenPieces(at(1, 1, -1, -1, -1), panels, -0.1, 4)).toEqual(['b']);
  });

  it('is a placement row on the checklist, named for people and targeted by piece id', () => {
    const error = fallenPiecesError(['a', 'b'], (id) => id.toUpperCase());
    expect(error).toBeInstanceOf(AssemblyError);
    expect(error).toMatchObject({
      kind: 'placement',
      what: 'fell off',
      fixes: ['step-apart', 'hold-out'],
      target: { pieceId: 'a', pieceIds: ['a', 'b'] },
      message: 'Fell off the mannequin: A, B. Sew them to the garment or place them on the body.',
    });
    // the workbench classifies every Play failure; a typed, targeted row passes through as is
    expect(toAssemblyError(error)).toBe(error);
    expect(fallenPiecesError(['1', '2', '3', '4', '5', '6', '7', '8']).message).toContain(
      '1, 2, 3, 4, 5, 6 +2 more.',
    );
  });
});

describe('play with pieces nothing holds', () => {
  let fixture: ShirtFixture;
  const mannequin = { isCurrent: () => true, project: () => column, dispose: () => true };

  beforeAll(async () => {
    const globals = globalThis as Record<string, unknown>;
    globals.window ??= globalThis;
    globals.location ??= { href: 'http://localhost/', search: '' };
    globals.document ??= { hidden: false, addEventListener() {}, removeEventListener() {} };
    globals.requestAnimationFrame ??= (run: () => void) => setTimeout(run, 0);
    globals.cancelAnimationFrame ??= (handle: number) => clearTimeout(handle);
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000037',
      name: 'Loose pieces',
      size: 'M',
    });
    const loose = applyWorkspacePattern(draft, {
      removed: [],
      pieces: ['left', 'right'].map((id, index) => ({
        id,
        name: id,
        outline: [
          { x: index * 400, y: 0 },
          { x: index * 400 + 300, y: 0 },
          { x: index * 400 + 300, y: 400 },
          { x: index * 400, y: 400 },
        ],
      })),
    });
    fixture = fittingAssembly({ ...loose, seams: [] }, new Set());
  });

  const play = () =>
    playLocalShirtFitting(
      fixture,
      initialFashionCraftPlacements(fixture),
      mannequin as never,
      new AbortController().signal,
      () => undefined,
      { engine: 'gpu' } as never,
    );

  it('stops with the fallen pieces named instead of draping nothing', async () => {
    drop = 1;
    const failure = await play().then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AssemblyError);
    expect(failure).toMatchObject({
      kind: 'placement',
      message:
        'Fell off the mannequin: left, right. Sew them to the garment or place them on the body.',
      target: { pieceIds: ['left', 'right'] },
    });
  });

  it('keeps cloth that stays on the mannequin', async () => {
    drop = 0.01;
    await expect(play()).resolves.toMatchObject({ step: 4 });
  });
});
