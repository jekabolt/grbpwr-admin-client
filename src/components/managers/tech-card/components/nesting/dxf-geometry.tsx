// ОДИН разбор DXF на всю вкладку выкроек — и его результат в двух картинках.
//
// Раньше одни и те же файлы карточки скачивались и разбирались ТРИЖДЫ, без единого общего кэша:
// проверка размеров на панели выкроек (ради токенов размера), предпросмотр на панели деталей кроя
// (ради контура под курсором) и сама раскладка. Каждый из них платил десятками мегабайт с CDN за
// свой кусочек одного и того же ответа, и оператор, прошедший по вкладке сверху вниз, платил
// трижды. Общий кэш — то, что позволило убрать кнопки: разбор, который платится один раз на
// карточку, не нужно заказывать отдельным действием.
//
// Здесь это сведено к одному запросу в React Query, ключуемому СОДЕРЖИМЫМ пачки (скоуп + url).
// Второй читатель той же пачки получает готовую геометрию мгновенно, а `staleTime: Infinity`
// означает буквальное «файл по этому url не меняется»: перезалитая выкройка приезжает с новым
// url, то есть с новым ключом, — инвалидировать нечего.
//
// ОГОВОРКА К КЛЮЧУ: в подпись входит и скоуп, а не только url. Перепривязка листа к другой ткани
// (и разбор строк BOM по назначениям, от которого скоупы схлопываются) поэтому собирает НОВЫЙ
// bundle: `scopeByFile` — часть ответа, и старый нельзя переиспользовать целиком. Сам файл при этом
// больше не качается и не разбирается: воркер держит постоянный per-url parse cache и возвращает
// `sourceIndices`, по которому соответствие скоупов строится заново. Индексы по-прежнему считаются
// только среди доехавших файлов — недокачанный лист не может сдвинуть детали к чужой ткани.
//
// `enabled` больше НЕ означает «человек нажал кнопку»: кнопок разбора не осталось, панели
// включаются сами. Он означает «экран, которому нужны эти файлы, ОТКРЫТ» — вкладки карточки
// смонтированы все сразу и прячутся через `hidden`, так что без этого различия карточка качала бы
// десятки мегабайт всякому, кто зашёл править BOM. Заплатив один раз, оператор получает и покрытие
// размеров, и формы деталей, и миниатюры листов: обе панели вкладки просят одну и ту же пачку.
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { grainDisplaySegment } from 'lib/nesting/geom/grain-display';
import { NEST_DEFAULTS, type PieceDTO } from 'lib/nesting/types';
import { NestingWorkerClient } from 'lib/nesting/worker/client';
import { retryWorkerLoad } from 'lib/worker-load';
import type { ConversionManifest } from 'lib/pattern-import/types';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { clothPatternDefs, hatchId } from '../cloth-hatch';
import { GrainArrow } from '../grain-arrow';
import type { PieceClothState } from '../piece-cloth';
import { normBlock } from './block-code';
import { defaultContourLayer, layerOptions } from './contour-layer';
import { defaultGrainLayer, grainLayerOptions } from './grain';
import { NO_DXF_DOWNLOADED, sheetDownloadFailed } from './dxf-warnings';
import {
  aliasIdentity,
  splitPiecesBySize,
  useDictionarySizeTokens,
  type BlockSplit,
} from './use-block-sizes';

/** Лист выкройки вместе с РАЗРЕШЁННЫМ скоупом ткани, в котором он лежит. */
export type ScopedDxfFile = { scopeKey: string; name: string; url: string };

/** Связь «деталь кроя → блок», как её видит таблица: имя блока и скоуп, в котором оно значит. */
export type PieceBlockRef = { scopeKey: string; block: string };

