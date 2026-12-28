import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { usePageSentinel } from 'hooks/usePageSentinel';
import { Loader } from 'ui';
import { LoadError } from './load-error';

type PageQuery = Pick<
  UseInfiniteQueryResult,
  | 'isError'
  | 'isFetchNextPageError'
  | 'hasNextPage'
  | 'isFetchingNextPage'
  | 'refetch'
  | 'fetchNextPage'
> & { data?: { pages: unknown[] } };

/** Keep loaded cards mounted while retrying the page that failed. */
export function PageEnd({
  query,
  subject,
  paused = false,
}: {
  query: PageQuery;
  subject: string;
  paused?: boolean;
}) {
  const ref = usePageSentinel(query, query.data?.pages.length ?? 0, null, '200px');
  if (query.isError) {
    return (
      <LoadError
        subject={query.isFetchNextPageError ? 'more ' + subject : subject}
        retry={query.isFetchNextPageError ? query.fetchNextPage : query.refetch}
      />
    );
  }
  if (!query.hasNextPage) return null;
  return (
    <div ref={paused ? null : ref} className='flex justify-center py-4'>
      {query.isFetchingNextPage && <Loader />}
    </div>
  );
}
