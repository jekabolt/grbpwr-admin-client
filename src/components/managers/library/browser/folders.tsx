import { formatBytes } from 'components/managers/files/utils/format';
import { useIsMobile } from 'components/managers/media/utils/useIsMobile';
import { cn } from 'lib/utility';
import {
  type ChangeEvent,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Button,
  Chip,
  Close,
  DownloadIcon,
  GenericPopover,
  Glyph,
  Input,
  Progress,
  TILE_QUIET,
  Text,
  Tile,
} from 'ui';
import { LIBRARY_ERROR_WORD, libraryErrorCode } from '../api/library';
import {
  addTopicLabelDelta,
  colorLabelDelta,
  type LibraryFilter,
  type LibraryLabelDelta,
  makeFilter,
  newTopicLabelDelta,
  refKey,
  refOf,
  removeTopicLabelDelta,
} from '../api/types';
import { FRAME_RATIO, ItemPicture } from '../components/item-thumb';
import { type FolderNode } from '../hooks/useLibraryFolders';
import { LIBRARY_DRAG_TYPE } from './drag';
import { FOLDER_COLORS, FolderDot, folderPaint } from './folder-colors';
import { TagsOnHover } from './tags-on-hover';
import { useLibraryItems } from '../hooks/useLibraryItems';

export { FolderDot } from './folder-colors';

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

