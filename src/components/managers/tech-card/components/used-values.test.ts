import { describe, expect, it, vi } from 'vitest';

vi.mock('api/api', () => ({ adminService: { ListUsedValues: vi.fn() } }));

import { adminService } from 'api/api';
import {
  COLOURWAY_COLOUR,
  cleanUsedValue,
  renameAsk,
  usedValueGroups,
  usedValueKey,
} from './used-values';

const list = vi.mocked(adminService.ListUsedValues);

describe('usedValueGroups', () => {
  const values = [
    { value: 'Deep Black', count: 7, key: 'deep black' },
    { value: 'black', count: 3, key: 'black' },
  ];

  it('keeps the server order and prints the count', () => {
    const [used] = usedValueGroups(values, '');
    expect(used.label).toBe('used');
    expect(used.options.map((o) => o.label)).toEqual(['Deep Black · 7', 'black · 3']);
  });

  it('puts the typed word last, in its own group', () => {
    const groups = usedValueGroups(values, '  jet   black ');
    expect(groups.map((g) => g.label)).toEqual(['used', 'new']);
    expect(groups[1].options).toEqual([{ value: 'jet black', label: 'jet black' }]);
  });

  it('offers no new word when the spelling is already there', () => {
    expect(usedValueGroups(values, 'DEEP  black').map((g) => g.label)).toEqual(['used']);
  });

  it('offers only the typed word when nothing was used', () => {
    expect(usedValueGroups([], 'olive').map((g) => g.label)).toEqual(['new']);
    expect(usedValueGroups([], '   ')).toEqual([]);
  });
});

describe('renameAsk', () => {
  it('asks only when the old word stands somewhere else', async () => {
    list.mockResolvedValue({ values: [{ value: 'black', count: 3, key: 'black' }] });
    expect(await renameAsk(COLOURWAY_COLOUR, 'black', 'deep black')).toEqual({
      from: 'black',
      to: 'deep black',
      count: 3,
    });
    list.mockResolvedValue({ values: [{ value: 'black', count: 1, key: 'black' }] });
    expect(await renameAsk(COLOURWAY_COLOUR, 'black', 'deep black')).toBeNull();
  });

  it('does not ask when nothing changed or the list is refused', async () => {
    expect(await renameAsk(COLOURWAY_COLOUR, 'black', ' black ')).toBeNull();
    list.mockRejectedValue(new Error('permission denied'));
    expect(await renameAsk(COLOURWAY_COLOUR, 'black', 'ink')).toBeNull();
  });
});

describe('words', () => {
  it('collapses spaces and ignores case in the key', () => {
    expect(cleanUsedValue('  Deep   Black ')).toBe('Deep Black');
    expect(usedValueKey('  Deep   Black ')).toBe('deep black');
  });
});
