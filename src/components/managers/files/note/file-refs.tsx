import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { LibraryFile } from 'api/proto-http/admin';
import {
  fileCardPath,
  fileRefId,
  InlinePlate,
  NOTE_PICTURE_FRAME,
  NOTE_PICTURE_IMAGE,
} from 'components/shared/markdown/refs';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { makeFilter } from 'components/managers/library/api/types';
import { FolderTile } from 'components/managers/library/browser/folders';
import { useLibraryFolders } from 'components/managers/library/hooks/useLibraryFolders';
import { folderLinkPath } from 'components/shared/markdown/refs';
import { SECTION } from 'constants/routes';
import { workspacePath } from 'lib/host';
import { Button, Media, Placeholder, Tile } from 'ui';
import { filesService } from '../api/filesService';
import { errorStatus } from '../api/rpc-error';
import { filesKeys } from '../hooks/useFiles';
import { extensionOf } from '../utils/format';
import { FileQuickView } from './file-quick-view';

/**
 * ССЫЛКИ НА ФАЙЛ БИБЛИОТЕКИ ВНУТРИ ТЕКСТА ЗАМЕТКИ.
 *
 * ── ПОЧЕМУ В ТЕКСТЕ ЛЕЖИТ АДРЕС КАРТОЧКИ, А НЕ ПОДПИСАННАЯ ССЫЛКА ───────────────────────────
 *
 * `url` и `preview_url` у файла — presigned, они живут часы. Заметка живёт годами, и её текст
 * ПЕРЕЖИВАЕТ любую подпись: вставить сюда `https://bucket…?X-Amz-Expires=21600` значило бы
 * записать в документ ссылку, которая протухнет к вечеру, а на следующий день будет выглядеть
 * как «файл пропал». Поэтому в тексте стоит `/files/{id}` — адрес КАРТОЧКИ, то есть имя, а не
 * ключ доступа. Свежая подпись добывается при каждом открытии заметки и нигде не сохраняется.
 *
 * Побочное следствие того же решения: текст заметки, утёкший наружу (скопирован в чат,
 * выгружен `.md`), не несёт в себе доступа к самим файлам — только номера.
 *
 * ── ОДНО МЕСТО РЕЗОЛВА ──────────────────────────────────────────────────────────────────────
 *
 * Хук на каждый `<img>` в глубине разметки означал бы N независимых запросов, каждый со своим
 * жизненным циклом, — и заметку с десятком снимков было бы видно по сетевой панели. Здесь адреса
 * собираются ОДИН РАЗ по разобранному документу, спрашиваются одним `useQueries` (параллельно, а
 * не водопадом) и раздаются через контекст. Повторная ссылка на тот же файл запроса не добавляет:
 * список номеров уникален по построению.
 */

/**
 * АДРЕС ФАЙЛА, РАЗБОР ССЫЛКИ И ПЛАШКА ПЕРЕЕХАЛИ В `ui/markdown/refs.tsx`, здесь — РЕЭКСПОРТ.
 *
 * Причина переезда: тем же разбором адреса и той же плашкой пользуется публичная страница
 * присланной ссылки (`/f/:token`), а ей из `managers/**` нельзя импортировать ничего — оттуда
 * тянется `api/api.ts`, который прикладывает админский JWT, ничего не спрашивая. Реэкспорт
 * оставлен, чтобы здешние потребители не переписывали импорты ради переезда: у обеих площадок
 * это ОДНА функция, а не две одинаковые.
 */
export { fileCardPath, fileRefId, InlinePlate, NOTE_PICTURE_FRAME, NOTE_PICTURE_IMAGE };

export type FileRefState =
  | { kind: 'loading' }
  /** 404 — файла больше нет. Не «ошибка сети»: об этом надо сказать словами. */
  | { kind: 'gone' }
  | { kind: 'error' }
  | { kind: 'ok'; file: LibraryFile };

const FileRefsContext = createContext<ReadonlyMap<number, FileRefState>>(new Map());