export type DxfBundle = {
  pieces: PieceDTO[];
  // Индекс файла в РАЗОБРАННОЙ пачке → скоуп. Не в исходной: недокачанные файлы из пачки
  // выпадают, и индексы после них сдвигаются — сопоставлять их с исходным списком напрямую
  // значит приписать деталям чужую ткань, то есть ровно ту ошибку, от которой скоуп и спасает.
  scopeByFile: Map<number, string>;
  /** Индекс файла в РАЗОБРАННОЙ пачке → url листа (удаление листа читает его блоки, L6b). */
  urlByFile?: Map<number, string>;
  warnings: string[];
  /**
   * Манифест конвертации по url листа (MF-C): только у листов, которые написал наш импорт
   * (lib/pattern-import). Нужен вкладке выкроек целиком — бейдж «converted» и повторный импорт
   * («заменить лист»); детали несут свои факты сами (PieceDTO.manifest). Ключ — url, а не индекс:
   * недокачанные файлы сдвигают индексы пачки.
   */
  manifestByUrl?: Map<string, ConversionManifest>;
  /** Codex C3: url → why its manifest was not trusted (geometry / gate mismatch). */
  manifestDistrustByUrl?: Map<string, string>;
};

/** Ключ кэша = СОДЕРЖИМОЕ пачки. Родитель пересобирает массив на каждый рендер формы. */
export function filesSignature(files: readonly ScopedDxfFile[]): string {
  return files.map((f) => `${f.scopeKey}|${f.url}`).join('\n');
}

/**
 * Опции запроса — ОДНО определение ключа и функции на всех читателей.
 *
 * Отдельно от хука, потому что читать этот разбор нужно не только рендером: панель выкроек
 * дожидается его императивно (`queryClient.fetchQuery`), чтобы посчитать по тем же деталям
 * покрытие размеров. Если бы у императивного пути был свой ключ или своя функция, «⌕ разобрать
 * файлы» качала бы каждый файл дважды — ровно то, от чего этот модуль и заводился.
 */
export function dxfGeometryQuery(files: readonly ScopedDxfFile[]) {
  const sig = filesSignature(files);
  const snapshot = files.map((f) => ({ ...f }));
  return {
    queryKey: ['dxf-geometry', sig] as const,
    staleTime: Infinity,
    // Геометрия целой карточки — это мегабайты в куче. Пять минут после того, как её перестали
    // показывать, — достаточный запас, чтобы переход между вкладками не платил повторно, и
    // достаточно короткий, чтобы вкладка, оставленная открытой на день, не держала их вечно.
    gcTime: 5 * 60_000,
    // Ретрай тут вреден: недоступный CDN — это ответ («не удалось скачать»), с которым экран
    // умеет жить, а повтор стоит второго скачивания всего, что скачалось.
    retry: false,
    // Воркер, который не загрузился, — другое дело: файлы не качались вовсе, и новая попытка ничего
    // не повторяет. Недоступный CDN этим не будит: его ошибка не WorkerLoadError.
    refetchOnWindowFocus: retryWorkerLoad,
    refetchOnReconnect: retryWorkerLoad,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<DxfBundle> => {
      const client = new NestingWorkerClient();
      const abort = () => client.terminate();
      signal.addEventListener('abort', abort);
      try {
        // Cache lookup, parallel download of misses, and parsing all live in the worker. Besides
        // keeping IndexedDB's own structured clone off the main thread, this lets a cache hit skip
        // the network entirely. A failed download remains one warning; other files still open.
        if (signal.aborted) throw new Error('parsing cancelled');
        const out = await client.parseSources(
          snapshot.map(({ name, url }) => ({ name, url })),
          {
            unit: 'auto',
            tol: NEST_DEFAULTS.tol,
            tolChain: NEST_DEFAULTS.tolChain,
          },
        );
        if (out.sourceIndices.length === 0) throw new Error(NO_DXF_DOWNLOADED);
        const scopeByFile = new Map<number, string>();
        const urlByFile = new Map<number, string>();
        out.sourceIndices.forEach((sourceIndex, fileIndex) => {
          scopeByFile.set(fileIndex, snapshot[sourceIndex].scopeKey);
          urlByFile.set(fileIndex, snapshot[sourceIndex].url);
        });
        const warnings = out.downloadFailedIndices.map((index) =>
          sheetDownloadFailed(snapshot[index].name),
        );
        const manifestByUrl = new Map<string, ConversionManifest>();
        (out.manifests ?? []).forEach((m, i) => {
          const url = urlByFile.get(i);
          if (m && url) manifestByUrl.set(url, m);
        });
        const manifestDistrustByUrl = new Map<string, string>();
        (out.manifestDistrust ?? []).forEach((why, i) => {
          const url = urlByFile.get(i);
          if (why && url) manifestDistrustByUrl.set(url, why);
        });
        return {
          pieces: out.pieces,
          scopeByFile,
          urlByFile,
          warnings: [...warnings, ...out.warnings],
          manifestByUrl,
          manifestDistrustByUrl,
        };
      } finally {
        // Контуры уже уехали на главный поток вместе с ответом — держать воркер (а в нём всю
        // разобранную геометрию) до перезагрузки страницы незачем. `terminate()` идемпотентен.
        signal.removeEventListener('abort', abort);
        client.terminate();
      }
    },
  };
}

