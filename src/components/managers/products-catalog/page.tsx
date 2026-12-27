import { adminService } from 'api/api';
import { common_Colorway } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Text } from 'ui';
import { ActiveFilters } from './components/active-filters';
import { Categories } from './components/categories';
import Filter from './components/filter';
import { InfinityScroll } from './components/infinity-scroll';
import { catalogQuery } from './components/utility';

export default function ProductsCatalog() {
  const [searchParams] = useSearchParams();
  const [products, setProducts] = useState<common_Colorway[]>([]);

  const [error, setError] = useState<string | undefined>(undefined);
  const [count, setCount] = useState({ loaded: 0, hasMore: false });
  const { dictionary } = useDictionary();
  const baseCurrency = dictionary?.baseCurrency || 'USD';
  const { canWrite } = usePermissions();

  const navigate = useNavigate();
  const query = useMemo(
    () => catalogQuery(searchParams, baseCurrency),
    [searchParams, baseCurrency],
  );
  const [resolved, setResolved] = useState<typeof query>();
  const isFetching = resolved !== query;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const response = await adminService.GetColorwaysPaged({ ...query, offset: 0 });
        if (!current) return;
        setProducts(response.colorways || []);
        setError(undefined);
      } catch (e) {
        if (!current) return;
        setProducts([]);
        setError(e instanceof Error ? e.message : 'failed to load products');
      } finally {
        if (current) setResolved(query);
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const handleCreateNewProduct = () => {
    navigate(`${ROUTES.addProduct}`);
  };

  const handleCountChange = useCallback((loaded: number, hasMore: boolean) => {
    setCount({ loaded, hasMore });
  }, []);

  return (
    <div className='flex flex-col gap-gutter pb-20'>
      <div className='-mx-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-borderColor bg-bgColor px-stack py-3'>
        <div className='flex items-baseline gap-2'>
          <Text variant='uppercase' size='large'>
            products
          </Text>
          {!isFetching && count.loaded > 0 && (
            <Text variant='inactive'>
              {count.loaded}
              {count.hasMore ? '+' : ''}
            </Text>
          )}
        </div>
        <div className='flex max-w-full flex-wrap items-center gap-2'>
          <Filter />
          {canWrite(SECTION.products) && (
            <Button
              variant='main'
              size='lg'
              className='uppercase font-bold'
              onClick={handleCreateNewProduct}
            >
              + create product
            </Button>
          )}
        </div>
      </div>

      <Categories />
      <ActiveFilters />
      <InfinityScroll
        query={query}
        firstItems={products}
        initialLoading={isFetching}
        error={isFetching ? undefined : error}
        onCountChange={handleCountChange}
      />
    </div>
  );
}
