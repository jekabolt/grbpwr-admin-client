import type { LibraryItem } from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { type ChangeEvent, type ReactNode, useState } from 'react';
import { Button, GenericPopover, Input, PlusIcon, Toolbar, ToolbarSpacer } from 'ui';
import type { LibraryFilter, LibrarySortKey } from '../api/types';
import type { LibraryFacets } from '../hooks/useLibraryFacets';
import { FilterBox, SortBox, TagsBox } from './filter-chips';

/**
 * The library page's bar (owner OK 05.12, «2 · one +»): search · filter · tags · sort, then one
 * black square + that opens upload / folder / note. One row at one control height; on the phone
 * the same in one line, the search flexing.
 */
export function LibraryToolbar({
  phone,
  filter,
  onChange,
  search,
  onSearch,
  sort,
  onSort,
  facets,
  items,
  showTags,
  showAccess,
  onUpload,
  onNewFolder,
  onNewNote,
  children,
}: {
  phone: boolean;
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  search: string;
  onSearch: (q: string) => void;
  sort: LibrarySortKey;
  onSort: (s: LibrarySortKey) => void;
  facets: LibraryFacets | undefined;
  /** The listed rows: «uploaded by» takes its recent people from them. */
  items: LibraryItem[];
  showTags: boolean;
  showAccess: boolean;
  onUpload?: () => void;
  onNewFolder?: () => void;
  onNewNote?: () => void;
  /** Controls the selection lane still keeps in the bar (the select button), before the +. */
  children?: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const actions = [
    onUpload && { key: 'upload', run: onUpload },
    onNewFolder && { key: 'folder', run: onNewFolder },
    onNewNote && { key: 'note', run: onNewNote },
  ].filter((a): a is { key: string; run: () => void } => !!a);
  const height = phone ? 'h-10' : 'h-8';

  return (
    <Toolbar className={cn(!phone && 'flex-nowrap', phone && 'gap-1.5 px-2')}>
      <Input
        type='text'
        value={search}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onSearch(e.target.value)}
        placeholder='search'
        aria-label='search'
        className={cn(height, phone ? 'min-w-0 flex-1' : 'w-75 shrink-0')}
      />
      <FilterBox
        filter={filter}
        onChange={onChange}
        facets={facets}
        items={items}
        showAccess={showAccess}
        phone={phone}
      />
      {showTags && <TagsBox filter={filter} onChange={onChange} phone={phone} />}
      <SortBox sort={sort} onSort={onSort} phone={phone} />
      {!phone && <ToolbarSpacer />}
      {children}
      {actions.length > 0 && (
        <GenericPopover
          noTail
          open={adding}
          onOpenChange={setAdding}
          triggerProps={{ asChild: true, 'aria-label': 'add' }}
          contentProps={{ sideOffset: 4, collisionPadding: 10, align: 'end' }}
          className='w-40'
          openElement={
            <Button
              variant='main'
              className={cn(
                'flex shrink-0 items-center justify-center p-0',
                phone ? 'size-10' : 'size-8',
              )}
            >
              <PlusIcon aria-hidden className={phone ? 'size-5.5' : 'size-5'} />
            </Button>
          }
        >
          <div className='flex flex-col'>
            {actions.map((a) => (
              <Button
                key={a.key}
                variant='default'
                className={cn('w-full text-left', phone ? 'h-11 px-2' : 'h-7 px-1')}
                onClick={() => {
                  setAdding(false);
                  a.run();
                }}
              >
                {a.key}
              </Button>
            ))}
          </div>
        </GenericPopover>
      )}
    </Toolbar>
  );
}
