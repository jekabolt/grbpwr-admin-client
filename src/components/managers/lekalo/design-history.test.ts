import { describe, expect, it, vi } from 'vitest';
import { valueRevision } from './design-history';

describe('piece edit history', () => {
  it('uses the original values and storage key with the latest committed writer', () => {
    const original = vi.fn();
    const writer = { current: original };
    const before = { point: [1, 2] };
    const after = { point: [1, 3] };
    const revision = valueRevision(writer, 'shirt-M', before, after);
    revision.redo();
    expect(original).toHaveBeenCalledWith('shirt-M', after);
    const latest = vi.fn();
    writer.current = latest;
    revision.undo();
    revision.redo();
    expect(original).toHaveBeenCalledTimes(1);
    expect(latest.mock.calls).toEqual([
      ['shirt-M', before],
      ['shirt-M', after],
    ]);
  });

  it('keeps different keys and chronological values through two undos and redos', () => {
    const writer = { current: vi.fn() };
    const first = valueRevision(writer, 'shirt-A', 0, 1);
    const second = valueRevision(writer, 'shirt-B', 1, 2);
    second.undo();
    first.undo();
    first.redo();
    second.redo();
    expect(writer.current.mock.calls).toEqual([
      ['shirt-B', 1],
      ['shirt-A', 0],
      ['shirt-A', 1],
      ['shirt-B', 2],
    ]);
  });

  it('propagates write failures to the workbench', () => {
    const writer = {
      current: () => {
        throw new Error('Storage unavailable');
      },
    };
    const revision = valueRevision(writer, 'shirt-M', 0, 1);
    expect(revision.redo).toThrow('Storage unavailable');
    expect(revision.undo).toThrow('Storage unavailable');
  });
});
