import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { common_Colorway } from 'api/proto-http/admin';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { FC, useCallback, useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Button, Close, Media, Text } from 'ui';
import { COLORWAY_STATUS_LABEL } from './productPickerModal';
import { HeroSchema } from './schema';
import { SortableEntity } from 'components/shared/sortable-entity';

interface HeroProductTableData {
  products: common_Colorway[];
  isFeaturedProducts?: boolean;
}

export const HeroProductTable: FC<
  HeroProductTableData & {
    id: number;
    onReorder?: (newOrder: common_Colorway[]) => void;
  }
> = ({ products, id, onReorder, isFeaturedProducts }) => {
  const { setValue } = useFormContext<HeroSchema>();
  const { dictionary } = useDictionary();
  const categories = dictionary?.categories || [];
  const navigate = useNavigate();
  const [data, setData] = useState(products);

  useEffect(() => {
    setData(products);
  }, [products]);

  // H11: drag-and-drop reorder (dnd-kit), matching the sibling block-rail's
  // pattern, instead of up/down-button-only.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const commitOrder = useCallback(
    (newData: common_Colorway[]) => {
      setData(newData);
      onReorder?.(newData);
      setValue(
        `entities.${id}.featuredProducts.productIds` as any,
        newData.map((product) => product.id),
      );
    },
    [onReorder, setValue, id],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const fromIndex = data.findIndex((p) => String(p.id) === String(active.id));
      const toIndex = data.findIndex((p) => String(p.id) === String(over.id));
      if (fromIndex < 0 || toIndex < 0) return;
      const newData = [...data];
      const [item] = newData.splice(fromIndex, 1);
      newData.splice(toIndex, 0, item);
      commitOrder(newData);
    },
    [data, commitOrder],
  );

  const handleDelete = useCallback(
    (index: number) => commitOrder(data.filter((_, i) => i !== index)),
    [data, commitOrder],
  );

  const getCategoryName = (categoryId?: number) => {
    if (!categoryId) return 'Unknown';
    const category = categories?.find((c) => c.id === categoryId);
    return category ? category.name?.replace('CATEGORY_ENUM_', '') : 'Unknown';
  };

  const columnLabels = [
    ...(isFeaturedProducts ? ['order'] : []),
    'id',
    'thumbnail',
    'name',
    'status',
    'price',
    'sale percentage',
    'category',
    ...(isFeaturedProducts ? ['delete'] : []),
  ];

  if (data.length === 0) {
    return (
      <div className='py-8 text-center'>
        <Text>No products</Text>
      </div>
    );
  }

  const renderCells = (
    product: common_Colorway,
    index: number,
    dragHandleProps?: Record<string, any>,
  ) => (
    <>
      {isFeaturedProducts && (
        <td className='border border-textColor p-2'>
          <Button
            variant='surface'
            type='button'
            className='flex w-full cursor-grab items-center justify-center touch-none select-none leading-none text-borderColor hover:text-textColor active:cursor-grabbing'
            aria-label='drag to reorder product'
            {...(dragHandleProps || {})}
          >
            ⠿
          </Button>
        </td>
      )}
      <td className='border border-textColor p-2'>
        <Button
          variant='underline'
          onClick={() => navigate(`/products/${product.id}`)}
          className='text-warning hover:text-warning'
        >
          {product.id}
        </Button>
      </td>
      <td className='border border-textColor lg:w-16'>
        {product.display?.thumbnail?.media?.thumbnail?.mediaUrl && (
          <Media
            src={product.display?.thumbnail?.media?.thumbnail?.mediaUrl}
            alt='Thumbnail'
            type='image'
            pixelPreview={product.display?.thumbnail?.media?.pixelPreview}
            blurhash={product.display?.thumbnail?.media?.blurhash}
            className='w-25 h-auto object-contain'
          />
        )}
      </td>
      <td className='border border-textColor p-2'>
        <Text>{product.display?.translations?.[0]?.name}</Text>
      </td>
      <td className='border border-textColor p-2'>
        <Text variant={product.status === 'COLORWAY_LIFECYCLE_STATUS_ACTIVE' ? 'default' : 'error'}>
          {COLORWAY_STATUS_LABEL[product.status || ''] || 'unknown'}
        </Text>
      </td>
      <td className='border border-textColor p-2'>
        <Text>{`${product.prices?.[1].price?.value} ${product.prices?.[1].currency}`}</Text>
      </td>
      <td className='border border-textColor p-2'>
        <Text>{`${product.display?.merchandising?.salePercentage?.value} %`}</Text>
      </td>
      <td className='border border-textColor p-2'>
        <Text>{getCategoryName(product.display?.merchandising?.topCategoryId)}</Text>
      </td>
      {isFeaturedProducts && (
        <td className='border border-textColor'>
          <Close size='sm' onClick={() => handleDelete(index)} aria-label='delete' />
        </td>
      )}
    </>
  );

  return (
    <div className='overflow-x-auto'>
      <table className='w-full border-collapse border border-textColor'>
        <thead>
          <tr className='bg-bgColor border-b border-textColor'>
            {columnLabels.map((label) => (
              <th key={label} className='border border-textColor p-2 text-center'>
                <Text variant='uppercase'>{label}</Text>
              </th>
            ))}
          </tr>
        </thead>
        {isFeaturedProducts ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
          >
            <tbody>
              <SortableContext
                items={data.map((p) => String(p.id))}
                strategy={verticalListSortingStrategy}
              >
                {data.map((product, index) => (
                  <SortableEntity key={product.id} uid={String(product.id)}>
                    {({ setNodeRef, style, dragHandleProps }) => (
                      <tr
                        ref={setNodeRef}
                        style={style}
                        className='border-b border-textColor hover:bg-bgColor/50 text-center'
                      >
                        {renderCells(product, index, dragHandleProps)}
                      </tr>
                    )}
                  </SortableEntity>
                ))}
              </SortableContext>
            </tbody>
          </DndContext>
        ) : (
          <tbody>
            {data.map((product, index) => (
              <tr
                key={product.id}
                className='border-b border-textColor hover:bg-bgColor/50 text-center'
              >
                {renderCells(product, index)}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
};
