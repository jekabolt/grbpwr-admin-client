import { adminService } from 'api/api';
import { common_Colorway } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { notify } from 'lib/stores/store';
import { useEffect, useRef, useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { useSearchParams } from 'react-router-dom';
import { Loader, Tiles, Text } from 'ui';
import { BatchActionBar } from './batch-action-bar';
import { ProductGrid } from './product-grid';
import { SelectionToolbar } from './selection-toolbar';
import type { catalogQuery } from './utility';
import { useCatalogSelection } from './useCatalogSelection';

interface Props {
  query: ReturnType<typeof catalogQuery>;
  firstItems: common_Colorway[];
  initialLoading?: boolean;
  /** The first page failed. Shown instead of the empty state — a 500 is not an empty catalogue. */
  error?: string;
  renderHeader: (
    count: { loaded: number; hasMore: boolean },
    select?: () => void,
  ) => React.ReactNode;
}

export function InfinityScroll({
  query,
  firstItems,
  initialLoading = false,
  error,
  renderHeader,
}: Props) {
  const [searchParams] = useSearchParams();
  const [items, setItems] = useState<common_Colorway[]>(firstItems);
  const [isLoading, setIsLoading] = useState(false);
  const { ref, inView } = useInView();
  const pageRef = useRef(2);
  const hasMoreRef = useRef(true);
  const [hasMore, setHasMore] = useState(true);
  const prevInViewRef = useRef(false);

  const canEdit = usePermissions().canWrite(SECTION.products);
  const selection = useCatalogSelection({ items, setItems });
  const { exitSelection } = selection;

  useEffect(() => {
    setItems(initialLoading ? [] : firstItems);
    const noLoadMore = searchParams.has('limit') || firstItems.length < query.limit;
    hasMoreRef.current = !noLoadMore;
    setHasMore(!noLoadMore);
    pageRef.current = 2;
    setIsLoading(false);
    // A new filter/search result invalidates any in-progress selection.
    exitSelection();
  }, [firstItems, query, searchParams, initialLoading, exitSelection]);

  const { limit } = query;
  const activeQuery = useRef(query);
  activeQuery.current = query;
  // When user selected a limit (in URL), show only that many — no "load more"
  const limitFixedByUser = searchParams.has('limit');

  const loadMoreData = async () => {
    if (initialLoading || activeQuery.current !== query || !hasMoreRef.current || isLoading) return;
    setIsLoading(true);

    try {
      const offset = (pageRef.current - 1) * limit;

      const response = await adminService.GetColorwaysPaged({ ...query, offset });
      if (activeQuery.current !== query) return;

      const newProducts = response.colorways || [];

      if (!newProducts.length || newProducts.length < limit) {
        hasMoreRef.current = false;
        setHasMore(false);
      }

      pageRef.current += 1;
      setItems((prevItems) => [...prevItems, ...newProducts]);
    } catch (error) {
      if (activeQuery.current !== query) return;
      const msg = error instanceof Error ? error.message : 'Failed to fetch more products';
      notify({
        sev: 'error',
        subject: 'PRODUCTS',
        text: 'not loaded',
        detail: msg,
        action: { label: 'retry', onClick: () => void loadMoreData() },
      });
    } finally {
      if (activeQuery.current === query) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialLoading) {
      prevInViewRef.current = false;
      return;
    }
    if (limitFixedByUser) return; // fixed limit = no load more
    const justEnteredView = inView && !prevInViewRef.current;
    prevInViewRef.current = inView;
    if (firstItems.length === 0) return;
    if (justEnteredView && hasMoreRef.current && !isLoading) {
      loadMoreData();
    }
  }, [inView, searchParams, firstItems.length, limitFixedByUser, initialLoading]);

  function refreshAfterDeletetion(id: number | undefined) {
    if (!id) return;
    setItems(items.filter((item) => item.id !== id));
  }

  const showEmpty = !initialLoading && !isLoading && items.length === 0 && !error;

  return (
    <>
      {renderHeader(
        { loaded: items.length, hasMore },
        canEdit && !error && !selection.selectionMode && items.length
          ? selection.enterSelection
          : undefined,
      )}
      <div>
        {error ? (
          <div className='flex flex-col items-center justify-center gap-2 py-20'>
            <Text variant='uppercase' className='text-error'>
              couldn’t load products
            </Text>
            <Text variant='inactive' size='small'>
              {error}
            </Text>
          </div>
        ) : showEmpty ? (
          <div className='flex flex-col items-center justify-center gap-2 py-20'>
            <Text variant='uppercase'>no products found</Text>
            <Text variant='inactive' size='small'>
              try adjusting or clearing the filters
            </Text>
          </div>
        ) : (
          <div className='flex flex-col gap-4'>
            {canEdit && selection.selectionMode && (
              <SelectionToolbar
                onExit={selection.exitSelection}
                selectedCount={selection.selectedCount}
                totalOnPage={selection.totalOnPage}
                allOnPageSelected={selection.allOnPageSelected}
                onSelectAll={selection.selectAllOnPage}
              />
            )}
            <ProductGrid
              products={items}
              refresh={refreshAfterDeletetion}
              selectionMode={selection.selectionMode}
              isSelected={selection.isSelected}
              onToggleSelect={selection.toggle}
            />
          </div>
        )}
        {canEdit && (
          <BatchActionBar
            selectedCount={selection.selectedCount}
            hideableCount={selection.hideableCount}
            unhideableCount={selection.unhideableCount}
            busy={selection.busy}
            onHide={selection.hideSelected}
            onUnhide={selection.unhideSelected}
            onClear={selection.clearSelection}
          />
        )}
        {hasMore && items.length > 0 && (
          <div ref={ref} className='flex justify-center py-4'>
            {isLoading && <Loader />}
          </div>
        )}
        {initialLoading && items.length === 0 && (
          <Tiles min={160} className='max-[22rem]:grid-cols-2!' loading />
        )}
      </div>
    </>
  );
}
