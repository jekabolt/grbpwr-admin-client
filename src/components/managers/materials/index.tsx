import { useSearchParams } from 'react-router-dom';
import { Text, ViewSwitch } from 'ui';

import { CatalogTab } from './components/catalog-tab';
import { StockTab } from './components/stock-tab';
import { MovementsTab } from './components/movements-tab';

type Tab = 'catalog' | 'stock' | 'movements';
const TABS: { id: Tab; label: string }[] = [
  { id: 'catalog', label: 'catalog' },
  { id: 'stock', label: 'stock' },
  { id: 'movements', label: 'movements' },
];

// /materials is three views of one nomenclature: the catalog (articles + prices), the warehouse
// stock (balances + valuation), and the append-only movement ledger. The active tab lives in the
// URL (?tab=) so a filtered stock/movements view is a shareable link (R-1).
export function Materials() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((item) => item.id === params.get('tab'))?.id ?? 'catalog';

  const select = (id: Tab) => {
    // Clicking the already-active tab is a no-op — running the reset would wipe
    // that tab's own filters (?section=/&q=/&belowMin=…).
    if (id === tab) return;
    setParams(
      (prev) => {
        // Switching tab drops the other tab's filters so a stale ?section=/?type= can't leak across.
        // ?material= is the exception, and deliberately so: it names one article across all four
        // views (the open card on catalog, the ledger filter on movements), so it follows the user.
        const p = new URLSearchParams();
        if (prev.get('material')) p.set('material', prev.get('material')!);
        p.set('tab', id);
        return p;
      },
      { replace: true },
    );
  };

  return (
    <div className='flex flex-col gap-gutter pb-16'>
      <div className='-mx-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-borderColor bg-bgColor px-stack py-2'>
        <Text variant='uppercase' size='large'>
          materials
        </Text>
      </div>

      <ViewSwitch
        label='materials view'
        value={tab}
        options={TABS.map(({ id, label }) => ({ value: id, label }))}
        onChange={select}
        className='max-w-full flex-wrap self-start'
      />

      {tab === 'stock' ? <StockTab /> : tab === 'movements' ? <MovementsTab /> : <CatalogTab />}
    </div>
  );
}
