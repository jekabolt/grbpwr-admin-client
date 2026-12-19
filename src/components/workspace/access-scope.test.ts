import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

vi.mock('api/api', () => ({ adminService: {} }));
vi.mock('lib/stores/store', () => ({ useSnackBarStore: () => ({ showMessage: () => {} }) }));

import { ACCESS_KEY, ACCESS_SCOPE, lastAccessWrite } from './use-people';

/** Quick picks of a member's sections, as the people block sends them (key + scope of setAccess). */
function picks() {
  const qc = new QueryClient();
  const log: string[] = [];
  const ends: Array<(ok: boolean) => void> = [];
  const pick = (set: string, username = 'anna') =>
    new MutationObserver<string, Error, { username: string }>(qc, {
      mutationKey: ACCESS_KEY,
      scope: ACCESS_SCOPE,
      onMutate: () => void log.push(`pick ${set}`),
      mutationFn: () =>
        new Promise<string>((done, fail) => {
          log.push(`send ${set}`);
          ends.push((ok) => (ok ? done(set) : fail(new Error('internal error'))));
        }),
      onSuccess: (_, v) => void log.push(`saved ${set} last=${lastAccessWrite(qc, v.username)}`),
      onError: (_, v) => void log.push(`failed ${set} last=${lastAccessWrite(qc, v.username)}`),
    }).mutate({ username });
  const tick = () => new Promise((r) => setTimeout(r, 20));
  return { log, ends, pick, tick };
}

describe('access writes', () => {
  it('run one at a time, in the order picked', async () => {
    const { log, ends, pick, tick } = picks();
    const first = pick('models read');
    const second = pick('models none');
    await tick();
    // both picks moved the strip; only the first reached the server
    expect(log.filter((l) => l.startsWith('pick'))).toEqual([
      'pick models read',
      'pick models none',
    ]);
    expect(log.filter((l) => l.startsWith('send'))).toEqual(['send models read']);

    ends[0](true);
    await first;
    await tick();
    expect(log).toContain('send models none');
    ends[1](true);
    await expect(second).resolves.toBe('models none');
  });

  it('let only the last answer touch the row', async () => {
    const { log, ends, pick, tick } = picks();
    const a = pick('models read');
    const b = pick('tasks none');
    const c = pick('tasks read');
    await tick();
    ends[0](true);
    await a;
    await tick();
    ends[1](false);
    await b.catch(() => {});
    await tick();
    ends[2](true);
    await c;
    expect(log.filter((l) => !l.startsWith('pick') && !l.startsWith('send'))).toEqual([
      'saved models read last=false',
      'failed tasks none last=false',
      'saved tasks read last=true',
    ]);
  });

  it('count only picks for the same person', async () => {
    const { log, ends, pick, tick } = picks();
    const a = pick('models none', 'anna');
    const b = pick('tasks read', 'boris');
    await tick();
    ends[0](false);
    await a.catch(() => {});
    await tick();
    ends[1](true);
    await b;
    expect(log.filter((l) => !l.startsWith('pick') && !l.startsWith('send'))).toEqual([
      'failed models none last=true',
      'saved tasks read last=true',
    ]);
  });
});
