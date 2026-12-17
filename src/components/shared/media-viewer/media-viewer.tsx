import * as Dialog from '@radix-ui/react-dialog';
import type { common_MediaFull } from 'api/proto-http/admin';
import getCroppedImg, { urlToDataUrl } from 'lib/features/getCropped';
import { isVideo } from 'lib/features/filterContentType';
import { useUploadMedia } from 'components/managers/media/utils/useUploadMedia';
import { loadSourcePixels } from 'components/managers/media/utils/getExpanded';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  BlurhashImage,
  Button,
  Close,
  Drawer,
  EmptyCell,
  FoldCaret,
  ArrowRightIcon,
  ChatBubbleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PlusIcon,
} from 'ui';
import type { FrameEditorKind } from './frame-editor';
import { FrameMode } from './media-viewer-frame';
import {
  AdjustTools,
  DrawTools,
  ModeDock,
  ModeHeader,
  ViewerWord,
  ZoomControls,
  type AdjustKnob,
  type ViewerLayout,
} from './media-viewer-panels';
import {
  downloadOriginal,
  useImageAdjust,
  useImageAnnotate,
  useMediaStageGestures,
} from './media-viewer-zoom';

// One normalized shape the viewer understands. Every call site maps its own data
// (proto MediaFull, a bare url, a { thumbnail, fullSize } row) down to this.
export interface MediaViewerItem {
  /** Large source shown on the stage. */
  src: string;
  /** Small source for grids and previews (falls back to src). */
  thumbnail?: string;
  /** Inferred from the url when omitted. */
  type?: 'image' | 'video';
  /** Accessible label / caption. */
  alt?: string;
  /** Compact placeholder shown while an image rendition loads. */
  pixelPreview?: string;
  blurhash?: string;
  /**
   * Всё, что бакет знает о файле. Панель сведений в просмотрщике появилась потому, что до неё
   * эти цифры жили в отдельном диалоге `PreviewMedia`, который открывался ВМЕСТО просмотрщика и
   * показывал миниатюру 480px, растянутую в коробку 500×400. Открывать одно, чтобы посмотреть
   * снимок, и другое, чтобы узнать его размер, — две двери в одну комнату.
   */
  meta?: {
    id?: number;
    createdAt?: string;
    blurhash?: string;
    /** Размеры, которые бакет держит на один объект: оригинал, сжатое, миниатюра. */
    renditions?: { label: string; url?: string; width?: number; height?: number }[];
    /**
     * Где стоит этот снимок. Приходит СНАРУЖИ, рядом с `renditions`: просмотрщик остаётся
     * смотрелкой и в сеть не ходит — иначе один и тот же вопрос задавали бы и сетка, и он.
     *
     * `undefined` — занятость не выяснена, и раздела в панели нет; пустой массив — файл
     * действительно свободен, и это сказано словами. Адрес карточки считает вызывающий: роуты
     * есть не у всякого пространства, и знать об этом примитиву `ui` не положено.
     */
    usage?: { kind?: string; label?: string; slot?: string; href?: string }[];
  };
}

/**
 * Адрес, который просмотрщик поставит на сцену. Вынесен наружу, потому что по нему же
 * отсеиваются кадры без адреса, а вызывающий обязан уметь отсеять их ТЕМ ЖЕ правилом — иначе
 * его индексы разъедутся с рядом просмотрщика (см. `mediaFullListToViewerItems`).
 */
export function mediaFullViewerSrc(m: common_MediaFull): string {
  const media = m.media;
  return (
    media?.fullSize?.mediaUrl || media?.compressed?.mediaUrl || media?.thumbnail?.mediaUrl || ''
  );
}

/** Map a proto `common_MediaFull` to a viewer item (full-size preferred, thumb for previews). */
export function mediaFullToViewerItem(m: common_MediaFull): MediaViewerItem {
  const media = m.media;
  const src = mediaFullViewerSrc(m);
  const thumbnail = media?.thumbnail?.mediaUrl || media?.compressed?.mediaUrl || src;
  return {
    src,
    thumbnail,
    type: isVideo(src) ? 'video' : 'image',
    alt: 'media',
    pixelPreview: media?.pixelPreview,
    blurhash: media?.blurhash,
    meta: {
      id: m.id,
      createdAt: m.createdAt,
      blurhash: media?.blurhash,
      renditions: [
        { label: 'original', info: media?.fullSize },
        { label: 'compressed', info: media?.compressed },
        { label: 'thumbnail', info: media?.thumbnail },
      ]
        .filter((r) => r.info?.mediaUrl)
        .map((r) => ({
          label: r.label,
          url: r.info?.mediaUrl,
          width: r.info?.width,
          height: r.info?.height,
        })),
    },
  };
}

/**
 * Список кадров для просмотрщика. `usageOf` необязателен и задан ТОЛЬКО здесь, у списка: сам
 * `mediaFullToViewerItem` кое-где передаётся прямо в `Array.map`, и второй параметр у него
 * молча заполнялся бы индексом.
 *
 * ВНИМАНИЕ НА ОТСЕВ: кадр без адреса выпадает, и ряд становится короче исходного. Вызывающий,
 * который держит индекс (какой кадр открыт), обязан считать его по УЖЕ ОТСЕЯННОМУ ряду —
 * `mediaFullViewerSrc` для того и вынесен наружу. Иначе одна безадресная строка сдвигает всё,
 * что за ней, и панель приписывает одному файлу сведения другого.
 */
export function mediaFullListToViewerItems(
  list: common_MediaFull[],
  usageOf?: (id: number) => NonNullable<MediaViewerItem['meta']>['usage'],
): MediaViewerItem[] {
  return list
    .map((m) => {
      const item = mediaFullToViewerItem(m);
      const usage = m.id != null ? usageOf?.(m.id) : undefined;
      return usage ? { ...item, meta: { ...item.meta, usage } } : item;
    })
    .filter((i) => i.src);
}

/**
 * ═══ АДРЕС ЕСТЬ, ФАЙЛА НЕТ — СЛОВО И ЕГО ПОДСКАЗКА (O-55) ═══════════════════════════════════════
 *
 * Бета: у части кропов дизайна бакет отдаёт 403 `AccessDenied` на КАЖДЫЙ вариант — объекты удалены,
 * строки остались, и ни миниатюры, ни крупного файла у такого кадра нет. Плитка рисовала иконку
 * битой картинки, просмотрщик — пустоту. Пустоту называет СЛОВО, как «deleted» и «no image» у
 * плиток полосы, и слово одно на всех, кто его говорит: этот просмотрщик, `PictureTile` и `Thumb`.
 *
 * Здесь, в примитиве `ui`, а не у полосы: просмотрщик общий (библиотека, задачи, заметки), и
 * слово, которое он печатает, не может жить в файле, о котором он не знает.
 */
export const FILE_MISSING_WORDS = 'file missing';
export const FILE_MISSING_TITLE = 'the file is gone from storage — this picture cannot be shown';

/** Пустой набор павших адресов. Один на модуль, чтобы сброс на закрытии не будил лишнюю отрисовку. */
const NO_MISSING: ReadonlySet<string> = new Set();

export function resolveViewerType(item: MediaViewerItem): 'image' | 'video' {
  return item.type ?? (isVideo(item.src) ? 'video' : 'image');
}

/**
 * Below Tailwind `lg` the viewer wears its phone chrome (MEDIA-MOBILE L3). Most of that is CSS
 * (`lg:` pairs); JS needs it only where the two layouts differ in behaviour — tap on the stage
 * (close vs. hide chrome) and where the info panel lives (aside vs. bottom sheet).
 */
const MOBILE_QUERY = '(max-width: 1023px)';
function subscribeMobile(cb: () => void) {
  const mq = window.matchMedia?.(MOBILE_QUERY);
  mq?.addEventListener('change', cb);
  return () => mq?.removeEventListener('change', cb);
}
function useIsMobileViewer(): boolean {
  return useSyncExternalStore(
    subscribeMobile,
    () => !!window.matchMedia?.(MOBILE_QUERY).matches,
    () => false,
  );
}

const NAMED_RATIOS: [number, number][] = [
  [1, 1],
  [4, 5],
  [5, 4],
  [3, 4],
  [4, 3],
  [2, 3],
  [3, 2],
  [9, 16],
  [16, 9],
  [2, 1],
  [1, 2],
];

/** `2:1`, `4:5`; a near-named ratio snaps to it; anything else reads `1.34:1`. */
export function formatRatio(width?: number, height?: number): string | undefined {
  if (!width || !height) return undefined;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(width, height);
  const a = width / d;
  const b = height / d;
  if (a <= 32 && b <= 32) return `${a}:${b}`;
  const r = width / height;
  const named = NAMED_RATIOS.find(([x, y]) => Math.abs(x / y - r) / r < 0.01);
  if (named) return `${named[0]}:${named[1]}`;
  return r >= 1 ? `${r.toFixed(2)}:1` : `1:${(1 / r).toFixed(2)}`;
}

