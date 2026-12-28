import { afterEach, expect, it, vi } from 'vitest';
import { requestPoms, resetPatternMeasurements, useDollStore, type PomRequest } from './doll-store';

const worker = vi.hoisted(() => ({
  measure: vi.fn().mockResolvedValue({ sizes: [] }),
  solve: vi.fn(),
  terminate: vi.fn(),
}));

vi.mock('lib/doll/worker/client', () => ({
  DollWorkerClient: class {
    measure = worker.measure;
    solve = worker.solve;
    terminate = worker.terminate;
  },
}));

afterEach(resetPatternMeasurements);

it('reads pattern measurements once per card without creating a 3D preview', async () => {
  const request = { baseSize: 'M', sizes: [] } as unknown as PomRequest;
  requestPoms('card-a', request);
  requestPoms('card-a', request);
  await vi.waitFor(() => expect(useDollStore.getState().poms['card-a']?.status).toBe('done'));
  expect(worker.measure).toHaveBeenCalledTimes(1);
  expect(worker.solve).not.toHaveBeenCalled();
  resetPatternMeasurements();
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(useDollStore.getState().poms).toEqual({});
});
