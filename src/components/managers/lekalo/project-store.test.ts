import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PatternProject } from 'api/proto-http/admin';
import type { PatternProjectService } from './project-store';
import {
  PatternProjectConflictError,
  newProjectId,
  SHIRT_PROJECT_FORMAT,
  bindPatternProjectSource,
  base64ToBytes,
  bytesToBase64,
  displayPatternProjectTitle,
  getPatternProjectArchive,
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

  it('accepts only the requested first revision and never retries a mismatched receipt', async () => {
    const archive = new Blob(['zip']);
    const creationId = newProjectId();
    expect(creationId).toMatch(/^[A-Z2-7]{25}[AEIMQUY4]$/);
    const receipt = {
      id: creationId,
      format: SHIRT_PROJECT_FORMAT,
      title: 'shirt',
      currentRevision: 1,
      lockVersion: 1,
      payloadSize: archive.size,
      payloadSha256: await patternProjectSha256(archive),
    };
    const SavePatternProject = vi.fn().mockResolvedValue({ project: receipt });
    const create = () =>
      savePatternProjectArchive({ SavePatternProject }, { archive, creationId, title: 'shirt' });
    await expect(create()).resolves.toEqual(receipt);
    expect(SavePatternProject).toHaveBeenCalledWith(
      expect.objectContaining({ creationId, projectId: '', expectedLockVersion: 0 }),
    );
    for (const change of [
      { id: newProjectId() },
      { payloadSha256: undefined },
      { currentRevision: 2 },
      { lockVersion: 3 },
      { payloadSize: 1 },
      { techCardId: 2 },
      { title: 'other' },
      { format: '' },
    ]) {
      SavePatternProject.mockClear().mockResolvedValueOnce({ project: { ...receipt, ...change } });
      await expect(create()).rejects.toBeInstanceOf(PatternProjectConflictError);
      expect(SavePatternProject).toHaveBeenCalledTimes(1);
    }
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

  it('checks both revision and byte integrity before opening the latest project', async () => {
    const payload = bytesToBase64(new Uint8Array([1, 2, 3]));
    const meta = {
      payloadSize: 3,
      payloadSha256: await patternProjectSha256(new Blob([new Uint8Array([1, 2, 3])])),
    };
    const data = {
      project: { ...project, ...meta, currentRevision: 7 },
      payload,
      revision: { ...meta, revision: 7 },
    };
    const receive = (response: unknown) =>
      getPatternProjectArchive(
        { GetPatternProject: vi.fn().mockResolvedValue(response) },
        project.id!,
      );
    expect((await receive(data)).archive.size).toBe(3);
    const save = vi.fn();
    await expect(
      bindPatternProjectSource(
        {
          GetPatternProject: vi
            .fn()
            .mockResolvedValue({ ...data, project: { ...data.project, lockVersion: 8 } }),
          SavePatternProject: save,
        },
        { ...data.project, lockVersion: 7 },
        { ...source, url: 'https://media.example/new.dxf', version: 4 },
      ),
    ).rejects.toBeInstanceOf(PatternProjectConflictError);
    expect(save).not.toHaveBeenCalled();
    await expect(
      receive({ ...data, revision: { ...data.revision, revision: 6 } }),
    ).rejects.toBeInstanceOf(PatternProjectConflictError);
    await expect(
      receive({ ...data, payload: bytesToBase64(new Uint8Array([1, 3, 2])) }),
    ).rejects.toThrow('incomplete');
    await expect(
      receive({ ...data, payload: bytesToBase64(new Uint8Array([1, 2])) }),
    ).rejects.toThrow('incomplete');
  });

  it('does not retry a dropped write or accept a receipt for a different file', async () => {
    const archive = new Blob(['one']);
    const SavePatternProject = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce({ project: { ...project, payloadSha256: '0'.repeat(64) } })
      .mockResolvedValueOnce({
        project: { ...project, payloadSize: 3, payloadSha256: await patternProjectSha256(archive) },
      });
    const save = () =>
      savePatternProjectArchive({ SavePatternProject }, { project, title: 'test', archive });
    await expect(save()).rejects.toThrow('offline');
    expect(SavePatternProject).toHaveBeenCalledTimes(1);
    await expect(save()).rejects.toBeInstanceOf(PatternProjectConflictError);
    expect((await save()).id).toBe(project.id);
    expect(SavePatternProject).toHaveBeenCalledTimes(3);
  });

  it.each([24575, 24576, 24577, 49153])(
    'decodes archives at chunk boundaries (%i bytes)',
    (size) => {
      const bytes = Uint8Array.from({ length: size }, (_, i) => i % 251);
      const encoded = bytesToBase64(bytes);
      for (const text of [
        encoded,
        encoded.replace(/=+$/, ''),
        encoded.slice(0, 7) + '\n' + encoded.slice(7),
      ]) {
        const result = base64ToBytes(text);
        expect(result.buffer.byteLength).toBe(size);
        expect(Buffer.compare(bytes, result)).toBe(0);
      }
    },
  );

  it('uses the same bytes for the ZIP and the receipt', async () => {
    const archive = new Blob(['one']);
    const read = vi.spyOn(archive, 'arrayBuffer');
    const SavePatternProject = vi.fn().mockResolvedValue({ project });
    await savePatternProjectArchive({ SavePatternProject }, { title: 'test', archive });
    expect(read).toHaveBeenCalledTimes(1);
    expect(SavePatternProject.mock.calls[0]![0].payload).toBe('b25l');
  });

  it.each([
    'offline',
    'unchanged',
    'another revision',
    'another card',
    'renamed',
    'wrong bytes',
    'corrupt',
  ])('does not acknowledge an uncertain write on %s', async (scenario) => {
    const archive = new Blob(['zip']);
    const before = { ...project, lockVersion: 4, currentRevision: 2, techCardId: 31 };
    const failure = new TypeError('network');
    const SavePatternProject = vi.fn().mockRejectedValue(failure);
    const GetPatternProject = vi.fn().mockImplementation(async () => {
      if (scenario === 'offline') throw new TypeError('offline');
      return {
        project: {
          ...before,
          title: scenario === 'renamed' ? 'other' : 'test',
          format: 'lekalo-shirt-project/1',
          techCardId: scenario === 'another card' ? 32 : 31,
          lockVersion: scenario === 'unchanged' ? 4 : 5,
          currentRevision: scenario === 'another revision' ? 4 : 3,
          payloadSha256: scenario === 'corrupt' ? '0'.repeat(64) : undefined,
        },
        payload: btoa(scenario === 'wrong bytes' ? 'zzz' : 'zip'),
      };
    });
    const attempt = savePatternProjectArchive(
      { SavePatternProject, GetPatternProject },
      { project: before, title: 'test', archive },
    );
    if (['offline', 'unchanged', 'corrupt'].includes(scenario))
      await expect(attempt).rejects.toBe(failure);
    else await expect(attempt).rejects.toBeInstanceOf(PatternProjectConflictError);
    expect(SavePatternProject).toHaveBeenCalledTimes(1);
    expect(GetPatternProject).toHaveBeenCalledTimes(1);
  });

  it('does not reconcile a new project, a rejected request or a stale receipt', async () => {
    const archive = new Blob(['zip']);
    const before = { ...project, lockVersion: 4, currentRevision: 2 };
    const GetPatternProject = vi.fn();
    const SavePatternProject = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockRejectedValueOnce(Object.assign(new Error('no access'), { status: 403 }))
      .mockResolvedValueOnce({ project: before });
    const save = (project?: PatternProject) =>
      savePatternProjectArchive(
        { SavePatternProject, GetPatternProject },
        { project, title: 'test', archive },
      );
    await expect(save()).rejects.toThrow('network');
    await expect(save(before)).rejects.toThrow('no access');
    await expect(save(before)).rejects.toBeInstanceOf(PatternProjectConflictError);
    expect(GetPatternProject).not.toHaveBeenCalled();
  });

  it('refuses oversized server writes without reading a second copy', async () => {
    const archive = new Blob();
    Object.defineProperty(archive, 'size', { value: 48 * 1024 * 1024 + 1 });
    const SavePatternProject = vi.fn();
    await expect(
      savePatternProjectArchive({ SavePatternProject }, { title: 'test', archive }),
    ).rejects.toThrow('48 MiB');
    expect(SavePatternProject).not.toHaveBeenCalled();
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
