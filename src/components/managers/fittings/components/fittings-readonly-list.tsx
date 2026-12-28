import { PageEnd } from 'components/shared/page-end';
import type { KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SkeletonBlocks, Media, Text, EmptyCell } from 'ui';
import { useInfiniteFittings } from './useFittingQuery';
import { formatFittingDate, statusLabel, verdictLabel } from './utils';

type Props = {
  productId?: number;
  modelId?: number;
};

// Read-only fittings list, scoped by product or by model. Reused on the model
// edit page and on the product page.
export function FittingsReadonlyList({ productId, modelId }: Props) {
  const navigate = useNavigate();
  const query = useInfiniteFittings({ productId, modelId }, 20);
  const { data, isLoading } = query;

  const fittings = data?.pages.flatMap((page) => page.fittings) ?? [];

  const showProduct = !productId;
  const showModel = !modelId;
  const openOnKey = (event: KeyboardEvent, id: number) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' '))
      return;
    event.preventDefault();
    navigate(`/fittings/${id}`);
  };

  if (isLoading) {
    return <SkeletonBlocks count={3} />;
  }

  if (fittings.length === 0) {
    if (query.isError) return <PageEnd query={query} subject='fittings' />;
    return (
      <Text variant='inactive' className='uppercase'>
        no fittings yet
      </Text>
    );
  }

  const headers = [
    'date',
    ...(showProduct ? ['product'] : []),
    ...(showModel ? ['model'] : []),
    'status',
    'verdict',
    'sizes',
    'photos',
    '',
  ];

  return (
    <div className='w-full'>
      {/* Desktop table */}
      <div className='hidden w-full overflow-x-auto lg:block'>
        <table className='w-full border-collapse border border-borderColor'>
          <thead className='bg-borderColor'>
            <tr>
              {headers.map((h, i) => (
                <th key={i} className='border border-borderColor px-2 py-1 text-left'>
                  <Text variant='uppercase' size='small'>
                    {h}
                  </Text>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fittings.map((fitting) => {
              const id = fitting.id ?? 0;
              const insert = fitting.fitting;
              return (
                <tr
                  key={id}
                  role='button'
                  tabIndex={0}
                  onClick={() => navigate(`/fittings/${id}`)}
                  onKeyDown={(e) => openOnKey(e, id)}
                  className='cursor-pointer border-b border-borderColor transition-colors hover:bg-pageBg'
                >
                  <td className='border border-borderColor px-2 py-1'>
                    <Text>{formatFittingDate(insert?.fittingDate)}</Text>
                  </td>
                  {showProduct && (
                    <td className='border border-borderColor px-2 py-1'>
                      {insert?.productId ? (
                        <Link
                          to={`/products/${insert.productId}`}
                          onClick={(e) => e.stopPropagation()}
                          className='underline'
                        >
                          <Text>#{insert.productId}</Text>
                        </Link>
                      ) : (
                        <EmptyCell />
                      )}
                    </td>
                  )}
                  {showModel && (
                    <td className='border border-borderColor px-2 py-1'>
                      {insert?.modelId ? (
                        <Link
                          to={`/models/${insert.modelId}`}
                          onClick={(e) => e.stopPropagation()}
                          className='underline'
                        >
                          <Text>#{insert.modelId}</Text>
                        </Link>
                      ) : (
                        <EmptyCell />
                      )}
                    </td>
                  )}
                  <td className='border border-borderColor px-2 py-1'>
                    <Text>{statusLabel(insert?.status)}</Text>
                  </td>
                  <td className='border border-borderColor px-2 py-1'>
                    <Text>{verdictLabel(insert?.verdict)}</Text>
                  </td>
                  <td className='border border-borderColor px-2 py-1'>
                    <Text>{insert?.sizes?.length ?? 0}</Text>
                  </td>
                  <td className='border border-borderColor px-2 py-1'>
                    <div className='flex items-center gap-2'>
                      {/* Same thumbnail treatment as FittingCardList — a photo count alone
                          wasn't scannable for what's fundamentally visual QA data. */}
                      <div className='h-10 w-8 shrink-0 overflow-hidden border border-borderColor'>
                        <Media
                          src={fitting.media?.[0]?.media?.thumbnail?.mediaUrl || ''}
                          alt={`fitting #${id}`}
                          pixelPreview={fitting.media?.[0]?.media?.pixelPreview}
                          blurhash={fitting.media?.[0]?.media?.blurhash}
                          aspectRatio='3/4'
                          fit='cover'
                        />
                      </div>
                      <Text>{fitting.media?.length ?? 0}</Text>
                    </div>
                  </td>
                  <td className='border border-borderColor px-2 py-1 text-right'>
                    <Text variant='underlined'>open</Text>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className='flex flex-col gap-2 lg:hidden'>
        {fittings.map((fitting) => {
          const id = fitting.id ?? 0;
          const insert = fitting.fitting;
          return (
            <div
              key={id}
              role='button'
              tabIndex={0}
              onClick={() => navigate(`/fittings/${id}`)}
              onKeyDown={(e) => openOnKey(e, id)}
              className='flex cursor-pointer items-center gap-3 border border-borderColor p-3'
            >
              {/* Same thumbnail treatment as FittingCardList. */}
              <div className='h-14 w-11 shrink-0 overflow-hidden border border-borderColor'>
                <Media
                  src={fitting.media?.[0]?.media?.thumbnail?.mediaUrl || ''}
                  alt={`fitting #${id}`}
                  pixelPreview={fitting.media?.[0]?.media?.pixelPreview}
                  blurhash={fitting.media?.[0]?.media?.blurhash}
                  aspectRatio='3/4'
                  fit='cover'
                />
              </div>
              <div className='flex min-w-0 flex-col gap-0.5'>
                <Text>
                  {formatFittingDate(insert?.fittingDate)}
                  {showProduct && insert?.productId ? ` · product #${insert.productId}` : ''}
                  {showModel && insert?.modelId ? ` · model #${insert.modelId}` : ''}
                </Text>
                <Text variant='inactive' size='small'>
                  {statusLabel(insert?.status)} · {verdictLabel(insert?.verdict)} ·{' '}
                  {insert?.sizes?.length ?? 0} size(s) · {fitting.media?.length ?? 0} photo(s)
                </Text>
              </div>
            </div>
          );
        })}
      </div>

      <PageEnd query={query} subject='fittings' />
    </div>
  );
}
