import type { LibraryFile } from 'api/proto-http/admin';
import { usePeopleDirectory } from 'components/people/directory';
import { PersonAvatar } from 'components/people/person';
import type { ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Pill, Text } from 'ui';
import { ACCESS_LEVEL_BADGE, asAccessLevel } from '../api/accessService';
import { extensionOf, formatBytes, kindWord, previewExpected, stemOf } from '../utils/format';
import { noteSnapshot } from '../utils/note-snapshot';
import { isMarkdownNote } from '../utils/reader-find';

/**
 * У ФАЙЛА ЕСТЬ ПУТЬ ПРОСМОТРА ИЛИ ЕГО НЕТ — и решает это одно правило на весь раздел.
 *
 * Заметку показывает свой экран (`text/markdown` сервер сознательно не отдаёт inline, поэтому
 * `url` у неё пуст и без этой ветки заметка выглядела бы файлом без просмотра). Всем остальным
 * просмотр даёт `url`: у svg и html его нет намеренно — браузер выполнил бы их на origin
 * бакета, — и обещать «посмотреть» там нельзя.
 *
 * Экспортируется, потому что то же правило нужно вызывающей стороне: она пишет САМО открытие
 * (новая вкладка или маршрут заметки), а плитка — подпись и мишень. Две копии условия
 * разошлись бы молча: подпись обещала бы «view», а щелчок открывал карточку.
 *
 * ⚠ «ОДНО ПРАВИЛО» ВЕРНО НА ТРИ ЧЕТВЕРТИ, И МЕСТ ТРИ, А НЕ ДВА. Здесь решается, ЕСТЬ ЛИ путь;
 * замыкание `tile()` в `files/page.tsx` пере-излагает те же два слагаемых, чтобы по нему
 * пойти; подвал карточки файла (`file-card-modal.tsx`) несёт свою пару органов
 * («open» / «open the note») с той же развилкой в третий раз. Любой НОВЫЙ путь просмотра —
 * например, вьюер выкроек — обязан менять все три ВМЕСТЕ.
 */
export function hasViewPath(file: LibraryFile): boolean {
  const name = file.fileName ?? '';
  return isMarkdownNote(name, file.contentType ?? undefined) || !!file.url;
}

/**
 * ПОЛОСА ИНВЕРТИРУЕТСЯ ЦЕЛИКОМ, ВКЛЮЧАЯ БЕЙДЖИ.
 *
 * Тон `ink` («restricted») — это чернильные рамка и текст, а инвертированный подвал чернильный
 * фоном: бейдж пропадал на наведении целиком, и «файл виден не всем» читалось как «виден всем».
 * Цветные (`no topic`, `by link`) выживали, но оставались на чёрной полосе вторым цветовым
 * языком — полоса, инвертированная наполовину, читается как сбой отрисовки, а не как состояние.
 *
 * Поэтому на наведении бейджи печатаются фоном плитки, а смысл остаётся при СЛОВЕ: «restricted»
 * и «no topic» названы, а не только раскрашены. В покое тон возвращается — инверсия это
 * состояние, а не новая палитра.
 */
const PILL_INVERTS = 'group-hover/foot:border-bgColor group-hover/foot:text-bgColor';

/**
 * Плитка холста.
 *
 * `div`, а не `Tile`: внутри живут собственные кнопки (выбор, «построить заново»), а кнопка
 * внутри кнопки — невалидная разметка, которую браузер разбирает по-своему и разносит сетку.
 * По той же причине выделение рисуется `outline`, а не вторым пикселем рамки: `border-2`
 * менял бы ширину плитки, а высота кадра считается от неё — ряд дёргался бы на каждом щелчке.
 *
 * ДВЕ ПОЛОВИНЫ, А НЕ ОДНА КНОПКА. Кадр смотрит файл, подвал открывает сведения: до этого
 * плитка умела ровно одно — открыть карточку, — и посмотреть сам файл можно было только через
 * неё. Обе половины — обычные мишени, ничего не спрятано за наведением: на сенсоре наведения
 * нет, а «скрытый путь» здесь означал бы, что просмотра нет вовсе.
 *
 * Подвал становится кнопкой ТОЛЬКО там, где второй путь действительно предложен (`onView`).
 * У вложений карточки задачи его нет — там плитка отдаёт файл ОДНИМ жестом, и вторая кнопка
 * с тем же самым действием удвоила бы число остановок табуляции, не добавив ни одного пути.
 */
