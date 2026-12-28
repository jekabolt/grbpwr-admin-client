import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { EMPTY_FILTER } from '../api/types';
import { libraryKeys } from './keys';
import { useLibraryItems } from './useLibraryItems';

const list = vi.hoisted(() => vi.fn());
vi.mock('../api/library', () => ({ LIBRARY_PAGE_SIZE: 60, listLibraryItems: list }));

it('shares in-flight pages between a month jump and infinite scroll', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = [...libraryKeys.list(EMPTY_FILTER, 'new'), 60];
  const page = { items: [], total: 181, sourcesVisible: [] };
  client.setQueryData(key, { pages: [{ ...page, offset: 0 }], pageParams: [0] });
  const offsets: number[] = [];
  list.mockImplementation(async ({ offset }: { offset: number }) => {
    offsets.push(offset);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return page;
  });
  let rows!: ReturnType<typeof useLibraryItems>;
  function Probe() {
    rows = useLibraryItems(EMPTY_FILTER, 'new');
    return null;
  }
  try {
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
    await Promise.all([rows.fetchUntil(180), rows.fetchNextPage()]);
    expect(offsets).toEqual([60, 120, 180]);
  } finally {
    client.clear();
  }
});

it('retries the failed next page without requesting a loaded page again', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = [...libraryKeys.list(EMPTY_FILTER, 'new'), 60];
  const page = { items: [], total: 78, sourcesVisible: [] };
  client.setQueryData(key, { pages: [{ ...page, offset: 0 }], pageParams: [0] });
  const offsets: number[] = [];
  list.mockImplementation(async ({ offset }: { offset: number }) => {
    offsets.push(offset);
    if (offsets.length === 1) throw new Error('offline');
    return page;
  });
  let rows!: ReturnType<typeof useLibraryItems>;
  function Probe() {
    rows = useLibraryItems(EMPTY_FILTER, 'new');
    return null;
  }
  const render = () =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  try {
    render();
    await rows.fetchNextPage();
    render();
    expect(rows.isError).toBe(true);
    await rows.retry();
    render();
    expect(rows.isError).toBe(false);
    expect(rows.hasNextPage).toBe(false);
    expect(offsets).toEqual([60, 60]);
  } finally {
    client.clear();
  }
});
