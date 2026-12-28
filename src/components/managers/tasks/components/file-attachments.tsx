import { useMemo, useRef, useState } from 'react';
import type { LibraryFile } from 'api/proto-http/admin';
import {
  type LibraryItem,
  type LibraryRef,
  makeFilter,
  refKey,
  refOf,
} from 'components/managers/library/api/types';
import { useLibraryFolders } from 'components/managers/library/hooks/useLibraryFolders';
import { LibraryPicker } from 'components/managers/library/picker/library-picker';
import { fileRef, mediaRef, splitRefs } from 'components/managers/library/picker/refs';
import type { DiskFolder } from 'components/managers/library/upload/folder-upload';
import { insertsAsImage } from 'components/managers/files/note/format-edits';
import { Button } from 'ui';
import { TaskSearchField } from './task-search';
import { isTableFileName } from '../utils/sheet-token';

const WHOLE_LIBRARY = makeFilter();

/** How a file chosen from the note format bar is inserted into its markdown. */
/** `file` — картинка тоже ложится ссылкой-файлом, а не снимком («as file», владелец 18.12). */
export type NoteFileInsert = 'link' | 'preview' | 'file';

type AttachmentPickerProps = {
  selected: number[];
  fileName?: (id: number) => string | undefined;
  mediaName?: (id: number) => string | undefined;
  mediaIds: number[];
  /** Save the mixed selection against the exact ids seen when the picker opened. */
  onDone: (
    next: ReturnType<typeof splitRefs>,
    seen: { fileIds: number[]; mediaIds: number[] },
  ) => Promise<boolean>;
  /** Library folders already on the task; with `onDoneFolders` the window picks folders too. */
  folderIds?: number[];
  onDoneFolders?: (ids: number[]) => Promise<boolean>;
  /** «+ upload folder» / a dropped folder: the window closes and the host uploads it. */
  onDiskFolders?: (folders: DiskFolder[]) => void;
  onClose: () => void;
  insert?: never;
  onPick?: never;
  onPickTable?: never;
  onPickFolder?: never;
};

type NotePickerProps = {
  insert?: NoteFileInsert;
  /** Every file ticked in the window, in the order they were ticked; `file` — «as file». */
  onPick: (files: LibraryFile[], as?: 'file') => void;
  /** Есть — окно даёт «attach folder»: папка уходит в текст ссылкой, окно закрывается. */
  onPickFolder?: (id: number, name: string) => void;
  /** Есть — щелчок только выбирает файл, а ряд внизу предлагает `as table` и `as link`. */
  onPickTable?: (file: LibraryFile) => Promise<void>;
  onClose: () => void;
  selected?: never;
  onDone?: never;
  mediaIds?: never;
  folderIds?: never;
  onDoneFolders?: never;
  onDiskFolders?: never;
};

type FilePickerProps = AttachmentPickerProps | NotePickerProps;

/**
 * Browse the library from inside a task or a note: the one library window (C2).
 *
 * Выбор сначала живёт ЗДЕСЬ черновиком: закрытие, Escape и ← не должны менять уже сохранённый
 * набор формы. Наружу он уходит целиком только через нижнюю кнопку.
 *
 * Task mode saves files and media together. Notes insert only library file links.
 */
