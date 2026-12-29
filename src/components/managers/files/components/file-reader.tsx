import { ZoomControls } from 'components/shared/zoom-controls';
import { ViewerShell } from './viewer-shell';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import { Button, Input, Text, Toolbar, ToolbarSpacer, EmptyCell, Close, Loader } from 'ui';
import { useLibraryFile } from '../hooks/useFiles';
import { usePdfDocument } from '../hooks/usePdfDocument';
import { extensionOf } from '../utils/format';
import {
  countsByPage,
  findAcrossPages,
  isReadablePdf,
  pageForSpread,
  pageOfHit,
  stepHit,
  stepPage,
  stepZoom,
  syncHitToPages,
  visiblePages,
  ZOOM_MAX,
  ZOOM_MIN,
} from '../utils/reader-find';
import { ReaderPage, usePdfPageSize, type PageHit } from './reader-page';
import { ReaderRail } from './reader-rail';

/** Одна и та же пустая ссылка на все страницы без совпадений: подсветка пересчитывается по
 * тождеству массива, и новый пустой массив на каждый рендер гонял бы её по кругу. */
const NO_HITS: PageHit[] = [];

/**
 * Как называется сочетание для поиска НА ЭТОЙ машине.
 *
 * «⌘f» на windows — несуществующая клавиша: подпись обещает то, чего на клавиатуре нет.
 * Сам обработчик ловит и `metaKey`, и `ctrlKey`, так что различие чисто в словах.
 */
const FIND_HOTKEY = /Mac|iPhone|iPad/.test(
  (typeof navigator === 'undefined' ? '' : navigator.platform) ||
    (typeof navigator === 'undefined' ? '' : navigator.userAgent),
)
  ? '⌘f'
  : 'ctrl+f';

/**
 * Читалка pdf.
 *
 * Только pdf — и это не заглушка: `.md` открывается экраном заметки, а не здесь, и читалка про
 * тот экран ничего не знает. Всё остальное честно упирается в «не читается в браузере».
 */
// Имя с суффиксом Modal не для красоты: `FileReader` — это глобальный класс браузера, которым
// в этом же клиенте читают загружаемые файлы. Компонент с таким именем перекрыл бы его в модуле.
export function FileReaderModal({
  id,
  initialPage = 1,
  onClose,
}: {
  id: number;
  initialPage?: number;
  onClose: () => void;
}) {
  const { data, isLoading, refetch, isFetching } = useLibraryFile(id);
  const file = data?.file;
  const name = file?.fileName ?? '';
  const readable = isReadablePdf(name, file?.contentType ?? undefined);

  // Строка поиска живёт здесь, а не в сцене, ровно по одной причине: Escape.
  // Radix слушает его на документе в фазе перехвата и закрыл бы диалог раньше любого
  // обработчика внутри; единственная законная точка вмешательства — onEscapeKeyDown.
  const [findOpen, setFindOpen] = useState(false);
  // Повторный ⌘F при уже открытой строке обязан выделить запрос целиком — как в браузере.
  const [findFocus, setFindFocus] = useState(0);

  // ЧИТАЛКА ЗАБИРАЕТ ОЧЕРЕДЬ ⌘V, НО НЕ ПРИНИМАЕТ ФАЙЛЫ. Идиома стопки описана в
  // `usePasteFiles`: верхний приёмник глотает вставку целиком, даже когда сам её не берёт.
  // Без этого ⌘V поверх открытого документа открывал приёмную модалку загрузки в библиотеку —
  // поверх читалки, из которой человек её не звал.
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});

  return (
    <ViewerShell
      name={name || 'reader'}
      description='viewing a document with search over its text'
      onClose={onClose}
      onEscape={(e) => {
        if (!findOpen) return;
        e.preventDefault();
        setFindOpen(false);
      }}
      onKeyDown={(e) => {
        if (!readable) return;
        if (!(e.metaKey || e.ctrlKey)) return;
        // code, а не только key: на русской раскладке физическая F приходит как «а», и по
        // одному key ⌘F проваливался бы мимо — открывалась бы НАТИВНАЯ строка поиска
        // браузера, которая по нарисованному в canvas документу не находит ничего.
        if (e.code !== 'KeyF' && e.key.toLowerCase() !== 'f') return;
        e.preventDefault();
        setFindOpen(true);
        setFindFocus((n) => n + 1);
      }}
    >
      {isLoading ? (
        <ReaderShell name={name || 'file'}>
          <Loader />
        </ReaderShell>
      ) : !file ? (
        <ReaderShell name='file'>
          <div className='flex flex-col items-center gap-2' role='alert'>
            <Text variant='errorLabel'>Could not load the document.</Text>
            <Button
              size='sm'
              variant='secondary'
              loading={isFetching}
              onClick={() => void refetch()}
            >
              retry
            </Button>
          </div>
        </ReaderShell>
      ) : readable ? (
        <PdfStage
          initialPage={initialPage}
          name={name}
          url={file.url ?? ''}
          downloadUrl={file.downloadUrl ?? ''}
          // Срок ссылок приезжает С СЕРВЕРА, и только он даёт право написать «истекла».
          // Без него это слово было догадкой — и на файле, загруженном секунду назад,
          // догадкой заведомо ложной.
          urlsExpireAt={file.urlsExpireAt ?? null}
          refreshing={isFetching}
          onRefreshLink={() => {
            refetch();
          }}
          findOpen={findOpen}
          onFindOpenChange={setFindOpen}
          findFocus={findFocus}
        />
      ) : (
        <NotReadable name={name} downloadUrl={file.downloadUrl ?? ''} />
      )}
    </ViewerShell>
  );
}

