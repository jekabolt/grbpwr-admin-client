import { useSearchParams } from 'react-router-dom';
import { Button, Close, Overlay, Text } from 'ui';
import Color from './color';
import FromTo from './from-to';
import Gender from './gender';
import PreorderSaleHidden from './preorder-sale-hidden';
import ShowLatestLimit from './show-latest-limit';
import { Sizes } from './sizes';
import Sort from './sort-order';
import { useRouteParams } from './useRouteParams';

export default function Filter({
  isOpen,
  toggleModal,
}: {
  isOpen: boolean;
  toggleModal: () => void;
}) {
  const { gender } = useRouteParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const handleClearAll = () => {
    setSearchParams(new URLSearchParams());
  };

  return (
    <div className='z-50 w-full'>
      {isOpen && (
        <div className='hidden lg:block'>
          <Overlay cover='screen' onClick={toggleModal} disablePointerEvents={false} />
          <div className='fixed inset-y-2 right-2 z-30 w-md max-w-[calc(100%-1rem)] border border-borderColor bg-bgColor p-stack text-textColor'>
            <div className='flex h-full flex-col'>
              <div className='flex items-center justify-between'>
                <Text variant='uppercase'>filter</Text>
                <Close onClick={toggleModal} />
              </div>
              <div className='min-h-0 flex-1 space-y-gutter overflow-y-auto overscroll-contain py-block [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_input]:min-h-11'>
                <div className='space-y-stack'>
                  <Text variant='uppercase'>sort by</Text>
                  <Sort />
                </div>
                <PreorderSaleHidden />
                <ShowLatestLimit />
                <Gender />
                <Color />
                <FromTo />
                <Sizes gender={gender} />
              </div>
              <div className='flex items-center justify-end gap-2 bg-bgColor'>
                <Button
                  className='w-1/2 uppercase'
                  variant='secondary'
                  size='lg'
                  onClick={handleClearAll}
                >
                  clear all
                </Button>
                <Button
                  className='w-1/2 uppercase'
                  variant='main'
                  size='lg'
                  onClick={() => toggleModal()}
                >
                  show
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
