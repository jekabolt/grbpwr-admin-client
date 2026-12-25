import { describe, expect, it } from 'vitest';
import { KIND_GROUPS, canonicalFilter, makeFilter, toPbFilter } from '../api/types';
import { decodeUrlFilter, encodeUrlFilter } from '../api/url-filter';
import { acceptsFile, engineOf } from '../upload/route';
import {
  activeCount,
  folderFilterOn,
  clearFilters,
  clearWindow,
  groupOn,
  periodFrom,
  periodOf,
  toggleGroup,
  toggleIn,
  windowCount,
} from './filters';

const NOW = new Date('2026-11-20T15:00:00Z');

describe('periods', () => {
  it('starts each period on a UTC day, inclusive', () => {
    expect(periodFrom('7d', NOW)).toBe('2026-11-14');
    expect(periodFrom('30d', NOW)).toBe('2026-10-22');
    expect(periodFrom('year', NOW)).toBe('2026-01-01');
  });
  it('reads the period back only when the range is exactly one', () => {
    expect(periodOf(makeFilter({ createdFrom: '2026-11-14' }), NOW)).toBe('7d');
    expect(periodOf(makeFilter({ createdFrom: '2026-11-13' }), NOW)).toBeUndefined();
    expect(
      periodOf(makeFilter({ createdFrom: '2026-11-14', createdTo: '2026-11-15' }), NOW),
    ).toBeUndefined();
  });
});

describe('filter helpers', () => {
  it('toggles a kind group as a whole', () => {
    const on = toggleGroup([], 'pictures');
    expect(groupOn(on, 'pictures')).toBe(true);
    expect(groupOn(toggleGroup(on, 'pictures'), 'pictures')).toBe(false);
    expect(on).toEqual(expect.arrayContaining(KIND_GROUPS.pictures));
  });
  it('counts and clears filters but keeps the folder', () => {
    const f = makeFilter({
      folderId: 7,
      usage: 'free',
      uploadedById: 3,
      ratios: ['4:5'],
      search: 'look',
    });
    expect(activeCount(f)).toBe(3);
    const c = clearFilters(f);
    expect(c.folderId).toBe(7);
    expect(activeCount(c)).toBe(0);
    expect(c.search).toBe('');
  });
  it('toggles a value in a list', () => {
    expect(toggleIn([1, 2], 2)).toEqual([1]);
    expect(toggleIn([1], 2)).toEqual([1, 2]);
  });
});

describe('url codec', () => {
  it('round-trips the filter and keeps foreign keys', () => {
    const f = makeFilter({
      kinds: KIND_GROUPS.pictures,
      folderId: 12,
      search: 'ss27',
      uploadedById: 4,
      createdFrom: '2026-11-14',
      usage: 'used',
      access: 'private',
      ratios: ['4:5'],
    });
    const p = encodeUrlFilter(f, 'name', new URLSearchParams('tab=x'));
    expect(p.get('tab')).toBe('x');
    const back = decodeUrlFilter(p);
    expect(back.sort).toBe('name');
    expect(makeFilter(back.filter)).toEqual(f);
  });
  it('reads the old media redirect', () => {
    const { filter } = decodeUrlFilter(new URLSearchParams('kind=pictures,video'));
    expect(groupOn(filter.kinds ?? [], 'pictures')).toBe(true);
    expect(groupOn(filter.kinds ?? [], 'video')).toBe(true);
    expect(groupOn(filter.kinds ?? [], 'documents')).toBe(false);
  });
  it('writes nothing for the default filter', () => {
    expect(encodeUrlFilter(makeFilter(), 'new').toString()).toBe('');
  });
  it('round-trips the non-default library view', () => {
    const p = encodeUrlFilter(makeFilter(), 'new', undefined, 'all');
    expect(p.get('view')).toBe('all');
    expect(decodeUrlFilter(p).view).toBe('all');
    expect(decodeUrlFilter(new URLSearchParams('view=rows')).view).toBe('grid');
  });
});

describe('upload routing', () => {
  const file = (name: string, type: string) => new File(['x'], name, { type });
  it('sends pictures to media and the rest to files', () => {
    expect(engineOf(file('a.jpg', 'image/jpeg'))).toBe('media');
    expect(engineOf(file('a.svg', 'image/svg+xml'))).toBe('media');
    expect(engineOf(file('a.pdf', 'application/pdf'))).toBe('file');
    expect(engineOf(file('a.jpg', 'image/jpeg'), 'document')).toBe('file');
  });
  it('refuses documents in a visual host', () => {
    expect(acceptsFile(file('a.pdf', 'application/pdf'), 'visual')).toBe(false);
    expect(acceptsFile(file('a.pdf', 'application/pdf'), 'any')).toBe(true);
  });
});

