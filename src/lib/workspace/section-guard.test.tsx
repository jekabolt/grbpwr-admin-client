import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const permissions = vi.hoisted(() => ({
  resolved: true,
  isSuper: false,
  hasSection: vi.fn(() => false),
}));

vi.mock('components/managers/accounts/utils/permissions', () => ({
  usePermissions: () => permissions,
}));

import { SectionGuard } from './section-guard';

function render(pathname: string) {
  return renderToStaticMarkup(
    <MemoryRouter basename='/acme-co' initialEntries={[pathname]}>
      <Routes>
        <Route
          path='*'
          element={
            <SectionGuard>
              <span>screen</span>
            </SectionGuard>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SectionGuard under a workspace basename', () => {
  beforeEach(() => {
    permissions.resolved = true;
    permissions.isSuper = false;
    permissions.hasSection.mockReturnValue(false);
  });

  it('checks the basename-stripped workspace route', () => {
    const html = render('/acme-co/tasks');
    expect(permissions.hasSection).toHaveBeenCalledWith('tasks');
    expect(html).toContain('no access');
    expect(html).not.toContain('screen');
  });

  it('renders the screen when its section is allowed', () => {
    permissions.hasSection.mockReturnValue(true);
    expect(render('/acme-co/tasks')).toContain('screen');
  });
});
