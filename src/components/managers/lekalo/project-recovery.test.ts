import { describe, it, expect, vi } from 'vitest';
import { checkReceipt, copyInfo } from './project-recovery';
import { patternProjectSha256, SHIRT_PROJECT_FORMAT } from './project-store';
import type { PatternProject } from 'api/proto-http/admin';

describe('reconciling an interrupted project save', () => {
  const original = {
    id: 'a',
    title: 'Shirt',
    techCardId: 7,
    currentRevision: 4,
    lockVersion: 8,
    format: SHIRT_PROJECT_FORMAT,
  } as PatternProject;
  const blob = new Blob(['zip']);
  const attempt = { copy: copyInfo('Shirt', 'M', original), blob, stored: true };
  const next = { ...original, lockVersion: 9, currentRevision: 5 };
  function service(project: PatternProject, payload = 'zip', projects = [project]) {
    return {
      ListPatternProjects: vi.fn().mockResolvedValue({ projects }),
      GetPatternProject: vi.fn().mockResolvedValue({ project, payload: btoa(payload) }),
    };
  }
  it('distinguishes no commit, receipt, a later revision, a different card and equal-length edits', async () => {
    expect((await checkReceipt(service(original), attempt)).state).toBe('unchanged');
    expect((await checkReceipt(service(next), attempt)).state).toBe('saved');
    for (const different of [
      { ...next, currentRevision: 6 },
      { ...next, techCardId: 8 },
      { ...next, lockVersion: 10 },
      { ...next, title: 'Blouse' },
    ])
      expect((await checkReceipt(service(different), attempt)).state).toBe('conflict');
    expect((await checkReceipt(service(next, 'zap'), attempt)).state).toBe('conflict');
    await expect(checkReceipt(service({ ...next, payloadSize: 99 }), attempt)).rejects.toThrow();
    await expect(checkReceipt(service({ ...next, id: 'b' }), attempt)).rejects.toThrow();
  });
  it('never acknowledges an ambiguous create or silently adopts a matching project', async () => {
    const candidate = {
      ...original,
      techCardId: 0,
      lockVersion: 1,
      currentRevision: 1,
      payloadSize: 3,
      payloadSha256: await patternProjectSha256(blob),
    };
    const fresh = { ...attempt, copy: copyInfo('Shirt', 'M') };
    const multiple = service(candidate, 'zip', [candidate, { ...candidate, id: 'b' }]);
    expect((await checkReceipt(multiple, fresh)).state).toBe('unknown');
    expect(multiple.GetPatternProject).not.toHaveBeenCalled();
    expect((await checkReceipt(service(candidate), fresh)).state).toBe('match');
    expect(
      (await checkReceipt(service({ ...candidate, payloadSha256: undefined }), fresh)).state,
    ).toBe('unknown');
  });
});