/** Шапка с именем и «закрыть» плюс одна пустая сцена — для состояний без документа. */
function ReaderShell({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <Toolbar sticky>
        <b className='max-w-[34ch] truncate'>{name}</b>
        <ToolbarSpacer />
        <Dialog.Close asChild>
          <Close />
        </Dialog.Close>
      </Toolbar>
      <div className='flex min-h-0 flex-1 items-center justify-center border border-borderColor bg-bgColor p-block'>
        {children}
      </div>
    </>
  );
}

/** Всё, что не pdf, включая `.md`: страницы нет, показывать нечего — но забрать файл можно. */
function NotReadable({ name, downloadUrl }: { name: string; downloadUrl: string }) {
  return (
    <ReaderShell name={name}>
      <div className='flex max-w-[52ch] flex-col items-center gap-2 text-center'>
        <Text size='micro' className='uppercase'>
          this file is not readable in a browser
        </Text>
        <Text size='micro' variant='label'>
          {extensionOf(name)} — it has no page, there is nothing to show: it opens only in its own
          program.
        </Text>
        {downloadUrl && (
          <Button asChild size='sm'>
            <a href={downloadUrl}>download</a>
          </Button>
        )}
      </div>
    </ReaderShell>
  );
}

function PdfStage({
  initialPage,
  name,
  url,
  downloadUrl,
  urlsExpireAt,
  refreshing,
  onRefreshLink,
  findOpen,
  onFindOpenChange,
  findFocus,
}: {
  initialPage: number;
  name: string;
  url: string;
  downloadUrl: string;
  urlsExpireAt: string | null;
  refreshing: boolean;
  onRefreshLink: () => void;
  findOpen: boolean;
  onFindOpenChange: (open: boolean) => void;
  findFocus: number;
}) {
  const {
    doc,
    status,
    numPages,
    sampleHasText,
    index,
    indexFailed,
    indexing,
    buildIndex,
    failure,
  } = usePdfDocument(url, urlsExpireAt);
  // Страница и масштаб живут ЗДЕСЬ, а не внутри загрузчика документа: обновление просроченной
  // ссылки меняет `url`, документ перезагружается — а человек обязан вернуться туда, где читал.
  const [page, setPage] = useState(initialPage);
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const el = scene.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc]);
  const [spread, setSpread] = useState(false);
  const [query, setQuery] = useState('');
  // ЗАПРОС, ПО КОТОРОМУ РЕАЛЬНО ИЩУТ, отстаёт от набранного на четверть секунды. Каждая буква
  // стоит прохода по всем страницам документа и до трёхсот `getClientRects()` на видимой:
  // однобуквенный запрос по каталогу в триста страниц клал набор текста целиком.
  const [applied, setApplied] = useState('');
  const [hit, setHit] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (query === applied) return;
    const t = setTimeout(() => setApplied(query), 250);
    return () => clearTimeout(t);
  }, [query, applied]);

  useEffect(() => {
    if (numPages && page > numPages) setPage(numPages);
  }, [numPages, page]);

  useEffect(() => {
    if (!findOpen) return;
    // Текст всего документа нужен только поиску — и строится ровно в тот момент, когда его
    // открыли: getTextContent по трёхсотстраничному каталогу стоит секунд.
    buildIndex();
  }, [findOpen, buildIndex]);

  // sampleHasText в зависимостях не для красоты: у каталога со сканированной обложкой проба по
  // первым страницам сначала говорит «текста нет», рисуется плашка — и поля ввода в этот момент
  // НЕТ. Когда индекс дочитывает документ и плашка сменяется полем, сфокусировать его больше
  // некому, и человек печатает в пустоту.
  useEffect(() => {
    if (!findOpen || !sampleHasText) return;
    // focus перед select: select() сам по себе не переносит фокус во всех браузерах.
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [findOpen, findFocus, sampleHasText]);

  const texts = useMemo(() => index?.map((p) => p.text) ?? null, [index]);
  // findOpen в зависимостях: закрытая строка поиска обязана убрать и подсветку. Иначе ✕ прячет
  // только панель, отметки остаются на странице, и снять их нечем — поля для очистки уже нет.
  const matches = useMemo(
    () => (findOpen && texts && applied.trim() ? findAcrossPages(texts, applied) : []),
    [findOpen, texts, applied],
  );
  const counts = useMemo(() => countsByPage(matches), [matches]);
  const shown = useMemo(() => visiblePages(page, spread, numPages), [page, spread, numPages]);
  const left = usePdfPageSize(doc, shown[0]);
  const right = usePdfPageSize(doc, shown[1]);
  // The spread has one 12px gap. Leave room for rounding on fractional displays.
  const fit =
    left && available && (!shown[1] || right)
      ? Math.max(
          1,
          Math.floor((100 * (available - (right ? 12 : 0))) / (left.width + (right?.width ?? 0))),
        )
      : null;
  const zoom = manualZoom ?? Math.min(ZOOM_MAX, fit ?? 100);
  const floor = Math.min(ZOOM_MIN, fit ?? ZOOM_MIN);
  const sync = useMemo(() => syncHitToPages(matches, hit, shown), [matches, hit, shown]);

  const hitsByPage = useMemo(() => {
    const map = new Map<number, PageHit[]>();
    matches.forEach((m, i) => {
      const list = map.get(m.page) ?? [];
      list.push({ start: m.start, end: m.end, active: sync.onScreen && i + 1 === sync.hit });
      map.set(m.page, list);
    });
    return map;
  }, [matches, sync.hit, sync.onScreen]);

  const showPage = (target: number) => setPage(pageForSpread(target, page, spread, numPages));

  const goHit = (dir: 1 | -1) => {
    if (!matches.length) return;
    // Если текущее совпадение НЕ на экране, первое нажатие показывает именно его, а не
    // перескакивает через него. Иначе ↓ и подпись «1 из 5» говорят о разных совпадениях:
    // человек читает «первое», жмёт «дальше» и оказывается на втором, не увидев первого.
    const next = sync.onScreen ? stepHit(matches.length, sync.hit, dir) : sync.hit;
    setHit(next);
    // Страница идёт ЗА совпадением — это вторая половина синхронизации: syncHitToPages
    // подтягивает счётчик к странице, а здесь страница подтягивается к счётчику.
    showPage(pageOfHit(matches, next));
  };

  const counter = () => {
    if (!applied.trim()) return '';
    if (indexing || !index) return 'reading the text…';
    // ТРЕТЬЕ СОСТОЯНИЕ. Провалившийся разбор текста давал пустой индекс, а пустой индекс
    // неотличим от «искали и не нашли»: человек читал «нет совпадений» и делал вывод, что
    // слова в документе нет — хотя его просто не прочитали.
    if (indexFailed) return "the text didn't finish reading";
    if (!matches.length) return 'no matches';
    return `${sync.hit} of ${matches.length}`;
  };

  return (
    <>
      <Toolbar sticky className='max-sm:gap-1 max-sm:px-1.5'>
        <b title={name} className='min-w-0 flex-1 truncate'>
          {name}
        </b>
        <div className='flex min-w-0 flex-wrap items-center gap-2 max-md:order-last max-md:w-full max-md:gap-1'>
          <div className='flex items-center gap-1 sm:gap-2'>
            <Text size='micro' variant='label' className='tabular-nums'>
              p. {page} of {numPages || <EmptyCell />}
            </Text>
            <Button
              size='xs'
              variant='secondary'
              aria-label='previous page'
              disabled={page <= 1}
              onClick={() => setPage(stepPage(page, spread, numPages, -1))}
            >
              ‹
            </Button>
            <Button
              size='xs'
              variant='secondary'
              aria-label='next page'
              disabled={!numPages || stepPage(page, spread, numPages, 1) === page}
              onClick={() => setPage(stepPage(page, spread, numPages, 1))}
            >
              ›
            </Button>
          </div>
          <ZoomControls
            canZoomOut={zoom > floor}
            canZoomIn={zoom < ZOOM_MAX}
            onZoomOut={() => setManualZoom(zoom <= ZOOM_MIN ? null : stepZoom(zoom, -1))}
            onZoomIn={() => setManualZoom(stepZoom(zoom, 1))}
          >
            <Button
              size='xs'
              variant='simpleReverse'
              aria-label='Fit to width'
              title='Fit to width'
              className='min-w-11 px-1 tabular-nums'
              onClick={() => setManualZoom(null)}
            >
              {zoom}%
            </Button>
          </ZoomControls>
          {/* КНОПКА НАЗЫВАЕТ ДЕЙСТВИЕ, а не состояние: подпись «spread» на включённом
            развороте читалась как «нажми, чтобы развернуть» — и нажатие делало обратное.
            Текущее положение и так видно на экране, а сомнение снимает подсказка. */}
          <Button
            size='xs'
            variant='secondary'
            title={spread ? 'now: a spread' : 'now: a single page'}
            disabled={numPages < 2}
            onClick={() => {
              if (!spread) setPage(pageForSpread(page, 1, true, numPages));
              setSpread(!spread);
            }}
          >
            {spread ? 'single page' : 'spread'}
          </Button>
          <Button
            size='xs'
            variant='secondary'
            aria-pressed={findOpen}
            onClick={() => onFindOpenChange(true)}
          >
            {FIND_HOTKEY} find
          </Button>
          {downloadUrl && (
            <Button asChild size='xs' variant='secondary'>
              <a href={downloadUrl}>download</a>
            </Button>
          )}
        </div>
        <Dialog.Close asChild>
          <Close />
        </Dialog.Close>
      </Toolbar>

      {findOpen &&
        (sampleHasText ? (
          <Toolbar className='max-sm:gap-1 max-sm:px-1.5'>
            {/* placeholder — не имя поля: он исчезает, как только в поле что-то набрали, и
                скринридер после первой буквы объявляет поле безымянным. */}
            <Input
              ref={inputRef}
              name='readerQuery'
              aria-label='search in the document'
              value={query}
              inputMode='search'
              placeholder='search in the document'
              className='max-w-55 max-sm:max-w-none max-sm:basis-full'
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setQuery(e.target.value);
                setHit(1);
              }}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                goHit(e.shiftKey ? -1 : 1);
              }}
            />
            {/* Счётчик — единственный ответ на набранное, и меняется он не от нажатия, а сам
                собой: без aria-live он остаётся немым для того, кто экран не видит. */}
            <Text size='micro' variant='label' className='tabular-nums' aria-live='polite'>
              {counter()}
            </Text>
            {/* Совпадение осталось на другой странице — счётчик обязан это сказать, иначе
                «3 из 5» указывает на подсветку, которой на экране нет. */}
            {!sync.onScreen && matches.length > 0 && (
              <Button size='xs' variant='secondary' onClick={() => showPage(sync.page)}>
                it is on p. {sync.page} — show
              </Button>
            )}
            <Button
              size='xs'
              variant='secondary'
              aria-label='previous match'
              disabled={!matches.length}
              onClick={() => goHit(-1)}
            >
              ↑
            </Button>
            <Button
              size='xs'
              variant='secondary'
              aria-label='next match'
              disabled={!matches.length}
              onClick={() => goHit(1)}
            >
              ↓
            </Button>
            <Text size='nano' variant='label' className='hidden lg:block'>
              enter — next, shift+enter — previous, esc — close
            </Text>
            <ToolbarSpacer />
            {/* У крестика нет текста, а значит для скринридера у кнопки нет имени вовсе:
                читается «кнопка». Имя даёт `aria-label`, и оно называет действие. */}
            <Close aria-label='close the search' onClick={() => onFindOpenChange(false)} />
          </Toolbar>
        ) : (
          <Toolbar className='border-error'>
            <Text size='micro' variant='error' className='uppercase'>
              nothing to search
            </Text>
            <Text size='micro' variant='label' className='max-w-[64ch]'>
              this pdf has no text layer — the pages are pasted in as pictures, or the fonts are
              converted to outlines. we do not do text recognition.
              {/* Приговор вынесен по первым страницам. Если дальше текст найдётся, плашка
                  сменится полем поиска — и человек должен понимать, почему она сменилась. */}
              {indexing ? ' checking the remaining pages…' : ''}
            </Text>
            <ToolbarSpacer />
            <Close aria-label='close the search' onClick={() => onFindOpenChange(false)} />
          </Toolbar>
        ))}

      {status === 'failed' ? (
        <div className='flex min-h-0 flex-1 items-center justify-center border border-borderColor bg-bgColor p-block'>
          <div className='flex max-w-[52ch] flex-col items-center gap-2 text-center'>
            <Text size='micro' className='uppercase'>
              {failure?.head ?? "the file didn't open"}
            </Text>
            <Text size='micro' variant='label'>
              {failure?.detail ??
                "couldn't get the file — the access to the storage may not be set up."}
            </Text>
            <div className='flex items-center gap-2'>
              {/* «Обновить» перевыпускает подпись — и только. На повреждённом pdf, на удалённом
                  объекте и на закрытом доступе к бакету она не чинит ничего, а обещает, что
                  чинит: человек жмёт её по кругу и делает вывод, что панель сломана. */}
              {failure?.refreshable !== false && (
                <Button size='sm' disabled={refreshing} onClick={onRefreshLink}>
                  {refreshing ? 'refreshing…' : 'refresh'}
                </Button>
              )}
              {/* СКАЧАТЬ РАБОТАЕТ ТАМ, ГДЕ ЧТЕНИЕ НЕТ. Это не утешительная кнопка: переход по
                  ссылке — навигация, а не запрос из скрипта, и правила CORS бакета к ней не
                  применяются вовсе. Ровно в том случае, где читалка упирается в них насмерть,
                  файл забирается целым. */}
              {downloadUrl && (
                <Button asChild size='sm' variant='secondary'>
                  <a href={downloadUrl}>download</a>
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : status === 'loading' || !doc ? (
        <div className='flex min-h-0 flex-1 items-center justify-center border border-borderColor bg-bgColor p-block'>
          <Loader />
        </div>
      ) : (
        <div className='flex min-h-0 flex-1 gap-stack'>
          {/* Через showPage, а не setPage: клик по миниатюре — такой же переход к странице,
              как ↓ и «показать», и он обязан держать пары разворота (`pageForSpread`, доказан
              пробой). setPage ставил страницу как есть, пары съезжали на одну, и показанная
              слева страница уезжала с экрана без причины. */}
          <ReaderRail
            doc={doc}
            numPages={numPages}
            current={page}
            visible={shown}
            counts={counts}
            onPick={showPage}
          />
          {/* СЦЕНА — ЗЕМЛЯ, А НЕ БЛОК: рамки у неё нет, потому что рамка есть у страницы, а
              блок в блоке против DESIGN.md. Серая заливка и держит белый лист видимым. */}
          <div ref={scene} className='min-h-0 flex-1 overflow-auto bg-pageBg p-3.5'>
            {/* w-max + mx-auto, а не justify-center: центрирование флексом обрезает ЛЕВЫЙ край
                страницы, когда она шире окна, и на 200% до него уже не доскроллить. */}
            <div className='mx-auto flex w-max gap-3'>
              {(manualZoom !== null || fit !== null) &&
                shown.map((n, i) => (
                  <ReaderPage
                    // Ключ — МЕСТО в развороте, а не номер страницы. По номеру каждый перелист
                    // размонтировал сцену и монтировал новую: размер терялся, кадр схлопывался
                    // в заглушку 380×520 и разворачивался обратно — страница «моргала» на
                    // каждом нажатии ›. При ключе-месте инстанс живёт, и прежний размер держит
                    // кадр, пока считается новый.
                    key={i}
                    doc={doc}
                    pageNumber={n}
                    zoom={zoom}
                    hits={hitsByPage.get(n) ?? NO_HITS}
                  />
                ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
