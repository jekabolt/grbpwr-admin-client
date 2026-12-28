import { LoadError } from 'components/shared/load-error';
import { usePageSentinel } from 'hooks/usePageSentinel';
import { FileName } from 'components/managers/files/components/file-name';
import { formatBytes } from 'components/managers/files/utils/format';
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, EmptyCell, Loader, Text } from 'ui';
import {
  type LibraryFilter,
  type LibraryItem,
  type LibrarySortKey,
  makeFilter,
  refKey,
  refOf,
} from '../api/types';
import { ItemPicture } from '../components/item-thumb';
import { type FolderNode } from '../hooks/useLibraryFolders';
import { useLibraryItems } from '../hooks/useLibraryItems';
import { libraryKindWord, libraryModifiedDate, newestModifiedDate } from './all-inside';
import { dotStyle } from './folder-colors';
import { folderTriangle, ItemMenu, type ItemMenuActions, SystemFolderMark } from './folders';

export function toggleOpenFolder(before: ReadonlySet<number>, id: number): Set<number> {
  const next = new Set(before);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

const columns = (phone: boolean) =>
  phone
    ? 'grid-cols-[minmax(0,1fr)_5.75rem_2.75rem] h-[var(--menu-row,2.75rem)] px-2'
    : 'grid-cols-[minmax(0,1fr)_9.375rem_5.625rem_8.125rem_2.75rem] h-8 px-2.5 [@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)]';

const contentSpan = (phone: boolean) => (phone ? 'col-span-2' : 'col-span-4');

function indent(level: number, phone: boolean): CSSProperties {
  // Leave room for the name and the disclosure control even inside a deeply nested folder.
  return { marginLeft: Math.min(level, phone ? 3 : 8) * (phone ? 12 : 16) };
}

/** The folder tab reduced to the same 14px box as a file thumbnail. */
function FolderListIcon({ color }: { color: string }) {
  const paint = dotStyle(color);
  return (
    <span aria-hidden className='relative block size-3.5 shrink-0'>
      <span className='absolute left-0 top-0 h-1 w-2 border border-b-0 border-borderColor bg-pageBg' />
      <span className='absolute inset-x-0 bottom-0 h-3 border border-borderColor bg-pageBg' />
      {paint && <span className='absolute bottom-0.5 right-0.5 size-1.5' style={paint} />}
    </span>
  );
}

function FolderListRow({
  node,
  level,
  phone,
  open,
  modified,
  onToggle,
  onOpen,
  menu,
}: {
  node: FolderNode;
  level: number;
  phone: boolean;
  open: boolean;
  modified: string;
  onToggle: () => void;
  onOpen: () => void;
  menu?: ItemMenuActions;
}) {
  // iPad Safari reports a compatibility click as mouse even after touch pointerdown.
  const tapped = useRef(false);
  return (
    <div
      data-list-row
      className={`group relative grid box-content items-center border-b border-hairline last:border-b-0 hover:bg-pageBg ${columns(phone)}`}
    >
      <Button
        variant='default'
        className={`grid h-full w-full grid-cols-subgrid select-none items-center border-0 text-left normal-case [-webkit-touch-callout:none] ${contentSpan(phone)}`}
        onPointerDown={(event: React.PointerEvent<HTMLButtonElement>) => {
          tapped.current = event.pointerType === 'touch' || event.pointerType === 'pen';
        }}
        onPointerCancel={() => {
          tapped.current = false;
        }}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (phone || event.detail === 0 || (tapped.current && event.detail === 1)) onOpen();
        }}
        onDoubleClick={() => {
          if (!phone && !tapped.current) onOpen();
        }}
      >
        <span
          className='flex min-w-0 items-center gap-1.5 pl-8 [@media(pointer:coarse)]:pl-11'
          style={indent(level, phone)}
        >
          <FolderListIcon color={node.color} />
          <SystemFolderMark role={node.systemRole} />
          <span className='truncate'>{node.name}</span>
        </span>
        <span className='truncate text-labelColor'>{modified || <EmptyCell />}</span>
        {!phone && (
          <>
            <span className='pr-4 text-right'>
              <EmptyCell />
            </span>
            <span className='truncate text-labelColor'>folder</span>
          </>
        )}
      </Button>
      <Button
        variant='default'
        aria-label={`${open ? 'close' : 'open'} ${node.name}`}
        className='absolute inset-y-0 left-1 my-auto flex h-full w-8 [@media(pointer:coarse)]:w-11 items-center justify-center border-0 p-0 text-labelColor hover:text-textColor'
        aria-expanded={open}
        style={indent(level, phone)}
        onClick={onToggle}
      >
        <span aria-hidden className='text-control leading-none'>
          {folderTriangle(open)}
        </span>
      </Button>
      <span className='flex h-full items-center justify-center'>
        {menu && (
          <ItemMenu
            actions={menu}
            triggerClassName='ui-menu-row h-full [@media(pointer:coarse)]:h-full'
          />
        )}
      </span>
    </div>
  );
}

