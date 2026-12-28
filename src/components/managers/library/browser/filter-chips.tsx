import type { LibraryItem } from 'api/proto-http/admin';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { filesKeys } from 'components/managers/files/hooks/useFiles';
import { cn } from 'lib/utility';
import { type ReactNode, useRef, useState } from 'react';
import { Button, GenericPopover, LINE } from 'ui';
import type { LibraryFilter, LibrarySortKey } from '../api/types';
import type { LibraryView } from '../api/url-filter';
import { libraryKeys } from '../hooks/keys';
import type { LibraryFacets } from '../hooks/useLibraryFacets';
import { FilterWindow, filterCount } from './filter-window';

/**
 * The toolbar's two boxes (owner pick 05.12, «a — поиск в ряду»): `filter` — the filter window,
 * with tags and sort inside — and `view`, one box for grid · all inside · list. Desktop: words at
 * the bar's control height. Phone: 44px squares with a line icon, the filter's number in the
 * corner, so the search keeps the row.
 */

export function BoxTrigger({
  on,
  phone,
  className,
  children,
  ...rest
}: {
  on: boolean;
  phone: boolean;
  className?: string;
  children: ReactNode;
  [k: string]: unknown;
}) {
  return (
    <Button
      variant='secondary'
      size='sm'
      {...rest}
      className={cn(
        'flex shrink-0 items-center gap-2 whitespace-nowrap',
        phone ? 'h-11 px-2' : 'h-8 [@media(pointer:coarse)]:h-11',
        on ? 'text-textColor' : 'text-labelColor',
        className,
      )}
    >
      {children}
    </Button>
  );
}

/** Straight lines, square ends (the owner's icon rule). */
const STROKE = { ...LINE, strokeLinecap: 'square', strokeLinejoin: 'miter' } as const;

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden viewBox='0 0 16 16' className='size-4 shrink-0'>
      <path {...STROKE} d={d} />
    </svg>
  );
}

const FILTER_D = 'M2 3.5h12M4.5 8h7M7 12.5h2';
const VIEW_D: Record<LibraryView, string> = {
  grid: 'M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5H9z',
  all: 'M2.5 2.5h3v3h-3zM6.5 2.5h3v3h-3zM10.5 2.5h3v3h-3zM2.5 6.5h3v3h-3zM6.5 6.5h3v3h-3zM10.5 6.5h3v3h-3zM2.5 10.5h3v3h-3zM6.5 10.5h3v3h-3zM10.5 10.5h3v3h-3z',
  list: 'M2.5 3.5h11M2.5 8h11M2.5 12.5h11',
};

/** A phone square: the icon centred, an optional number in the top-right corner. */
function SquareTrigger({
  on,
  label,
  d,
  count,
  ...rest
}: {
  on: boolean;
  label: string;
  d: string;
  count?: number;
  [k: string]: unknown;
}) {
  return (
    <Button
      variant='secondary'
      size='sm'
      aria-label={label}
      {...rest}
      className={cn(
        'relative flex size-11 shrink-0 items-center justify-center p-0 text-textColor',
        on && 'border-textColor',
      )}
    >
      <Icon d={d} />
      {count ? (
        <span className='absolute right-1 top-0.5 text-nano tabular-nums leading-none'>
          {count}
        </span>
      ) : null}
    </Button>
  );
}

const PHONE_POP = 'w-[calc(100vw-1.25rem)]';

// The filtered list request is what moves a picked tag to the top on the server. Refetch the tag
// list only after it has finished, so a quick pick and close still sees the new order.
function refetchTagsAfterList(qc: QueryClient) {
  const listKey = libraryKeys.lists();
  let done = false;
  const refetch = () => {
    if (done) return;
    done = true;
    unsubscribe();
    clearTimeout(timer);
    void qc.invalidateQueries({ queryKey: [...filesKeys.all, 'topics'] });
  };
  const unsubscribe = qc.getQueryCache().subscribe(() => {
    if (qc.isFetching({ queryKey: listKey }) === 0) refetch();
  });
  const timer = setTimeout(refetch, 10_000);
  if (qc.isFetching({ queryKey: listKey }) === 0) refetch();
}

export function FilterBox({
  filter,
  onChange,
  facets,
  items,
  showAccess,
  showTags,
  sort,
  onSort,
  phone,
}: {
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  facets: LibraryFacets | undefined;
  items: LibraryItem[];
  showAccess: boolean;
  showTags: boolean;
  sort: LibrarySortKey;
  onSort: (s: LibrarySortKey) => void;
  phone: boolean;
}) {
  const [open, setOpen] = useState(false);
  const n = filterCount(filter);
  const qc = useQueryClient();
  // A tag picked in the filter moves to the top of the tag lists on the server; refetch them when
  // the window closes, so the rows do not jump while it is open.
  const tagsAtOpen = useRef('');
  const onOpenChange = (next: boolean) => {
    const tags = filter.topicIds.join(',');
    if (next) tagsAtOpen.current = tags;
    else if (tags && tags !== tagsAtOpen.current) {
      refetchTagsAfterList(qc);
    }
    setOpen(next);
  };
  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={onOpenChange}
      triggerProps={{ asChild: true }}
      contentProps={{ sideOffset: 4, collisionPadding: 10 }}
      className={phone ? PHONE_POP : 'w-110'}
      openElement={
        phone ? (
          <SquareTrigger on={open || n > 0} label='filter' d={FILTER_D} count={n} />
        ) : (
          <BoxTrigger on={n > 0} phone={false}>
            <Icon d={FILTER_D} />
            {n ? `filter · ${n}` : 'filter'}
          </BoxTrigger>
        )
      }
    >
      <FilterWindow
        filter={filter}
        onChange={onChange}
        facets={facets}
        items={items}
        showAccess={showAccess}
        showTags={showTags}
        sort={sort}
        onSort={onSort}
        phone={phone}
      />
    </GenericPopover>
  );
}

const VIEWS: { value: LibraryView; label: string }[] = [
  { value: 'grid', label: 'grid' },
  { value: 'all', label: 'all inside' },
  { value: 'list', label: 'list' },
];

/** One box for the view; its menu rows carry the same icons. Fixed width, so it never jumps. */
export function ViewBox({
  view,
  onView,
  phone,
}: {
  view: LibraryView;
  onView: (v: LibraryView) => void;
  phone: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = VIEWS.find((v) => v.value === view) ?? VIEWS[0];
  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={setOpen}
      triggerProps={{ asChild: true }}
      contentProps={{ sideOffset: 4, collisionPadding: 10, align: phone ? 'end' : 'start' }}
      className='w-44'
      openElement={
        phone ? (
          <SquareTrigger on={open} label='view' d={VIEW_D[current.value]} />
        ) : (
          <BoxTrigger on phone={false} aria-label='view' className='w-31'>
            <Icon d={VIEW_D[current.value]} />
            {current.label}
          </BoxTrigger>
        )
      }
    >
      <div className='flex flex-col'>
        {VIEWS.map((v) => (
          <Button
            key={v.value}
            variant='default'
            aria-pressed={v.value === view}
            onClick={() => {
              onView(v.value);
              setOpen(false);
            }}
            className={cn(
              'flex w-full items-center gap-2.5 text-left',
              phone
                ? 'ui-menu-row min-h-11 px-2'
                : 'min-h-8 px-1 [@media(pointer:coarse)]:min-h-11',
              v.value === view ? 'text-textColor underline underline-offset-3' : 'text-labelColor',
            )}
          >
            <Icon d={VIEW_D[v.value]} />
            {v.label}
          </Button>
        ))}
      </div>
    </GenericPopover>
  );
}
