import { useQueryClient } from '@tanstack/react-query';
import type { LibraryFile, LibraryFolder } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { useDxfThumbBackfill } from 'components/managers/files/hooks/useDxfThumbBackfill';
import { FileTile } from 'components/managers/files/components/file-tile';
import { makeFilter } from 'components/managers/library/api/types';
import { FolderTile } from 'components/managers/library/browser/folders';
import { useLibraryFolders } from 'components/managers/library/hooks/useLibraryFolders';
import { ROUTES, SECTION } from 'constants/routes';
import { workspacePath } from 'lib/host';
import { notify } from 'lib/stores/store';
import { useCallback, useRef, useState } from 'react';
import { AddDoor, Button, Close, Media, Progress, Text, Tile, Tiles } from 'ui';
import type { TaskMedia, TaskMediaAnnotations } from '../api/types';
import { annotationsOf, NotesMark, viewerKindOf } from '../components/task-media-viewer';
import { FileQuickView } from 'components/managers/files/note/file-quick-view';
import { tasksKeys } from '../hooks/useTasks';
import type { IntakeItem } from '../hooks/useTaskAttachmentIntake';
import { taskFileViewOf } from './file-view/file-view';
import { UploadTile } from './upload-tile';
import { TaskFileViewer } from './file-view/task-file-viewer';
import {
  DxfQuickViewModal,
  isDxfFile,
} from 'components/managers/tech-card/patterns/dxf-quick-view-modal';

/**
 * Вложения задачи ПЛИТКАМИ (`task.v2`).
 *
 * Строками это было списком документов: имя целиком, размер, кнопка — примерно 30px на файл,
 * и на пяти вложениях карточка задачи вырастала на экран. А вложение к задаче почти всегда
 * макет, и макет узнают ГЛАЗАМИ: имя можно обрезать, кадр — нет.
 *
 * Плитка файла берётся из раздела «файлы» (`FileTile`) целиком, а не переписывается здесь:
 * это один и тот же объект в двух местах, и вторая грамматика плитки означала бы, что
 * пришедший из библиотеки человек заново учится читать ту же карточку. Отсюда же и
 * `LibraryFile` в модели задачи (`api/types.ts`): урезанный вид пришлось бы разворачивать
 * обратно фальшивым `LibraryFile` на этом вызове.
 *
 * Медиа рисуется здесь, потому что общего объекта с библиотекой у него нет: у медиа только
 * кадры и id. Плитка сделана ПО ТОЙ ЖЕ разметке (кадр 1:1 → бейдж в углу → подвал за
 * волосяной линией), иначе ряд читался бы как два разных списка.
 *
 * ЯЗЫК ЭКРАНА, А НЕ ЯЗЫК ВОЛНЫ. Раздел «файлы» русский целиком, экран задач — английский
 * целиком, и граница проходит по разделу: русская подпись под английской шапкой это ровно то
 * смешение, от которого правило и защищает. Поэтому интерфейсные строки ЗДЕСЬ английские
 * строчными, как у соседних блоков задачи. Импортированная плитка `FileTile` остаётся русской:
 * она чужая и живёт по правилам своего раздела.
 */
/** The tile's × sits in its top-right corner, the same mark the task form puts on an attachment. */
const REMOVE = 'absolute right-1 top-1 z-20 bg-textColor text-bgColor hover:no-underline';

/** A folder from the computer on its way into the library: its tile shows the rail. */
export type FolderUpload = { key: string; name: string; progress: number };

const WHOLE_LIBRARY = makeFilter();

