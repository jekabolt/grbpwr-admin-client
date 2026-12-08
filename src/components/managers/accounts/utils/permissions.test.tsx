import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ readOnly: false }));

vi.mock('./hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hooks')>();
  return {
    ...actual,
    useCurrentAccount: () => ({
      data: {
        account: {
          isSuper: false,
          permissions: [{ section: 'techcards', access: actual.ACCESS.WRITE }],
        },
      },
      isLoading: false,
    }),
    useAccountSections: () => ({ data: { sections: [{ key: 'techcards' }] } }),
  };
});

vi.mock('lib/workspace/use-workspace', () => ({
  useWorkspace: () => ({
    workspace: { slug: 't', features: [], readOnly: state.readOnly },
    gate: 'gated',
    readOnly: state.readOnly,
  }),
}));

import { usePermissions } from './permissions';

function Probe() {
  const p = usePermissions();
  return <i>{`${p.canRead('techcards')}/${p.canWrite('techcards')}`}</i>;
}

describe('usePermissions on a suspended team', () => {
  beforeEach(() => {
    state.readOnly = false;
  });

  it('an active team writes where the account may', () => {
    expect(renderToStaticMarkup(<Probe />)).toBe('<i>true/true</i>');
  });

  it('a suspended team reads, its write controls are off', () => {
    state.readOnly = true;
    expect(renderToStaticMarkup(<Probe />)).toBe('<i>true/false</i>');
  });
});
