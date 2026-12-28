import { describe, expect, it, vi } from 'vitest';
import { parseOrderSearch } from './useOrdersQuery';

vi.mock('api/api', () => ({ adminService: {} }));

describe('order search', () => {
  it.each(['0', '#0', '000', '2147483648', '9'.repeat(350), 'reference-123'])(
    'keeps a non-ID reference exact (%s)',
    (orderUuid) => {
      expect(parseOrderSearch(orderUuid)).toEqual({ kind: 'uuid', orderUuid });
    },
  );

  it('accepts valid order numbers, emails and whitespace', () => {
    expect(parseOrderSearch(' #001042 ')).toEqual({ kind: 'id', orderId: 1042 });
    expect(parseOrderSearch('2147483647')).toEqual({ kind: 'id', orderId: 2147483647 });
    expect(parseOrderSearch(' a@b.test ')).toEqual({ kind: 'email', email: 'a@b.test' });
    expect(parseOrderSearch('  ')).toEqual({});
  });
});
