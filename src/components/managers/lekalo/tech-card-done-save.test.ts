import { describe, expect, it, vi } from 'vitest';

import { saveLekaloDoneInOrder } from './tech-card-done-save';

describe('Lekalo done writes', () => {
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