export function FilePicker(props: FilePickerProps) {
  const notePicker = 'onPick' in props;
  const insert = notePicker ? props.insert ?? 'link' : undefined;
  const { onClose } = props;
  const asTable = notePicker ? props.onPickTable : undefined;
  const saving = useRef(false);
  const saved = useRef({ fileIds: props.selected ?? [], mediaIds: props.mediaIds ?? [] });

  const initial = useMemo<LibraryRef[]>(
    () => (notePicker ? [] : [...props.mediaIds.map(mediaRef), ...props.selected.map(fileRef)]),
    // The draft is seeded once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState('');
  const [cleared, setCleared] = useState<{ refs: LibraryRef[]; folders: number[] } | null>(null);
  const switchReview = () => {
    setQuery('');
    setCleared(null);
    setReview(!review);
  };
  const [draft, setDraft] = useState<LibraryRef[]>(initial);
  const takesFolders = !notePicker && !!props.onDoneFolders;
  const pickFolder = notePicker ? props.onPickFolder : undefined;
  // Имя папки для ссылки — из того же списка, что рисует дерево окна (кэш общий).
  const folderNames = useLibraryFolders(WHOLE_LIBRARY, {
    enabled: !!pickFolder || (review && takesFolders),
  }).byId;
  const initialFolders = useMemo(
    () => (notePicker ? [] : props.folderIds ?? []),
    // Seeded once, like the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [folderDraft, setFolderDraft] = useState<number[]>(initialFolders);
  const [items, setItems] = useState<LibraryItem[]>([]);
  // Вставка в описание: щелчок выбирает файл, а чем он станет, решает ряд внизу окна.
  const [chosen, setChosen] = useState<LibraryFile[]>([]);
  // Окно держит описание закрытым, пока файл прикрепляется: метка встанет там, где был курсор.
  const [attaching, setAttaching] = useState(false);

  const initialKeys = initial.map(refKey).join(',');
  const unchanged =
    draft.map(refKey).join(',') === initialKeys && folderDraft.join() === initialFolders.join();
  const count = draft.length + folderDraft.length;
  const commitLabel =
    count === 0
      ? unchanged
        ? 'select files'
        : 'detach all'
      : unchanged
        ? 'done'
        : initial.length || initialFolders.length
          ? `update ${count}`
          : `attach ${count}`;

  // Rows of everything picked so far: the browser answers only rows it has loaded.
  const keyOf = (item: LibraryItem) => {
    const ref = refOf(item);
    return ref ? refKey(ref) : '';
  };
  const remember = (next: LibraryItem[]) =>
    setItems((prev) => {
      const keys = new Set(next.map(keyOf));
      return [...prev.filter((i) => !keys.has(keyOf(i))), ...next];
    });

  const onSelectionChange = (refs: LibraryRef[], picked: LibraryItem[]) => {
    remember(picked);
    if (!notePicker) {
      setDraft(refs);
      return;
    }
    setDraft(refs);
    setChosen(picked.flatMap((i) => (i.file ? [i.file] : [])));
  };

  const commit = async () => {
    if (notePicker || saving.current) return;
    saving.current = true;
    setAttaching(true);
    try {
      const next = splitRefs(draft, items);
      if (!(await props.onDone(next, saved.current))) return;
      // Folders are a separate write. A retry must not repeat a successful
      // content update or compare it against the previous selection.
      saved.current = { fileIds: next.fileIds, mediaIds: next.mediaIds };
      if (props.onDoneFolders && folderDraft.join() !== initialFolders.join()) {
        if (!(await props.onDoneFolders(folderDraft))) return;
      }
      onClose();
    } finally {
      saving.current = false;
      setAttaching(false);
    }
  };

  const oneTable = !!asTable && chosen.length === 1 && isTableFileName(chosen[0].fileName ?? '');
  const noteActions = notePicker ? (
    <>
      {oneTable && (
        <Button
          type='button'
          size='default'
          variant='main'
          className='px-4 py-1.75'
          disabled={attaching}
          onClick={() => {
            setAttaching(true);
            void Promise.resolve(asTable?.(chosen[0])).finally(() => {
              setAttaching(false);
              onClose();
            });
          }}
        >
          as table
        </Button>
      )}
      {chosen.length > 0 && (
        <Button
          type='button'
          size='default'
          variant={oneTable ? 'secondary' : 'main'}
          className='px-4 py-1.75'
          disabled={attaching}
          onClick={() => {
            props.onPick?.(chosen);
            onClose();
          }}
        >
          {oneTable ? 'as link' : chosen.length > 1 ? `insert ${chosen.length}` : 'insert'}
        </Button>
      )}
      {/* Картинка по умолчанию ложится снимком; «as file» — та же картинка плиткой-файлом. */}
      {insert !== 'preview' && !oneTable && chosen.some(insertsAsImage) && (
        <Button
          type='button'
          size='default'
          variant='secondary'
          className='px-4 py-1.75'
          disabled={attaching}
          onClick={() => {
            props.onPick?.(chosen, 'file');
            onClose();
          }}
        >
          as file
        </Button>
      )}
    </>
  ) : undefined;

  const reviewRows = useMemo(() => {
    if (notePicker || !review) return [];
    const names = new Map(items.map((item) => [keyOf(item), item.name]));
    const search = query.trim().toLowerCase();
    return [
      ...draft.map((ref) => {
        const key = refKey(ref);
        const name =
          names.get(key) ||
          (ref.source === 'file' ? props.fileName?.(ref.id) : props.mediaName?.(ref.id));
        return {
          key,
          id: ref.id,
          label: name || ref.source + ' #' + ref.id,
          remove: () => setDraft((prev) => prev.filter((r) => refKey(r) !== key)),
        };
      }),
      ...folderDraft.map((id) => ({
        key: 'folder-' + id,
        id,
        label: 'Folder · ' + (folderNames.get(id)?.name || '#' + id),
        remove: () => setFolderDraft((prev) => prev.filter((n) => n !== id)),
      })),
    ].filter(
      ({ label, id }) => !search || label.toLowerCase().includes(search) || String(id) === search,
    );
  }, [draft, folderDraft, folderNames, items, notePicker, props, query, review]);

  return (
    <LibraryPicker
      onEscapeKeyDown={(event) => {
        if (saving.current) {
          event.preventDefault();
          return;
        }
        if (!review) return;
        event.preventDefault();
        if (query) setQuery('');
        else switchReview();
      }}
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={notePicker ? (insert === 'preview' ? 'insert preview' : 'insert file') : 'attachments'}
      accept='any'
      sources={notePicker ? ['file'] : undefined}
      multiple
      selected={draft}
      onSelectionChange={onSelectionChange}
      onDone={notePicker ? undefined : commit}
      closeOnConfirm={false}
      confirmLoading={!notePicker && attaching}
      doneLabel={commitLabel}
      doneDisabled={count === 0 && unchanged}
      hint={
        notePicker || (!count && !review) ? undefined : (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-11'
            disabled={attaching}
            aria-pressed={review}
            onClick={switchReview}
          >
            {review ? 'back to library' : 'review selected (' + count + ')'}
          </Button>
        )
      }
      review={
        !notePicker &&
        review && (
          <div inert={attaching} className='flex min-h-[60vh] min-w-0 flex-col gap-1'>
            {(count > 1 || query || cleared) && (
              <div className='sticky -top-2.5 z-10 -mt-2.5 flex min-w-0 flex-wrap items-center gap-2 bg-bgColor pt-2.5 pb-1'>
                {(count > 10 || query) && (
                  <TaskSearchField
                    className='min-w-40 flex-1'
                    name='attachment-search'
                    label='search selected attachments'
                    value={query}
                    onChange={setQuery}
                    onClear={() => setQuery('')}
                  />
                )}
                {cleared ? (
                  <Button
                    type='button'
                    variant='underline'
                    size='sm'
                    onClick={() => {
                      setDraft(cleared.refs);
                      setFolderDraft(cleared.folders);
                      setCleared(null);
                    }}
                  >
                    undo
                  </Button>
                ) : (
                  !query && (
                    <Button
                      type='button'
                      variant='underline'
                      size='sm'
                      onClick={() => {
                        setCleared({ refs: draft, folders: folderDraft });
                        setDraft([]);
                        setFolderDraft([]);
                      }}
                    >
                      clear selection ({count})
                    </Button>
                  )
                )}
              </div>
            )}
            {!reviewRows.length && (
              <span role='status'>
                {query ? 'No matching attachments.' : 'No attachments selected.'}
              </span>
            )}
            {reviewRows.map(({ key, label, remove }) => (
              <div key={key} className='flex min-w-0 items-center gap-2 border-b border-hairline'>
                <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>{label}</span>
                <Button
                  type='button'
                  variant='underline'
                  size='sm'
                  className='shrink-0'
                  aria-label={'Deselect ' + label}
                  onClick={remove}
                >
                  remove
                </Button>
              </div>
            ))}
          </div>
        )
      }
      footerActions={noteActions}
      busy={attaching}
      pasteSelects={!notePicker}
      pickFolders={
        takesFolders
          ? { selected: folderDraft, onChange: attaching ? () => undefined : setFolderDraft }
          : pickFolder
            ? {
                selected: [],
                onChange: (ids) => {
                  const id = ids[0];
                  if (!id) return;
                  pickFolder(id, folderNames.get(id)?.name ?? '');
                  onClose();
                },
              }
            : undefined
      }
      onDiskFolders={
        !notePicker && !attaching && props.onDiskFolders
          ? (folders) => {
              props.onDiskFolders?.(folders);
              onClose();
            }
          : undefined
      }
    />
  );
}
