import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  type Block,
  collectFileRefIds,
  collectPictures,
  MarkdownDoc,
  parse,
} from 'components/shared/markdown/doc';
import { MarkdownRefsProvider, type MarkdownRefs } from 'components/shared/markdown/refs';
import { cn } from 'lib/utility';
import { FileRefImage, FileRefsProvider, FileRefTile, FolderRefTile } from './file-refs';
import { NoteImage, NotePicturesProvider, useNotePictures } from './note-pictures';

/**
 * РАЗМЕТКА ЗАМЕТКИ В АДМИНКЕ — сам разметчик живёт в `ui/markdown/doc.tsx`.
 *
 * Здесь остаётся ровно то, чего у публичной страницы присланной ссылки нет и быть не может:
 * доступ к библиотеке. Три места (`ui/markdown/refs.tsx`) получают админскую реализацию —
 * картинка файла по свежей подписи, внутренняя ссылка навигацией spa, ряд снимков с увеличением,
 * — и два провайдера, которые их кормят. Всё остальное (заголовки, списки, таблицы, код,
 * галерея) у обеих площадок одно и то же, и второго разметчика ради этого не заводится.
 *
 * ПОЧЕМУ РАЗБОР ЗДЕСЬ, А НЕ ВНУТРИ `MarkdownDoc`: по разобранному документу собираются номера
 * файлов (один запрос на весь текст вместо хука на каждую картинку) и ряд снимков. Разбирать
 * дважды значило бы платить вторым проходом на каждую перерисовку — потолок заметки 512 КиБ.
 */

/** Ссылка внутрь админки — навигацией spa, без перезагрузки (или в новой вкладке, см. `linksInNewTab`). */
function AdminLink({
  href,
  label,
  inPlate,
  newTab,
}: {
  href: string;
  label: string;
  inPlate?: boolean;
  newTab?: boolean;
}) {
  return (
    <Link
      to={href}
      {...(newTab ? { target: '_blank', rel: 'noopener' } : {})}
      className={`text-highlightColor underline${inPlate ? ' normal-case' : ''}`}
    >
      {label || href}
    </Link>
  );
}

/** Картинка файла библиотеки: нажатие открывает увеличенный вид — тот же, что в медиатеке. */
function AdminFileImage({
  id,
  label,
  pictureKey,
  newTab,
}: {
  id: number;
  label: string;
  pictureKey: string;
  newTab?: boolean;
}) {
  const { openAt } = useNotePictures();
  return <FileRefImage id={id} label={label} onZoom={() => openAt(pictureKey)} newTab={newTab} />;
}

// Реализация постоянна между перерисовками: контекст со свежим объектом на каждый рендер
// перерисовывал бы весь документ на каждое нажатие клавиши в редакторе.
const ADMIN_REFS: MarkdownRefs = {
  internalLink: (href, label, opts) => (
    <AdminLink href={href} label={label} inPlate={opts?.inPlate} />
  ),
  fileImage: (id, label, pictureKey) => (
    <AdminFileImage id={id} label={label} pictureKey={pictureKey} />
  ),
  fileTile: (id, label) => <FileRefTile id={id} label={label} />,
  folderTile: (id, label) => <FolderRefTile id={id} label={label} />,
  externalImage: ({ src, label, pictureKey, fallback }) => (
    <NoteImage src={src} label={label} pictureKey={pictureKey} fallback={fallback} />
  ),
};

const ADMIN_REFS_NEW_TAB: MarkdownRefs = {
  ...ADMIN_REFS,
  internalLink: (href, label, opts) => (
    <AdminLink href={href} label={label} inPlate={opts?.inPlate} newTab />
  ),
  // Картинка файла, которую показать нечем, рисуется плашкой со ссылкой на карточку файла, —
  // и эта ссылка тоже новой вкладкой.
  fileImage: (id, label, pictureKey) => (
    <AdminFileImage id={id} label={label} pictureKey={pictureKey} newTab />
  ),
  fileTile: (id, label) => <FileRefTile id={id} label={label} newTab />,
};

/**
 * Доступ к библиотеке для куска разметки: файлы документа одним запросом, ряд снимков и
 * админские ссылки. Тем же зонтом накрыт визуальный редактор — картинка и плитка файла
 * в правке те же, что в показе.
 */
export function MarkdownRefsScope({
  source,
  blocks: parsed,
  linksInNewTab,
  children,
}: {
  source: string;
  blocks?: Block[];
  linksInNewTab?: boolean;
  children: ReactNode;
}) {
  const blocks = useMemo(() => parsed ?? parse(source), [parsed, source]);
  const idsKey = collectFileRefIds(blocks).join(',');
  const refIds = useMemo(() => (idsKey ? idsKey.split(',').map(Number) : []), [idsKey]);
  const pictures = useMemo(() => collectPictures(blocks), [blocks]);
  return (
    <FileRefsProvider ids={refIds}>
      <NotePicturesProvider pictures={pictures}>
        <MarkdownRefsProvider value={linksInNewTab ? ADMIN_REFS_NEW_TAB : ADMIN_REFS}>
          {children}
        </MarkdownRefsProvider>
      </NotePicturesProvider>
    </FileRefsProvider>
  );
}

export function MarkdownView({
  source,
  className,
  linksInNewTab,
}: {
  source: string;
  className?: string;
  /**
   * Внутренние ссылки (`/files/12`) открываются новой вкладкой, как и внешние. Нужно там, где
   * текст — часть другой карточки (описание задачи): уход spa-навигацией уводит с неё, а в
   * режиме предпросмотра ещё и теряет несохранённый черновик.
   */
  linksInNewTab?: boolean;
}) {
  // Разбор — единственная дорогая операция на экране чтения (потолок заметки 512 КиБ), и она
  // не имеет права повторяться из-за перерисовки соседнего баннера.
  const blocks = useMemo(() => parse(source), [source]);
  return (
    <MarkdownRefsScope source={source} blocks={blocks} linksInNewTab={linksInNewTab}>
      <MarkdownDoc
        blocks={blocks}
        className={cn(
          '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:whitespace-pre',
          '[&_pre]:font-family-mono [&_pre]:text-textBaseSize',
          className,
        )}
      />
    </MarkdownRefsScope>
  );
}
