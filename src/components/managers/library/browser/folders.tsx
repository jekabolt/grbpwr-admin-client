import { formatBytes } from 'components/managers/files/utils/format';
import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import {
  AddDoor,
  Button,
  Chip,
  ChipRow,
  Close,
  DownloadIcon,
  GenericPopover,
  Input,
  PLACEHOLDER_SURFACE,
  Progress,
  Text,
  Tile,
} from 'ui';
import { LIBRARY_ERROR_WORD, libraryErrorCode } from '../api/library';
import { type LibraryFilter, makeFilter, refKey, refOf } from '../api/types';
import { FRAME_RATIO, ItemPicture } from '../components/item-thumb';
import { type FolderNode } from '../hooks/useLibraryFolders';
import { LIBRARY_DRAG_TYPE } from './drag';
import { FOLDER_COLORS, dotStyle } from './folder-colors';
import { useLibraryItems } from '../hooks/useLibraryItems';

/** Where the browser stands: every row, the rows outside any folder, or one folder. */
export type FolderLoc = 'all' | 'unfiled' | number;

export function locOf(f: { folderId: number; noFolder: boolean }): FolderLoc {
  if (f.noFolder) return 'unfiled';
  return f.folderId > 0 ? f.folderId : 'all';
}

/** The word for a refused folder write (`name taken`, `not empty`), or a plain fallback. */
export function folderErrorWord(e: unknown): string {
  const code = libraryErrorCode(e);
  return code ? LIBRARY_ERROR_WORD[code] : 'not saved';
}

/** Items of the folder and every folder under it. */
export function deepCount(node: FolderNode): number {
  return node.children.reduce((sum, c) => sum + deepCount(c), node.itemCount);
}

/** One-line name field: Enter saves, Esc cancels; a refusal shows as its word. */
export function FolderNameInput({
  initial = '',
  placeholder = 'folder name',
  onSave,
  onCancel,
  className,
}: {
  initial?: string;
  placeholder?: string;
  onSave: (name: string) => Promise<unknown>;
  onCancel: () => void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const name = value.trim();
    if (!name || name === initial) {
      onCancel();
      return;
    }
    setBusy(true);
    try {
      await onSave(name);
    } catch (e) {
      setError(folderErrorWord(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className ?? ''}`}>
      <Input
        type='text'
        value={value}
        autoFocus
        disabled={busy}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-invalid={!!error || undefined}
        className={`min-w-0 flex-1 ${error ? 'border-error' : ''}`}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setValue(e.target.value);
          setError('');
        }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={() => {
          if (!error && !busy && !value.trim()) onCancel();
        }}
      />
      {error && (
        <Text size='micro' variant='errorLabel' component='span' className='shrink-0'>
          {error}
        </Text>
      )}
    </span>
  );
}

const COLLAGE = 4;

/** True once the element has come near the viewport (or the given scroll root); stays true. */
function useSeen(el: HTMLElement | null, root?: HTMLElement | null): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { root: root ?? null, rootMargin: '200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, root, seen]);
  return seen;
}

/**
 * The 2×2 collage of a folder's first pictures under the current filter (the folder and its
 * subfolders). `folders/list` carries counts only, so each tile asks the items list for 4 rows,
 * once it is on screen; the answer is cached like any list page. Empty: hatched.
 */
function FolderCollage({
  node,
  filter,
  scrollRoot,
}: {
  node: FolderNode;
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const seen = useSeen(el, scrollRoot);
  const empty = deepCount(node) === 0;
  const q = makeFilter({
    ...filter,
    folderId: node.id,
    noFolder: false,
    includeSubfolders: true,
  });
  const list = useLibraryItems(q, 'new', { limit: COLLAGE, enabled: seen && !empty });
  const cells = list.items.slice(0, COLLAGE);
  if (empty) {
    return (
      <div ref={setEl} className='w-full' style={{ aspectRatio: FRAME_RATIO }}>
        <span aria-hidden className='block h-full w-full bg-pageBg' style={PLACEHOLDER_SURFACE} />
      </div>
    );
  }
  return (
    <div
      ref={setEl}
      className='grid w-full grid-cols-2 grid-rows-2 gap-0.5 bg-bgColor'
      style={{ aspectRatio: FRAME_RATIO }}
    >
      {Array.from({ length: COLLAGE }, (_, i) => {
        const item = cells[i];
        const ref = item ? refOf(item) : undefined;
        return (
          <span
            key={ref ? refKey(ref) : `empty-${i}`}
            className={`flex min-h-0 min-w-0 overflow-hidden ${item || list.total === 0 ? 'bg-pageBg' : ''}`}
          >
            {item && <ItemPicture item={item} load fit='cover' />}
          </span>
        );
      })}
    </div>
  );
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The folder's sub line: `N items · M folders · #topic`. */
export function folderSub(node: FolderNode, topicNames?: Map<number, string>) {
  const kids = node.children.length;
  const tags = node.topicIds
    .map((id) => topicNames?.get(id))
    .filter(Boolean)
    .map((name) => `#${name}`)
    .join(' ');
  return [plural(deepCount(node), 'item'), kids ? plural(kids, 'folder') : '', tags]
    .filter(Boolean)
    .join(' · ');
}

/** The colour mark before a folder's name: an 8px dot; no mark, nothing. */
export function FolderDot({ color }: { color: string }) {
  const style = dotStyle(color);
  if (!style) return null;
  return <span aria-hidden className='mr-1.5 inline-block size-2 align-middle' style={style} />;
}

/** The folder's name with its colour dot. */
function folderName(node: FolderNode): ReactNode {
  return (
    <>
      <FolderDot color={node.color} />
      {node.name}
    </>
  );
}

/** A drop target for tiles dragged inside the library. `accepts` refuses self and descendants. */
export type FolderDrop = { accepts: () => boolean; onDrop: () => void };
/** A folder that can be dragged (onto another folder or a crumb). */
export type FolderDrag = { onDragStart: (e: DragEvent) => void; onDragEnd: () => void };

/**
 * Drop handlers for a folder target: the library's own drag type only (a desktop file falls
 * through to the upload zone), and nothing at all — no hover, no drop — when `accepts` says no.
 */
export function useFolderDrop(drop: FolderDrop | undefined) {
  const [over, setOver] = useState(false);
  const ours = (e: DragEvent) =>
    e.dataTransfer.types.includes(LIBRARY_DRAG_TYPE) && !!drop && drop.accepts();
  if (!drop) return { over: false, handlers: {} };
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!ours(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!ours(e)) return;
        e.preventDefault();
        e.stopPropagation();
        drop.onDrop();
      },
    },
  };
}

/** What the folder's «⋯» menu does. */
export type FolderMenuActions = {
  /** File topics a folder can carry. */
  topics: { id: number; name: string }[];
  onLabels: (color: string, topicIds: number[]) => void;
  onZip: () => void;
  /** Total bytes of the folder's zip, once a link has told it. */
  zipBytes?: number;
  zipping?: boolean;
  onDelete: () => void;
};

const ROUND = { borderRadius: '50%' } as const;

/** A 2px rail that creeps toward 90% while the zip link is made (the contract gives no progress). */
function ZipRail() {
  const [value, setValue] = useState(8);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => {
      setValue(8 + 82 * (1 - Math.exp(-(Date.now() - start) / 1500)));
    }, 150);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span className='block w-full py-1' aria-label='zipping'>
      <Progress value={value} className='h-0.5' />
    </span>
  );
}

