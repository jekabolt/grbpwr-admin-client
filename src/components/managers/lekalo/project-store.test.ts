import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PatternProject } from 'api/proto-http/admin';
import type { PatternProjectService } from './project-store';
import {
  PatternProjectConflictError,
  base64ToBytes,
  bytesToBase64,
  displayPatternProjectTitle,
  patternProjectForScope,
  patternProjectOpenTarget,
  patternProjectSha256,
  savePatternProjectArchive,
  techCardPatternProjectTitle,
} from './project-store';

const golden = resolve(
  process.cwd(),
  '../tmp/plans/lekalo-tool-embed/golden/in/shirt-test/shirt-test.dxf',
);

describe('pattern project store', () => {
  const source = {
    patternId: '01PATTERNROW000000000000001',
    version: 3,
    url: 'https://media.example/pattern-v3.dxf',
  };
  const project = {
    id: '01PROJECT',
    title: techCardPatternProjectTitle('test', 'main material', 'MAIN', source),
  } as PatternProject;

  it('opens the project when its slot file version is current', () => {
    expect(patternProjectOpenTarget(project, source)).toBe('project');
    expect(displayPatternProjectTitle(project.title)).toBe('test · main material');
  });

  it('opens a source draft when the slot file version changed', () => {
    expect(
      patternProjectOpenTarget(project, {
        ...source,
        version: 2,
        url: 'https://media.example/pattern-v2.dxf',
      }),
    ).toBe('source');
  });

  it('opens the source when the slot has no project', () => {
    expect(patternProjectOpenTarget(undefined, source)).toBe('source');
  });

  it('uses the URL when a legacy slot has no stable pattern id and version', () => {
    const legacySource = { url: 'https://media.example/legacy.dxf' };
    const legacy = {
      id: '01LEGACY',
      title: techCardPatternProjectTitle('test', 'main material', 'MAIN', legacySource),
    } as PatternProject;
    expect(patternProjectOpenTarget(legacy, legacySource)).toBe('project');
    expect(
      patternProjectOpenTarget(legacy, {
        ...legacySource,
        patternId: '01PATTERNROW000000000000001',
        version: 4,
      }),
    ).toBe('project');
    expect(patternProjectOpenTarget(legacy, { url: 'https://media.example/restored.dxf' })).toBe(
      'source',
    );
  });

  it('prefers the project bound to the current version without deleting older projects', () => {
    const stale = {
      id: '01STALE',
      title: techCardPatternProjectTitle('test', 'main material', 'MAIN', {
        ...source,
        version: 2,
      }),
    } as PatternProject;
    expect(patternProjectForScope([stale, project], 'MAIN', source)).toBe(project);
  });

  it('sends sha and cached lock version once on conflict', async () => {
    const SavePatternProject = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('expected_lock_version changed'), { status: 409 }),
      );
    const service = { SavePatternProject } as unknown as Pick<
      PatternProjectService,
      'SavePatternProject'
    >;
    const archive = new Blob(['archive']);

    await expect(
      savePatternProjectArchive(service, {
        archive,
        title: 'shirt',
        project: { id: '01PROJECT', lockVersion: 7 } as PatternProject,
      }),
    ).rejects.toBeInstanceOf(PatternProjectConflictError);

    expect(SavePatternProject).toHaveBeenCalledTimes(1);
    expect(SavePatternProject).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: '01PROJECT',
        expectedLockVersion: 7,
        payloadSha256: await patternProjectSha256(archive),
      }),
    );
  });

  it('computes sha256', async () => {
    expect(await patternProjectSha256(new Blob(['abc']))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it.runIf(existsSync(golden))(
    'round trips golden DXF bytes through base64',
    () => {
      const source = new Uint8Array(readFileSync(golden));
      const roundTrip = base64ToBytes(bytesToBase64(source));
      expect(Buffer.compare(Buffer.from(roundTrip), Buffer.from(source))).toBe(0);
    },
    20_000,
  );
});
