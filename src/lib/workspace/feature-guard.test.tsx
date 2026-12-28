import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ kind: 'team', gate: 'loading', features: [] as string[] }));
vi.mock('lib/host', () => ({
  currentHost: () => ({ kind: state.kind }),
  isLekaloHost: () => true,
}));
vi.mock('./use-workspace', () => ({
  useWorkspace: () => ({
    gate: state.gate,
    workspace: state.gate === 'gated' ? { features: state.features } : null,
  }),
}));
vi.mock('components/managers/accounts/utils/permissions', () => ({
  usePermissions: () => ({ homeRoute: '/tasks' }),
}));
vi.mock('api/api', () => ({ adminService: {} }));
vi.mock('api/auth-headers', () => ({ operatorPage: false }));
vi.mock('./paper-brand-context', () => ({ PaperBrandProvider: () => null }));
vi.mock('ui', () => ({ Loader: () => <span>loading</span> }));

import { FeatureGuard } from './provider';

function render() {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/archives']}>
      <FeatureGuard>
        <span>timeline</span>
      </FeatureGuard>
    </MemoryRouter>,
  );
}

describe('first navigation to a team feature', () => {
  beforeEach(() => {
    state.kind = 'team';
    state.gate = 'loading';
    state.features = [];
  });
  it('does not mount an unconfirmed screen on a cold team link', () => {
    expect(render()).toContain('loading');
    expect(render()).not.toContain('timeline');
  });
  it('opens the feature once the account enables it', () => {
    state.gate = 'gated';
    state.features = ['archive'];
    expect(render()).toContain('timeline');
  });
  it('preserves the legacy host startup', () => {
    state.kind = 'legacy';
    expect(render()).toContain('timeline');
  });
});