/** One size format everywhere: `W×H · ratio`. */
export function sizeLine(width?: number, height?: number): string | undefined {
  if (!width || !height) return undefined;
  return `${width}×${height} · ${formatRatio(width, height)}`;
}

/** The original's dimensions as the viewer item knows them (first rendition = the largest). */
function itemSize(item?: MediaViewerItem): { width?: number; height?: number } {
  const r = item?.meta?.renditions?.find((x) => x.width && x.height);
  return { width: r?.width, height: r?.height };
}

/**
 * An owner action in a shape both layouts can draw. `bar` (the default): a word in the desktop
 * top bar, a button at the top of `details` on the phone — the phone strip is the same columns
 * everywhere. `place: 'more'`: a button at the top of `details` on both.
 */
export interface ViewerTool {
  key: string;
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  place?: 'bar' | 'more';
  tone?: 'danger';
  /** Ask once more before running (the word the second tap shows). */
  confirm?: string;
}

/** Crop: a frame inside the photo. */
export function CropGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 24 24' aria-hidden className={cn('size-5', className)}>
      <path d='M6 2v16h16M2 6h16v16' fill='none' stroke='currentColor' strokeWidth='1.6' />
    </svg>
  );
}

/*
 * Значки режимов — вариант B макета (https://claude.ai/artifact/66tjmJzoZFuDrnR1HjZ3A4):
 * только линии, прямые углы, без заливок-полутонов.
 */
const glyphStroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 } as const;

/** Adjust: three sliders. */
function AdjustGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 24 24' aria-hidden className={cn('size-5', className)}>
      <path d='M3 6h18M3 12h18M3 18h18' {...glyphStroke} />
      <path d='M7 4h3v4H7zM14 10h3v4h-3zM9 16h3v4H9z' fill='currentColor' />
    </svg>
  );
}

/** Draw: a straight pen over a line. */
function DrawGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 24 24' aria-hidden className={cn('size-5', className)}>
      <path d='M3 21l3-1 14-14-2-2L4 18zM3 21h18' {...glyphStroke} strokeLinejoin='miter' />
    </svg>
  );
}

/**
 * `…/sketch-front.jpg` -> `sketch-front-annotated.png`, so a folder of exports stays readable.
 *
 * СУФФИКС НАЗЫВАЕТ ТО, ЧТО ДЕЙСТВИТЕЛЬНО СДЕЛАНО. С появлением коррекции (J-13) один и тот же
 * файл мог уйти как «annotated», не неся ни одного штриха, — а имя файла это единственная
 * подпись, которая доедет до чужой папки вместе с байтами.
 */
function exportFileName(src: string, suffix: string): string {
  const base = src.split('?')[0]?.split('/').pop() || 'image';
  const stem = base.replace(/\.[^.]+$/, '') || 'image';
  return `${stem}-${suffix}.png`;
}

/** A square icon button of the top bar: every mode, rotate and details are the same 28px. */
const ICON_ACTION = 'flex size-7 shrink-0 items-center justify-center p-0';

/**
 * Кнопка тёмного хрома просмотрщика — и для собственных кнопок, и для тех, что владелец снимка
 * передаёт через `actions`.
 *
 * Светлый `Button` здесь не годится: у всех его вариантов ink-текст, и на чёрной сцене подпись
 * пропадает. Каждое место, где нужна кнопка поверх снимка, рисовало её своими классами —
 * четырьмя копиями одной строки.
 *
 * ДВЕ СТУПЕНИ ЛИНИЙ, как в светлой системе: `/40` — внешний контур контрола (роль `#ccc`),
 * `/20` — внутренняя линейка между строками панели (роль `#e6e6e6`).
 */
export function ViewerAction({
  children,
  selected,
  className,
  ...props
}: {
  children: ReactNode;
  /** Нажатое состояние: заливка выворачивается, как у выбранного чипа. */
  selected?: boolean;
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type='button' {...props} className={viewerActionClass(selected, className)}>
      {children}
    </button>
  );
}

/**
 * The same skin for a trigger that is not this component (a Radix trigger is its own button — a
 * `ViewerAction` inside it would nest one button in another).
 */
export function viewerActionClass(selected?: boolean, className?: string) {
  return cn(
    'border px-2 py-1 text-micro uppercase leading-4 tracking-label transition-colors disabled:opacity-40',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bgColor',
    selected
      ? 'border-bgColor bg-bgColor text-textColor'
      : 'border-bgColor/40 hover:bg-bgColor hover:text-textColor',
    className,
  );
}

/** Small controller so a gallery can open the viewer at a given index with one call. */
export function useMediaViewer() {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const openAt = useCallback((i: number) => {
    setIndex(i);
    setOpen(true);
  }, []);
  return { open, index, openAt, onOpenChange: setOpen, onIndexChange: setIndex };
}

interface MediaViewerProps {
  items: MediaViewerItem[];
  index: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIndexChange: (index: number) => void;
  /**
   * Действия владельца над текущим кадром (кадрировать, удалить). Просмотрщик их не знает и не
   * умеет: он показывает, а мутации живут у того, кто им владеет. Библиотека передаёт свои,
   * галерея тех-карты не передаёт ничего.
   */
  actions?: (item: MediaViewerItem, index: number) => ReactNode;
  /**
   * Structured owner actions (see `ViewerTool`). Desktop draws the `bar` ones exactly like
   * `actions`; the phone puts them at the top of the `details` sheet. Free-form
   * `actions` still render on the phone, in the top chrome.
   */
  tools?: (item: MediaViewerItem, index: number) => ViewerTool[];
  /** A one-line strip above the tool bar (the library's «saved» bar). */
  notice?: ReactNode;
  /**
   * Переход по ссылке из раздела «used in». Отдан наружу, потому что маршрутизатора здесь нет и
   * быть не должно: голый `<a href>` внутри модалки перезагружает документ целиком — уносит
   * подгруженные страницы библиотеки, очередь незалитых файлов и словарь, — а закрыть себя перед
   * уходом просмотрщик сам не догадается. Адрес в `href` при этом остаётся: средний клик и
   * «скопировать ссылку» должны работать как у настоящей ссылки.
   */
  onUsageNavigate?: (href: string) => void;
  /**
   * ЗАВЕСТИ ПОПРАВЛЕННЫЙ СНИМОК НОВОЙ КАРТИНКОЙ (J-13). Коррекция и чернила — взгляд на время
   * сеанса; эта дверь — единственный способ, которым они становятся вещью.
   *
   * Устроена как `actions`: просмотрщик показывает, а мутации живут у того, кто им владеет. Он
   * отдаёт БАЙТЫ и КАДР ЦЕЛИКОМ — хозяин по `item` находит исходную картинку и наследует её род.
   *
   * ⚠ `item.meta.id` — это id МЕДИА, а не картинки полосы: ссылки на картинку у кадра нет вовсе,
   * и искать её хозяину придётся по медиа. Absent = двери нет (библиотека), и наружу ведёт
   * прежнее «скачать».
   */
  onSaveAsPicture?: (dataUrl: string, item: MediaViewerItem) => Promise<void>;
  /**
   * ЗАМЕНИТЬ СНИМОК В ЕГО МЕСТЕ (V3). Задаёт тот, у кого снимок стоит в слоте: тогда `save`
   * спрашивает `replace here` / `save copy`. Absent — снимок ни в каком месте не стоит (библиотека),
   * и `save` сразу кладёт копию.
   */
  onReplace?: (dataUrl: string, item: MediaViewerItem) => Promise<void>;
  /**
   * Rotate saves over the picture itself, without waiting: the viewer hands over the turned bytes
   * and closes at once; the owner shows them and uploads in the background (the library). Absent:
   * rotate goes to `onReplace` (no copy/replace question), else to a copy.
   */
  onRotate?: (dataUrl: string, item: MediaViewerItem) => void;
  /** A copy landed in the library (no `onSaveAsPicture`): the new media, for the owner's «saved». */
  onCopySaved?: (media: common_MediaFull, item: MediaViewerItem) => void;
  /** The picture's callouts (see `ViewerCallouts`); the viewer opens on them. */
  callouts?: ViewerCallouts;
  // РАНЬШЕ ЗДЕСЬ БЫЛ `renderOverlay` — крючок, которым галерея эскиза рисовала поверх снимка СВОЮ
  // копию указаний: он умел показывать, но не править, и расходился с плиткой на каждой правке.
  // Теперь увеличенный вид указаний это `annotation/zoom-dialog` — та же поверхность, что и на
  // плитке. Просмотрщик остался тем, чем был: смотрелкой для медиа без указаний.
}