export function FileRefsProvider({ ids, children }: { ids: number[]; children: ReactNode }) {
  const map = useQueries({
    queries: ids.map((id) => ({
      queryKey: filesKeys.file(id),
      queryFn: () => filesService.getFile(id),
      // НОЛЬ, А НЕ ПОЛЧАСА, КАК У СЕТКИ. Ответ несёт подписанные адреса, и кэш здесь — это не
      // экономия запроса, а обещание показать картинку по вчерашней подписи. Открыли заметку —
      // спросили заново; лежащие в кэше данные при этом показываются сразу, поэтому «заново»
      // человек видит как отсутствие мигания, а не как загрузку.
      staleTime: 0,
      // 404 повторять незачем: удалённый файл не появится со второй попытки, а пара лишних
      // запросов на каждую мёртвую ссылку в старой заметке — это заметная пачка.
      retry: (count: number, e: unknown) => errorStatus(e) !== 404 && count < 1,
    })),
    combine: (results) => {
      const out = new Map<number, FileRefState>();
      results.forEach((r, i) => {
        const id = ids[i];
        if (r.isPending) out.set(id, { kind: 'loading' });
        else if (r.isError)
          out.set(id, errorStatus(r.error) === 404 ? { kind: 'gone' } : { kind: 'error' });
        // Ответ без файла — тот же смысл, что и 404: показывать нечего, и молчать об этом нельзя.
        else out.set(id, r.data?.file ? { kind: 'ok', file: r.data.file } : { kind: 'gone' });
      });
      return out;
    },
  });

  return <FileRefsContext.Provider value={map}>{children}</FileRefsContext.Provider>;
}

/** Разобранные файлы всего документа — тем, кто собирает из них ряд снимков, а не рисует один. */
export function useFileRefs(): ReadonlyMap<number, FileRefState> {
  return useContext(FileRefsContext);
}

/**
 * Чем показать этот файл на СЦЕНЕ просмотрщика: первый кандидат или ничего.
 *
 * Тот же список, что и в тексте, и это не совпадение: снимок, который в тексте не показался,
 * нечем показать и в увеличенном виде — а место в ряду он бы занял.
 */
export function fileRefImageSrc(state: FileRefState | undefined): string {
  return state?.kind === 'ok' ? imageCandidates(state.file)[0] ?? '' : '';
}

/** Схема проверяется ВСЕГДА, даже для адреса из ответа своего же бэкенда: `src` и `href` — это
 * место, где `javascript:`/`data:` перестают быть текстом. Проверка стоит копейку, а её
 * отсутствие однажды становится дырой через чужую (или подменённую) выдачу. */
function httpUrl(u: string | undefined): string {
  return u && /^https?:\/\//i.test(u) ? u : '';
}

/**
 * Чем можно показать этот файл прямо в тексте, по порядку попыток.
 *
 * ПУСТОЙ `url` — ЭТО ОТВЕТ СЕРВЕРА, А НЕ ПРОБЕЛ В ДАННЫХ. Сервер сознательно не выдаёт адрес
 * просмотра тому, что исполнилось бы на его origin (svg, html): такой файл ездит только
 * `download_url`. Клиент не заводит своего списка «безопасных типов» — он читает решение
 * сервера. Нет `url` — значит показывать нечего, и на месте картинки встаёт плашка-ссылка.
 *
 * Порядок внутри: сам снимок, потом миниатюра. Миниатюра — 512 px по длинной стороне (её рисует
 * браузер при загрузке), и растянутая на ширину заметки она мыльная; для не-картинки (pdf) она
 * наоборот единственное, что вообще можно показать, — сам файл в `<img>` не декодируется.
 */
function imageCandidates(f: LibraryFile | undefined): string[] {
  const url = httpUrl(f?.url);
  if (!f || !url) return [];
  const out: string[] = [];
  if ((f.contentType ?? '').startsWith('image/')) out.push(url);
  const preview = httpUrl(f.previewUrl);
  if (preview && !out.includes(preview)) out.push(preview);
  return out;
}

/**
 * Есть ли чем показать этот файл ПРЯМО В ТЕКСТЕ. Тот же список кандидатов, что и у самой
 * картинки, — и это не удобство, а условие: пикер, помечающий файл «превью нет», обязан судить
 * ровно тем же правилом, каким потом решает разметчик, иначе метка врёт в одну из сторон.
 */
export function canShowInText(f: LibraryFile | undefined): boolean {
  return imageCandidates(f).length > 0;
}

/**
 * Картинка `![подпись](/files/{id})`.
 *
 * Четыре исхода, и ни один из них не «пустое место»: пока читают — «загружается», нет файла —
 * слова про это, показывать нечем — плашка-ссылка, показать можно — сам снимок, кликом ведущий
 * на карточку. Битый значок `<img>` не годится ни в одном: он одинаково выглядит и когда файл
 * удалён, и когда подпись протухла, и когда браузер не умеет этот формат.
 */