describe('access filter', () => {
  it('shows every original even after publishing and clears the scope on reset', () => {
    const f = makeFilter({ originals: true, folderId: 7 });
    const parsed = makeFilter(decodeUrlFilter(encodeUrlFilter(f, 'new')).filter);
    expect(toPbFilter(canonicalFilter(parsed)).sources).toEqual(['LIBRARY_SOURCE_FILE']);
    expect(toPbFilter(parsed).folderId).toBe(7);
    expect(toPbFilter({ ...parsed, sources: ['media'] }).sources).toEqual(['LIBRARY_SOURCE_MEDIA']);
    expect(windowCount(parsed)).toBe(1);
    expect(activeCount(parsed)).toBe(1);
    expect(toPbFilter(clearWindow(parsed)).sources).toBeUndefined();
    expect(toPbFilter(clearFilters(parsed)).sources).toBeUndefined();
  });
  it('reads and writes the url key, ignoring unknown values', () => {
    const p = encodeUrlFilter(makeFilter({ access: 'public' }), 'new');
    expect(p.get('access')).toBe('public');
    expect(decodeUrlFilter(p).filter.access).toBe('public');
    expect(decodeUrlFilter(new URLSearchParams('access=team')).filter.access).toBeUndefined();
    expect(encodeUrlFilter(makeFilter(), 'new').has('access')).toBe(false);
  });
  it('sends the enum name and leaves it out when off', () => {
    expect(toPbFilter(makeFilter({ access: 'private' })).access).toBe('LIBRARY_ACCESS_PRIVATE');
    expect(toPbFilter(makeFilter({ access: 'public' })).access).toBe('LIBRARY_ACCESS_PUBLIC');
    expect(toPbFilter(makeFilter()).access).toBeUndefined();
  });
  it('counts as a filter, is cleared, and keys the query', () => {
    const f = makeFilter({ access: 'private' });
    expect(activeCount(f)).toBe(1);
    expect(clearFilters(f).access).toBeUndefined();
    expect(canonicalFilter(f)).not.toEqual(canonicalFilter(makeFilter()));
  });
});

describe('folder filter', () => {
  it('is a folder with everything under it', () => {
    expect(folderFilterOn(makeFilter({ folderId: 3, includeSubfolders: true }))).toBe(true);
    expect(folderFilterOn(makeFilter({ folderId: 3 }))).toBe(false);
    expect(folderFilterOn(makeFilter({ includeSubfolders: true }))).toBe(false);
  });
  it('clear drops the folder filter but keeps an opened folder', () => {
    expect(clearFilters(makeFilter({ folderId: 3, includeSubfolders: true })).folderId).toBe(0);
    expect(clearFilters(makeFilter({ folderId: 3 })).folderId).toBe(3);
  });
  it('round-trips through the url as sub=1', () => {
    const f = makeFilter({ folderId: 3, includeSubfolders: true });
    const p = encodeUrlFilter(f, 'new');
    expect(p.get('sub')).toBe('1');
    expect(makeFilter(decodeUrlFilter(p).filter)).toEqual(f);
    expect(encodeUrlFilter(makeFilter({ folderId: 3 }), 'new').get('sub')).toBeNull();
  });
});

describe('file type filter', () => {
  it('round-trips through the url as type=, in a fixed order, ignoring unknown values', () => {
    const f = makeFilter({ types: ['pdf', 'image'] });
    const p = encodeUrlFilter(f, 'new');
    expect(p.get('type')).toBe('image,pdf');
    expect(decodeUrlFilter(p).filter.types).toEqual(['image', 'pdf']);
    expect(decodeUrlFilter(new URLSearchParams('type=pdf,gif')).filter.types).toEqual(['pdf']);
    expect(encodeUrlFilter(makeFilter(), 'new').has('type')).toBe(false);
  });
  it('drops the old project key from the url', () => {
    const p = encodeUrlFilter(makeFilter(), 'new', new URLSearchParams('project=4&tab=x'));
    expect(p.has('project')).toBe(false);
    expect(p.get('tab')).toBe('x');
  });
  it('sends the enum names and leaves them out when off', () => {
    expect(toPbFilter(makeFilter({ types: ['image', 'note'] })).types).toEqual([
      'LIBRARY_FILE_TYPE_IMAGE',
      'LIBRARY_FILE_TYPE_NOTE',
    ]);
    expect(toPbFilter(makeFilter()).types).toBeUndefined();
    expect(toPbFilter(makeFilter()).kinds).toBeUndefined();
  });
  it('counts window groups and clears only the window', () => {
    const f = makeFilter({
      types: ['image'],
      ratios: ['4:5'],
      uploadedById: 2,
      usage: 'free',
      topicIds: [9],
      folderId: 3,
    });
    expect(windowCount(f)).toBe(3);
    expect(activeCount(f)).toBeGreaterThanOrEqual(4);
    const c = clearWindow(f);
    expect(windowCount(c)).toBe(0);
    expect(c.topicIds).toEqual([9]);
    expect(c.folderId).toBe(3);
    expect(canonicalFilter(f)).not.toEqual(canonicalFilter(makeFilter({ ...f, types: [] })));
  });
});

describe('shared filter', () => {
  it('lives in the url as shared=1 and nowhere on the wire', () => {
    const f = makeFilter({ shared: true });
    const p = encodeUrlFilter(f, 'new');
    expect(p.get('shared')).toBe('1');
    expect(decodeUrlFilter(p).filter.shared).toBe(true);
    expect(decodeUrlFilter(new URLSearchParams('shared=0')).filter.shared).toBeUndefined();
    expect(toPbFilter(f)).toEqual(toPbFilter(makeFilter()));
    expect(canonicalFilter(f)).toEqual(canonicalFilter(makeFilter()));
  });
  it('counts like the other window groups and clears with them', () => {
    const f = makeFilter({ shared: true });
    expect(windowCount(f)).toBe(1);
    expect(activeCount(f)).toBe(1);
    expect(clearWindow(f).shared).toBe(false);
    expect(clearFilters(f).shared).toBe(false);
  });
});
