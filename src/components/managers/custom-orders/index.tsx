import { Toolbar, BackLink, Text } from 'ui';
import { ROUTES } from 'constants/routes';
import { CustomOrderForm } from './components/custom-order-form';
import { useCustomOrder } from './components/useCustomOrder';

export function CustomOrders() {
  const { products, selectedProducts, hasMore, handleSaveProducts, loadMore, clearSelection } =
    useCustomOrder();

  return (
    <div className='flex flex-col gap-gutter'>
      <Toolbar layout='page' className='justify-start'>
        <BackLink to={ROUTES.orders}>orders</BackLink>
        <Text size='large' variant='uppercase'>
          custom order
        </Text>
      </Toolbar>
      <CustomOrderForm
        selectedProducts={selectedProducts}
        onSuccess={clearSelection}
        productPickerProps={{
          products,
          hasMore,
          handleSaveProducts,
          loadMore,
        }}
      />
    </div>
  );
}