/**
 * ═══ РЕЖИМЫ (viewer-unify V1) ══════════════════════════════════════════════════════════════════
 *
 * Мокап владельца https://claude.ai/artifact/1PhkQ7Z6DSxXdapBBur5z3. Снимок смотрят, а правят
 * в РЕЖИМЕ: `adjust`, `crop` (с `expand` внутри) или `draw`. Режим открывается из одной и той же
 * полосы на любом экране и открывает панель ПОД снимком на телефоне (снимок ужимается) и справа
 * от него на десктопе — ничего не висит поверх кадра. Наверху телефона в режиме
 * `cancel · <режим> · save`: `cancel` снимает всё, что сделано в режиме, `save` запекает и отдаёт.
 *
 * В режиме кадр не листается и не закрывается смахиванием: переход на соседа снял бы правку
 * молча, а штрих пером слишком похож на смахивание.
 */
export type ViewerMode = 'adjust' | 'frame' | 'draw' | 'rotate' | 'callouts';

/**
 * Counter-clockwise, by 90° a tap — the owner's call, as in Photos on the Mac. `rotation` itself
 * stays in clockwise degrees (the screen's CSS turn and the bake read it the same way), so a tap
 * subtracts the step.
 */
const ROTATE_STEP = 90;

/**
 * Снимок, повёрнутый по часовой на `rotation`, целиком (без обрезки). Формат — исходника.
 */
async function bakeRotation(src: string, rotation: number): Promise<string | null> {
  if (!rotation) return null;
  const dataUrl = await urlToDataUrl(src);
  const image = new Image();
  image.src = dataUrl;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('the image did not decode'));
  });
  const turned = rotation === 90 || rotation === 270;
  const width = turned ? image.naturalHeight : image.naturalWidth;
  const height = turned ? image.naturalWidth : image.naturalHeight;
  return getCroppedImg(dataUrl, { x: 0, y: 0, width, height }, undefined, undefined, rotation);
}

/**
 * Rotate: the picture as a square, a small arc-arrow over its top-right corner turning left — the
 * owner's own sample (the old two squares read as «copy»). The square keeps sharp corners; the arc
 * stays round, as he drew it.
 */
function RotateGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 24 24' aria-hidden className={cn('size-5', className)}>
      <path d='M3 9h12v12H3z' {...glyphStroke} strokeLinejoin='miter' />
      <path d='M19 9V7.5A3.5 3.5 0 0 0 15.5 4H12' {...glyphStroke} />
      <path d='M14.5 1.5L12 4l2.5 2.5' {...glyphStroke} strokeLinejoin='miter' />
    </svg>
  );
}

/** Details: a box open at the top with an arrow out of it — straight lines, sharp corners. */
function ShareGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 15 15' aria-hidden className={cn('size-4', className)}>
      <path
        d='M5 5.5H3v8h9v-8h-2M7.5 9.5V1.5M5 4l2.5-2.5L10 4'
        fill='none'
        stroke='currentColor'
        strokeWidth='1'
        strokeLinecap='square'
        strokeLinejoin='miter'
      />
    </svg>
  );
}

/**
 * ═══ УКАЗАНИЯ — РЕЖИМ ТОГО ЖЕ ПРОСМОТРЩИКА (viewer-unify V4) ══════════════════════════════════
 *
 * Раньше у снимка с выносками было своё окно (`AnnotationZoomDialog`): свой тёмный фон, своя шапка,
 * свои стрелки — второй просмотрщик рядом с этим, с другим набором дверей. Теперь окно указаний —
 * это ЭТОТ просмотрщик в режиме `callouts`: та же полоса, тот же `details`, тот же выход.
 *
 * Чем режим отличается от остальных: правка в нём ЖИВАЯ (каждая выноска уходит хозяину сразу, как
 * и раньше), поэтому `cancel · save` у него нет — снимать нечего. Он же — режим ДОМА: кадр с
 * указаниями открывают, чтобы их читать, и `cancel` любого другого режима возвращает сюда.
 *
 * Поверхность и инструменты рисует хозяин (`AnnotationSurface`, `AnnotationToolbar`): просмотрщик
 * не знает, что такое выноска, и знать не должен — он даёт им место.
 */
export interface ViewerCallouts {
  /** The annotation surface, in place of the picture (it zooms and pans by itself). */
  stage: ReactNode;
  /** The band under it: the show/hide chip, the toolbar or the read-only note. Light ground. */
  tools: ReactNode;
  /** Paging the owner does itself (a row the viewer only sees one frame of): `← 3 / 7 →`. */
  nav?: ReactNode;
  /** ← → on the keyboard for that paging. Absent — the keys do nothing here. */
  onPage?: (dir: 1 | -1) => void;
}