function folderSubOrRail(node: FolderNode, topicNames?: Map<number, string>, zipping?: boolean) {
  return zipping ? <ZipRail /> : folderSub(node, topicNames);
}

/** The «⋯» popover: colour dots (none first), topic chips, download (zip), delete. */
export function FolderMenu({
  node,
  actions,
  className,
}: {
  node: FolderNode;
  actions: FolderMenuActions;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { topics, onLabels, onZip, zipBytes, zipping, onDelete } = actions;
  const ring = (on: boolean) => (on ? 'outline outline-2 outline-offset-2 outline-textColor' : '');
  return (
    <GenericPopover
      open={open}
      onOpenChange={setOpen}
      noTail
      triggerProps={{ 'aria-label': 'folder menu', className: className ?? 'flex items-center' }}
      contentProps={{ align: 'end' }}
      openElement={
        <span className='flex size-5 items-center justify-center bg-bgColor leading-none text-textColor'>
          ⋯
        </span>
      }
    >
      <div className='flex flex-col gap-2 py-0.5'>
        <div className='flex items-center gap-2'>
          {(['', ...FOLDER_COLORS] as const).map((c) => (
            <Button
              key={c || 'none'}
              variant='default'
              aria-label={c || 'no colour'}
              aria-pressed={node.color === c}
              className={`size-3.5 shrink-0 p-0 ${c ? 'border-0' : 'border border-borderColor'} ${ring(node.color === c)}`}
              style={dotStyle(c) ?? ROUND}
              onClick={() => {
                if (node.color !== c) onLabels(c, node.topicIds);
              }}
            >
              {null}
            </Button>
          ))}
        </div>
        {topics.length > 0 && (
          <ChipRow>
            {topics.map((t) => {
              const on = node.topicIds.includes(t.id);
              return (
                <Chip
                  key={t.id}
                  selected={on}
                  pressed={on}
                  onClick={() =>
                    onLabels(
                      node.color,
                      on ? node.topicIds.filter((id) => id !== t.id) : [...node.topicIds, t.id],
                    )
                  }
                >
                  {t.name}
                </Chip>
              );
            })}
          </ChipRow>
        )}
        <div className='flex items-center gap-2 border-t border-hairline pt-2'>
          <Button
            variant='simple'
            size='xs'
            aria-label='download'
            title='download'
            disabled={zipping}
            onClick={() => {
              setOpen(false);
              onZip();
            }}
          >
            <DownloadIcon className='size-3.5' />
          </Button>
          {!!zipBytes && (
            <Text size='micro' variant='label' component='span' className='tabular-nums'>
              {formatBytes(zipBytes)}
            </Text>
          )}
          <Close
            size='sm'
            aria-label='delete folder'
            className='ml-auto'
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          />
        </div>
      </div>
    </GenericPopover>
  );
}

/**
 * A folder in the common grid, before the files and in their footprint: the folder tab on top,
 * the 2×2 collage, the name with its colour dot, `N items · M folders · #topic`. Click opens it
 * (in select mode, selects it). `drop` takes library tiles dragged onto it; `drag` lets it be
 * dragged itself; `menu` puts the «⋯» in the corner.
 */
export function FolderTile({
  node,
  filter,
  scrollRoot,
  onOpen,
  selected,
  drop,
  drag,
  menu,
  topicNames,
}: {
  node: FolderNode;
  /** The browser's filter: the collage shows what the list would show inside. */
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
  onOpen: () => void;
  selected?: boolean;
  drop?: FolderDrop;
  drag?: FolderDrag;
  menu?: FolderMenuActions;
  topicNames?: Map<number, string>;
}) {
  const { over, handlers } = useFolderDrop(drop);
  const hot = over || !!selected;
  return (
    <div
      className='relative h-full min-w-0'
      draggable={drag ? true : undefined}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
      {...handlers}
    >
      <span
        aria-hidden
        className={`pointer-events-none absolute -top-2.5 left-0 h-3 w-[44%] border-b-0 bg-bgColor ${
          hot ? 'border-2 border-textColor' : 'border border-borderColor'
        }`}
      />
      <Tile
        media={<FolderCollage node={node} filter={filter} scrollRoot={scrollRoot} />}
        name={folderName(node)}
        title={node.name}
        sub={folderSubOrRail(node, topicNames, menu?.zipping)}
        selected={hot}
        pressed={selected === undefined ? undefined : selected}
        onClick={onOpen}
        lowercase
      />
      {menu && <FolderMenu node={node} actions={menu} className='absolute right-2.5 top-2.5' />}
    </div>
  );
}

/** A folder in the list view, before the file rows: collage, name with dot, the same sub line. */
export function FolderRow({
  node,
  filter,
  scrollRoot,
  onOpen,
  selected,
  drop,
  drag,
  menu,
  topicNames,
}: {
  node: FolderNode;
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
  onOpen: () => void;
  selected?: boolean;
  drop?: FolderDrop;
  drag?: FolderDrag;
  menu?: FolderMenuActions;
  topicNames?: Map<number, string>;
}) {
  const { over, handlers } = useFolderDrop(drop);
  const hot = over || !!selected;
  return (
    <div
      className={`flex min-w-0 items-center gap-2 border-b pr-1 ${hot ? 'border-textColor' : 'border-hairline'}`}
      draggable={drag ? true : undefined}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
      {...handlers}
    >
      <Button
        variant='simpleReverse'
        onClick={onOpen}
        aria-pressed={selected === undefined ? undefined : selected}
        className='flex h-auto min-w-0 flex-1 items-center justify-start gap-2.5 border-0 px-1 py-1 text-left normal-case'
      >
        <span className='block w-8 shrink-0'>
          <FolderCollage node={node} filter={filter} scrollRoot={scrollRoot} />
        </span>
        <span className='flex min-w-0 flex-1 flex-col'>
          <Text size='small' component='span' className={`truncate ${hot ? 'underline' : ''}`}>
            {folderName(node)}
          </Text>
          {menu?.zipping ? (
            <ZipRail />
          ) : (
            <Text size='micro' variant='label' component='span' className='truncate'>
              {folderSub(node, topicNames)}
            </Text>
          )}
        </span>
      </Button>
      {menu && <FolderMenu node={node} actions={menu} />}
    </div>
  );
}

/** The dashed door in a tile grid (`+ folder`, `+ upload`): an item tile's footprint. */
export function DoorTile({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <AddDoor shape='tile' lowercase className='h-full min-h-32 w-full' onClick={onClick}>
      {children}
    </AddDoor>
  );
}

/** The new folder's tile: a hatched frame and its name field. */
export function NewFolderTile({
  onSave,
  onCancel,
}: {
  onSave: (name: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  return (
    <Tile
      media={
        <span
          aria-hidden
          className='block w-full'
          style={{ ...PLACEHOLDER_SURFACE, aspectRatio: FRAME_RATIO }}
        />
      }
      lowercase
    >
      <FolderNameInput className='mt-1.5 w-full' onCancel={onCancel} onSave={onSave} />
    </Tile>
  );
}