/**
 * Скачать и разобрать пачку выкроек. Один запрос на пачку, общий для всех читателей.
 *
 * `enabled=false` — разбор не стартует, но уже лежащий в кэше ответ ОТДАЁТСЯ: экран, который ещё
 * не просили качать, ничего не качает, а если ту же пачку уже разобрал сосед — рисует по готовому.
 * Это не побочный эффект, а способ, которым панель деталей кроя и панель выкроек делят один разбор.
 */
export function useDxfGeometry(
  files: readonly ScopedDxfFile[],
  enabled: boolean,
): UseQueryResult<DxfBundle, Error> {
  return useQuery<DxfBundle, Error>({
    ...dxfGeometryQuery(files),
    enabled: enabled && files.length > 0,
  });
}

export type DxfIndex = {
  split: BlockSplit;
  contourLayer: string;
  grainLayer: string;
  /** `{скоуп}|{идентичность блока в нижнем регистре}` → размер → контуры. */
  byKey: Map<string, Map<string, PieceDTO[]>>;
  /** Индексы файлов разобранной пачки, лежащие в этом скоупе. */
  filesOfScope: Map<string, number[]>;
};

type SizeTokenLookup = { has(token: string): boolean };

/** The uncached reference derivation, exported for the fixture equality benchmark. */
export function buildDxfIndex(bundle: DxfBundle, dictTokens: SizeTokenLookup): DxfIndex {
  const split = splitPiecesBySize(bundle.pieces, dictTokens);
  const contourLayer = defaultContourLayer(layerOptions(bundle.pieces, split.codeById));
  const grainLayer = defaultGrainLayer(grainLayerOptions(bundle.pieces));
  const byKey = new Map<string, Map<string, PieceDTO[]>>();
  const filesOfScope = new Map<string, number[]>();
  for (const [fileIndex, scope] of bundle.scopeByFile) {
    filesOfScope.set(scope, [...(filesOfScope.get(scope) ?? []), fileIndex]);
  }
  for (const piece of bundle.pieces) {
    const code = split.codeById.get(piece.id);
    const identity = normBlock(code?.identity ?? piece.blockName ?? '');
    if (!identity) continue; // безымянный контур ни к какой детали кроя не привязан
    const scope = bundle.scopeByFile.get(piece.fileIndex ?? -1) ?? '';
    const key = `${scope}|${identity.toLowerCase()}`;
    const bySize = byKey.get(key) ?? new Map<string, PieceDTO[]>();
    const size = code?.size ?? '';
    bySize.set(size, [...(bySize.get(size) ?? []), piece]);
    byKey.set(key, bySize);
  }
  return { split, contourLayer, grainLayer, byKey, filesOfScope };
}

// React Query gives every reader the same bundle object, and the dictionary token map is stable
// until the dictionary changes. Cache on both identities so nine mounted readers share literally
// one index without extending either object's lifetime.
const dxfIndexCache = new WeakMap<DxfBundle, WeakMap<object, DxfIndex>>();

export function cachedDxfIndex(bundle: DxfBundle, dictTokens: SizeTokenLookup): DxfIndex {
  const tokenKey = dictTokens as object;
  let byTokens = dxfIndexCache.get(bundle);
  if (!byTokens) {
    byTokens = new WeakMap<object, DxfIndex>();
    dxfIndexCache.set(bundle, byTokens);
  }
  let index = byTokens.get(tokenKey);
  if (!index) {
    index = buildDxfIndex(bundle, dictTokens);
    byTokens.set(tokenKey, index);
  }
  return index;
}

