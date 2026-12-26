import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useDictionary } from 'lib/providers/dictionary-provider';
import useFilter from 'lib/useFilter';
import { Button, ConfirmationModal, Text } from 'ui';

import Color from './color';
import FilterOptionButtons from './filter-buttons';
import FromTo from './from-to';
import Gender from './gender';
import PreorderSaleHidden from './preorder-sale-hidden';
import ShowLatestLimit from './show-latest-limit';
import { Sizes } from './sizes';
import Sort from './sort-order';
import { useFilterSelection } from './useFilterSelection';
import { useRouteParams } from './useRouteParams';

function Collection() {
  const { selectedValues, handleToggle } = useFilterSelection({
    filterKey: 'collection',
    multiSelect: true,
  });
  const { dictionary } = useDictionary();
  const collections = dictionary?.collections || [];

  if (collections.length === 0) return null;

  return (
    <FilterOptionButtons
      selectedValues={selectedValues}
      handleFilterChange={handleToggle}
      values={collections}
      title='collection'
      showSeparated={false}
    />
  );
}

export function MobileFilter() {
  const [open, setOpen] = useState(false);
  const { gender } = useRouteParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const { defaultValue: sizeValue } = useFilter('size');
  const { defaultValue: sortValue } = useFilter('sort');
  const { defaultValue: orderValue } = useFilter('order');
  const { defaultValue: saleValue } = useFilter('sale');
  const { defaultValue: collectionValue } = useFilter('collection');

  const hasActiveFilters =
    !!sizeValue || !!sortValue || !!orderValue || !!saleValue || !!collectionValue;

  const handleClearAll = () => {
    setSearchParams(new URLSearchParams());
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={setOpen}
      sheet
      title='filter'
      trigger={<Button className='min-h-11 uppercase'>filter +</Button>}
      hideCancel
      footerActions={
        <Button size='sm' variant='secondary' onClick={handleClearAll} disabled={!hasActiveFilters}>
          clear all
        </Button>
      }
      onConfirm={() => setOpen(false)}
      closeOnConfirm={false}
      confirmLabel='show'
    >
      <div className='space-y-4'>
        <div className='space-y-2.5'>
          <Text variant='uppercase'>sort by</Text>
          <Sort />
        </div>
        <PreorderSaleHidden />
        <ShowLatestLimit />
        <Gender />
        <Color />
        <FromTo />
        <Collection />
        <Sizes gender={gender} />
      </div>
    </ConfirmationModal>
  );
}
