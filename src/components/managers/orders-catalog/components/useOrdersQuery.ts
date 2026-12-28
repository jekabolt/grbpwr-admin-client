import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { common_OrderStatusEnum } from 'api/proto-http/admin';

export const ordersKeys = {
  all: ['order'] as const,
  orders: (orderFactor?: string) => [...ordersKeys.all, 'orders', orderFactor] as const,
  order: (filters: { limit: number; offset: number }) => [...ordersKeys.orders(), filters] as const,
  overview: () => [...ordersKeys.all, 'overview'] as const,
};

/**
 * ordHead v2 — the counts strip now has a real aggregate RPC. GetOrdersOverview returns
 * whole-table figures (per-status counts + today's orders/revenue) independent of which
 * pages the list has loaded, so the strip no longer derives from fetched rows. Cached a
 * couple of minutes since these move slowly relative to a browsing session.
 */
export function useOrdersOverview() {
  return useQuery({
    queryKey: ordersKeys.overview(),
    queryFn: () => adminService.GetOrdersOverview({}),
    staleTime: 2 * 60 * 1000,
  });
}

export function useOrders(limit: number = 50, offset: number = 0) {
  return useQuery({
    queryKey: ordersKeys.order({ limit, offset }),
    queryFn: async () => {
      const response = await adminService.ListOrders({
        limit,
        offset,
        orderFactor: 'ORDER_FACTOR_DESC',
        status: undefined,
        paymentMethod: undefined,
        email: undefined,
        orderId: undefined,
        orderUuid: undefined,
      });
      return response.orders || [];
    },
  });
}

/** Which of the three `ListOrders` lookups a typed search string resolved to. */
export type OrderSearchKind = 'id' | 'email' | 'uuid';

export type ParsedOrderSearch = {
  kind?: OrderSearchKind;
  orderId?: number;
  orderUuid?: string;
  email?: string;
};

/**
 * ordFilters v3 — one box, three targets. `ListOrders` already accepts orderId,
 * orderUuid and email as separate parameters; the operator should not have to know
 * which field they are holding.
 *
 *   positive int32 (`1042`, `#1042`) → orderId
 *   contains `@`             → buyer email
 *   anything else            → orderUuid
 *
 * The `?ref=` deep link from a support ticket lands in the same box and is parsed the
 * same way, so a ticket carrying either an id or a uuid resolves without branching.
 */
export function parseOrderSearch(value: string): ParsedOrderSearch {
  const trimmed = value.trim();
  if (!trimmed) return {};
  // Operators paste order numbers straight out of an email, `#` and all.
  const digits = trimmed.replace(/^#/, '');
  // ListOrders accepts a positive int32. Zero disables its ID filter, and very
  // long numbers can turn into null in JSON. Keep those as exact references.
  if (/^\d+$/.test(digits)) {
    const orderId = Number(digits);
    if (orderId > 0 && orderId <= 2_147_483_647) return { kind: 'id', orderId };
  }
  if (trimmed.includes('@')) return { kind: 'email', email: trimmed };
  return { kind: 'uuid', orderUuid: trimmed };
}

export function useInfiniteOrders(
  limit: number = 50,
  orderFactor: 'ORDER_FACTOR_ASC' | 'ORDER_FACTOR_DESC' = 'ORDER_FACTOR_DESC',
  status?: common_OrderStatusEnum,
  search?: string,
) {
  const { orderId, orderUuid, email } = parseOrderSearch(search ?? '');
  return useInfiniteQuery({
    queryKey: [...ordersKeys.orders(orderFactor), email, status, orderId, orderUuid],
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const response = await adminService.ListOrders({
        limit,
        offset: pageParam,
        orderFactor,
        status,
        paymentMethod: undefined,
        email,
        orderId,
        orderUuid,
      });
      return {
        orders: response.orders || [],
        // Whole-table row count (ListOrdersResponse.total) — same on every page, read
        // from page 0 for the header count. Independent of how many pages are loaded.
        total: response.total,
        nextOffset: response.orders?.length === limit ? pageParam + limit : undefined,
      };
    },
    getNextPageParam: (lastPage) => {
      return lastPage.nextOffset;
    },
    initialPageParam: 0,
    staleTime: 5 * 60 * 1000,
  });
}