/**
 * Контуры, разложенные по (скоуп, деталь чертежа, размер).
 *
 * Слой контура ПРЕДПОЧИТАЕТСЯ тот же, что в диалоге сопоставления: настоящая деталь ГРАДУИРУЕТСЯ,
 * а линия шва и справочный контур базового размера — нет, и показать линию шва вместо линии кроя
 * значит показать габарит без припуска. Но фильтровать по нему НАСМЕРТЬ нельзя: слой выбирается
 * один на всю пачку, а файл подклада законно чертит на другом — и деталь, которая в чертеже есть,
 * объявлялась бы ненайденной. Поэтому кладём всё, а выбираем при показе.
 */
export function useDxfIndex(bundle: DxfBundle | undefined): DxfIndex | null {
  const dictTokens = useDictionarySizeTokens();
  return useMemo(() => (bundle ? cachedDxfIndex(bundle, dictTokens) : null), [bundle, dictTokens]);
}

export type FoundPiece = {
  piece: PieceDTO;
  block: string;
  size: string;
  instances: number;
  layer: string;
  grainLayer?: string;
  sizes: string[];
  /**
   * Every contour of this block in this size from the file `piece` came from, one per layer (cut
   * line, sewing line, mode-B loop). The tiles draw `piece`; the assembly skeleton needs them all
   * to find the SEWING line (`seamPieceOf`). Optional: hand-built pieces (probes) may omit it.
   */
  layers?: PieceDTO[];
};

/**
 * Найти в чертеже деталь по её привязкам. Первая привязка, которая нашлась, и выигрывает —
 * порядок задаёт вызывающий.
 */
export function findPiece(
  index: DxfIndex | null,
  refs: readonly PieceBlockRef[],
  /** A graded size to read instead of the median one (the 3D doll's size selector). */
  atSize?: string,
): FoundPiece | null {
  if (!index || refs.length === 0) return null;
  for (const r of refs) {
    // Сохранённый алиас может нести размер прямо в имени («BP_1_XS») — сворачиваем к идентичности
    // тем же правилом, что и диалог сопоставления, иначе ключи разойдутся. Правило спрашивает
    // ФАЙЛ: «FP_L» — это левая полочка целиком, и срезать у неё «L» только потому, что в ряду есть
    // размер L, значит искать деталь под именем, которого в чертеже нет (см. aliasIdentity).
    const identity = aliasIdentity(r.block, index.split);
    const bySize = index.byKey.get(`${r.scopeKey}|${identity.toLowerCase()}`);
    if (!bySize || bySize.size === 0) continue;
    // Один чертёж несёт всю градацию. Показываем СРЕДИННЫЙ размер: силуэт у всех один, а базовый
    // размер — то, как деталь представляют себе в лекальном цеху.
    const sizes = [...bySize.keys()].sort(
      (a, b) => (index.split.orderOfSize.get(a) ?? 1e6) - (index.split.orderOfSize.get(b) ?? 1e6),
    );
    if (atSize !== undefined && !bySize.has(atSize)) continue;
    const size = atSize ?? sizes[Math.floor((sizes.length - 1) / 2)];
    const list = bySize.get(size)!;
    // Линия кроя, если она у этой детали есть; иначе то, что в файле нарисовано вообще — показать
    // не тот слой честнее, чем сказать «детали нет».
    const onLayer = list.filter((p) => (p.layer ?? '') === index.contourLayer);
    const drawn = onLayer.length > 0 ? onLayer : list;
    // Сколько раз деталь лежит в ОДНОМ листе, а не сумма по листам: два листа одной ткани и одного
    // размера — это обычно две РЕВИЗИИ одного чертежа, и сложенные они прочитались бы как «деталь
    // идёт по две на изделие». Тот же максимум-по-файлам, что считает диалог сопоставления.
    const perFile = new Map<number, number>();
    for (const p of drawn) {
      const fi = p.fileIndex ?? -1;
      perFile.set(fi, (perFile.get(fi) ?? 0) + 1);
    }
    return {
      piece: drawn[0],
      block: identity,
      size,
      instances: Math.max(...perFile.values()),
      layer: drawn[0].layer ?? '',
      grainLayer: index.grainLayer,
      sizes,
      layers: list.filter((p) => p.fileIndex === drawn[0].fileIndex),
    };
  }
  return null;
}