function FileListRow({
  item,
  level,
  phone,
  onOpen,
  menu,
}: {
  item: LibraryItem;
  level: number;
  phone: boolean;
  onOpen: () => void;
  menu?: ItemMenuActions;
}) {
  const modified = libraryModifiedDate(String(item.createdAt ?? ''));
  const size = Number(item.sizeBytes ?? 0);
  return (
    <div
      data-list-row
      className={`group relative grid box-content items-center border-b border-hairline last:border-b-0 hover:bg-pageBg ${columns(phone)}`}
    >
      <Button
        variant='default'
        className={`grid h-full w-full grid-cols-subgrid select-none items-center border-0 text-left normal-case [-webkit-touch-callout:none] ${contentSpan(phone)}`}
        onClick={onOpen}
      >
        <span
          className='flex min-w-0 items-center gap-1.5 pl-8 [@media(pointer:coarse)]:pl-11'
          style={indent(level, phone)}
        >
          <span className='block size-3.5 shrink-0 overflow-hidden border border-borderColor bg-pageBg'>
            <ItemPicture item={item} load compact />
          </span>
          <span className='min-w-0 truncate pr-1' title={item.name}>
            {item.name ? <FileName name={item.name} /> : libraryKindWord(item)}
          </span>
        </span>
        <span className='truncate text-labelColor'>{modified || <EmptyCell />}</span>
        {!phone && (
          <>
            <span className='pr-4 text-right text-labelColor'>
              {size > 0 ? formatBytes(size) : <EmptyCell />}
            </span>
            <span className='truncate text-labelColor'>{libraryKindWord(item)}</span>
          </>
        )}
      </Button>
      <span className='flex h-full items-center justify-center'>
        {menu && (
          <ItemMenu
            actions={menu}
            triggerClassName='ui-menu-row h-full [@media(pointer:coarse)]:h-full'
          />
        )}
      </span>
    </div>
  );
}