export function FileRefImage({
  id,
  label,
  onZoom,
  newTab,
}: {
  id: number;
  label: string;
  /** Открыть увеличенный вид. Нет — снимок по-прежнему ведёт на карточку файла. */
  onZoom?: () => void;
  /** Ссылки на карточку файла — новой вкладкой (текст живёт внутри другой карточки). */
  newTab?: boolean;
}) {
  // Вне разметчика (визуальный редактор) карты документа нет — файл читается сам, как у плитки.
  const state = useTileFile(id);
  const tab = newTab ? { target: '_blank', rel: 'noopener' } : {};
  const file = state.kind === 'ok' ? state.file : undefined;
  const name = label || file?.fileName || `file ${id}`;
  const candidates = imageCandidates(file);
  const signature = candidates.join('|');

  // Какую попытку показываем. Сбрасывается на первую, когда приезжают СВЕЖИЕ адреса: иначе
  // заметка, один раз наткнувшаяся на протухшую подпись, так и осталась бы с плашкой до
  // перезагрузки вкладки.
  const [tried, setTried] = useState(0);
  useEffect(() => setTried(0), [signature]);
  const [viewing, setViewing] = useState(false);

  if (state.kind === 'loading') return <InlinePlate>picture · reading…</InlinePlate>;

  if (state.kind === 'gone') {
    return (
      <InlinePlate tone='error'>
        the file is gone
        <span className='normal-case tracking-normal'>{name}</span>
      </InlinePlate>
    );
  }

  if (state.kind === 'error') {
    return (
      <InlinePlate>
        the picture didn't read
        <Link {...tab} to={fileCardPath(id)} className='text-highlightColor underline normal-case'>
          {name}
        </Link>
      </InlinePlate>
    );
  }

  const src = candidates[tried];
  if (!src) {
    return (
      <InlinePlate>
        {/* Причина названа: «не показывается» без причины читается как поломка, а это решение
            сервера — такой файл отдают только скачиванием. */}
        {candidates.length ? "the picture didn't open" : 'this file is not shown inside the text'}
        <Link {...tab} to={fileCardPath(id)} className='text-highlightColor underline normal-case'>
          {name}
        </Link>
      </InlinePlate>
    );
  }

  const picture = (
    <img
      src={src}
      alt={name}
      loading='lazy'
      // Следующий адрес из списка, а если их больше нет — плашка. Сюда попадают и протухшая
      // подпись, и формат, который браузер не декодирует (tiff, heic): и то и другое иначе
      // осталось бы битым значком.
      onError={() => setTried((t) => t + 1)}
      className={NOTE_PICTURE_IMAGE}
    />
  );

  // НАЖАТИЕ ОТКРЫВАЕТ УВЕЛИЧЕННЫЙ ВИД, а дорога на карточку файла переехала в кнопку внутри
  // него: разглядывать снимок — то, ради чего на него нажимают, а уход со страницы посреди
  // чтения заметки был для этого жеста слишком крупным ответом. Без увеличенного вида документа
  // (визуальный редактор) — квик вью файла поверх страницы, не новая вкладка (владелец 18.12).
  return (
    <>
      <Button
        variant='surface'
        fixedGeometry
        onClick={onZoom ?? (() => setViewing(true))}
        title={onZoom ? `${name} — enlarge` : name}
        className={`${NOTE_PICTURE_FRAME} cursor-zoom-in`}
      >
        {picture}
      </Button>
      {viewing && file && <FileQuickView file={file} onClose={() => setViewing(false)} />}
    </>
  );
}

/**
 * Файл плитки: из карты документа, а вне её (комментарий, редактор) — своим запросом с тем же
 * ключом кэша, так что повтор того же файла второго запроса не заводит.
 */
function useTileFile(id: number): FileRefState {
  const fromDoc = useContext(FileRefsContext).get(id);
  const q = useQuery({
    queryKey: filesKeys.file(id),
    queryFn: () => filesService.getFile(id),
    enabled: !fromDoc,
    staleTime: 0,
    retry: (count: number, e: unknown) => errorStatus(e) !== 404 && count < 1,
  });
  if (fromDoc) return fromDoc;
  if (q.isPending) return { kind: 'loading' };
  if (q.isError) return errorStatus(q.error) === 404 ? { kind: 'gone' } : { kind: 'error' };
  return q.data?.file ? { kind: 'ok', file: q.data.file } : { kind: 'gone' };
}