// Чертёжные координаты → экранные: DXF считает Y вверх, SVG — вниз. Инвертируем в числах, как и
// лист сопоставления, а не групповым transform — под ним зеркалились бы подписи.
const vy = (y: number) => -y;

/** Габарит в сантиметрах, как его печатают рядом с контуром. */
export const fmtCm = (cm: number) => (cm >= 100 ? cm.toFixed(0) : cm.toFixed(1));

// Бокс рисования по умолчанию — на случай, когда роль ткани дали, а бокс нет: плитка 48×48 за
// вычетом паддингов её обёртки. Точность здесь не важна (шаг решётки уедет на проценты), важно, что
// делить на ноль нечем: bbox детали всегда положителен, а вот проп мог не доехать.
const HATCH_BOX_FALLBACK = { w: 40, h: 30 };

/**
 * Одна деталь в СВОИХ координатах: контур, внутренняя геометрия (линия шва, надсечки, свёрла) и
 * долевая. `poly` и `inner` уже нормализованы к габариту детали, `grain` — нет: он приходит в
 * абсолютных координатах чертежа, поэтому сдвигается на origin детали.
 *
 * `memo`, и это не оптимизация впрок: панель деталей рисует по контуру НА КАЖДОЙ плитке (20–40
 * штук), а её форма перерисовывает весь таб на каждый ввод символа. Пропсы стабильны — `piece`
 * живёт в кэше React Query, слой и класс — строки, — так что без memo каждая клавиша заново
 * сериализовала бы 40 полных SVG. `outlineOnly` — для тех же плиток: только внешний контур, без
 * внутренней геометрии и без долевой — на иконке она не нужна, долевая нужна там, где кроят
 * (лист деталей, раскладка, печать); крупный контур панели рисует всё.
 *
 * ШТРИХОВКА ТКАНИ приезжает СКАЛЯРАМИ (`hatchRole` / `hatchW` / `hatchH`), а не объектом, и это
 * условие работы memo, а не вкус: memo сравнивает пропсы поверхностно, и собранный в JSX объект
 * `hatch={{…}}` был бы новым на каждый рендер — сорок силуэтов пересобирались бы на каждый символ,
 * введённый в примечание шага. `hatchW`/`hatchH` — БОКС РИСОВАНИЯ в CSS-пикселях (вызывающий уже
 * вычел свои паддинги), из него считается `u`; ResizeObserver здесь не заводится сознательно —
 * бокс известен раскладке, и мерить его с экрана значит платить лэйаутом за то, что уже посчитано.
 */