export function MediaViewer({
  items,
  index,
  open,
  onOpenChange,
  onIndexChange,
  actions,
  tools,
  notice,
  onUsageNavigate,
  onSaveAsPicture,
  onReplace,
  onRotate,
  onCopySaved,
  callouts,
}: MediaViewerProps) {
  const [showMeta, setShowMeta] = useState(false);
  const isMobile = useIsMobileViewer();
  /** Phone: a tap on the stage hides the chrome, so only the picture remains. */
  const [chromeHidden, setChromeHidden] = useState(false);
  /** Where `cancel` and a new frame land: the callouts, when the picture has them. */
  const home: ViewerMode | null = callouts ? 'callouts' : null;
  const [mode, setMode] = useState<ViewerMode | null>(home);
  /** A mode with `cancel · save` — the chrome steps aside. The callouts are not one. */
  const editing = mode !== null && mode !== 'callouts';
  const [frameKind, setFrameKind] = useState<FrameEditorKind>('crop');
  const [knob, setKnob] = useState<AdjustKnob>('brightness');
  const [saving, setSaving] = useState(false);
  /** `rotate` mode: the turn so far (0/90/180/270) and the picture's natural size. */
  const [rotation, setRotation] = useState(0);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const { showMessage } = useSnackBarStore();
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (open) return;
    setChromeHidden(false);
  }, [open]);
  useEffect(() => () => clearTimeout(tapTimer.current), []);
  const count = items.length;
  const hasMany = count > 1;
  // Clamp defensively — the list can shrink (a delete) while the viewer is open.
  const safeIndex = count ? Math.min(Math.max(index, 0), count - 1) : 0;
  const current = items[safeIndex];
  const activeType = current ? resolveViewerType(current) : undefined;
  const isImage = activeType === 'image';

  /**
   * ═══ КАДР, ЧЕЙ ФАЙЛ НЕ ЗАГРУЗИЛСЯ, ПОКАЗЫВАЕТ СЛОВО, А НЕ ДЫРУ (O-55) ═══════════════════════
   *
   * Сцена узнаёт о провале от СОБСТВЕННОГО `<img>` (`onError`) — своей сети у просмотрщика нет и
   * не будет (довод у `meta.usage`). Павший адрес ложится в набор, и пока просмотрщик открыт, он
   * больше не запрашивается: сцена рисует рамку со словом, кадр ленты — то же слово мельче, а
   * сосед с этим адресом не подгружается заранее. Листание при этом живо целиком — стрелки,
   * клавиши, лента кадров и смахивание; гаснут только зум и режимы: им не над чем работать.
   *
   * Набор живёт СЕАНС, а не страницу: закрытие его сбрасывает, и следующее открытие пробует адрес
   * заново — сбой сети не должен становиться «файла нет» до перезагрузки. Хозяин ряда, который
   * знает больше (полоса дизайна подменяет павший крупный файл миниатюрой, D-7), делает это сам,
   * СВОИМ `src`; новый адрес здесь пробуется честно, один раз.
   */
  const [missing, setMissing] = useState<ReadonlySet<string>>(NO_MISSING);
  useEffect(() => {
    if (!open) setMissing(NO_MISSING);
  }, [open]);
  const markMissing = useCallback((src: string | null) => {
    if (!src) return;
    setMissing((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));
  }, []);
  const stageMissing = isImage && !!current && missing.has(current.src);
  /** Сцене есть что двигать и над чем рисовать: картинка, и её файл на месте. */
  const stageLive = isImage && !stageMissing;

  const go = useCallback(
    (dir: 1 | -1) => {
      if (!count) return;
      onIndexChange((safeIndex + dir + count) % count);
    },
    [count, safeIndex, onIndexChange],
  );

  // Reset zoom/pan/drawing/mode whenever the viewer moves to a different item, or closes — each
  // image gets a fresh, session-only stage.
  const resetKey = `${open ? 1 : 0}:${safeIndex}:${current?.src ?? ''}`;
  useEffect(() => {
    setMode(home);
    setSaving(false);
    setRotation(0);
    setNatural(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (editing) return;
      const page = mode === 'callouts' ? callouts?.onPage : hasMany ? go : undefined;
      if (!page) return;
      /**
       * СТРЕЛКИ ПРИНАДЛЕЖАТ СФОКУСИРОВАННОМУ ОРГАНУ, А НЕ ДИАЛОГУ.
       *
       * Замерено пробой `qa-adjust` 0f: у ползунка коррекции влево/вправо — это ШАГ ЗНАЧЕНИЯ (так
       * нативный `range` и настраивают точно), и до этой проверки то же нажатие уводило
       * просмотрщик на соседний кадр — а переход снимает коррекцию. В режиме стрелки не листают
       * вовсе: переход снял бы правку.
       */
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        page(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        page(-1);
      }
    },
    [hasMany, editing, go, mode, callouts],
  );

  // Phone: a vertical swipe (up or down) closes — but never inside a mode (a stroke is not a swipe).
  const swipeClose = useCallback(() => onOpenChange(false), [onOpenChange]);
  const gestures = useMediaStageGestures({
    active: stageLive && mode !== 'frame' && mode !== 'rotate' && mode !== 'callouts',
    resetKey,
    hasMany: hasMany && !mode,
    onSwipe: go,
    onSwipeClose: isMobile && !mode ? swipeClose : undefined,
  });
  const annotate = useImageAnnotate({ resetKey, baseSize: gestures.baseSize });
  // Коррекция подчиняется ТОМУ ЖЕ `resetKey`, что зум и чернила: смена кадра или закрытие снимают
  // её начисто. Пережившая закрытие коррекция была бы уже хранимой дельтой, а это другой договор
  // (поля на картинке полосы, прото, и каждый рендерер обязан её честно применять).
  const adjust = useImageAdjust({
    resetKey,
    baseSize: gestures.baseSize,
    src: current?.src ?? '',
    enabled: stageLive,
  });

  /**
   * СЦЕНА МЕРИТ САМА СЕБЯ. Снимок вписывается в то место, что осталось от панели режима, а не в
   * число, вычтенное из высоты экрана: панель у каждого режима своей высоты, и `calc(100dvh-…)`
   * либо налезал бы на неё, либо оставлял дыру. Колбэк-реф, а не эффект: узел монтируется на
   * проход позже `open` (Presence у Radix — см. `attachImg`).
   */
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const boxObserver = useRef<ResizeObserver | null>(null);
  const viewportRef = gestures.viewportRef;
  const attachViewport = useCallback(
    (el: HTMLDivElement | null) => {
      viewportRef.current = el;
      boxObserver.current?.disconnect();
      boxObserver.current = null;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        const r = entries[0]?.contentRect;
        if (r) setBox({ w: Math.floor(r.width), h: Math.floor(r.height) });
      });
      ro.observe(el);
      boxObserver.current = ro;
    },
    [viewportRef],
  );
  const fitStyle = box.w && box.h ? { maxWidth: box.w, maxHeight: box.h } : undefined;

  /**
   * ═══ ПЕРЕКЛЮЧЕНИЕ — МГНОВЕННОЕ, ЧЕРНОВИК УХОДИТ МОЛЧА ═════════════════════════════════════════
   *
   * Владелец: «моментально переключаться… если переключились — предыдущее действие флашится».
   * Любой режим открывается из любого: несохранённое в прежнем (ползунки, штрихи, поворот, рамка)
   * сбрасывается без вопроса, картинка возвращается к сохранённой. Здесь только смена состояния —
   * ни await, ни сети: исходник для crop/expand уже разобран (`peekSourcePixels`).
   */
  const enterMode = useCallback(
    (next: ViewerMode, kind?: FrameEditorKind) => {
      if (!stageLive && next !== 'callouts') return;
      adjust.reset();
      annotate.clear();
      setRotation(0);
      setShowMeta(false);
      setChromeHidden(false);
      if (kind) setFrameKind(kind);
      setMode(next);
      adjust.setOpen(next === 'adjust');
      annotate.setDrawMode(next === 'draw');
      // Crop/expand unpack the source on entry; start that now so the first entry is instant too.
      if (next !== 'frame' && next !== 'callouts' && current?.src)
        void loadSourcePixels(current.src).catch(() => {});
    },
    [stageLive, adjust, annotate, current?.src],
  );

  /** `cancel`: everything done in the mode goes, the picture is as it was. */
  const leaveMode = useCallback(() => {
    adjust.reset();
    adjust.setOpen(false);
    annotate.clear();
    annotate.setDrawMode(false);
    setRotation(0);
    setMode(home);
    setSaving(false);
  }, [adjust, annotate, home]);

  /** ↺: the first tap opens `rotate` already turned; each next tap turns 90° more. */
  const rotateStep = useCallback(() => {
    if (!stageLive) return;
    if (mode !== 'rotate') enterMode('rotate');
    setRotation((r) => (r + 360 - ROTATE_STEP) % 360);
  }, [stageLive, mode, enterMode]);

  /**
   * ═══ КУДА УХОДЯТ ЗАПЕЧЁННЫЕ БАЙТЫ (viewer-unify V3) ═══════════════════════════════════════════
   *
   * `save` спрашивает ровно тогда, когда есть что спрашивать. Снимок стоит в МЕСТЕ (слот тех-карты,
   * картинка полосы) — хозяин дал `onReplace`, и лист предлагает две строки: `replace here` (новые
   * байты встают на место старых) и `save copy`. Места нет (библиотека) — вопроса нет, и `save`
   * сразу кладёт копию.
   *
   * Копия — это ВСЕГДА новая вещь, а не файл в «загрузках»: у полосы она новая картинка рядом
   * (`onSaveAsPicture`, её род наследуется), у всех остальных — новое медиа библиотеки. Скачать
   * исходник по-прежнему можно, но это дверь в `details`, а не исход правки.
   */
  const uploadMedia = useUploadMedia();
  const [choice, setChoice] = useState<{ dataUrl: string; item: MediaViewerItem } | null>(null);
  useEffect(() => setChoice(null), [resetKey]);

  const saveCopy = useCallback(
    async (dataUrl: string, item: MediaViewerItem) => {
      if (onSaveAsPicture) {
        await onSaveAsPicture(dataUrl, item);
        return;
      }
      const media = await uploadMedia.mutateAsync(dataUrl);
      showMessage('saved as a copy', 'success');
      onCopySaved?.(media, item);
    },
    [onSaveAsPicture, uploadMedia, showMessage, onCopySaved],
  );

  /** One way out for every outcome: done → leave the mode; failed → stay, with the reason. */
  const settle = useCallback(
    async (run: () => Promise<void>) => {
      setSaving(true);
      try {
        await run();
        setChoice(null);
        leaveMode();
      } catch (e) {
        setSaving(false);
        showMessage(e instanceof Error ? e.message : 'could not save the picture', 'error');
      }
    },
    [leaveMode, showMessage],
  );

  const runSave = async (bake: () => Promise<string | null>, rotate = false) => {
    const item = items[safeIndex];
    if (!item || saving) return;
    setSaving(true);
    let dataUrl: string | null = null;
    try {
      dataUrl = await bake();
    } catch (e) {
      setSaving(false);
      showMessage(e instanceof Error ? e.message : 'could not read the picture', 'error');
      return;
    }
    if (!dataUrl) {
      leaveMode();
      return;
    }
    const baked = dataUrl;
    // A turn is not an edit to keep a copy of: it replaces the picture (owner, 05.12).
    if (rotate && onRotate) {
      onRotate(baked, item);
      leaveMode();
      onOpenChange(false);
      return;
    }
    if (rotate && onReplace) {
      await settle(() => onReplace(baked, item));
      return;
    }
    if (onReplace) {
      setSaving(false);
      setChoice({ dataUrl, item });
      return;
    }
    await settle(() => saveCopy(baked, item));
  };

  /** adjust / draw: one baker for both (ink over the correction, see `bakePicture`). */
  const saveStage = useCallback(() => {
    const item = items[safeIndex];
    if (!item) return;
    if (mode === 'rotate') {
      void runSave(() => bakeRotation(item.src, rotation), true);
      return;
    }
    void runSave(() =>
      annotate.bakeDataUrl(item.src, {
        params: adjust.values,
        source: adjust.sourceRef.current,
      }),
    );
  }, [items, safeIndex, runSave, annotate, adjust.values, adjust.sourceRef, mode, rotation]);

  // Close only when the click lands on the empty ground (not the media or a control),
  // and not as the tail of a swipe. Inside a mode the ground does nothing.
  // Phone: any tap on the stage toggles the chrome instead (back is in the top row). The toggle
  // waits a beat so a double tap (zoom) does not flash the chrome off and on.
  const handleStageClick = (e: React.MouseEvent) => {
    if (gestures.consumeJustSwiped()) return;
    if (editing) return;
    if (isMobile) {
      clearTimeout(tapTimer.current);
      if (e.detail > 1) return;
      tapTimer.current = setTimeout(() => setChromeHidden((v) => !v), 250);
      return;
    }
    if (e.target === e.currentTarget) onOpenChange(false);
  };

  if (!current) return null;

  const type = activeType as 'image' | 'video';
  const label = `${safeIndex + 1} / ${count}`;

  // Neighbours to preload so arrow / swipe nav feels instant.
  const neighbours = hasMany
    ? [items[(safeIndex + 1) % count], items[(safeIndex - 1 + count) % count]].filter(
        (n) => n && resolveViewerType(n) === 'image' && !missing.has(n.src),
      )
    : [];

  const ownerTools = tools?.(current, safeIndex) ?? [];
  const barTools = ownerTools.filter((t) => t.place !== 'more');
  const currentDimensions = itemSize(current);
  const currentSize = sizeLine(currentDimensions.width, currentDimensions.height);
  const originalUrl = current.meta?.renditions?.[0]?.url || current.src;
  /** Phone chrome pieces vanish together on a stage tap; desktop never hides them. */
  const chromeClass = chromeHidden ? 'max-lg:hidden' : undefined;
  const layout: ViewerLayout = isMobile ? 'phone' : 'desk';
  const modeTitle = mode === 'frame' ? frameKind : mode;
  const stageSaveDisabled =
    mode === 'adjust'
      ? adjust.isZero
      : mode === 'draw'
        ? !annotate.hasStrokes
        : mode === 'rotate'
          ? rotation === 0
          : true;
  /** `rotate` stage: the picture fitted to the box AS TURNED, drawn turned inside it. */
  const turned = rotation === 90 || rotation === 270;
  const rotateFit =
    natural && box.w && box.h
      ? (() => {
          const rw = turned ? natural.h : natural.w;
          const rh = turned ? natural.w : natural.h;
          const k = Math.min(box.w / rw, box.h / rh, 1);
          return { w: rw * k, h: rh * k, iw: natural.w * k, ih: natural.h * k };
        })()
      : null;

  /**
   * The rare doors live at the top of `details`: the viewer's own, then the screen's. On the phone
   * the screen's `bar` tools land here too — the strip is the SAME columns on every screen, and a
   * screen that wants a door of its own gets a button here, not another column.
   */
  const panelActions: PanelAction[] = [
    {
      key: 'download',
      label: 'download',
      icon: <DownloadIcon className='size-4' />,
      disabled: !originalUrl || type !== 'image' || stageMissing,
      onClick: () =>
        void downloadOriginal(originalUrl, exportFileName(current.src, 'copy')).catch(() =>
          showMessage('could not download the file', 'error'),
        ),
    },
    {
      key: 'copy-url',
      label: 'copy url',
      doneLabel: 'copied',
      icon: <CopyIcon className='size-4' />,
      disabled: !originalUrl,
      onClick: () => void navigator.clipboard?.writeText(originalUrl),
    },
    {
      key: 'open-original',
      label: 'original',
      icon: <ExternalLinkIcon className='size-4' />,
      disabled: !originalUrl,
      onClick: () => window.open(originalUrl, '_blank', 'noopener,noreferrer'),
    },
    ...(isMobile ? ownerTools : ownerTools.filter((t) => t.place === 'more')).map(
      (t): PanelAction => ({
        key: t.key,
        label: t.label,
        icon: t.icon,
        disabled: t.disabled,
        danger: t.tone === 'danger',
        confirm: t.confirm,
        onClick: t.onClick,
      }),
    ),
  ];

  /**
   * Режимы — одни и те же на десктопе и в полосе телефона: квадратная кнопка-значок, открытый
   * режим вывернут и сам себе выход. Из любого режима в любой — одним нажатием.
   */
  // ONE frame button (mockup https://claude.ai/artifact/QgqujHT5sZWahePWpdJkTy, b): it opens the
  // frame mode on `crop`, and `crop | expand` is switched inside the mode, in its panel.
  const frameToggle = () => (mode === 'frame' ? leaveMode() : enterMode('frame', 'crop'));
  const modes: {
    key: string;
    word: string;
    icon: ReactNode;
    active: boolean;
    onClick: () => void;
  }[] = [
    {
      key: 'rotate',
      word: 'rotate 90°',
      icon: <RotateGlyph />,
      active: mode === 'rotate',
      onClick: rotateStep,
    },
    {
      key: 'adjust',
      word: 'adjust',
      icon: <AdjustGlyph />,
      active: mode === 'adjust',
      onClick: () => (mode === 'adjust' ? leaveMode() : enterMode('adjust')),
    },
    {
      key: 'crop',
      word: 'crop',
      icon: <CropGlyph />,
      active: mode === 'frame',
      onClick: frameToggle,
    },
    {
      key: 'draw',
      word: 'draw',
      icon: <DrawGlyph />,
      active: mode === 'draw',
      onClick: () => (mode === 'draw' ? leaveMode() : enterMode('draw')),
    },
  ];
  const toggleCallouts = () => (mode === 'callouts' ? setMode(null) : enterMode('callouts'));
  const toggleDetails = () => {
    if (editing) leaveMode();
    setShowMeta((v) => !editing && !v);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className='media-viewer-overlay fixed inset-0 z-[var(--z-modal)] bg-black' />
        <Dialog.Content
          onKeyDown={handleKeyDown}
          // Esc inside a mode is `cancel`, not «close the viewer and lose the picture's place».
          onEscapeKeyDown={(e) => {
            if (!editing) return;
            e.preventDefault();
            leaveMode();
          }}
          aria-label='Media viewer'
          /* ЯКОРЬ ПРОБЫ. «Модель открылась в просмотрщике КАРТИНОК» — утверждение, которое надо
             уметь опровергнуть, а роль `dialog` у этого окна та же, что у окна модели: по ней их
             не различить. Класс для этого не годится — он переживает правку смысла. */
          data-media-viewer=''
          data-viewer-mode={mode ?? 'view'}
          className='media-viewer-content fixed inset-0 z-[var(--z-modal)] flex flex-col text-bgColor focus:outline-none'
        >
          <Dialog.Title className='sr-only'>Media viewer</Dialog.Title>
          <Dialog.Description className='sr-only'>
            {hasMany ? `Viewing item ${label}. Use the arrow keys to navigate.` : 'Viewing media.'}
          </Dialog.Description>

          {/* Top chrome. z-10 — ЛОКАЛЬНЫЙ СТЕК внутри просмотрщика (хром над сценой); слой самого
              просмотрщика задан выше через var(--z-modal). */}
          {/* Phone top row: back · counter · the caller's free-form actions — or, in a mode,
              cancel · mode · save (the frame mode draws its own, it owns its save). */}
          {editing ? (
            mode !== 'frame' && (
              <ModeHeader
                title={modeTitle ?? ''}
                onCancel={leaveMode}
                onSave={saveStage}
                saveDisabled={stageSaveDisabled}
                saving={saving}
              />
            )
          ) : (
            <div
              className={cn(
                'relative z-10 flex shrink-0 items-center gap-2 px-2 py-1 lg:hidden',
                chromeClass,
              )}
            >
              <Dialog.Close asChild>
                <ViewerAction
                  aria-label='Close viewer'
                  className='min-h-11 border-transparent px-2 text-textBaseSize'
                >
                  ← back
                </ViewerAction>
              </Dialog.Close>
              <span className='min-w-0 flex-1 truncate text-center text-textBaseSize uppercase tabular-nums'>
                {hasMany ? label : ''}
              </span>
              <span className='flex min-w-16 shrink-0 items-center justify-end gap-2'>
                {isMobile && mode === 'callouts' && callouts?.nav}
                {isMobile && actions?.(current, safeIndex)}
              </span>
            </div>
          )}

          <div className='relative z-10 hidden shrink-0 flex-wrap items-center gap-2 px-4 py-3 lg:flex'>
            <span className='text-textBaseSize uppercase tabular-nums'>
              {hasMany ? label : ' '}
            </span>
            {mode === 'callouts' && callouts?.nav}
            {stageLive && !mode && (
              <ZoomControls
                scale={gestures.scale}
                canZoomIn={gestures.canZoomIn}
                canZoomOut={gestures.canZoomOut}
                isZoomed={gestures.isZoomed}
                onZoomIn={gestures.zoomIn}
                onZoomOut={gestures.zoomOut}
                onReset={gestures.reset}
              />
            )}
            <span className='ml-auto flex flex-wrap items-center gap-2'>
              {modes.map((m) => (
                <ViewerAction
                  key={m.key}
                  aria-label={m.word}
                  title={m.word}
                  aria-pressed={m.active}
                  selected={m.active}
                  data-probe={`viewer-mode-${m.key}`}
                  disabled={!stageLive || saving}
                  onClick={m.onClick}
                  className={ICON_ACTION}
                >
                  {m.icon}
                </ViewerAction>
              ))}
              {callouts && (
                <ViewerAction
                  aria-label='callouts'
                  title='callouts'
                  aria-pressed={mode === 'callouts'}
                  selected={mode === 'callouts'}
                  data-probe='viewer-mode-callouts'
                  disabled={saving}
                  onClick={toggleCallouts}
                  className={ICON_ACTION}
                >
                  <ChatBubbleIcon className='size-4' />
                </ViewerAction>
              )}
              {barTools.map((t) => (
                <ViewerAction key={t.key} disabled={t.disabled || editing} onClick={t.onClick}>
                  {t.label}
                </ViewerAction>
              ))}
              {/* One copy of the free-form actions: here on desktop, in the phone row above. */}
              {!isMobile && !editing && actions?.(current, safeIndex)}
              <ViewerAction
                aria-label='details'
                title='details'
                aria-pressed={showMeta}
                selected={showMeta}
                data-probe='viewer-details'
                disabled={saving}
                onClick={toggleDetails}
                className={ICON_ACTION}
              >
                <ShareGlyph />
              </ViewerAction>
              <Dialog.Close asChild>
                <Close
                  aria-label='Close viewer'
                  className='text-bgColor hover:bg-bgColor hover:text-textColor hover:no-underline focus-visible:outline-bgColor'
                />
              </Dialog.Close>
            </span>
          </div>

          {mode === 'callouts' && callouts ? (
            <>
              <div className='flex min-h-0 flex-1'>
                <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 pb-2'>
                  {callouts.stage}
                </div>
                {showMeta && !isMobile && (
                  <MetaPanel
                    meta={current.meta}
                    actions={panelActions}
                    onUsageNavigate={onUsageNavigate}
                  />
                )}
              </div>
              {/* Light band: the system's chips are drawn for a white ground, and a second,
                  inverted set of their states is not worth having. */}
              <div
                data-probe='viewer-mode-panel'
                className='flex shrink-0 flex-wrap items-center gap-2 border-t border-borderColor bg-bgColor px-2.5 py-1.5 text-textColor'
              >
                {callouts.tools}
              </div>
            </>
          ) : mode === 'frame' ? (
            <FrameMode
              src={current.src}
              layout={layout}
              kind={frameKind}
              onKindChange={setFrameKind}
              saving={saving}
              onCancel={leaveMode}
              onSave={(apply) => void runSave(apply)}
            />
          ) : (
            <>
              <div className='flex min-h-0 flex-1'>
                {/* Stage — click on the empty ground (not the media) closes. Images get
                  real pan/zoom (wheel, drag, pinch) and the mode layers; video is untouched. */}
                <div
                  ref={attachViewport}
                  className={cn(
                    'relative flex min-h-0 flex-1 items-center justify-center max-lg:overflow-hidden lg:px-16',
                    mode && 'max-lg:p-2',
                    // `isImage`, не `stageLive`: смахивание по рамке «file missing» — тоже листание, и
                    // отдать жест браузеру значило бы отнять его у ряда.
                    isImage && 'touch-none',
                  )}
                  onClick={handleStageClick}
                  {...gestures.viewportHandlers}
                >
                  <div
                    key={safeIndex}
                    className='media-viewer-stage relative flex max-h-full max-w-full items-center justify-center'
                    style={stageLive ? gestures.stageStyle : undefined}
                  >
                    {type === 'video' ? (
                      <video
                        src={current.src}
                        controls
                        autoPlay
                        playsInline
                        style={fitStyle}
                        className={cn(
                          'max-h-[calc(100dvh-14rem)] max-w-full object-contain lg:max-h-[calc(100vh-11rem)]',
                          chromeHidden && 'max-lg:max-h-dvh',
                        )}
                      />
                    ) : stageMissing ? (
                      /* РАМКА КАДРА СО СЛОВОМ (O-55): тот же белый грунт, что под снимком, и подпись
                       тоном ярлыка — ровно как пустота названа на плитках. Размер — обычный кадр 4:5,
                       потому что настоящего размера у файла, которого нет, никто не измерит. */
                      <div
                        data-probe='viewer-missing'
                        title={FILE_MISSING_TITLE}
                        className='flex h-80 max-h-[calc(100vh-11rem)] w-64 max-w-full items-center justify-center bg-bgColor px-4 text-center text-micro uppercase tracking-label text-labelColor'
                      >
                        {FILE_MISSING_WORDS}
                      </div>
                    ) : mode === 'rotate' ? (
                      <div
                        data-probe='viewer-rotate-stage'
                        className='relative'
                        style={rotateFit ? { width: rotateFit.w, height: rotateFit.h } : undefined}
                      >
                        <img
                          src={current.src}
                          alt={current.alt || ''}
                          draggable={false}
                          onLoad={(e) =>
                            setNatural({
                              w: e.currentTarget.naturalWidth,
                              h: e.currentTarget.naturalHeight,
                            })
                          }
                          className={cn(
                            'absolute left-1/2 top-1/2 max-w-none select-none bg-bgColor transition-transform',
                            !rotateFit && 'invisible',
                          )}
                          style={{
                            width: rotateFit?.iw,
                            height: rotateFit?.ih,
                            transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                          }}
                        />
                      </div>
                    ) : (
                      <>
                        <BlurhashImage
                          ref={gestures.imgRef}
                          src={current.src}
                          pixelPreview={current.pixelPreview}
                          blurhash={current.blurhash}
                          alt={current.alt || ''}
                          width={currentDimensions.width}
                          height={currentDimensions.height}
                          draggable={false}
                          data-probe='viewer-image'
                          onDoubleClick={gestures.onImageDoubleClick}
                          // Адрес — с самого узла, а не из замыкания: запоздалая ошибка прежнего кадра не
                          // объявит павшим тот, на который уже перелистнули.
                          onError={(e) => markMissing(e.currentTarget.getAttribute('src'))}
                          style={fitStyle}
                          className={cn(
                            // White ground behind the picture: transparent PNGs (background-removed
                            // product shots, sketches) are unreadable on the near-black overlay.
                            'h-auto w-auto max-h-[calc(100dvh-14rem)] max-w-full select-none bg-bgColor object-contain lg:max-h-[calc(100vh-11rem)]',
                            chromeHidden && 'max-lg:max-h-dvh',
                            gestures.isZoomed && 'cursor-grab active:cursor-grabbing',
                            !gestures.isZoomed && !annotate.drawMode && 'cursor-zoom-in',
                          )}
                        />
                        {/* КАНВАС КОРРЕКЦИИ ЛЕЖИТ ПОВЕРХ СНИМКА И НЕ ЛОВИТ УКАЗАТЕЛЬ. `<img>` под ним
                          остаётся в документе намеренно: он и МЕРИТ бокс (`ResizeObserver`), и держит
                          попадание для панорамы и двойного клика. */}
                        {adjust.on && (
                          <canvas
                            ref={adjust.canvasRef}
                            aria-hidden
                            data-probe='adjust-canvas'
                            style={{ width: gestures.baseSize.w, height: gestures.baseSize.h }}
                            className='pointer-events-none absolute left-0 top-0'
                          />
                        )}
                        {annotate.drawMode && (
                          <canvas
                            ref={annotate.canvasRef}
                            aria-label='Drawing surface'
                            style={{ width: gestures.baseSize.w, height: gestures.baseSize.h }}
                            className='absolute left-0 top-0 touch-none cursor-crosshair'
                            {...annotate.canvasHandlers}
                          />
                        )}
                      </>
                    )}
                  </div>

                  {hasMany && !mode && (
                    <>
                      <ArrowButton
                        side='left'
                        onClick={(e) => {
                          e.stopPropagation();
                          go(-1);
                        }}
                      />
                      <ArrowButton
                        side='right'
                        onClick={(e) => {
                          e.stopPropagation();
                          go(1);
                        }}
                      />
                    </>
                  )}
                </div>

                {editing && layout === 'desk' && (
                  <ModeDock
                    layout='desk'
                    title={modeTitle ?? ''}
                    headerAction={
                      mode === 'adjust' ? (
                        <ViewerWord
                          probe='adjust-reset'
                          disabled={adjust.isZero}
                          onClick={adjust.reset}
                        >
                          reset
                        </ViewerWord>
                      ) : undefined
                    }
                    onCancel={leaveMode}
                    onSave={saveStage}
                    saveDisabled={stageSaveDisabled}
                    saving={saving}
                  >
                    {mode === 'rotate' ? null : mode === 'adjust' ? (
                      <AdjustTools
                        layout='desk'
                        values={adjust.values}
                        onChange={adjust.setValues}
                        onReset={adjust.reset}
                        status={adjust.status}
                        knob={knob}
                        onKnobChange={setKnob}
                      />
                    ) : (
                      <DrawTools
                        layout='desk'
                        colors={annotate.colors}
                        color={annotate.color}
                        onColorChange={annotate.setColor}
                        widths={annotate.widths}
                        width={annotate.width}
                        onWidthChange={annotate.setWidth}
                        hasStrokes={annotate.hasStrokes}
                        onUndo={annotate.undo}
                        onClear={annotate.clear}
                      />
                    )}
                  </ModeDock>
                )}

                {!editing && showMeta && !isMobile && (
                  <MetaPanel
                    meta={current.meta}
                    actions={panelActions}
                    onUsageNavigate={onUsageNavigate}
                  />
                )}
              </div>

              {editing && layout === 'phone' && (
                <ModeDock
                  layout='phone'
                  title={modeTitle ?? ''}
                  onCancel={leaveMode}
                  onSave={saveStage}
                  saveDisabled={stageSaveDisabled}
                  saving={saving}
                >
                  {mode === 'rotate' ? (
                    <ViewerWord probe='rotate-again' onClick={rotateStep}>
                      ↻ rotate
                    </ViewerWord>
                  ) : mode === 'adjust' ? (
                    <AdjustTools
                      layout='phone'
                      values={adjust.values}
                      onChange={adjust.setValues}
                      onReset={adjust.reset}
                      status={adjust.status}
                      knob={knob}
                      onKnobChange={setKnob}
                    />
                  ) : (
                    <DrawTools
                      layout='phone'
                      colors={annotate.colors}
                      color={annotate.color}
                      onColorChange={annotate.setColor}
                      widths={annotate.widths}
                      width={annotate.width}
                      onWidthChange={annotate.setWidth}
                      hasStrokes={annotate.hasStrokes}
                      onUndo={annotate.undo}
                      onClear={annotate.clear}
                    />
                  )}
                </ModeDock>
              )}
            </>
          )}

          {!editing && notice && <div className={cn('shrink-0', chromeClass)}>{notice}</div>}

          {/* Phone tool bar: rotate · adjust · crop · draw · details as icons, on every
              screen — inside a mode too, so the next mode is one tap away (mockup B). */}
          <div
            role='toolbar'
            aria-label='Media tools'
            className={cn(
              'grid shrink-0 auto-cols-fr grid-flow-col border-t border-bgColor/20 pb-[env(safe-area-inset-bottom)] lg:hidden',
              !editing && chromeClass,
            )}
          >
            {modes.map((m) => (
              <ToolColumn
                key={m.key}
                label={m.word}
                selected={m.active}
                disabled={!stageLive || saving}
                onClick={m.onClick}
              >
                {m.icon}
              </ToolColumn>
            ))}
            {/* Only where the picture has callouts — «next to draw», as the owner put it. */}
            {callouts && (
              <ToolColumn
                label='callouts'
                selected={mode === 'callouts'}
                disabled={saving}
                onClick={toggleCallouts}
              >
                <ChatBubbleIcon className='size-5' />
              </ToolColumn>
            )}
            <ToolColumn
              label='details'
              selected={showMeta}
              disabled={saving}
              onClick={toggleDetails}
            >
              <ShareGlyph className='size-5' />
            </ToolColumn>
          </div>

          {isMobile && (
            <Drawer side='bottom' open={showMeta} onOpenChange={setShowMeta} title='details'>
              <MetaSheet
                meta={current.meta}
                size={currentSize}
                actions={panelActions}
                onUsageNavigate={onUsageNavigate}
              />
            </Drawer>
          )}

          {/* `save` with a place to go back to: the two-row sheet of mockup frame 4. */}
          <Drawer
            side='bottom'
            open={!!choice}
            onOpenChange={(v) => !v && !saving && setChoice(null)}
            title='save'
          >
            <SheetRow
              primary
              probe='viewer-replace'
              icon={<ArrowRightIcon className='size-4' />}
              disabled={saving}
              onClick={() => {
                const c = choice;
                if (c && onReplace) void settle(() => onReplace(c.dataUrl, c.item));
              }}
            >
              {saving ? 'saving…' : 'replace here'}
            </SheetRow>
            <SheetRow
              probe='viewer-save-copy'
              icon={<PlusIcon className='size-4' />}
              disabled={saving}
              onClick={() => {
                const c = choice;
                if (c) void settle(() => saveCopy(c.dataUrl, c.item));
              }}
            >
              save copy
            </SheetRow>
          </Drawer>

          {/* Off-screen preload of the neighbouring images. */}
          {neighbours.map((n, i) => (
            <link key={i} rel='preload' as='image' href={n.src} />
          ))}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Сведения о файле рядом со снимком, а не в отдельном диалоге.
 *
 * Ровно эти строки раньше жили в `MediaInfo` внутри `PreviewMedia`: три колонки адресов и
 * ничего больше — ни id, ни даты, ни blurhash, при том что открывался тот диалог по клику на
 * плитку и был единственным способом что-то о снимке узнать. Панель тёмная, потому что стоит
 * на тёмной сцене: белая колонка сбоку от снимка светила бы в глаза ровно там, куда смотрят.
 */
function MetaPanel({
  meta = {},
  actions,
  onUsageNavigate,
}: {
  meta?: MediaViewerItem['meta'];
  actions: PanelAction[];
  onUsageNavigate?: (href: string) => void;
}) {
  const [copied, setCopied] = useState<string | undefined>(undefined);
  const copy = (url?: string) => {
    if (!url) return;
    navigator.clipboard?.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied(undefined), 1200);
  };
  const created = meta.createdAt ? new Date(meta.createdAt) : undefined;

  return (
    <aside className='w-64 shrink-0 overflow-y-auto border-l border-bgColor/20 px-3 py-2'>
      {/* ДВЕ СТУПЕНИ СЕРОГО НА ВСЮ ПАНЕЛЬ: значение — белое, подпись — `/70`, линейка — `/20`.
          Раньше их было четыре (/60 /40 /20 /10), и читаемый текст стоял на самой слабой. */}
      <div className='mb-1 border-b border-bgColor/20 pb-0.5 text-micro uppercase tracking-group text-bgColor/70'>
        details
      </div>
      <PanelActions actions={actions} tone='dark' />
      <dl className='mb-3'>
        <MetaRow
          label='uploaded'
          value={
            created && !Number.isNaN(created.getTime()) ? created.toLocaleDateString('en-US') : '—'
          }
        />
      </dl>

      {!!meta.renditions?.length && (
        <>
          <div className='mb-1 border-b border-bgColor/20 pb-0.5 text-micro uppercase tracking-group text-bgColor/70'>
            sizes in the bucket
          </div>
          {meta.renditions.map((r) => (
            <div
              key={r.label}
              className='flex items-center gap-2 border-b border-bgColor/20 py-1 text-micro'
            >
              <span className='w-20 shrink-0 uppercase tracking-label text-bgColor/70'>
                {r.label}
              </span>
              <span className='tabular-nums'>
                {r.width && r.height ? `${r.width}×${r.height}` : <EmptyCell />}
              </span>
              <ViewerAction
                onClick={() => copy(r.url)}
                title='copy url'
                aria-label={`copy url: ${r.label}`}
                className='ml-auto px-1.5 py-0'
              >
                {copied === r.url ? 'ok' : 'url'}
              </ViewerAction>
            </div>
          ))}
        </>
      )}

      {/* ГДЕ СТОИТ СНИМОК. Раздел рисуется, только когда ответ есть: `undefined` — «ещё не
          спрашивали», и пустое «used in / —» на таком кадре читалось бы как «нигде», то есть
          как разрешение удалить. Пустой массив — уже ответ, и он проговаривается словами. */}
      {meta.usage && (
        <>
          <div className='mb-1 mt-3 border-b border-bgColor/20 pb-0.5 text-micro uppercase tracking-group text-bgColor/70'>
            used in
          </div>
          {meta.usage.length === 0 ? (
            <div className='py-1 text-micro text-bgColor/70'>
              — nothing links to it, it can be deleted
            </div>
          ) : (
            meta.usage.map((u, i) => (
              <div
                key={`${u.kind}-${u.href}-${u.slot}-${i}`}
                className='border-b border-bgColor/20 py-1 text-micro'
              >
                {/* Ссылка белая с подчёркиванием, а не фиолетовая: сиреневый по системе — цвет
                    ссылки на БЕЛОМ листе, на чёрной сцене он нечитаем. Роль несёт подчёркивание. */}
                {u.href ? (
                  <a
                    href={u.href}
                    className='block truncate underline'
                    onClick={
                      onUsageNavigate
                        ? (e) => {
                            // Только обычный левый клик: Cmd/Ctrl/средняя кнопка должны и дальше
                            // открывать место в новой вкладке, не закрывая просмотрщик.
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                            e.preventDefault();
                            onUsageNavigate(u.href!);
                          }
                        : undefined
                    }
                  >
                    {u.label || u.kind}
                  </a>
                ) : (
                  <span className='block truncate'>{u.label || u.kind}</span>
                )}
                <div className='flex items-baseline gap-2 text-bgColor/70'>
                  <span className='uppercase tracking-label'>{u.kind?.replace(/_/g, ' ')}</span>
                  <span className='ml-auto truncate'>{u.slot || <EmptyCell />}</span>
                </div>
              </div>
            ))
          )}
        </>
      )}
    </aside>
  );
}