/** Finder disclosure mark: a branch points right while closed and down while open. */
export function folderTriangle(open: boolean): '▾' | '▸' {
  return open ? '▾' : '▸';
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

  const saving = useRef(false);
  const save = async () => {
    // Enter and blur can arrive before React disables the field.
    if (saving.current) return;
    const name = value.trim();
    if (!name || name === initial) {
      onCancel();
      return;
    }
    if (Array.from(name).length > 120) {
      setError('Use up to 120 characters');
      return;
    }
    if (/[/\p{Cc}]/u.test(name)) {
      setError('Remove slashes and control characters');
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      await onSave(name);
    } catch (e) {
      setError(folderErrorWord(e));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <span
      className={`inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 ${className ?? ''}`}
    >
      <Input
        type='text'
        value={value}
        autoFocus
        disabled={busy}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-invalid={!!error || undefined}
        className={`min-w-0 flex-1 [@media(pointer:coarse)]:basis-24 [@media(pointer:coarse)]:min-h-11 ${error ? 'border-error' : ''}`}
        onFocus={(e: FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setValue(e.target.value);
          setError('');
        }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          } else if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={() => {
          // The on-screen keyboard can blur the field before the user taps Cancel.
          if (!error && !busy && !window.matchMedia?.('(pointer: coarse)').matches) void save();
        }}
      />
      <span className='hidden shrink-0 gap-1 [@media(pointer:coarse)]:flex'>
        <Button
          type='button'
          className='min-h-11 min-w-11'
          loading={busy}
          disabled={busy || !value.trim() || value.trim() === initial}
          onClick={() => void save()}
        >
          save
        </Button>
        <Close type='button' aria-label='cancel' disabled={busy} onClick={onCancel} />
      </span>
      {error && (
        <Text
          size='micro'
          variant='errorLabel'
          component='span'
          role='alert'
          className='min-w-0 basis-full whitespace-normal [overflow-wrap:anywhere]'
        >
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
 * once it is on screen; the answer is cached like any list page. Empty: plain ground, no hatch.
 */
function FolderCollage({
  node,
  filter,
  scrollRoot,
  ratio = FRAME_RATIO,
}: {
  node: FolderNode;
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
  ratio?: string;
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
      <div ref={setEl} className='w-full' style={{ aspectRatio: ratio }}>
        <span aria-hidden className='block h-full w-full bg-pageBg' />
      </div>
    );
  }
  return (
    <div
      ref={setEl}
      className='grid w-full grid-cols-2 grid-rows-2 gap-0.5 bg-bgColor'
      style={{ aspectRatio: ratio }}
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
export function folderSub(node: FolderNode, topicNames?: Map<number, string>, withTags = true) {
  const kids = node.children.length;
  const tags = withTags
    ? node.topicIds
        .map((id) => topicNames?.get(id))
        .filter(Boolean)
        .map((name) => `#${name}`)
        .join(' ')
    : '';
  return [plural(deepCount(node), 'item'), kids ? plural(kids, 'folder') : '', tags]
    .filter(Boolean)
    .join(' · ');
}

/** The ink square before every server-managed tech card folder. */
export function SystemFolderMark({ role }: { role: string }) {
  if (!role) return null;
  return (
    <span aria-hidden className='mr-1.5 inline-block size-1.5 shrink-0 bg-current align-middle' />
  );
}

/** The folder's name with its system mark and colour dot. */
function folderName(node: FolderNode): ReactNode {
  return (
    <>
      <SystemFolderMark role={node.systemRole} />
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

export type LabelTopic = { id: number; name: string; filesCount?: number };

/** The shared labels/actions menu for one folder, one file, or the bulk selection. */
export type ItemMenuActions = {
  name?: string;
  color: string;
  assignedTopics: LabelTopic[];
  topics: LabelTopic[];
  onLabels: (delta: LibraryLabelDelta) => void;
  labeling?: boolean;
  onDownload?: () => void;
  downloadBytes?: number;
  downloading?: boolean;
  onOpenCard?: () => void;
  onRename?: (name: string) => Promise<unknown>;
  onMove?: () => void;
  onShare?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
};

function ZipRail() {
  return (
    <span className='block w-full py-1'>
      <Progress label='Preparing archive' className='h-0.5' />
    </span>
  );
}

function folderSubOrRail(node: FolderNode, topicNames?: Map<number, string>, zipping?: boolean) {
  if (zipping) return <ZipRail />;
  const tags = node.topicIds.flatMap((id) => {
    const name = topicNames?.get(id);
    return name ? [name] : [];
  });
  return <TagsOnHover rest={folderSub(node, topicNames, false)} tags={tags} />;
}

/**
 * One folder's, file's or the selection's menu (owner OK 05.12, «menu»): open card · rename · move
 * as rows, colour swatches, `tags` with its chips and «+ add», then download
 * with its size and the delete cross.
 */
export function ItemMenu({
  actions,
  triggerClassName,
  bulk,
  buttonClassName,
  disabled,
  buttonLabel = 'labels',
  view = 'all',
}: {
  actions: ItemMenuActions;
  triggerClassName?: string;
  bulk?: boolean;
  buttonClassName?: string;
  disabled?: boolean;
  buttonLabel?: string;
  /** `labels` = colour row + tags, nothing else (the phone select bar's one button). */
  view?: 'all' | 'labels' | 'tags' | 'colour';
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [query, setQuery] = useState('');
  const {
    name,
    color,
    assignedTopics,
    topics,
    onLabels,
    labeling,
    onDownload,
    downloadBytes,
    downloading,
    onOpenCard,
    onRename,
    onMove,
    onShare,
    onDelete,
    deleteLabel = 'delete item',
  } = actions;
  const assignedIds = new Set(assignedTopics.map((topic) => topic.id));
  const typed = query.trim();
  const normalized = typed.toLocaleLowerCase();
  const matches = topics.filter(
    (topic) => !assignedIds.has(topic.id) && topic.name.toLocaleLowerCase().includes(normalized),
  );
  const exact = topics.find((topic) => topic.name.toLocaleLowerCase() === normalized);
  const phone = useIsMobile();
  const ROW = cn(
    'ui-menu-row flex shrink-0 items-center border-b border-hairline px-2',
    phone ? 'min-h-11' : 'min-h-8 [@media(pointer:coarse)]:min-h-11',
  );
  const finishPick = () => {
    setQuery('');
    setPicking(false);
  };
  const addTopic = (id: number) => {
    onLabels(addTopicLabelDelta(id));
    finishPick();
  };
  const addNewTopic = () => {
    if (!typed || exact) return;
    onLabels(newTopicLabelDelta(typed));
    finishPick();
  };
  return (
    <span className='contents' data-selection-ignore>
      <GenericPopover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            finishPick();
            setRenaming(false);
          }
        }}
        noTail
        triggerProps={
          bulk
            ? { asChild: true }
            : {
                'aria-label': 'item menu',
                className: `${TILE_QUIET} ui-menu-row ui-command-strip pointer-events-auto flex size-8 items-center justify-center border-0 bg-transparent text-textColor [@media(pointer:coarse)]:min-w-8 ${triggerClassName ?? ''}`,
              }
        }
        contentProps={{
          onEscapeKeyDown: (event) => {
            // Radix handles Escape before the nested input can cancel its edit.
            if (!renaming && !picking) return;
            event.preventDefault();
            if (!(event.target instanceof HTMLInputElement)) {
              if (picking) finishPick();
              else setRenaming(false);
            }
          },
          align: 'end',
          className: phone ? 'w-[min(20.5rem,calc(100vw-1rem))]' : 'w-60',
        }}
        openElement={
          bulk ? (
            <Button variant='secondary' size='sm' className={buttonClassName} disabled={disabled}>
              {buttonLabel}
            </Button>
          ) : (
            <Glyph name='more' width={16} height={16} />
          )
        }
      >
        <div className={cn('-my-1.5 flex flex-col', 'w-full')}>
          {name && (
            <div className={ROW}>
              <Text size='micro' component='span' className='min-w-0 truncate' title={name}>
                {name}
              </Text>
            </div>
          )}
          {view === 'all' && renaming && onRename ? (
            <div className='border-b border-hairline py-2'>
              <FolderNameInput
                initial={name}
                onCancel={() => setRenaming(false)}
                onSave={async (next) => {
                  await onRename(next);
                  setOpen(false);
                }}
              />
            </div>
          ) : (
            view === 'all' && (
              <>
                {onOpenCard && (
                  <Button
                    variant='simpleReverse'
                    className={cn(ROW, 'w-full text-left')}
                    onClick={() => {
                      setOpen(false);
                      onOpenCard();
                    }}
                  >
                    open card
                  </Button>
                )}
                {onRename && (
                  <Button
                    variant='simpleReverse'
                    className={cn(ROW, 'w-full text-left')}
                    onClick={() => setRenaming(true)}
                  >
                    rename
                  </Button>
                )}
                {onMove && (
                  <Button
                    variant='simpleReverse'
                    className={cn(ROW, 'w-full text-left')}
                    onClick={() => {
                      setOpen(false);
                      onMove();
                    }}
                  >
                    move
                  </Button>
                )}
                {onShare && (
                  <Button
                    variant='simpleReverse'
                    className={cn(ROW, 'w-full text-left')}
                    onClick={() => {
                      setOpen(false);
                      onShare();
                    }}
                  >
                    share
                  </Button>
                )}
              </>
            )
          )}
          {view !== 'tags' && (
            <div
              role='group'
              aria-label='colour'
              className='grid shrink-0 grid-cols-8 gap-1 border-b border-hairline py-1 [@media(pointer:coarse)]:grid-cols-4'
            >
              {(['', ...FOLDER_COLORS] as const).map((c) => {
                const on = color === c;
                return (
                  <Button
                    key={c || 'none'}
                    variant='default'
                    aria-label={c || 'no colour'}
                    aria-pressed={on}
                    disabled={labeling}
                    size='xs'
                    className='flex min-h-8 items-center justify-center p-0 [@media(pointer:coarse)]:min-h-11'
                    onClick={() => {
                      if (bulk || color !== c) onLabels(colorLabelDelta(c));
                    }}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'block size-3.5 shrink-0 [@media(pointer:coarse)]:size-5',
                        !c && 'border border-borderColor',
                        on && 'outline outline-2 outline-offset-2 outline-textColor',
                      )}
                      style={folderPaint(c)}
                    />
                  </Button>
                );
              })}
            </div>
          )}
          {view !== 'colour' && (
            <div className={cn(ROW, 'gap-2')}>
              {picking ? (
                <Input
                  autoFocus
                  value={query}
                  disabled={labeling}
                  aria-label='topic search'
                  placeholder='tag'
                  inputMode='search'
                  className='min-w-0 flex-1'
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
                  onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      finishPick();
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (exact && !assignedIds.has(exact.id)) addTopic(exact.id);
                      else addNewTopic();
                    }
                  }}
                />
              ) : (
                <>
                  <span className='w-11 shrink-0 text-labelColor'>tags</span>
                  <div className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-1'>
                    {assignedTopics.map((topic) => (
                      <Chip
                        key={topic.id}
                        selected={false}
                        className='border-textColor text-textColor'
                        disabled={labeling}
                        onRemove={() => onLabels(removeTopicLabelDelta(topic.id))}
                      >
                        {topic.name}
                      </Chip>
                    ))}
                  </div>
                  <Button
                    variant='default'
                    disabled={labeling}
                    aria-label='add tag'
                    className={cn(
                      'shrink-0 self-stretch pl-3 underline underline-offset-3',
                      phone ? 'min-h-11' : 'min-h-8 [@media(pointer:coarse)]:min-h-11',
                    )}
                    onClick={() => setPicking(true)}
                  >
                    + add
                  </Button>
                </>
              )}
            </div>
          )}
          {view !== 'colour' && picking && (matches.length > 0 || (typed && !exact)) && (
            <div className='flex flex-col border-b border-hairline'>
              {matches.map((topic) => (
                <Button
                  key={topic.id}
                  variant='simpleReverse'
                  className={cn(ROW, 'w-full border-b-0 text-left')}
                  disabled={labeling}
                  onClick={() => addTopic(topic.id)}
                >
                  <span className='min-w-0 flex-1 truncate'>{topic.name}</span>
                  {!!topic.filesCount && (
                    <Text size='micro' variant='label' component='span' className='tabular-nums'>
                      {topic.filesCount}
                    </Text>
                  )}
                </Button>
              ))}
              {typed && !exact && (
                <Button
                  variant='simpleReverse'
                  className={cn(ROW, 'w-full min-w-0 border-b-0 text-left')}
                  disabled={labeling}
                  onClick={addNewTopic}
                >
                  <span className='min-w-0 truncate' title={typed}>
                    + {typed}
                  </span>
                </Button>
              )}
            </div>
          )}
          {view === 'all' && (onDownload || onDelete) && (
            <div className={cn(ROW, 'gap-2 border-b-0')}>
              {onDownload && (
                <Button
                  variant='default'
                  size='xs'
                  className='flex min-h-8 min-w-8 [@media(pointer:coarse)]:min-h-11 items-center justify-center gap-2 p-0'
                  aria-label='download'
                  title='download'
                  disabled={downloading}
                  onClick={() => {
                    setOpen(false);
                    onDownload();
                  }}
                >
                  <DownloadIcon className='size-4' />
                  {!!downloadBytes && (
                    <Text size='micro' variant='label' component='span' className='tabular-nums'>
                      {formatBytes(downloadBytes)}
                    </Text>
                  )}
                </Button>
              )}
              {onDelete && (
                <Close
                  aria-label={deleteLabel}
                  className='ml-auto [@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1'
                  onClick={() => {
                    setOpen(false);
                    onDelete();
                  }}
                />
              )}
            </div>
          )}
        </div>
      </GenericPopover>
    </span>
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
  selectionKey,
  ratio,
}: {
  node: FolderNode;
  /** The browser's filter: the collage shows what the list would show inside. */
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
  onOpen: () => void;
  selected?: boolean;
  drop?: FolderDrop;
  drag?: FolderDrag;
  menu?: ItemMenuActions;
  topicNames?: Map<number, string>;
  selectionKey?: string;
  /** Collage frame; the task's attachments are square. */
  ratio?: string;
}) {
  const { over, handlers } = useFolderDrop(drop);
  const hot = over || !!selected;
  return (
    <div
      data-selection-key={selectionKey}
      className='group relative h-full min-w-0'
      draggable={drag ? true : undefined}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
      {...handlers}
    >
      <span
        aria-hidden
        className={`pointer-events-none absolute -top-2.25 left-0 z-[1] w-[44%] border-b-0 bg-bgColor ${
          hot
            ? 'h-2.75 border-2 border-textColor'
            : 'h-2.5 border border-borderColor group-hover:border-textColor'
        }`}
      />
      {/* The tab sits over the body's top edge: one contour, and both darken together on hover. */}
      <Tile
        media={<FolderCollage node={node} filter={filter} scrollRoot={scrollRoot} ratio={ratio} />}
        name={folderName(node)}
        className='group-hover:border-textColor'
        sub={folderSubOrRail(node, topicNames, menu?.downloading)}
        selected={hot}
        pressed={selected === undefined ? undefined : selected}
        onClick={onOpen}
        lowercase
      />
      {menu && <ItemMenu actions={menu} triggerClassName='absolute right-2.5 top-2.5 z-[1]' />}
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
  selectionKey,
}: {
  node: FolderNode;
  filter: LibraryFilter;
  scrollRoot?: HTMLElement | null;
  onOpen: () => void;
  selected?: boolean;
  drop?: FolderDrop;
  drag?: FolderDrag;
  menu?: ItemMenuActions;
  topicNames?: Map<number, string>;
  selectionKey?: string;
}) {
  const { over, handlers } = useFolderDrop(drop);
  const hot = over || !!selected;
  return (
    <div
      data-selection-key={selectionKey}
      className={`group flex min-w-0 items-center gap-2 border-b pr-1 ${hot ? 'border-textColor' : 'border-hairline'}`}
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
          {menu?.downloading ? (
            <ZipRail />
          ) : (
            <Text size='micro' variant='label' component='span' className='truncate'>
              {folderSub(node, topicNames)}
            </Text>
          )}
        </span>
      </Button>
      {menu && <ItemMenu actions={menu} />}
    </div>
  );
}

/** The new folder's tile: the same tab and empty body as an empty folder, plus its name field. */
export function NewFolderTile({
  onSave,
  onCancel,
}: {
  onSave: (name: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  return (
    <div className='relative h-full min-w-0'>
      <span
        aria-hidden
        className='pointer-events-none absolute -top-2.25 left-0 z-[1] h-2.5 w-[44%] border border-b-0 border-borderColor bg-bgColor'
      />
      <Tile
        media={
          <div className='w-full' style={{ aspectRatio: FRAME_RATIO }}>
            <span aria-hidden className='block h-full w-full bg-pageBg' />
          </div>
        }
        lowercase
      >
        <FolderNameInput className='mt-1.5 w-full' onCancel={onCancel} onSave={onSave} />
      </Tile>
    </div>
  );
}

/** The inline creation tile is always the first cell, before existing folders and files. */
export function newFolderFirst<T>(newFolder: T | null | undefined | false, rest: T[]): T[] {
  return newFolder ? [newFolder, ...rest] : rest;
}
