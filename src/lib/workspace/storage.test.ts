import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentHost } from 'lib/host';
import { workspaceDbName, workspaceScope, wsKey, wsLocal, wsSession } from './storage';

vi.mock('lib/host', () => ({ currentHost: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function team(slug: string) {
  vi.mocked(currentHost).mockReturnValue({ kind: 'team', slug, base: 'example.net' });
}

describe('workspace storage', () => {
  it('keeps bare names on legacy hosts and separates global pages', () => {
    for (const kind of ['legacy', 'console', 'root'] as const) {
      vi.mocked(currentHost).mockReturnValue({ kind, slug: '', base: '' });
      const prefix = kind === 'legacy' ? '' : kind + '.';
      expect(wsKey('draft')).toBe(prefix + 'draft');
      expect(workspaceDbName('files')).toBe(prefix + 'files');
    }
  });

  it.each(['', 'abc.def', 'abc/', 'a--b', '../abc', 'a', 'ABC'])(
    'rejects invalid scope %s',
    (slug) => {
      team(slug);
      expect(() => workspaceScope()).toThrow();
    },
  );

  it.each([
    ['localStorage', wsLocal],
    ['sessionStorage', wsSession],
  ] as const)('isolates reads, cleanup and events in %s', (name, area) => {
    const data = new Map<string, string>();
    vi.stubGlobal(name, {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i],
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    team('studio');
    area.setItem('draft.1', 'a');
    area.setItem('draft.2', 'extra');
    const first = workspaceDbName('cache');
    expect(data.get('ws.studio.draft.1')).toBe('a');
    team('studio-b');
    expect(area.getItem('draft.1')).toBeNull();
    expect(workspaceDbName('cache')).not.toBe(first);
    area.setItem('draft.1', 'b');
    expect(area.keys('draft.')).toEqual(['draft.1']);
    area.removeItem('draft.1');
    team('studio');
    expect(area.getItem('draft.1')).toBe('a');
    expect(area.keys('draft.')).toEqual(['draft.1', 'draft.2']);
  });
});