function FolderBranch({
  node,
  level,
  phone,
  openIds,
  onToggle,
  onFolderOpen,
  onItemOpen,
  filter,
  sort,
  itemFilter,
  folderVisible,
  menuForFolder,
  menuForItem,
}: {
  node: FolderNode;
  level: number;
  phone: boolean;
  openIds: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onFolderOpen: (node: FolderNode) => void;
  onItemOpen: (item: LibraryItem) => void;
  filter: LibraryFilter;
  sort: LibrarySortKey;
  itemFilter?: (item: LibraryItem) => boolean;
  folderVisible: (node: FolderNode) => boolean;
  menuForFolder: (node: FolderNode) => ItemMenuActions | undefined;
  menuForItem: (item: LibraryItem) => ItemMenuActions | undefined;
}) {
  const open = openIds.has(node.id);
  const branchFilter = useMemo(
    () =>
      makeFilter({
        ...filter,
        folderId: node.id,
        noFolder: false,
        includeSubfolders: false,
      }),
    [filter, node.id],
  );
  const list = useLibraryItems(branchFilter, sort, { enabled: open });
  const setSentinel = usePageSentinel(list, list.items.length);
  const items = itemFilter ? list.items.filter(itemFilter) : list.items;

  return (
    <>
      <FolderListRow
        node={node}
        level={level}
        phone={phone}
        open={open}
        modified={open ? newestModifiedDate(items) : ''}
        onToggle={() => onToggle(node.id)}
        onOpen={() => onFolderOpen(node)}
        menu={menuForFolder(node)}
      />
      {open && (
        <>
          {node.children.filter(folderVisible).map((child) => (
            <FolderBranch
              key={child.id}
              node={child}
              level={level + 1}
              phone={phone}
              openIds={openIds}
              onToggle={onToggle}
              onFolderOpen={onFolderOpen}
              onItemOpen={onItemOpen}
              filter={filter}
              sort={sort}
              itemFilter={itemFilter}
              folderVisible={folderVisible}
              menuForFolder={menuForFolder}
              menuForItem={menuForItem}
            />
          ))}
          {items.map((item) => {
            const ref = refOf(item);
            return ref ? (
              <FileListRow
                key={refKey(ref)}
                item={item}
                level={level + 1}
                phone={phone}
                onOpen={() => onItemOpen(item)}
                menu={menuForItem(item)}
              />
            ) : null;
          })}
          {list.hasNextPage && <div ref={setSentinel} aria-hidden className='h-px' />}
          {(list.isLoading || list.isFetchingNextPage) && <Loader label='loading files' />}
          {list.isError && <LoadError className='px-2' subject='files' retry={list.retry} />}
        </>
      )}
    </>
  );
}

/** Finder list with independent, recursively lazy folder branches. */
export function LibraryListView({
  folders,
  items,
  phone,
  filter,
  sort,
  itemFilter,
  folderVisible,
  onFolderOpen,
  onItemOpen,
  menuForFolder,
  menuForItem,
  before,
}: {
  folders: FolderNode[];
  items: LibraryItem[];
  phone: boolean;
  filter: LibraryFilter;
  sort: LibrarySortKey;
  itemFilter?: (item: LibraryItem) => boolean;
  folderVisible: (node: FolderNode) => boolean;
  onFolderOpen: (node: FolderNode) => void;
  onItemOpen: (item: LibraryItem) => void;
  menuForFolder: (node: FolderNode) => ItemMenuActions | undefined;
  menuForItem: (item: LibraryItem) => ItemMenuActions | undefined;
  before?: ReactNode;
}) {
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set());
  const toggle = (id: number) => setOpenIds((before) => toggleOpenFolder(before, id));
  return (
    <div className='flex flex-col gap-3'>
      {before}
      <div className='border border-borderColor bg-bgColor'>
        <div
          className={`grid items-center border-b border-borderColor text-micro uppercase tracking-label text-labelColor ${columns(phone)}`}
        >
          <span>name</span>
          <span>modified</span>
          {!phone && (
            <>
              <span className='pr-4 text-right'>size</span>
              <span>kind</span>
            </>
          )}
          <span aria-hidden />
        </div>
        <div className='[&>[data-list-row]:nth-child(even)]:bg-pageBg/40'>
          {folders.map((node) => (
            <FolderBranch
              key={node.id}
              node={node}
              level={0}
              phone={phone}
              openIds={openIds}
              onToggle={toggle}
              onFolderOpen={onFolderOpen}
              onItemOpen={onItemOpen}
              filter={filter}
              sort={sort}
              itemFilter={itemFilter}
              folderVisible={folderVisible}
              menuForFolder={menuForFolder}
              menuForItem={menuForItem}
            />
          ))}
          {items.map((item) => {
            const ref = refOf(item);
            return ref ? (
              <FileListRow
                key={refKey(ref)}
                item={item}
                level={0}
                phone={phone}
                onOpen={() => onItemOpen(item)}
                menu={menuForItem(item)}
              />
            ) : null;
          })}
          {!folders.length && !items.length && (
            <div className='flex h-11 items-center justify-center'>
              <Text variant='label'>nothing found</Text>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