export const PieceShape = memo(function PieceShape({
  piece,
  grainLayer,
  className,
  outlineOnly,
  hatchRole,
  hatchW,
  hatchH,
  grainAtAnySize,
}: {
  piece: PieceDTO;
  grainLayer: string;
  className?: string;
  outlineOnly?: boolean;
  /** Paper is cut from: a small piece still shows its grain line. */
  grainAtAnySize?: boolean;
  hatchRole?: PieceClothState;
  hatchW?: number;
  hatchH?: number;
}) {
  const pad = Math.max(piece.bboxW, piece.bboxH, 1) * 0.06;
  const box = {
    x: -pad,
    y: -piece.bboxH - pad,
    w: piece.bboxW + 2 * pad,
    h: piece.bboxH + 2 * pad,
  };
  const points = piece.poly.map((pt) => `${pt.x},${vy(pt.y)}`).join(' ');
  const inner = outlineOnly ? [] : (piece.inner ?? []).filter((c) => c.layer !== grainLayer);
  // Долевую можно положить на место только зная, где деталь лежала в чертеже. У детали без origin
  // её просто не рисуем — нарисованная от нуля, она ушла бы мимо контура.
  const grain =
    grainLayer && piece.originX != null && piece.originY != null
      ? (piece.grain ?? []).filter((g) => g.layer === grainLayer)
      : [];
  const ox = piece.originX ?? 0;
  const oy = piece.originY ?? 0;
  const grainCandidate = grain.length === 1 ? grain[0] : null;
  const grainSegment = useMemo(
    () =>
      grainCandidate
        ? grainDisplaySegment([piece.poly], {
            a: { x: grainCandidate.a.x - ox, y: grainCandidate.a.y - oy },
            b: { x: grainCandidate.b.x - ox, y: grainCandidate.b.y - oy },
          })
        : null,
    [grainCandidate, piece.poly, ox, oy],
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [measured, setMeasured] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!grainSegment || (hatchW && hatchH) || typeof ResizeObserver === 'undefined') return;
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setMeasured({ w: rect.width, h: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [grainSegment, hatchW, hatchH]);

  // id паттерна — на ИНСТАНС компонента, не на роль и не на деталь. `url(#id)` резолвится
  // документо-глобально в ПЕРВЫЙ подходящий def, а `u` считается из viewBox конкретной детали —
  // общий id молча выдал бы всем плиткам решётку чужого масштаба, и дефект выглядел бы как «шаг
  // штриховки почему-то разный», а не как ошибка идентификатора.
  const patternId = hatchId('hatch', useId());
  // `xMidYMid meet` вписывает viewBox в бокс по МЕНЬШЕЙ из двух долей — она и есть число
  // CSS-пикселей на user unit; `u` обратно ей. Перепутать оси здесь = увести шаг решётки на
  // десятки процентов по аспекту детали.
  const renderW = hatchW && hatchW > 0 ? hatchW : measured?.w || HATCH_BOX_FALLBACK.w;
  const renderH = hatchH && hatchH > 0 ? hatchH : measured?.h || HATCH_BOX_FALLBACK.h;
  const px = Math.min(renderW / box.w, renderH / box.h);
  // Роли без знака (`unbound`, и любая будущая `flat`) отдают null — и путь ниже уходит на
  // сегодняшнюю разметку буква в букву, без единого лишнего узла.
  const patternDefs = hatchRole ? clothPatternDefs(patternId, hatchRole, 1 / (px || 1)) : null;

  return (
    <svg
      ref={svgRef}
      xmlns='http://www.w3.org/2000/svg'
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      className={className ?? 'block h-full w-full'}
      role='img'
      aria-label={`piece contour ${piece.blockName ?? piece.name}`}
    >
      {patternDefs ? (
        <>
          <defs>{patternDefs}</defs>
          {/* ТРИ слоя по одним и тем же точкам, и у каждого paint-свойства — ИНЛАЙНОВЫМ style.
              Поверхности с силуэтами кроют потомков классом SILHOUETTE_INK
              (`[&_polygon]:fill-[#dedede] … [stroke-width:1px]`), а CSS бьёт presentation-атрибуты:
              поставь то же самое атрибутами — паттерн зальётся серым, а белая обкладка ужмётся с
              3px до 1px. Дифф при этом будет идеальным, а дефект — в другом файле. */}
          <polygon points={points} style={{ fill: `url(#${patternId})` }} />
          {/* Обкладка: немасштабируемые 3px белого ПОД контуром — гарантия, что заливка (у
              утеплителя это почти половина площади) не съест линию кроя. Так разрез и рисуют на
              бумаге. `strokeLinejoin='round'` обязателен ЗДЕСЬ ТАК ЖЕ, как у чернильного контура:
              митровый угол белой обкладки на остром мысу (воротник, вытачка) выстреливает шипом до
              4× толщины — до 12px белого ЗА пределами детали, которые верхняя 1px линия не
              накрывает. */}
          <polygon
            points={points}
            style={{ fill: 'none', stroke: '#fff', strokeWidth: 3 }}
            vectorEffect='non-scaling-stroke'
            strokeLinejoin='round'
          />
          <polygon
            points={points}
            style={{ fill: 'none', stroke: '#000', strokeWidth: 1 }}
            vectorEffect='non-scaling-stroke'
            strokeLinejoin='round'
          />
        </>
      ) : (
        <polygon
          points={points}
          fill='var(--color-pageBg)'
          stroke='#111111'
          strokeWidth={box.w / 120 || 0.01}
          strokeLinejoin='round'
        />
      )}
      {inner.length > 0 && (
        <g fill='none' stroke='#8a8a8a' strokeWidth={box.w / 300 || 0.01}>
          {inner.map((c, i) => {
            const pts = c.pts.map((pt) => `${pt.x},${vy(pt.y)}`).join(' ');
            return c.closed ? <polygon key={i} points={pts} /> : <polyline key={i} points={pts} />;
          })}
        </g>
      )}
      {/* Ровно один отрезок = то, что ориентация считает долевой (см. grain.ts). Несколько —
          значит слой несёт не только её, и показывать «долевую» было бы выдумкой. */}
      {grainSegment && !outlineOnly && (grainAtAnySize || Math.min(renderW, renderH) >= 24) && (
        <GrainArrow
          segment={{
            a: { x: grainSegment.a.x, y: vy(grainSegment.a.y) },
            b: { x: grainSegment.b.x, y: vy(grainSegment.b.y) },
          }}
          pxPerUnit={px}
          minRenderedLengthPx={grainAtAnySize ? 0 : undefined}
        />
      )}
    </svg>
  );
});

/**
 * Миниатюра ЛИСТА: все детали одного скоупа в координатах чертежа, только внешние контуры.
 *
 * Это не превью для чтения, а опознавательный знак материала на плитке: по силуэтам сразу видно,
 * лежит ли под «подкладкой» подкладка или туда по ошибке привязали корпус. Поэтому ни линии шва,
 * ни долевой, ни подписей — только очертания, тонкой линией.
 */
export function SheetThumb({
  index,
  scopeKey,
  className,
  limit = 24,
}: {
  index: DxfIndex;
  scopeKey: string;
  className?: string;
  limit?: number;
}) {
  const shapes = useMemo(() => {
    // Один размер на миниатюру, иначе градация нарисует один и тот же силуэт пять раз внахлёст.
    // Берём срединный — тот же выбор, что у контура детали.
    const picked: PieceDTO[] = [];
    for (const [key, bySize] of index.byKey) {
      if (!key.startsWith(`${scopeKey}|`)) continue;
      const sizes = [...bySize.keys()].sort(
        (a, b) => (index.split.orderOfSize.get(a) ?? 1e6) - (index.split.orderOfSize.get(b) ?? 1e6),
      );
      const list = bySize.get(sizes[Math.floor((sizes.length - 1) / 2)]) ?? [];
      const onLayer = list.filter((p) => (p.layer ?? '') === index.contourLayer);
      const drawn = (onLayer.length > 0 ? onLayer : list)[0];
      if (drawn) picked.push(drawn);
    }
    return picked.slice(0, limit);
  }, [index, scopeKey, limit]);

  if (shapes.length === 0) return null;

  // Детали ставятся В РЯД по их собственным габаритам, а не берутся с их местами в чертеже: в
  // файле они могут лежать сколь угодно далеко друг от друга (и лежат — конструктор раскладывает
  // их по листам как ему удобно), и общий bbox чертежа сжал бы силуэты в точки. Ряд — это уже не
  // «как в файле», но это и не заявка на раскладку: миниатюра отвечает только на «что это за
  // детали», и низы у них выровнены ровно затем, чтобы масштаб читался.
  //
  // Контур приходит нормализованным к собственному bbox (poly: origin в углу bbox детали), так
  // что сдвиг по X — это и есть всё размещение, а vy() кладёт деталь на нулевую линию снизу.
  const gap = Math.max(...shapes.map((piece) => piece.bboxW)) * 0.12;
  const height = Math.max(...shapes.map((piece) => piece.bboxH), 1);
  let x = 0;
  const placed = shapes.map((piece) => {
    const at = x;
    x += piece.bboxW + gap;
    return { piece, at };
  });
  const total = Math.max(x - gap, 1);

  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox={`0 ${-height} ${total} ${height}`}
      preserveAspectRatio='xMidYMid meet'
      className={className}
      role='img'
      aria-label={`piece silhouettes: ${shapes.length}`}
    >
      {placed.map(({ piece, at }, i) => {
        const points = piece.poly.map((point) => `${point.x + at},${vy(point.y)}`).join(' ');
        return (
          <g key={i}>
            <polygon
              points={points}
              fill='var(--color-warning)'
              fillOpacity={0.12}
              stroke='var(--color-warning)'
              strokeOpacity={0.8}
              strokeWidth={1}
              vectorEffect='non-scaling-stroke'
              strokeLinejoin='round'
            />
          </g>
        );
      })}
    </svg>
  );
}
