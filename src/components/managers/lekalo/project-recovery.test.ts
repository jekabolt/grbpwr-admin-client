import { describe, it, expect, vi } from 'vitest';
import { checkReceipt, copyInfo } from './project-recovery';
import {
  newProjectId,
  savePatternProjectArchive,
  patternProjectSha256,
  SHIRT_PROJECT_FORMAT,
} from './project-store';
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
  it('checks a reserved creation directly after losing the reply, even outside the list', async () => {
    const creationId = newProjectId();
    expect(creationId).toMatch(/^[A-Z2-7]{26}$/);
    const fresh = { ...attempt, copy: { ...copyInfo('Shirt', 'M'), creationId } };
    const server = service(
      { ...original, techCardId: 0, id: creationId, currentRevision: 1, lockVersion: 1 },
      'zip',
      [],
    );
    const SavePatternProject = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(
      savePatternProjectArchive(
        { SavePatternProject },
        { title: 'Shirt', archive: blob, creationId },
      ),
    ).rejects.toThrow();
    expect(SavePatternProject).toHaveBeenCalledTimes(1);
    expect(SavePatternProject).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: '', creationId, expectedLockVersion: 0 }),
    );
    expect((await checkReceipt(server, fresh)).state).toBe('saved');
    expect(server.GetPatternProject).toHaveBeenCalledWith({ id: creationId, revision: 0 });
    expect(server.ListPatternProjects).not.toHaveBeenCalled();
    expect((await checkReceipt(service({ ...original, id: creationId }), fresh)).state).toBe(
      'unknown',
    );
  });
  it('checks every page before proposing a match for a legacy local copy', async () => {
    const fresh = { ...attempt, copy: copyInfo('Shirt', 'M') };
    const p = {
      ...original,
      techCardId: 0,
      currentRevision: 1,
      lockVersion: 1,
      payloadSize: 3,
      payloadSha256: await patternProjectSha256(blob),
    };
    const first = Array.from({ length: 100 }, (_, i) => ({ id: String(i) }));
    const s = service(p);
    s.ListPatternProjects.mockResolvedValueOnce({ projects: first });
    expect((await checkReceipt(s, fresh)).state).toBe('match');
    expect(s.ListPatternProjects).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 100 }),
    );
    s.ListPatternProjects.mockResolvedValueOnce({
      projects: [{ ...p, id: 'other' }, ...first.slice(1)],
    });
    expect((await checkReceipt(s, fresh)).state).toBe('unknown');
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