function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className='flex justify-between gap-2 border-b border-bgColor/20 py-1 text-micro'>
      <dt className='uppercase tracking-label text-bgColor/70'>{label}</dt>
      <dd className='tabular-nums'>{value}</dd>
    </div>
  );
}

function ArrowButton({
  side,
  onClick,
}: {
  side: 'left' | 'right';
  onClick: (e: React.MouseEvent) => void;
}) {
  const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <button
      type='button'
      aria-label={side === 'left' ? 'Previous' : 'Next'}
      onClick={onClick}
      className={cn(
        // z-10 — локальный стек сцены (стрелка над снимком), не слой страницы.
        'absolute top-1/2 z-10 hidden size-9 -translate-y-1/2 items-center justify-center lg:flex',
        'border border-bgColor/40 bg-black/40 text-bgColor backdrop-blur-sm transition-colors',
        'hover:bg-bgColor hover:text-textColor',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bgColor',
        side === 'left' ? 'left-2 sm:left-4' : 'right-2 sm:right-4',
      )}
    >
      <Icon className='size-5' />
    </button>
  );
}

/** One column of the phone tool bar: an icon, its word for screen readers, 52px tall. */
function ToolColumn({
  label,
  children,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  children?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <ViewerAction
      selected={selected}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      className='flex min-h-13 items-center justify-center border-transparent p-0 disabled:opacity-50 [&_svg]:size-5.5'
    >
      {children}
    </ViewerAction>
  );
}

