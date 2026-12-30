import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type {
  GetPatternProjectRequest,
  PatternProject,
  SavePatternProjectRequest,
} from 'api/proto-http/admin';
import { savePatternProjectMannequin } from './project-mannequin';
import { base64ToBytes, bytesToBase64, PatternProjectConflictError } from './project-store';

const point = (vertexId: string, normalizedArc: number, x: number, y: number) => ({
  vertexId,
  normalizedArc,
  pointMm: { x, y },
});
const project = {
  schemaVersion: 'lekalo-shirt-project/1',
  size: 'M',
  units: { pattern: 'mm', placement: 'm' },
  source: {
    fileName: 'small.dxf',
    path: 'source/original.dxf',
    sha256: '0'.repeat(64),
    byteLength: 3,
  },
  pieces: [
    {
      pieceId: 'panel',
      pieceLineKey: 'panel',
      block: 'BP_M',
      grainDegrees: 0,
      contours: [
        {
          contourId: 'cut',
          role: 'cut-boundary',
          closed: true,
          vertices: [
            point('v0', 0, 0, 0),
            point('v1', 0.25, 100, 0),
            point('v2', 0.5, 100, 100),
            point('v3', 0.75, 0, 100),
          ],
        },
      ],
    },
  ],
  seams: [],
  placements: [
    {
      pieceId: 'panel',
      sourceOriginM: [0.05, 0.05, 0],
      translationM: [0, 1, 0],
      rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    },
  ],
};
const choice = {
  modelId: 7,
  name: 'Test',
  measurements: [{ name: 'BODY_MEASUREMENT_NAME_HEIGHT', valueMm: 1800 }],
};

/** One saved project that takes a save only on its newest revision. */
function store(beforeSave: (attempt: number, move: () => void) => void = () => undefined) {
  const state = {
    lockVersion: 4,
    payload: bytesToBase64(
      zipSync({
        'project.json': strToU8(JSON.stringify(project)),
        'source/original.dxf': strToU8('dxf'),
        'patterns/current.dxf': strToU8('current'),
      }),
    ),
    saves: [] as SavePatternProjectRequest[],
  };
  const stored = (): PatternProject =>
    ({
      id: 'P',
      title: 'shirt · #0a0b0c0d',
      techCardId: 3,
      lockVersion: state.lockVersion,
    }) as PatternProject;
  let attempt = 0;
  const service = {
    GetPatternProject: async (_: GetPatternProjectRequest) => ({
      project: stored(),
      payload: state.payload,
    }),
    SavePatternProject: async (request: SavePatternProjectRequest) => {
      beforeSave(++attempt, () => (state.lockVersion += 1));
      if (request.expectedLockVersion !== state.lockVersion)
        throw Object.assign(new Error('expected_lock_version changed'), { status: 409 });
      state.saves.push(request);
      state.lockVersion += 1;
      state.payload = request.payload!;
      return { project: stored() };
    },
  } as unknown as Parameters<typeof savePatternProjectMannequin>[0];
  return { state, service };
}

describe('the model of a saved project', () => {
  it('changes nothing else in the project', async () => {
    const { state, service } = store();
    const { before, saved } = await savePatternProjectMannequin(service, 'P', choice);
    expect([before.lockVersion, saved.lockVersion]).toEqual([4, 5]);
    expect(state.saves[0]).toMatchObject({ title: 'shirt · #0a0b0c0d', techCardId: 3 });
    const files = unzipSync(base64ToBytes(state.payload));
    expect(JSON.parse(strFromU8(files['project.json']!))).toEqual({
      ...project,
      mannequin: choice,
    });
    expect(strFromU8(files['source/original.dxf']!)).toBe('dxf');
    expect(strFromU8(files['patterns/current.dxf']!)).toBe('current');
  });

  it('goes onto the revision somebody saved meanwhile', async () => {
    const { state, service } = store((attempt, move) => attempt === 1 && move());
    const { before } = await savePatternProjectMannequin(service, 'P', choice);
    expect(before.lockVersion).toBe(5);
    expect(state.saves).toHaveLength(1);
  });

  it('gives up on a project that keeps changing', async () => {
    const { state, service } = store((_, move) => move());
    await expect(savePatternProjectMannequin(service, 'P', choice)).rejects.toBeInstanceOf(
      PatternProjectConflictError,
    );
    expect(state.saves).toHaveLength(0);
  });
});
