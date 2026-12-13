import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PatternProject } from 'api/proto-http/admin';
import type { PatternProjectService } from './project-store';
import {
  PatternProjectConflictError,
  base64ToBytes,
  bytesToBase64,
  patternProjectSha256,
  savePatternProjectArchive,
} from './project-store';

const golden = resolve(
  process.cwd(),
  '../tmp/plans/lekalo-tool-embed/golden/in/shirt-test/shirt-test.dxf',
);

describe('pattern project store', () => {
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