/**
 * Файл для визуального редактора (`renderFileTile`): нажатие — квик вью поверх, черновик цел.
 * Картинка `![имя](/files/N)` — самой картинкой, как в показе; «as file» — плиткой (владелец 18.12).
 */
export const renderFileTile = (id: number, label: string, picture?: boolean) =>
  picture ? (
    <FileRefImage id={id} label={label} newTab />
  ) : (
    <FileRefTile id={id} label={label} newTab />
  );

const WHOLE_LIBRARY = makeFilter();

/**
 * Папка `[имя](/files?folder=N)` в тексте — та же плитка с коллажем, что у папок на задаче, шириной
 * плитки файла (128 px). Нажатие открывает папку в библиотеке новой вкладкой: черновик цел.
 * Без права на библиотеку или пока список папок едет — плитка с одним именем.
 */
export function FolderRefTile({ id, label }: { id: number; label: string }) {
  const { canRead } = usePermissions();
  const mayOpen = canRead(SECTION.files);
  const folders = useLibraryFolders(WHOLE_LIBRARY, { enabled: mayOpen });
  const node = folders.byId.get(id);
  const open = () => {
    if (mayOpen) window.open(workspacePath(folderLinkPath(id)), '_blank', 'noopener,noreferrer');
  };
  return (
    <span className='my-1 inline-block w-32 align-top'>
      {node ? (
        <FolderTile node={node} filter={WHOLE_LIBRARY} onOpen={open} />
      ) : (
        <Tile
          media={<span className='block aspect-square w-full bg-pageBg' />}
          name={label || 'folder'}
          title={label || 'folder'}
          onClick={mayOpen ? open : undefined}
          captionAs='span'
          lowercase
        />
      )}
    </span>
  );
}

/** Плитка папки для визуального редактора. */
export const renderFolderTile = (id: number, label: string) => (
  <FolderRefTile id={id} label={label} />
);

/** Кадр плитки — тот же 4:5, что у сетки библиотеки (`library/components/item-thumb.tsx`). */
const TILE_RATIO = '4/5';

/**
 * Файл `[имя](/files/{id})` в тексте — плитка библиотеки одного размера (128 px, макет
 * P16oCCixaj4hg7FmgWYAoU): картинка — миниатюрой, pdf — первой страницей, у остального — превью
 * библиотеки, а нет его — расширение на штриховке. Имя под кадром. Нажатие — квик вью файла.
 */
export function FileRefTile({
  id,
  label,
  newTab,
}: {
  id: number;
  label: string;
  newTab?: boolean;
}) {
  const state = useTileFile(id);
  const navigate = useNavigate();
  const file = state.kind === 'ok' ? state.file : undefined;
  const name = label || file?.fileName || 'file';
  const isImage = (file?.contentType ?? '').startsWith('image/');
  const src = httpUrl(file?.previewUrl) || (isImage ? httpUrl(file?.url) : '');
  const [broken, setBroken] = useState('');
  const [viewing, setViewing] = useState(false);
  const open = () => {
    // Любой файл — квик вью поверх страницы, не новая вкладка (владелец 18.12). Карточка — только
    // когда файл не прочитан и показывать нечего.
    if (file) return setViewing(true);
    const to = fileCardPath(id);
    if (newTab) window.open(workspacePath(to), '_blank', 'noopener');
    else navigate(to);
  };
  const plate = (word: string, tone?: 'error') => (
    <Placeholder label={word} tone={tone} className='w-full' style={{ aspectRatio: TILE_RATIO }} />
  );
  const media =
    state.kind === 'loading' ? (
      plate('')
    ) : state.kind === 'gone' ? (
      plate('gone', 'error')
    ) : src && broken !== src ? (
      <span onErrorCapture={() => setBroken(src)} className='block'>
        <Media src={src} type='image' alt={name} aspectRatio={TILE_RATIO} fit='contain' />
      </span>
    ) : (
      plate(extensionOf(file?.fileName || name) || 'file')
    );
  return (
    <span className='my-1 inline-block w-32 align-top'>
      <Tile
        media={<span className='relative block w-full bg-pageBg'>{media}</span>}
        name={name}
        title={name}
        tone={state.kind === 'gone' ? 'error' : undefined}
        onClick={open}
        captionAs='span'
        lowercase
      />
      {viewing && file && <FileQuickView file={file} onClose={() => setViewing(false)} />}
    </span>
  );
}
