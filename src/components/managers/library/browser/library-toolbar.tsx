import type { LibraryItem } from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { type ChangeEvent, type ReactNode, useState } from 'react';
import { Button, GenericPopover, Input, PlusIcon, Toolbar, ToolbarSpacer } from 'ui';
import type { LibraryFilter, LibrarySortKey } from '../api/types';
import type { LibraryView } from '../api/url-filter';
import type { LibraryFacets } from '../hooks/useLibraryFacets';
import { BoxTrigger, FilterBox, ViewBox } from './filter-chips';

/** The open folder's actions, for the bar's «folder» menu (a real folder the user may edit). */
export type FolderActions = { onRename: () => void; onMove: () => void; onDelete: () => void };

/**
 * The library page's bar (owner pick 05.12, «a — поиск в ряду»): search · filter · view, then one
 * black square + that opens upload / folder / note. Tags and sort live inside filter; grid · all
 * inside · list inside view. One row at one control height; on the phone the same in one line,
 * the search flexing, filter and view as icon squares. Inside a folder the user may edit, «folder» before the +
 * opens rename · move · delete (owner OK 05.12, «3 toolbar»), on the phone too.
 */
export function LibraryToolbar({
  phone,
  filter,
  onChange,
  search,
  onSearch,
  sort,
  onSort,
  view,
  onView,
  facets,
  items,
  showTags,
  showAccess,
  onUpload,
  onNewFolder,
  onNewNote,
  folder,
  children,
}: {
  phone: boolean;
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  search: string;
  onSearch: (q: string) => void;
  sort: LibrarySortKey;
  onSort: (s: LibrarySortKey) => void;
  view: LibraryView;
  onView: (v: LibraryView) => void;
  facets: LibraryFacets | undefined;
  /** The listed rows: «uploaded by» takes its recent people from them. */
  items: LibraryItem[];
  showTags: boolean;
  showAccess: boolean;
  onUpload?: () => void;
  onNewFolder?: () => void;
  onNewNote?: () => void;
  /** Set only inside a real folder the user may edit. */
  folder?: FolderActions;
  /** Controls the bar still keeps before the + (the upload status). */
  children?: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const folderRows = folder
    ? [
        { key: 'rename', run: folder.onRename },
        { key: 'move', run: folder.onMove },
        { key: 'delete', run: folder.onDelete },
      ]
    : [];
  const rowClass = cn(
    'w-full text-left',
    phone ? 'ui-menu-row min-h-11 px-2' : 'min-h-8 px-1 [@media(pointer:coarse)]:min-h-11',
  );
  const actions = [
    onUpload && { key: 'upload', run: onUpload },
    onNewFolder && { key: 'folder', run: onNewFolder },
    onNewNote && { key: 'note', run: onNewNote },
  ].filter((a): a is { key: string; run: () => void } => !!a);
  const height = phone ? 'h-11' : 'h-8 [@media(pointer:coarse)]:h-11';

  return (
    <Toolbar className={cn(!phone && 'flex-nowrap', phone && '@container gap-1.5 px-2')}>
      <Input
        type='text'
        value={search}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onSearch(e.target.value)}
        inputMode='search'
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Escape' && search && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSearch('');
          }
        }}
        placeholder='search'
        aria-label='search'
        className={cn(
          height,
          phone ? 'min-w-24 flex-1' : 'w-75 min-w-32',
          phone && folder && '@max-xs:basis-full',
        )}
      />
      <FilterBox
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
      <ViewBox view={view} onView={onView} phone={phone} />
      {!phone && <ToolbarSpacer />}
      {children}
      {folder && (
        <GenericPopover
          noTail
          open={folderOpen}
          onOpenChange={setFolderOpen}
          triggerProps={{ asChild: true }}
          contentProps={{ sideOffset: 4, collisionPadding: 10, align: 'end' }}
          className='w-40'
          openElement={
            <BoxTrigger on={folderOpen} phone={phone}>
              folder
            </BoxTrigger>
          }
        >
          <div className='flex flex-col'>
            {folderRows.map((a) => (
              <Button
                key={a.key}
                variant='default'
                className={cn(rowClass, a.key === 'delete' && 'text-error')}
                onClick={() => {
                  setFolderOpen(false);
                  a.run();
                }}
              >
                {a.key}
              </Button>
            ))}
          </div>
        </GenericPopover>
      )}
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
                phone ? 'size-11' : 'size-8 [@media(pointer:coarse)]:size-11',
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
                className={rowClass}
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