/** A row of the phone sheets: icon + word, full width, 44px tall. */
function SheetRow({
  icon,
  children,
  danger,
  primary,
  probe,
  disabled,
  onClick,
}: {
  icon?: ReactNode;
  children: ReactNode;
  danger?: boolean;
  /** The answer most people want, inverted (the save sheet's `replace here`). */
  primary?: boolean;
  probe?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      disabled={disabled}
      onClick={onClick}
      data-probe={probe}
      className={cn(
        'flex min-h-11 w-full items-center gap-3 border-b border-hairline px-1 text-left',
        danger && 'text-error',
        primary && 'bg-textColor px-2 text-bgColor',
      )}
    >
      <span className='flex size-5 shrink-0 items-center justify-center'>{icon}</span>
      <span className='uppercase tracking-label text-micro'>{children}</span>
    </Button>
  );
}

/** A door at the top of `details`: the viewer's own or the screen's. */
interface PanelAction {
  key: string;
  label: string;
  /** Said in place of the label once the button has done its thing (`copied`). */
  doneLabel?: string;
  icon?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  /** Ask once more before acting: the first tap arms the button, the second one acts. */
  confirm?: string;
  onClick: () => void;
}

/**
 * The doors of `details` — the desktop column and the phone sheet draw the SAME buttons, so a door
 * never exists on one screen and not the other. Compact, one row that wraps.
 */