export function AttachmentTiles({
  taskId,
  media,
  files,
  folders = [],
  uploadingFolders = [],
  uploads = [],
  onCancelUpload,
  onRetryUpload,
  annotations,
  onOpenMedia,
  onOpenViewerFile,
  onAddMedia,
  addDisabled,
  onRemoveMedia,
  onRemoveFile,
  onRemoveFolder,
}: {
  taskId: number;
  media: TaskMedia[];
  files: LibraryFile[];
  /** Library folders attached as live links: the tile opens the folder in the library. */
  folders?: LibraryFolder[];
  uploadingFolders?: FolderUpload[];
  /** Files from the computer on their way: squares until they land. */
  uploads?: IntakeItem[];
  onCancelUpload?: (key: string) => void;
  onRetryUpload?: (key: string) => void;
  /**
   * Указания на снимках. Плитка их только СЧИТАЕТ — рисуют в модалке правки, где есть явная
   * кнопка сохранения.
   */
  annotations: TaskMediaAnnotations[];
  /**
   * Открыть кадр. Просмотрщика у плиток СВОЕГО НЕТ и не должно быть: на этой странице к
   * вложению ведут три двери — плитка, ссылка посреди описания и ссылка из комментария, — и
   * второй просмотрщик означал бы, что выделенное по ссылке указание видно в одном из них, а
   * открытый плиткой кадр про ссылки не знает. Индекс — позиция в `media`, ровно та же, по
   * которой считает `useTaskMediaViewer`.
   */
  onOpenMedia: (index: number) => void;
  /** A picture or video file opens in the same carousel; false — not one, open it as a file. */
  onOpenViewerFile?: (id: number | undefined) => boolean;
  /**
   * «library» — the one door of the row (no prop, no door: no write right). The window picks
   * files, pictures and folders, and uploads from the computer; drops and paste work without it.
   */
  onAddMedia?: () => void;
  addDisabled?: boolean;
  /** × on a media tile: takes it off the task by its position. No prop — no cross (no write right). */
  onRemoveMedia?: (index: number) => void;
  /** × on a file tile: takes the file off the task; the file stays in the library. */
  onRemoveFile?: (id: number) => void;
  /** × on a folder tile: takes the link off; the folder stays in the library. */
  onRemoveFolder?: (id: number) => void;
}) {
  const qc = useQueryClient();
  const { canRead, canWrite } = usePermissions();
  const mayOpenLibrary = canRead(SECTION.files);
  useDxfThumbBackfill(files, canWrite(SECTION.files));
  // Counts and the collage come from the library's own folder list (GetTask resolves names only).
  // Without files:read the list is refused, and the tile falls back to the bare name.
  const libraryFolders = useLibraryFolders(WHOLE_LIBRARY, {
    enabled: mayOpenLibrary && folders.length > 0,
  });
  const openFolder = (id: number) => {
    if (mayOpenLibrary)
      window.open(workspacePath(`${ROUTES.files}?folder=${id}`), '_blank', 'noopener,noreferrer');
  };

  // ПРОТУХШАЯ ПОДПИСЬ — НЕ ПОЛОМКА. Превью файла библиотеки приезжает подписанной ссылкой на
  // 6–12 часов, а вкладку с задачей держат открытой дольше. Первый же сорвавшийся `<img>`
  // перезапрашивает ТОТ ЖЕ ответ, который её выдал (GetTask), и плитка перерисовывается на
  // месте. Задвижка по адресу, а не по времени: у по-настоящему битого объекта `onError`
  // возвращается и после перевыдачи, и без неё это вечный цикл запросов.
  const relinked = useRef<Set<string>>(new Set());
  const onPreviewError = useCallback(
    (url: string) => {
      if (!url || relinked.current.has(url)) return;
      relinked.current.add(url);
      qc.invalidateQueries({ queryKey: tasksKeys.detail(taskId) });
    },
    [qc, taskId],
  );

  // Номер, а не файл: после записи таблицы подписанная ссылка старого объекта мертва.
  const [viewingId, setViewingId] = useState<number | null>(null);
  const viewing = viewingId === null ? undefined : files.find((f) => f.id === viewingId);

  // A picture opens in the task's carousel; every other file — in the one file window, over the
  // task (`FileQuickView`). Without files:read that window would answer «no access»: then the
  // task's own viewers below, on the signed links GetTask gave.
  const [quick, setQuick] = useState<LibraryFile | null>(null);
  const [dxfOpen, setDxfOpen] = useState<LibraryFile | null>(null);
  const openFile = (f: LibraryFile) => {
    if (viewerKindOf(f) === 'image' && onOpenViewerFile?.(f.id)) return;
    if (mayOpenLibrary && f.id) {
      setQuick(f);
      return;
    }
    if (onOpenViewerFile?.(f.id)) return;
    if (isDxfFile(f) && (f.downloadUrl || f.url)) {
      setDxfOpen(f);
      return;
    }
    // Таблицу и текст смотрят прямо в задаче: право здесь tasks:read, карточка файла не нужна.
    // То, что браузеру показать нечем, сразу скачивается.
    const view = taskFileViewOf(f.fileName, f.contentType);
    if (view !== 'as-is' && view !== 'download') {
      setViewingId(f.id ?? null);
      return;
    }
    if (view === 'download' && f.downloadUrl) {
      window.open(f.downloadUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    // PDF и картинки — как раньше.
    //
    // Открытие файла ведёт В РАЗДЕЛ ФАЙЛОВ, к его карточке: там живут темы, ответственные,
    // обсуждение и читалка, и держать их вторую копию в задаче незачем.
    //
    // СОСЕДНЯЯ ВКЛАДКА, а не переход на месте — тот же довод, что у ссылок на задачи из
    // карточки файла. Уход по маршруту размонтирует страницу задачи вместе с её локальным
    // состоянием, а там живёт набранная, но не отправленная реплика (`task-comments.tsx`
    // держит черновик в `useState`): она исчезла бы молча, без единого вопроса. Плюс на
    // вложение смотрят В ХОДЕ работы над задачей — уводить с неё незачем.
    if (mayOpenLibrary) {
      window.open(workspacePath(`${ROUTES.files}/${f.id}`), '_blank', 'noopener,noreferrer');
      return;
    }
    // Без `files:read` карточка ответила бы «нет прав» — тупик на ровном месте. Вложение при
    // этом видеть МОЖНО (сервер выдал его на tasks:read вместе с задачей), поэтому плитка
    // отдаёт сам файл по подписанной ссылке из этого же ответа.
    //
    // `url` пустой у svg и html: браузер выполнил бы их на origin бакета, и сервер сознательно
    // не даёт им ссылки для просмотра. Клиент это уважает и берёт `downloadUrl` — то есть
    // скачивание, а не показ. Аллоулист живёт на сервере; угадывать его здесь нельзя.
    const url = f.url || f.downloadUrl;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    // Ни адреса просмотра, ни адреса скачивания — сервер не выдал ни одного. Молчащий щелчок
    // человек читает как «сломалась мышь» и жмёт ещё десять раз. Сказать «попробуйте в разделе
    // файлов» нельзя: сюда попадают ровно те, у кого этого раздела нет.
    notify({
      sev: 'error',
      subject: 'FILE',
      text: 'not opened',
      detail: 'no link',
    });
  };

  return (
    <div className='flex flex-col gap-2'>
      {/* 130, а не 190 как на холсте раздела: колонка задачи вдвое уже страницы файлов, и на
          190 в ряд встают три плитки вместо четырёх. Четыре — это обещание самой раскладки:
          вложения к задаче смотрят «сколько их и что это», а не читают по одному. */}
      {/* auto-rows-fr: every row as tall as the tallest, so the door alone on a row is a card. */}
      <Tiles min={130} className={`auto-rows-fr ${folders.length ? 'gap-y-4 pt-2.5' : ''}`}>
        {media.map((m, i) => {
          const thumb = m.thumbnail || m.fullSize || '';
          // Кадр без единого адреса открыть нечем: просмотрщик показал бы пустоту. Плитка
          // остаётся видимой (вложение существует, и молчаливо исчезнуть оно не должно), но
          // выключена — ровно как было до объединения с указаниями.
          const openable = !!(m.fullSize || m.thumbnail);
          const notes = annotationsOf(annotations, m.id ?? 0).length;
          return (
            // КЛЮЧ С ПОЗИЦИЕЙ, как в форме правки (`media-attachments.tsx`): один и тот же
            // media_id может прийти с провода дважды, и одинаковые ключи React'а перепутали бы
            // плитки местами — а позиция здесь ещё и адрес кадра в просмотрщике.
            <div
              key={`m-${i}-${m.id}`}
              className='relative flex h-full min-w-0 flex-col border border-borderColor bg-bgColor'
            >
              <Button
                type='button'
                variant='default'
                disabled={!openable}
                aria-label={
                  notes
                    ? `media ${i + 1} of ${media.length} · ${notes} notes`
                    : `media ${i + 1} of ${media.length}`
                }
                onClick={() => openable && onOpenMedia(i)}
                className='relative block w-full cursor-zoom-in bg-pageBg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-textColor disabled:cursor-default'
              >
                {thumb ? (
                  <Media
                    src={thumb}
                    alt=''
                    pixelPreview={m.pixelPreview}
                    blurhash={m.blurhash}
                    aspectRatio='1/1'
                    fit='contain'
                  />
                ) : (
                  <span className='flex aspect-square w-full items-center justify-center'>
                    <Text size='micro' variant='label' component='span' className='uppercase'>
                      no image
                    </Text>
                  </span>
                )}
                {/* Отметка указаний — в левом нижнем углу. Бейджа «media» и пилюли «public»
                    больше нет: владелец счёл их шумом (21.10). Ставится ТОЛЬКО когда есть что
                    отмечать: пустая отметка на каждой плитке перестаёт что-либо значить.

                    ПОДЛОЖКА ОБЯЗАТЕЛЬНА. Отметка чернильная и лежит ПОВЕРХ снимка, а GRBPWR
                    снимает много чёрного: без заливки «notes 3» пропадает на кадре целиком.
                    В галерее, откуда отметку сюда перенесли, она стояла на белой полосе у
                    нижней кромки плитки — и полоса была не украшением, а этим самым фоном.
                    Белая плашка — чтобы читалась и на тёмном кадре. */}
                {notes > 0 && (
                  <span className='absolute bottom-1 left-1 bg-bgColor px-1'>
                    <NotesMark count={notes} />
                  </span>
                )}
              </Button>
              {onRemoveMedia && (
                <Close
                  size='sm'
                  aria-label={`remove media ${i + 1}`}
                  disabled={addDisabled}
                  onClick={() => onRemoveMedia(i)}
                  className={REMOVE}
                />
              )}
            </div>
          );
        })}

        {files.map((f) => (
          // ОДИН ПУТЬ, А НЕ ДВА — И ЭТО ОТКЛОНЁННЫЙ ПУТЬ, А НЕ ОТСУТСТВУЮЩИЙ.
          //
          // На холсте библиотеки плитка разделена надвое — кадр смотрит файл, подвал открывает
          // карточку, — и вторую половину включает проп `onView`. Здесь он не передаётся, и это
          // выбор, а не пробел: у человека С правом на файлы `openFile` ВСЕГДА ведёт в карточку,
          // так что вторая половина дала бы ему настоящий второй путь — прямо к самому файлу.
          // Совпадают жесты только у человека БЕЗ этого права: ему карточка недоступна, и
          // плитка и так отдаёт файл по подписанной ссылке.
          //
          // Цена второй половины — ещё одна остановка табуляции на каждое вложение, а их на
          // карточке задачи бывает десяток; выгода — путь, который у этих людей уже есть на
          // холсте библиотеки. Обмен решён в пользу остановок. Если пойдут жалобы «клик по
          // картинке открывает не картинку» — они отсюда, и лечатся передачей `onView`.
          <div key={`f-${f.id}`} className='relative h-full min-w-0'>
            <FileTile
              file={f}
              onDetails={() => openFile(f)}
              onPreviewError={onPreviewError}
              hideTopic
            />
            {onRemoveFile && f.id != null && (
              <Close
                size='sm'
                aria-label={`remove ${f.fileName ?? 'file'}`}
                disabled={addDisabled}
                onClick={() => onRemoveFile(f.id as number)}
                className={REMOVE}
              />
            )}
          </div>
        ))}

        {folders.map((f) => {
          const id = f.id ?? 0;
          const node = libraryFolders.byId.get(id);
          return (
            // The grid leaves the tab room above every row (as the library does): one top line.
            <div key={`d-${id}`} className='h-full min-w-0'>
              <div className='relative h-full'>
                {node ? (
                  <FolderTile
                    node={node}
                    filter={WHOLE_LIBRARY}
                    onOpen={() => openFolder(id)}
                    ratio='1/1'
                  />
                ) : (
                  <Tile
                    media={<span className='block aspect-square w-full bg-pageBg' />}
                    name={f.name ?? 'folder'}
                    onClick={mayOpenLibrary ? () => openFolder(id) : undefined}
                    lowercase
                  />
                )}
                {onRemoveFolder && id > 0 && (
                  <Close
                    size='sm'
                    aria-label={`remove ${f.name ?? 'folder'}`}
                    disabled={addDisabled}
                    onClick={() => onRemoveFolder(id)}
                    className={REMOVE}
                  />
                )}
              </div>
            </div>
          );
        })}

        {uploadingFolders.map((u) => (
          <Tile
            key={u.key}
            media={
              <span className='flex aspect-square w-full items-end bg-pageBg p-2'>
                <Progress value={u.progress} />
              </span>
            }
            name={u.name}
            lowercase
          />
        ))}

        {uploads.map((u) => (
          <UploadTile
            key={u.key}
            item={u}
            onCancel={() => onCancelUpload?.(u.key)}
            onRetry={() => onRetryUpload?.(u.key)}
            closeClassName={REMOVE}
          />
        ))}

        {onAddMedia && (
          <AddDoor
            shape='tile'
            lowercase
            // Beside cards the door takes their full height; alone, a square.
            className={
              media.length +
                files.length +
                folders.length +
                uploadingFolders.length +
                uploads.length >
              0
                ? 'h-full min-h-32 w-full'
                : 'aspect-square w-full'
            }
            disabled={addDisabled}
            onClick={onAddMedia}
          >
            library
          </AddDoor>
        )}
      </Tiles>
      {viewing && (
        <TaskFileViewer taskId={taskId} file={viewing} onClose={() => setViewingId(null)} />
      )}
      <DxfQuickViewModal
        url={dxfOpen ? dxfOpen.downloadUrl || dxfOpen.url || null : null}
        fileName={dxfOpen?.fileName ?? undefined}
        onClose={() => setDxfOpen(null)}
      />
      {quick && <FileQuickView file={quick} onClose={() => setQuick(null)} />}
    </div>
  );
}
