import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The workspace gate of a team host (finding 4 on D1b): only an answer may say «no workspace»; a
// read that failed (a 503 while the rights are written, the network) leaves the account not known.

vi.mock('api/api', () => ({
  adminService: { GetCurrentAccount: () => new Promise(() => undefined) },
}));
vi.mock('lib/host', () => ({ currentHost: () => ({ kind: 'team', slug: 't' }) }));

import { useWorkspace } from './use-workspace';

const KEY = ['accounts', 'current'];

const Gate = () => <>{useWorkspace().gate}</>;

function gate(set: (c: QueryClient) => void): string {
  // an observer already mounted keeps its error (no fetch on mount), as the shell's does
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  set(client);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Gate />
    </QueryClientProvider>,
  );
}

const failed = (status: number) => (c: QueryClient) => {
  const q = c.getQueryCache().build(c, { queryKey: KEY });
  q.setState({
    ...q.state,
    status: 'error',
    error: Object.assign(new Error(String(status)), { status }),
    errorUpdatedAt: Date.now(),
    fetchFailureCount: 1,
  });
};

describe('the workspace gate of a team host', () => {
  it('a failed read is not «no workspace»', () => {
    expect(gate(failed(503))).toBe('loading');
    expect(gate(failed(500))).toBe('loading');
    expect(gate(failed(401))).toBe('loading');
  });

  it('an answer without a workspace is', () => {
    expect(gate((c) => c.setQueryData(KEY, { account: {} }))).toBe('missing');
  });

  it('an answer with one opens the gate', () => {
    expect(gate((c) => c.setQueryData(KEY, { workspace: { slug: 't' } }))).toBe('gated');
  });
});
