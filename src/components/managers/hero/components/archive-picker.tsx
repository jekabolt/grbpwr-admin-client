import type { common_ArchiveList } from 'api/proto-http/admin';
import { ArchiveTile, archiveLabel } from 'components/managers/archives/components/archive-tile';
import { useInfiniteArchives } from 'components/managers/archives/components/useArchiveQuery';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { FEATURE } from 'lib/workspace/features';
import { LoadError } from 'components/shared/load-error';
import { useState } from 'react';
import { Button, Input, Text, Tiles } from 'ui';
import { HeroModal } from './hero-modal';

type Entry = common_ArchiveList;

export function useCanPickArchive() {
  return usePermissions().canSee({ section: SECTION.archive, feature: FEATURE.archive });
}

function useArchiveOptions() {
  const query = useInfiniteArchives();
  const entries = query.data?.pages.flatMap((page) => page.archives) ?? [];
  return { query, entries };
}

// Navigation stores internal ids. A storefront link must point to a public slug.
function ArchiveChoices({
  options,
  field,
  selected,
  onPick,
}: {
  options: ReturnType<typeof useArchiveOptions>;
  field: 'id' | 'slug';
  selected?: number | string;
  onPick: (entry: Entry) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const { query, entries } = options;
  const matches = entries.filter(
    (a) =>
      a[field] &&
      (!term ||
        [a.tag, a.slug, String(a.id ?? ''), ...(a.translations?.map((t) => t.heading) ?? [])].some(
          (v) => v?.toLowerCase().includes(term),
        )),
  );
  const {
    isError,
    isLoading,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  } = query;
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        inputMode='search'
        placeholder='search by heading, tag, or id'
        aria-label='search by heading, tag, or id'
      />
      {isLoading ? (
        <Tiles min={120} loading />
      ) : matches.length ? (
        <div className='grid max-h-72 min-w-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain sm:grid-cols-3'>
          {matches.map((a) => (
            <ArchiveTile
              key={a.id ?? a.slug}
              archive={a}
              selected={a[field] === selected}
              onClick={() => onPick(a)}
            />
          ))}
        </div>
      ) : (
        !isError && (
          <Text size='micro' variant='label'>
            {hasNextPage
              ? 'no matches in loaded entries'
              : term
                ? 'no matching entries'
                : 'no available entries'}
          </Text>
        )
      )}
      {isError ? (
        <LoadError
          subject={isFetchNextPageError ? 'more timeline entries' : 'timeline entries'}
          retry={isFetchNextPageError ? fetchNextPage : refetch}
        />
      ) : (
        hasNextPage && (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='ui-menu-row uppercase'
            onClick={() => void fetchNextPage({ cancelRefetch: false })}
            disabled={isFetchingNextPage}
            loading={isFetchingNextPage}
          >
            load more
          </Button>
        )
      )}
    </div>
  );
}

export function ArchiveLinkPicker({
  slug,
  onChange,
}: {
  slug: string;
  onChange: (slug: string) => void;
}) {
  const options = useArchiveOptions();
  return (
    <ArchiveChoices
      options={options}
      field='slug'
      selected={slug}
      onPick={(a) => a.slug && onChange(a.slug)}
    />
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  onSave: (newSelectedArchive: Entry[]) => void;
  selectedArchiveId: number;
};

export function ArchivePicker({ open, ...props }: Props) {
  return open ? <ArchiveDialog key={props.selectedArchiveId} {...props} /> : null;
}

function ArchiveDialog({ onClose, onSave, selectedArchiveId }: Omit<Props, 'open'>) {
  const options = useArchiveOptions();
  const [chosen, setChosen] = useState(selectedArchiveId);
  const selected = options.entries.find((a) => a.id === chosen);
  return (
    <HeroModal
      open
      onOpenChange={(open) => !open && onClose()}
      title='select archive'
      trigger={null}
      confirmDisabled={!selected}
      handleSave={() => {
        if (!selected) return;
        onSave([selected]);
        onClose();
      }}
    >
      <ArchiveChoices
        options={options}
        field='id'
        selected={chosen}
        onPick={(a) => a.id && setChosen(a.id)}
      />
      {!!chosen && (
        <Text variant='label' size='micro' className='mt-2 truncate'>
          selected #{chosen}
          {selected && ' · ' + archiveLabel(selected)}
        </Text>
      )}
    </HeroModal>
  );
}
