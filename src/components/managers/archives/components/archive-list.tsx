import { PageEnd } from 'components/shared/page-end';
import { useEffect } from 'react';
import { SkeletonBlocks, Text } from 'ui';
import { ArchiveItem } from './archvie-item';
import { useInfiniteArchives } from './useArchiveQuery';

const LIMIT = 8;

interface ListArchiveProps {
  canEdit: boolean;
  onCountChange?: (loaded: number, hasMore: boolean, total?: number) => void;
}

export function ListArchive({ canEdit, onCountChange }: ListArchiveProps) {
  const query = useInfiniteArchives(LIMIT);
  const { data, isLoading, hasNextPage } = query;
  const archives = data?.pages.flatMap((page) => page.archives) || [];
  // A11: the backend-reported total (same across pages); surfaced so the header
  // can show "N of TOTAL" instead of only an approximate "N+ loaded".
  const total = data?.pages[data.pages.length - 1]?.total;

  useEffect(() => {
    onCountChange?.(archives.length, !!hasNextPage, total);
  }, [archives.length, hasNextPage, total, onCountChange]);

  if (isLoading) {
    return (
      <SkeletonBlocks
        count={4}
        height={160}
        className='grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7'
      />
    );
  }

  if (archives.length === 0) {
    if (query.isError) return <PageEnd query={query} subject='timeline entries' />;
    return (
      <div className='flex flex-col items-center gap-2 py-20'>
        <Text variant='uppercase'>no timeline entries</Text>
        {canEdit && (
          <Text variant='label' size='small'>
            create one to get started
          </Text>
        )}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7'>
        {archives.map((archive) => (
          <ArchiveItem
            key={archive.id ?? archive.code ?? archive.slug}
            archive={archive}
            canEdit={canEdit}
          />
        ))}
      </div>

      <PageEnd query={query} subject='timeline entries' />
    </div>
  );
}