export function FileTile({
  file,
  selected,
  selectable,
  onToggleSelect,
  onDetails,
  onView,
  onPreviewError,
  hideTopic,
  children,
}: {
  file: LibraryFile;
  selected?: boolean;
  /** Выбор доступен вообще (сам режим), независимо от того, выбран ли этот файл. */
  selectable?: boolean;
  onToggleSelect?: () => void;
  /** Открыть карточку файла. Единственное действие плитки там, где `onView` не передан. */
  onDetails: () => void;
  /**
   * Показать САМ файл. Не передаётся — плитка остаётся односоставной (вложения задачи).
   * Зовётся только когда путь просмотра есть (`hasViewPath`): у .zip без ссылки кадр честно
   * открывает карточку и подписан «details», потому что показывать там нечего.
   */
  onView?: () => void;
  /**
   * Превью не открылось. Почти всегда это протухшая presigned-ссылка, а не порча файла.
   * Отдаётся именно адрес: перепрашивать выдачу можно один раз на адрес, иначе по-настоящему
   * битый объект гоняет её по кругу.
   */
  onPreviewError?: (url: string) => void;
  /** Без пометки «no topic»: она для разбора библиотеки, на вложениях задачи не нужна. */
  hideTopic?: boolean;
  /** Досыл под подвал плитки — кнопка «построить заново» у состояния «превью не вышло». */
  children?: ReactNode;
}) {
  const name = file.fileName ?? '';
  const ext = extensionOf(name);
  // Строка-имя, а не id: она переживает аккаунт, и «чьи это файлы» на глаз отвечается и для
  // ушедшего из команды человека.
  const uploader = file.uploadedBy ?? '';
  const { who } = usePeopleDirectory();
  const uploaderWord = uploader ? who(uploader).label : '';
  const noTopics = !hideTopic && !(file.topics ?? []).length;
  // «Не вышло» против «не бывает». У картинки и pdf превью строит браузер, значит пустое
  // превью у такого типа — сбой отрисовки; у .zip первой страницы не существует, и подпись
  // «не вышло» на нём была бы обещанием, которое никто не сможет выполнить.
  const failed = !file.previewUrl && previewExpected(file.contentType ?? undefined, name);
  /** Access is visible because restricted files never reach an unauthorized grid. */
  const level = asAccessLevel(file.accessLevel ?? undefined);
  const badge = level ? ACCESS_LEVEL_BADGE[level] : undefined;
  /**
   * Выдержка заметки вместо кадра. Пустая у `.md`, залитого ФАЙЛОМ, а не набранного в
   * редакторе: сервер не читает содержимое на пути загрузки, и колонка дозаполнится первым
   * сохранением через экран заметки. Пустая строка здесь и означает «показывай расширение»,
   * поэтому проверка на `trim`, а не на наличие поля.
   */
  const excerpt = isMarkdownNote(name, file.contentType ?? undefined)
    ? (file.contentExcerpt ?? '').trim()
    : '';
  const note = excerpt ? noteSnapshot(excerpt) : null;
  const kind = kindWord(file.contentType ?? undefined, name);

  // Разделена ли плитка надвое. Не «есть ли у файла превью» и не «можно ли его посмотреть»:
  // это вопрос к ЭКРАНУ — предлагает ли он второй путь вообще.
  const split = !!onView;
  const viewable = split && hasViewPath(file);
  // ПОДПИСЬ НЕ ОБЕЩАЕТ БОЛЬШЕ, ЧЕМ СДЕЛАЕТ ЩЕЛЧОК. У файла без пути просмотра кадр открывает
  // карточку — и говорит «details», а не «view».
  const frameWord = viewable ? 'view' : 'details';
  // «details OF имя», а не «details имя»: обе половины называются одинаково ровно тогда, когда
  // делают одно и то же, и разночтение в предлоге читалось бы как разные действия.
  const frameLabel = split
    ? `${viewable ? `view ${name}` : `details of ${name}`}${
        uploader ? ` · uploaded by ${uploaderWord}` : ''
      }`
    : uploader
      ? `${name} · uploaded by ${uploaderWord}`
      : name;

  // Тело подвала одно на обе раскладки: кнопкой он становится или остаётся `div`, но читается
  // одинаково. Две копии этой разметки разошлись бы на первой же правке.
  const foot = (
    <>
      {/* Имя БЕЗ расширения: оно уже стоит бейджем, а «.pdf» в конце каждого второго имени
          съедает ровно те символы, которыми одна раскладка отличается от другой. */}
      <Text
        size='micro'
        component='span'
        className={cn('truncate font-bold uppercase', split && 'group-hover/foot:text-bgColor')}
      >
        {stemOf(name)}
      </Text>
      <span className='flex min-w-0 flex-wrap items-center gap-1.5'>
        <Text
          size='micro'
          variant='label'
          component='span'
          className={cn('flex-none tabular-nums', split && 'group-hover/foot:text-bgColor')}
        >
          {formatBytes(Number(file.sizeBytes ?? 0))}
        </Text>
        {noTopics && (
          <Pill tone='warn' className={cn('flex-none', split && PILL_INVERTS)}>
            no topic
          </Pill>
        )}
        {/* Слово, цвет и подсказка — из ACCESS_LEVEL_BADGE: тот же бейдж стоит на витрине
            открытого и в шапке блока доступа, и три вписанных строками копии расходились бы
            молча. */}
        {!!badge && (
          <Pill
            tone={badge.tone}
            className={cn('flex-none', split && PILL_INVERTS)}
            title={badge.title}
          >
            {badge.label}
          </Pill>
        )}
      </span>
    </>
  );

  return (
    <div
      className={cn(
        'group relative flex h-full min-w-0 flex-col border border-borderColor bg-bgColor',
        selected && 'outline outline-2 -outline-offset-2 outline-textColor',
      )}
    >
      {/* ИНИЦИАЛЫ ЗАГРУЗИВШЕГО ДЕЛЯТ УГОЛ С ЧЕКБОКСОМ, и в споре чекбокс выигрывает: отметка
          выбора — действие, инициалы — справка, а два глифа в одной точке читаются как один
          сломанный. Поэтому инициалы гаснут ровно тогда, когда чекбокс проявляется: на
          наведении, на фокусе внутри плитки и на выбранной плитке. Решается здесь, в
          примитиве плитки, а не на холсте — иначе каждый следующий экран решал бы заново. */}
      {uploader && (
        <span
          // `aria-hidden`, потому что это ГЛИФ, а не текст: без него скринридер читает
          // болтающиеся посреди плитки две буквы «АЛ». Имя загрузившего целиком уезжает в
          // `aria-label` кнопки ниже — там оно стоит рядом с именем файла, к которому
          // относится.
          aria-hidden
          className={cn(
            'pointer-events-none absolute left-1 top-1 z-10 transition-opacity',
            selectable && 'group-hover:opacity-0 group-focus-within:opacity-0',
            selected && 'opacity-0',
          )}
        >
          <PersonAvatar handle={uploader} size={16} />
        </span>
      )}

      {selectable && (
        <button
          type='button'
          aria-pressed={!!selected}
          aria-label={selected ? `remove ${name} from the selection` : `select ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.();
          }}
          className={cn(
            // z-20 — локальный стек ПЛИТКИ, а не слой страницы: поднимает отметку над кадром
            // внутри одной карточки.
            'absolute left-1 top-1 z-20 flex size-3.5 min-w-0 max-w-full items-center justify-center border transition-opacity',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor',
            selected
              ? 'border-textColor bg-textColor text-bgColor opacity-100'
              : 'border-borderColor bg-bgColor opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
          )}
        >
          {selected && <span className='text-nano leading-none'>✓</span>}
        </button>
      )}

      <button
        type='button'
        onClick={viewable ? onView : onDetails}
        // Имя загрузившего дописано к подсказке и к имени самой плитки, а не повешено на
        // инициалы: у инициалов `pointer-events-none` (иначе прозрачный кружок съедал бы клик
        // по углу превью), своей подсказки у них быть не может — а «кто такой AL» спрашивают
        // ровно на наведении.
        title={uploader ? `${name}\nuploaded by ${uploaderWord}` : name}
        aria-label={frameLabel}
        // `min-w-0 max-w-full` — ЛОВУШКА ПРИМИТИВА, а не украшение: `button` меряется по
        // содержимому, вылезает за колонку грида и ложится поверх соседней плитки, а `truncate`
        // внутри неё при этом молчит — обрезать нечего, разъехалась сама коробка.
        className='group/frame relative block w-full min-w-0 max-w-full cursor-pointer overflow-hidden bg-pageBg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-textColor'
      >
        {file.previewUrl ? (
          <img
            src={file.previewUrl}
            alt=''
            loading='lazy'
            onError={() => onPreviewError?.(file.previewUrl ?? '')}
            className='aspect-square w-full object-contain'
          />
        ) : note ? (
          // СНИМОК НАЧАЛА ЗАМЕТКИ, а не глиф «MD» на всех заметках сразу: заголовок, первая
          // картинка, текст — как страница, срезанная по кадру. Рисуется из выдержки, поэтому
          // у старых заметок он есть сразу, без перестройки. Низ гаснет маской, а не
          // заливкой: под ним фон плитки, какой бы он ни был.
          <span className='flex aspect-square w-full flex-col justify-start gap-1 overflow-hidden bg-bgColor p-2 text-left [mask-image:linear-gradient(to_bottom,black_70%,transparent)]'>
            {note.heading && (
              <Text size='micro' component='span' className='line-clamp-2 break-words uppercase'>
                {note.heading}
              </Text>
            )}
            {note.image && (
              <img
                src={note.image}
                alt=''
                loading='lazy'
                className='aspect-[16/9] w-full flex-none object-cover'
              />
            )}
            {note.body && (
              <Text size='nano' variant='label' component='span' className='block break-words'>
                {note.body}
              </Text>
            )}
          </span>
        ) : (
          // ЗАКОНЧЕННОЕ СОСТОЯНИЕ, А НЕ ЗАГРУЗКА. У .zip и .step первой страницы не
          // существует — спиннера здесь не будет никогда, иначе плитка вечно выглядит
          // недогруженной.
          <span className='flex aspect-square w-full flex-col items-center justify-center gap-0.5'>
            {/* 12px жирным, а не `size='stat'`: stat — кегль стат-ячейки (16px), и вне её он
                пробивает 12px-потолок DESIGN.md. Это было единственное такое место раздела. */}
            <Text component='span' className='font-bold uppercase'>
              {ext}
            </Text>
            {/* «file» под «HTML» ничего не добавляет к расширению — слово только там,
                где оно что-то говорит. */}
            {(failed || kind !== 'file') && (
              <Text size='micro' variant='label' component='span' className='uppercase'>
                {failed ? 'preview failed' : kind}
              </Text>
            )}
          </span>
        )}
        {/* ПОДПИСЬ, НАЗЫВАЮЩАЯ КУДА УЙДЁТ ЩЕЛЧОК. По центру кадра, а не полосой у нижней
            кромки, как в прототипе: там оба нижних угла свободны, а здесь в них уже стоят
            счётчик обсуждения и бейдж расширения — полоса легла бы поверх них.

            `aria-hidden` и `pointer-events-none`: доступное имя кнопки уже сказано `aria-label`,
            второй раз читать его незачем, а перехватывать собственный клик подпись не должна. */}
        {split && (
          <span
            aria-hidden
            className='pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border border-textColor bg-bgColor px-1.5 py-0.5 text-nano uppercase tracking-pill opacity-0 transition-opacity group-hover/frame:opacity-100 group-focus-visible/frame:opacity-100 motion-reduce:transition-none'
          >
            {frameWord}
          </span>
        )}
        <span className='pointer-events-none absolute inset-x-1 bottom-1 flex items-end justify-between gap-1'>
          <span />
          {/* Бейдж расширения поверх кадра: у картинки и pdf превью показывает содержимое, а
              чем файл открывать — нет. На плашке расширение уже стоит крупно, и второй раз
              бейджем оно читалось как дубль. */}
          {(file.previewUrl || note) && (
            <Text
              size='nano'
              component='span'
              className='flex-none bg-textColor px-1 uppercase text-bgColor'
            >
              {ext}
            </Text>
          )}
        </span>
      </button>

      {split ? (
        <button
          type='button'
          onClick={onDetails}
          aria-label={`details of ${name}`}
          // Мишень под палец: 34px — не украшение, а нижняя граница, на которой большой палец
          // попадает в подвал, а не в кадр над ним.
          //
          // Инверсия на наведении — единственное, чем разделённая плитка объясняет себя на
          // глаз: без неё подвал выглядит подписью, а не второй половиной.
          className='group/foot flex min-h-[34px] w-full min-w-0 max-w-full flex-col gap-0.5 overflow-hidden border-t border-hairline px-1.5 py-1 text-left hover:bg-textColor focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-textColor'
        >
          {foot}
        </button>
      ) : (
        <div className='flex min-w-0 flex-col gap-0.5 border-t border-hairline px-1.5 py-1'>
          {foot}
        </div>
      )}

      {/* ДОСЫЛ — СОСЕД ПОДВАЛА, А НЕ ЕГО СОДЕРЖИМОЕ. Внутри едет «построить заново», то есть
          кнопка, а кнопка внутри кнопки — невалидная разметка: React её отрисует, а щелчок по
          ней уйдёт и в неё, и в подвал, открыв карточку поверх начатой перестройки. */}
      {!!children && <div className='flex min-w-0 flex-col px-1.5 pb-1'>{children}</div>}
    </div>
  );
}
