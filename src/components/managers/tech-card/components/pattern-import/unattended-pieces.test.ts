import { describe, expect, it, vi } from 'vitest';
import { driveTick, type DriveCtx, newDriveState } from './auto-drive';
import type { ImportSession } from 'lib/pattern-import/types';

function run(step: ImportSession['step'], unattendedPieces: boolean, fail = false) {
  const session = {
    step,
    pieces: { families: [] },
    error: fail ? 'read failed' : null,
  } as unknown as ImportSession;
  const forward = vi.fn(async () => true),
    dispatch = vi.fn(),
    patch = vi.fn();
  const context: DriveCtx<object> = {
    session,
    inputs: {},
    unattendedPieces,
    blocker: 'missing source',
    offer: null,
    notice: null,
    busy: false,
    resolve: async () => ({ stop: true }),
    current: () => ({ session, inputs: {} }),
    forward,
    dispatch,
    patch,
    live: () => true,
    failed: () => fail,
  };
  return { forward, dispatch, patch, result: driveTick(newDriveState(), context) };
}
describe('unattended Pieces', () => {
  it('continues past an unresolved outline with the available stage output and no invented answer', async () => {
    const r = run('pieces', true);
    expect(await r.result).toMatchObject({ kind: 'moved', from: 'pieces' });
    expect(r.forward).toHaveBeenCalledOnce();
    expect(r.dispatch).not.toHaveBeenCalled();
    expect(r.patch).not.toHaveBeenCalled();
  });
  it.each([
    ['pieces', false, false],
    ['meaning', true, false],
    ['pieces', true, true],
  ] as const)('keeps other stops (%s, draft %s, error %s)', async (step, draft, fail) => {
    const r = run(step, draft, fail);
    expect((await r.result).kind).toBe('stopped');
    expect(r.forward).not.toHaveBeenCalled();
  });
});
