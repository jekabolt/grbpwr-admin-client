import type { LibraryItem } from 'api/proto-http/admin';
import { isProjectTopic, useFileTopics } from 'components/managers/files/hooks/useFiles';
import { cn } from 'lib/utility';
import { type ReactNode, useState } from 'react';
import { Button, GenericPopover } from 'ui';
import type { LibraryFilter, LibrarySortKey } from '../api/types';
import type { LibraryFacets } from '../hooks/useLibraryFacets';
import { FilterWindow } from './filter-window';
import { toggleIn, windowCount } from './filters';

/**
 * The toolbar's boxes: `filter` (the filter window), `tags` (topics, multi) and the sort box.
 * Each is a Select-look box at the bar's one control height; chosen, its words turn ink.
 */

export function BoxTrigger({
  on,
  phone,
  children,
  ...rest
}: {
  on: boolean;
  phone: boolean;
  children: ReactNode;
  [k: string]: unknown;
}) {
  return (
    <Button
      variant='simpleReverseWithBorder'
      size='sm'
      {...rest}
      className={cn(
        'flex shrink-0 items-center gap-2 whitespace-nowrap',
        phone ? 'h-10 px-2' : 'h-8',
        on ? 'text-textColor' : 'text-labelColor',
      )}
    >
      {children}
    </Button>
  );
}

/** The menu rows of the tags and sort boxes: the filter window's value look, one surface. */
function MenuRow({
  on,
  label,
  count,
  phone,
  onClick,
}: {
  on: boolean;
  label: string;
  count?: number;
  phone: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant='default'
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 text-left',
        phone ? 'h-11 px-2' : 'h-7 px-1',
        on ? 'text-textColor' : 'text-labelColor',
      )}
    >
      <span aria-hidden className={cn('size-1.5 shrink-0', on && 'bg-textColor')} />
      <span className='min-w-0 truncate'>{label}</span>
      {count !== undefined && (
        <span className='ml-auto text-micro tabular-nums text-labelColor'>{count}</span>
      )}
    </Button>
  );
}

const PHONE_POP = 'w-[calc(100vw-1.25rem)]';

export function FilterBox({
  filter,
  onChange,
  facets,
  items,
  showAccess,
  phone,
}: {
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  facets: LibraryFacets | undefined;
  items: LibraryItem[];
  showAccess: boolean;
  phone: boolean;
}) {
  const n = windowCount(filter);
  return (
    <GenericPopover
      noTail
      triggerProps={{ asChild: true }}
      contentProps={{ sideOffset: 4, collisionPadding: 10 }}
      className={phone ? PHONE_POP : 'w-110'}
      openElement={
        <BoxTrigger on={n > 0} phone={phone}>
          {n ? `filter · ${n}` : 'filter'}
        </BoxTrigger>
      }
    >
      <FilterWindow
        filter={filter}
        onChange={onChange}
        facets={facets}
        items={items}
        showAccess={showAccess}
        phone={phone}
      />
    </GenericPopover>
  );
}

export function TagsBox({
  filter,
  onChange,
  phone,
}: {
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  phone: boolean;
}) {
  const topics = (useFileTopics(false).data?.topics ?? []).filter(
    (t) => (t.id ?? 0) > 0 && !isProjectTopic(t),
  );
  const chosen = topics.filter((t) => filter.topicIds.includes(t.id ?? 0));
  const n = filter.topicIds.length;
  const first = chosen[0]?.name ?? '';
  const label = !n ? 'tags' : first ? `${first}${n > 1 ? ` +${n - 1}` : ''}` : `tags · ${n}`;
  if (!topics.length && !n) return null;
  return (
    <GenericPopover
      noTail
      triggerProps={{ asChild: true }}
      contentProps={{ sideOffset: 4, collisionPadding: 10 }}
      className={phone ? PHONE_POP : 'w-60'}
      openElement={
        <BoxTrigger on={n > 0} phone={phone}>
          <span className='max-w-24 truncate'>{label}</span>
        </BoxTrigger>
      }
    >
      <div className='flex flex-col'>
        {topics.map((t) => {
          const id = t.id ?? 0;
          return (
            <MenuRow
              key={id}
              phone={phone}
              label={t.name ?? ''}
              count={t.filesCount ?? undefined}
              on={filter.topicIds.includes(id)}
              onClick={() => onChange({ ...filter, topicIds: toggleIn(filter.topicIds, id) })}
            />
          );
        })}
      </div>
    </GenericPopover>
  );
}

const SORTS: { value: LibrarySortKey; label: string; menu: string }[] = [
  { value: 'new', label: 'new', menu: 'new' },
  { value: 'old', label: 'old', menu: 'old' },
  { value: 'name', label: 'name', menu: 'name a–z' },
  { value: 'size', label: 'size', menu: 'size' },
];

export function SortBox({
  sort,
  onSort,
  phone,
}: {
  sort: LibrarySortKey;
  onSort: (s: LibrarySortKey) => void;
  phone: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={setOpen}
      triggerProps={{ asChild: true, 'aria-label': 'sort' }}
      contentProps={{ sideOffset: 4, collisionPadding: 10, align: 'end' }}
      className='w-36'
      openElement={
        <BoxTrigger on phone={phone}>
          {SORTS.find((s) => s.value === sort)?.label ?? sort}
        </BoxTrigger>
      }
    >
      <div className='flex flex-col'>
        {SORTS.map((s) => (
          <MenuRow
            key={s.value}
            phone={phone}
            label={s.menu}
            on={s.value === sort}
            onClick={() => {
              onSort(s.value);
              setOpen(false);
            }}
          />
        ))}
      </div>
    </GenericPopover>
  );
}
