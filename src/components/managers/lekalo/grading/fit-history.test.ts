import { expect, it, vi } from 'vitest';
import type { SizeFitSnapshot } from '../size-range-fitting';
import {
  type FitJob,
  type FitSettings,
  FitHistory,
  changedConditions,
  fitConditions,
  runFitJobs,
  sameFit,
} from './fit-history';

const settings: FitSettings = {
  cotton: 'poplin',
  materialId: 'cotton',
  buttoned: true,
  unfastened: ['top', 'bottom'],
  useDefaultTorso: false,
};
const conditions = fitConditions('body', 'pose', settings);
const version = (pattern: string) => ({ pattern, conditions });
const snapshot = (frame: number): SizeFitSnapshot => ({
  positionsM: new Float32Array(),
  frame,
  maximumSeamGapMm: 0,
  skippedNotches: [],
  pieces: [],
});
const job = (pattern: string, frame: number, reference = false): FitJob => ({
  version: version(pattern),
  reference,
  valid: () => true,
  calculate: vi.fn(async () => snapshot(frame)),
});
const serial = { sequential: true, retry: false };
const parallel = { sequential: false, retry: false };

it('uses body, pose, cloth and closures, independent of the order of undone buttons', () => {
  expect(
    changedConditions(
      conditions,
      fitConditions('other', 'other', { ...settings, cotton: 'denim', buttoned: false }),
    ),
  ).toEqual(['mannequin', 'pose', 'fabric', 'closures']);
  expect(
    changedConditions(
      conditions,
      fitConditions('body', 'pose', { ...settings, materialId: 'silk', useDefaultTorso: true }),
    ),
  ).toEqual(['mannequin', 'fabric']);
  expect(
    sameFit(version('S'), {
      pattern: 'S',
      conditions: fitConditions('body', 'pose', { ...settings, unfastened: ['bottom', 'top'] }),
    }),
  ).toBe(true);
});

it('calculates only changed cuts on revisit and keeps an original through retries', async () => {
  const history = new FitHistory();
  const signal = new AbortController().signal;
  const report = vi.fn();
  const s = job('S', 1),
    l = job('L', 2),
    next = job('L new', 3);
  await runFitJobs(history, [s, l], signal, parallel, report);
  await runFitJobs(history, [s, next], signal, serial, report);
  expect(s.calculate).toHaveBeenCalledTimes(1);
  expect(l.calculate).toHaveBeenCalledTimes(1);
  const old = job('L', 4, true);
  await runFitJobs(history, [old, next], signal, { ...parallel, retry: true }, report);
  expect(old.calculate).not.toHaveBeenCalled();
  expect(next.calculate).toHaveBeenCalledTimes(2);
  expect(history.find(l.version)?.snapshot.frame).toBe(2);
  expect(history.find(next.version)?.snapshot.frame).toBe(3);
});

it('shares a calculation of identical versions in either order', async () => {
  for (const mode of [serial, parallel]) {
    const history = new FitHistory();
    const before = job('L', 1, true),
      after = job('L', 2);
    const report = vi.fn();
    await runFitJobs(history, [before, after], new AbortController().signal, mode, report);
    expect(before.calculate).toHaveBeenCalledTimes(1);
    expect(after.calculate).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(1, { status: 'Calculated', snapshot: snapshot(1) });
  }
});

it('ignores a late reply on cancellation and never starts the queued size', async () => {
  const history = new FitHistory();
  const control = new AbortController();
  const report = vi.fn();
  const first = job('M', 1),
    second = job('L', 2);
  let resolve!: (value: SizeFitSnapshot) => void;
  first.calculate = (_, status) =>
    new Promise((finish) => {
      resolve = (value) => {
        status('late');
        finish(value);
      };
    });
  const run = runFitJobs(history, [first, second], control.signal, serial, report);
  control.abort();
  resolve(snapshot(3));
  await run;
  expect(report).toHaveBeenCalledTimes(1);
  expect(second.calculate).not.toHaveBeenCalled();
  expect(history.find(first.version)).toBeUndefined();
});

it('discards a stale body and retries only a failed column on the same pair', async () => {
  const history = new FitHistory();
  const signal = new AbortController().signal;
  const report = vi.fn();
  const s = job('S', 1),
    m = job('M', 2);
  let current = true;
  s.valid = () => current;
  const initial = runFitJobs(history, [s, m], signal, parallel, report);
  current = false;
  await initial;
  expect(history.find(s.version)).toBeUndefined();
  current = true;
  vi.mocked(s.calculate).mockRejectedValueOnce(new Error('solver error'));
  await runFitJobs(history, [s, m], signal, parallel, report);
  expect(report).toHaveBeenCalledWith(0, expect.objectContaining({ error: 'solver error' }));
  await runFitJobs(history, [s, m], signal, serial, report);
  expect(m.calculate).toHaveBeenCalledTimes(1);
  expect(history.find(s.version)?.snapshot.frame).toBe(1);
  vi.mocked(s.calculate).mockRejectedValueOnce(new Error('retry failed'));
  await runFitJobs(history, [s], signal, { ...serial, retry: true }, report);
  expect(report).toHaveBeenLastCalledWith(
    0,
    expect.objectContaining({ error: 'retry failed', snapshot: snapshot(1) }),
  );
});
