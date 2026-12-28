import { adminService } from 'api/api';
import { common_Colorway } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Toolbar, Button, Text } from 'ui';
import { ActiveFilters } from './components/active-filters';
import { Categories } from './components/categories';
import Filter from './components/filter';
import { InfinityScroll } from './components/infinity-scroll';
import { catalogQuery } from './components/utility';

export default function ProductsCatalog() {
  const [searchParams] = useSearchParams();
  const [products, setProducts] = useState<common_Colorway[]>([]);

  const [error, setError] = useState<string | undefined>(undefined);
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

  return (
    <div className='flex flex-col gap-gutter pb-20'>
      <InfinityScroll
        query={query}
        firstItems={products}
        initialLoading={isFetching}
        error={isFetching ? undefined : error}
        renderHeader={(count, select) => (
          <>
            <Toolbar layout='page'>
              <div className='flex items-baseline gap-2'>
                <Text variant='uppercase' size='large'>
                  products
                </Text>
                {!isFetching && count.loaded > 0 && (
                  <Text variant='label'>
                    {count.loaded}
                    {count.hasMore ? '+' : ''}
                  </Text>
                )}
              </div>
              <div className='flex max-w-full flex-wrap items-center gap-2 max-[23.75rem]:w-full max-[23.75rem]:[&>*]:flex-1'>
                {select && (
                  <Button variant='secondary' size='sm' className='uppercase' onClick={select}>
                    select
                  </Button>
                )}
                <Filter />
                {canWrite(SECTION.products) && (
                  <Button
                    variant='main'
                    size='lg'
                    className='uppercase font-bold'
                    onClick={handleCreateNewProduct}
                  >
                    + create
                  </Button>
                )}
              </div>
            </Toolbar>

            <Categories />
            <ActiveFilters />
          </>
        )}
      />
    </div>
  );
}