function PanelActions({ actions, tone }: { actions: PanelAction[]; tone: 'dark' | 'light' }) {
  const [done, setDone] = useState<string | undefined>(undefined);
  const [armed, setArmed] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(undefined), 1200);
    return () => clearTimeout(t);
  }, [done]);
  if (!actions.length) return null;

  return (
    <div className='mb-3 flex flex-wrap gap-1.5' data-probe='viewer-details-actions'>
      {actions.map((a) => {
        const word =
          armed === a.key && a.confirm
            ? a.confirm
            : done === a.key && a.doneLabel
              ? a.doneLabel
              : a.label;
        const run = () => {
          if (a.confirm && armed !== a.key) {
            setArmed(a.key);
            return;
          }
          setArmed(undefined);
          a.onClick();
          if (a.doneLabel) setDone(a.key);
        };
        return tone === 'dark' ? (
          <ViewerAction
            key={a.key}
            disabled={a.disabled}
            onClick={run}
            className={cn('px-1.5 py-0.5', a.danger && 'text-error')}
          >
            {word}
          </ViewerAction>
        ) : (
          <Button
            key={a.key}
            variant='secondary'
            size='sm'
            disabled={a.disabled}
            onClick={run}
            className={cn('min-h-11 px-2', a.danger && 'text-error')}
          >
            <span className='flex items-center gap-1.5'>
              {a.icon}
              {word}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
/**
 * Phone info sheet (frame 2a): the few facts you came for — size, date, where it is used — and
 * the bucket details folded under `technical`. Light, because it is a sheet over the page.
 */
function MetaSheet({
  meta = {},
  size,
  actions,
  onUsageNavigate,
}: {
  meta?: MediaViewerItem['meta'];
  size?: string;
  actions: PanelAction[];
  onUsageNavigate?: (href: string) => void;
}) {
  const [copied, setCopied] = useState<string | undefined>(undefined);
  const copy = (url?: string) => {
    if (!url) return;
    void navigator.clipboard?.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied(undefined), 1200);
  };
  const created = meta.createdAt ? new Date(meta.createdAt) : undefined;
  const uploaded =
    created && !Number.isNaN(created.getTime())
      ? created.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      : undefined;
  const label = 'text-micro uppercase tracking-label text-labelColor';

  return (
    <div className='flex flex-col gap-3 text-micro'>
      <PanelActions actions={actions} tone='light' />
      <dl>
        <div className='flex justify-between gap-2 border-b border-hairline py-2'>
          <dt className={label}>size</dt>
          <dd className='tabular-nums'>{size ?? <EmptyCell />}</dd>
        </div>
        <div className='flex justify-between gap-2 border-b border-hairline py-2'>
          <dt className={label}>uploaded</dt>
          <dd className='tabular-nums'>{uploaded ?? <EmptyCell />}</dd>
        </div>
      </dl>

      {meta.usage && (
        <div>
          <div className={cn(label, 'border-b border-borderColor pb-1')}>
            used in · {meta.usage.length}
          </div>
          {meta.usage.length === 0 ? (
            <div className='py-2 text-labelColor'>not used</div>
          ) : (
            meta.usage.map((u, i) => {
              const body = (
                <>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate'>{u.label || u.kind}</span>
                    <span className='block truncate text-labelColor'>
                      {[u.kind?.replace(/_/g, ' '), u.slot].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {u.href && <span aria-hidden>→</span>}
                </>
              );
              const row = 'flex min-h-11 items-center gap-2 border-b border-hairline py-1';
              return u.href ? (
                <a
                  key={`${u.kind}-${u.href}-${u.slot}-${i}`}
                  href={u.href}
                  className={row}
                  onClick={
                    onUsageNavigate
                      ? (e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                          e.preventDefault();
                          onUsageNavigate(u.href!);
                        }
                      : undefined
                  }
                >
                  {body}
                </a>
              ) : (
                <div key={`${u.kind}-${u.slot}-${i}`} className={row}>
                  {body}
                </div>
              );
            })
          )}
        </div>
      )}

      <details className='group'>
        <summary className={cn(label, 'flex min-h-11 cursor-pointer list-none items-center gap-1')}>
          technical
          <FoldCaret open='details' />
        </summary>
        <dl>
          {meta.renditions?.map((r) => (
            <div key={r.label} className='flex items-center gap-2 border-b border-hairline py-1'>
              <dt className={cn(label, 'w-24 shrink-0')}>{r.label}</dt>
              <dd className='tabular-nums'>
                {r.width && r.height ? `${r.width}×${r.height}` : <EmptyCell />}
              </dd>
              <Button
                variant='underline'
                size='sm'
                className='ml-auto min-h-11'
                aria-label={`copy url: ${r.label}`}
                onClick={() => copy(r.url)}
              >
                {copied === r.url ? 'copied' : 'copy url'}
              </Button>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
