import { describe, expect, it, vi } from 'vitest';

import { createLekaloDoneSave, saveLekaloDoneInOrder } from './tech-card-done-save';

describe('Lekalo done writes', () => {
  it.each([
    'saveCurrentCard',
    'saveFolds',
    'applyOperations',
    'saveOperations',
    'saveSeams',
    'bindProject',
    'attachProject',
  ])('resumes at %s and joins double taps', async (failure) => {
    const calls: string[] = [];
    const keys = [
      'saveCurrentCard',
      'saveFolds',
      'applyOperations',
      'saveOperations',
      'saveSeams',
      'bindProject',
      'attachProject',
    ];
    let offline = true;
    const save = createLekaloDoneSave(
      Object.fromEntries(
        keys.map((key) => [
          key,
          async () => {
            calls.push(key);
            if (offline && failure === key) throw Error('offline');
          },
        ]),
      ),
    );
    const pending = save.run();
    expect(save.run()).toBe(pending);
    expect((await pending).ok).toBe(false);
    offline = false;
    expect(await save.run()).toEqual({ ok: true });
    await save.run();
    expect(calls).toEqual(keys.flatMap((k) => (k === failure ? [k, k] : [k])));
  });
  it('refuses to continue on a different sheet', async () => {
    let version = 1;
    const bindProject = vi.fn();
    const save = createLekaloDoneSave(
      {
        saveCurrentCard: () => {
          version++;
        },
        bindProject,
      },
      () => {
        if (version !== 1) throw Error('changed');
      },
    );
    expect(await save.run()).toMatchObject({ ok: false, stage: 'binding' });
    expect(save.completed()).toEqual(['card']);
    expect(bindProject).not.toHaveBeenCalled();
  });
  it('stores a new fold before its operation and seam in the same done', async () => {
    const calls: string[] = [];
    let foldStored = false;
    let operationApplied = false;
    const result = await saveLekaloDoneInOrder({
      saveCurrentCard: async () => {
        calls.push('current card');
      },
      saveFolds: async () => {
        calls.push('folds');
        foldStored = true;
      },
      applyOperations: () => {
        calls.push('apply operations');
        operationApplied = true;
      },
      saveOperations: async () => {
        calls.push('save operations');
        if (!foldStored) throw new Error('unknown_fold');
        expect(operationApplied).toBe(true);
      },
      saveSeams: async () => {
        calls.push('seams');
        expect(foldStored).toBe(true);
        expect(operationApplied).toBe(true);
      },
    });

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([
      'current card',
      'folds',
      'apply operations',
      'save operations',
      'seams',
    ]);
  });

  it('does not expose fold keys when the fold write fails', async () => {
    const applyOperations = vi.fn();
    const saveSeams = vi.fn();
    const failure = new Error('fold refused');
    const result = await saveLekaloDoneInOrder({
      saveCurrentCard: vi.fn(),
      saveFolds: async () => {
        throw failure;
      },
      applyOperations,
      saveOperations: vi.fn(),
      saveSeams,
    });

    expect(result).toEqual({ ok: false, stage: 'folds', reason: failure });
    expect(applyOperations).not.toHaveBeenCalled();
    expect(saveSeams).not.toHaveBeenCalled();
  });
});
