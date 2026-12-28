// ПЕЧАТЬ СХЕМЫ СБОРКИ — голый маршрут (механика A, см. print/sheet.tsx): страница вне Layout, лист
// лежит в обычном потоке. Лист набирается арифметикой в миллиметрах (paper.ts) и рисуется SVG; кнопка
// «download pdf» отдаёт ФАЙЛ размером с лист (paper-pdf.ts), а не диалог печати — владелец: «файл
// должен скачиваться, размером с канвас, на который помещается вся диаграмма». ⌘P всё равно работает:
// `@page { size }` объявлен под лист, а PageFurniture (A4) здесь не подключён.
//
// Печатается СОХРАНЁННАЯ карточка (GetTechCard), не черновик редактора: бумага в цеху обязана
// совпадать с тем, что лежит в базе, а не с тем, что было на экране у того, кто нажал кнопку.
//
// Выборы оператора живут в адресе (`?form=route|map&shapes=on|off&size=w600|h900`), чтобы ссылку
// можно было отдать как есть: ROUTE — ведомость операций с дорожками узлов (основной документ), MAP —
// дерево карточек узлов; силуэты деталей — из DXF карточки, только там, где чертежи вообще есть;
// `size` — свой размер файла по одной стороне (вторая из пропорции), без него файл размером с лист.
import { PrintDegradedNotice } from 'components/managers/print/degraded-notice';
import { depStatus, usePrintReady, type PrintDep } from 'components/managers/print/use-print-ready';
import {
  cutStripsOfCard,
  stripRefsOf,
} from 'components/managers/tech-card/components/cut-strips/strip-pieces';
import { useTechCard } from 'components/managers/tech-cards/components/useTechCardQuery';
import { ROUTES } from 'constants/routes';
import type { common_TechCard, common_TechCardInsert } from 'api/proto-http/admin';
import { notify } from 'lib/stores/store';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { useParams, useSearchParams } from 'react-router-dom';
import { BackLink, Button, Chip, ChipRow, Input, Text, Loader } from 'ui';
import { operationHeading, zoneLabel } from '../components/operation-options';
import type { WorkCatalog } from '../components/operation-work';
import { pieceRefKey } from '../components/piece-block-refs';
import { mapTechCardToForm, type TechCardFormData } from '../components/schema';
import { skuToSeasonLabel } from '../components/season-util';
import { usePieceShapes } from '../components/use-piece-shapes';
import { useOperationWorkCatalog } from '../components/useOperationWorkCatalog';
import { useTechCardReleases } from '../components/useSamples';
import {
  CardUnitPicturesProvider,
  StepResultUnitPicturesProvider,
  useCardSeamGraph,
} from '../components/card-unit-pictures';
import { firstColorwayCloth, useCardCategoryNames } from '../components/skeleton-card-inputs';
import { StepResultProvider } from '../components/step-seams/step-result-context';
import { StepSeamsProvider } from '../components/step-seams/step-seams-context';
import { useUnitPictures } from '../components/unit-silhouette';
import { assemblyPrintModel, type PrintCardInput } from './model';
import {
  typesetMap,
  typesetRoute,
  typesetSeams,
  type SeamSheet,
  type PaperDoc,
  type SheetMeta,
  type ShapeLookup,
  type UnionLookup,
} from './paper';
import {
  exportPaperPdf,
  isPaper,
  PAPERS,
  paperNote,
  pdfFileName,
  pdfSize,
  pdfSizeProblem,
  smallestTextPt,
  type PdfTarget,
} from './paper-pdf';
import { PaperPages } from './paper-svg';
import { seamSheetOf } from './seam-sheet';

type Form = 'route' | 'map' | 'seams';

const PX_PER_MM = 96 / 25.4;

// `size=w600` — ширина 600 мм, `size=h900` — высота 900 мм (мм до десятых), `size=A4` — формат.
const parseTarget = (v: string | null): PdfTarget | null => {
  if (v && isPaper(v)) return { paper: v };
  const m = v?.match(/^([wh])(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const mm = Math.round(parseFloat(m[2]) * 10) / 10;
  return mm > 0 ? { side: m[1] as 'w' | 'h', mm } : null;
};
const formatTarget = (t: PdfTarget) => ('paper' in t ? t.paper : `${t.side}${t.mm}`);
const PAPER_NAMES = Object.keys(PAPERS) as (keyof typeof PAPERS)[];
// Подпись входов листа: карточка ИЗ АДРЕСА (id в ответе бэка — необязательное поле), форма,
// силуэты. Роутер переиспользует страницу при смене `:id`, и без подписи кнопка могла бы скачать
// ПРЕДЫДУЩУЮ карточку, пока грузится новая.
/** Зазор между страницами разбивки на экране, мм. */
const PAGE_GAP_MM = 6;

const docKey = (routeId: string | undefined, form: Form, shapes: boolean, size: string) =>
  `${routeId ?? ''}|${form}|${shapes ? 'on' : 'off'}|${size}`;

// Экранная обвязка: на печати (⌘P) прячется тулбар и снимается масштаб; лист печатается как есть.
const SCREEN_CSS = `
.ap-sheet { box-shadow: 0 0 0 1px #ccc; }
@media print {
  html, body { background: #fff !important; margin: 0; }
  .ap-toolbar { display: none !important; }
  .ap-stage-wrap { padding: 0 !important; height: auto !important; overflow: visible !important; }
  .ap-stage { transform: none !important; width: auto !important; }
  .ap-sheet { box-shadow: none; }
  .ap-pages { display: block !important; }
  .ap-page { break-after: page; }
  .ap-page:last-child { break-after: auto; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

/**
 * Что печатается из карточки. Шаг называется ТЕМ ЖЕ композитором и с теми же аргументами, что
 * схема сборки на экране (`labelOfStep` в operations-field): бумага и экран обязаны звать шаг одним
 * словом. Зона у таблицы — своя колонка, поэтому её хвост « · зона» отделяется от заголовка, а не
 * печатается дважды.
 */
function printInput(
  insert: common_TechCardInsert | undefined,
  workCatalog: WorkCatalog,
): PrintCardInput {
  const pieces = (insert?.pieces ?? [])
    .filter((p) => !!p.lineKey)
    .map((p) => ({ lineKey: p.lineKey!, name: p.name ?? '' }));
  const steps = (insert?.operations ?? []).map((o, i) => {
    const zone = zoneLabel(o.zone);
    const heading =
      operationHeading({
        operationType: o.operationType,
        machineType: o.machineType,
        seamClass: o.seamClass,
        topstitchMode: o.topstitch?.mode,
        work: o.work,
        workCatalog,
        zone: o.zone,
        pieceNames: [],
        note: o.note,
      }) || 'step';
    const suffix = zone ? ` · ${zone}` : '';
    let verb = heading;
    let zoneCell = '';
    if (zone && heading.endsWith(suffix)) {
      verb = heading.slice(0, -suffix.length);
      zoneCell = zone;
    } else if (zone && heading === zone) {
      verb = '';
      zoneCell = zone;
    }
    return {
      // Без номера — позиционный, как в тех-паке: «0» на всех строках сделал бы шаги неотличимыми.
      number: o.operationNumber || (i + 1) * 10,
      verb,
      zone: zoneCell,
      // Объединение (46) — источник; легаси-проекция (21) остаётся фолбэком для архивных
      // снапшотов — тот же фолбэк, что в mapTechCardToForm.
      inputKeys: (o.inputKeys?.length ? o.inputKeys : o.pieceLineKeys ?? []).filter(Boolean),
      outputUnitKey: (o.outputUnitKey ?? '').trim(),
      outputUnitName: (o.outputUnitName ?? '').trim(),
      assemblyBlockDetached: !!o.assemblyBlockDetached,
    };
  });
  return { pieces, steps };
}

/**
 * Документ живёт ПОД FormProvider карточки: силуэты берутся той же цепочкой, что рисует плитки
 * вкладки деталей кроя (usePieceShapes → пачка DXF → индекс → findPiece), а она читает форму.
 * Своя выборка контуров разошлась бы с экраном молча — та же деталь получила бы на бумаге другой
 * силуэт, и заметить это было бы нечем. Цена — форма из сохранённой карточки, которую никто не
 * редактирует; она и остаётся ровно снимком.
 */
function Document({
  techCard,
  form,
  shapes,
  workCatalog,
  meta,
  onDeps,
  onShapesAvailable,
  onDoc,
  docKey: key,
  target,
}: {
  techCard: common_TechCard;
  form: Form;
  shapes: boolean;
  /** Свой размер файла; лист набирается с этим масштабом (подвал и линейка — о бумаге). */
  target: PdfTarget | null;
  workCatalog: WorkCatalog;
  meta: SheetMeta;
  onDeps: (deps: PrintDep[]) => void;
  onShapesAvailable: (available: boolean) => void;
  /** Лист и подпись входов, по которым он набран: страница верит листу только под текущую. */
  onDoc: (doc: PaperDoc, key: string) => void;
  docKey: string;
}) {
  // SEAM MAP читает выкройку всегда: без контуров листу нечего показать, тумблер силуэтов не про него.
  const wantShapes = shapes || form === 'seams';
  const { shapeByKey, hasDxf, isLoading, error } = usePieceShapes(wantShapes);
  const { graph: seamGraph, settling } = useCardSeamGraph();
  useEffect(() => onShapesAvailable(hasDxf), [hasDxf, onShapesAvailable]);
  useEffect(() => {
    // Контуры входят в гейт только когда их просили И есть чем рисовать: без DXF ждать нечего, а
    // отказ разбора — degraded, не блокировка (правило 1 гейта).
    onDeps([
      ...(wantShapes && hasDxf
        ? [{ label: 'piece contours', status: depStatus(isLoading, !!error) }]
        : []),
      // Граф швов отстаивается 400 мс и читается в простое: кнопка ждёт его, а не печатает пустой лист.
      ...(form === 'seams' && hasDxf
        ? [{ label: 'seam graph', status: depStatus(isLoading || settling, false) }]
        : []),
    ]);
  }, [wantShapes, hasDxf, isLoading, error, onDeps, form, settling]);

  const M = useMemo(
    () =>
      assemblyPrintModel({
        ...printInput(techCard.techCard, workCatalog),
        strips: stripRefsOf(cutStripsOfCard(techCard), techCard.techCard?.bomItems ?? []),
      }),
    [techCard, workCatalog],
  );
  const shapeOf = useMemo<ShapeLookup>(() => {
    if (!shapes || !hasDxf) return null;
    return (key) => shapeByKey?.get(pieceRefKey(key))?.piece ?? null;
  }, [shapes, hasDxf, shapeByKey]);
  // Пиктограммы узлов (полоса C) — только когда их поставили выше по дереву; сегодня никто.
  const unitPictures = useUnitPictures();
  const unionOf = useMemo<UnionLookup>(
    () => (unitPictures ? (key) => unitPictures.get(key) ?? null : null),
    [unitPictures],
  );
  // SEAM MAP — тот же граф и та же арифметика, что PIECES на экране (lib/assembly-skeleton/map);
  // «как шьют» — из формы-снимка сохранённой карточки той же функцией, что полоса STEP на вкладке.
  const formOps = useWatch<TechCardFormData>({ name: 'operations' }) as
    | TechCardFormData['operations']
    | undefined;
  const construction = useWatch<TechCardFormData>({ name: 'construction' }) as
    | TechCardFormData['construction']
    | undefined;
  const seamSheet = useMemo<SeamSheet>(
    () =>
      form === 'seams'
        ? seamSheetOf(
            seamGraph,
            (formOps ?? []).map((o) => ({
              ...o,
              inputKeys: o.inputKeys ?? [],
              outputUnitKey: o.outputUnitKey ?? '',
              sews: o.operationType === 'TECH_CARD_OPERATION_TYPE_MACHINE',
            })),
            M,
            {
              defaultSeamClass: construction?.defaultSeamClass,
              machines: construction?.equipmentDefaults?.machines ?? [],
            },
          )
        : null,
    [form, seamGraph, formOps, construction, M],
  );
  const doc = useMemo(() => {
    const set = (m: SheetMeta) =>
      form === 'seams'
        ? typesetSeams(M, m, seamSheet)
        : form === 'map'
          ? typesetMap(M, m, shapeOf, unionOf)
          : typesetRoute(M, m, shapeOf, unionOf);
    let d = set(meta);
    if (!target) return d;
    // Подвал масштабированного листа длиннее (размер файла, процент, формат и число страниц) и может
    // лечь лишней строкой — тогда меняется высота листа, а с ней масштаб под заданную высоту или
    // число страниц разбивки. Пара проходов сходится.
    let size = pdfSize(d, target);
    for (let i = 0; i < 3; i++) {
      d = set({ ...meta, scale: size.scale, paper: paperNote(size) });
      const next = pdfSize(d, target);
      if (next.scale === size.scale && paperNote(next) === paperNote(size)) break;
      size = next;
    }
    // Не сошлось за три прохода — последний набор по последнему размеру, чтобы подвал не называл
    // масштаб или число страниц, которых в файле нет.
    const last = pdfSize(d, target);
    if (last.scale !== size.scale || paperNote(last) !== paperNote(size))
      d = set({ ...meta, scale: last.scale, paper: paperNote(last) });
    return d;
  }, [M, meta, shapeOf, unionOf, form, target, seamSheet]);
  useEffect(() => onDoc(doc, key), [doc, key, onDoc]);
  // Экран и ⌘P показывают ФАЙЛ: те же страницы в физическом размере, разбивка — сеткой склейки.
  const out = pdfSize(doc, target);
  return (
    <>
      <style>{`@page { size: ${out.w}mm ${out.h}mm; margin: 0; }`}</style>
      <PaperPages doc={doc} size={out} gapMm={PAGE_GAP_MM} />
    </>
  );
}

/**
 * Пиктограммы узлов на бумаге — той же арифметикой и по тем же контурам, что на экране
 * (`CardUnitPicturesProvider` → `StepResultProvider` → result override); выключаются тем же выбором
 * «силуэты», что и силуэты деталей. Без DXF карта пустая, и лист набирается как раньше.
 */
function PrintUnitPictures({
  enabled,
  techCard,
  children,
}: {
  enabled: boolean;
  techCard: common_TechCard;
  children: ReactNode;
}) {
  const { shapeByKey, hasDxf } = usePieceShapes(enabled);
  // The SAME inputs the construction tab gives its pictures — cloth of the first colourway and the
  // category chain — so the paper draws the screen's graph (lining apart from the shell, the
  // garment's own template), not a cloth-less generic one.
  const bomItems = useWatch<TechCardFormData>({ name: 'bomItems' }) as
    | TechCardFormData['bomItems']
    | undefined;
  const cloth = useMemo(() => firstColorwayCloth(techCard, bomItems), [techCard, bomItems]);
  const categoryNames = useCardCategoryNames();
  return (
    <CardUnitPicturesProvider
      shapes={enabled && hasDxf ? shapeByKey : null}
      cloth={cloth}
      categoryNames={categoryNames}
    >
      <StepSeamsProvider techCard={techCard} frozen loadGeometry>
        <StepResultProvider>
          <StepResultUnitPicturesProvider>{children}</StepResultUnitPicturesProvider>
        </StepResultProvider>
      </StepSeamsProvider>
    </CardUnitPicturesProvider>
  );
}

export function TechCardAssemblyPrint() {
  const { id } = useParams<{ id: string }>();
  const numId = id ? parseInt(id, 10) : undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  const formParam = searchParams.get('form');
  const form: Form = formParam === 'map' || formParam === 'seams' ? formParam : 'route';
  const shapes = searchParams.get('shapes') !== 'off';
  const sizeParam = searchParams.get('size');
  // Мемо по строке адреса: объект цели входит в зависимости набора листа.
  const target = useMemo(() => parseTarget(sizeParam), [sizeParam]);
  const setChoice = (next: { form?: Form; shapes?: boolean; target?: PdfTarget | null }) => {
    const f = next.form ?? form;
    const s = next.shapes ?? shapes;
    const t = next.target === undefined ? target : next.target;
    setSearchParams(
      { form: f, shapes: s ? 'on' : 'off', ...(t ? { size: formatTarget(t) } : {}) },
      { replace: true },
    );
  };

  const { data: techCard, isLoading, isError } = useTechCard(numId);
  const {
    catalog: workCatalog,
    loading: catalogLoading,
    live: catalogLive,
  } = useOperationWorkCatalog();
  const {
    data: releasesData,
    isLoading: releasesLoading,
    isError: releasesError,
  } = useTechCardReleases(numId);

  // Форма-снимок для цепочки силуэтов (см. Document). `values` — RHF сам подхватит карточку, когда
  // она приедет; резолвера нет, потому что никто не сабмитит.
  const formValues = useMemo<TechCardFormData | undefined>(
    () => (techCard ? mapTechCardToForm(techCard) : undefined),
    [techCard],
  );
  const methods = useForm<TechCardFormData>({ values: formValues });

  const [docDeps, setDocDeps] = useState<PrintDep[]>([]);
  const [shapesAvailable, setShapesAvailable] = useState<boolean | null>(null);
  const [docState, setDocState] = useState<{ doc: PaperDoc; key: string } | null>(null);
  const onDoc = useCallback((doc: PaperDoc, key: string) => setDocState({ doc, key }), []);
  const currentKey = docKey(id, form, shapes, target ? formatTarget(target) : '');
  const doc = docState && docState.key === currentKey ? docState.doc : null;
  const [exporting, setExporting] = useState(false);
  // Размер файла: лист как есть или масштаб целиком под заданную сторону. Предел страницы PDF
  // (5080 мм; крупнее jsPDF молча обрежет) проверяется по ФАЙЛУ, а не по листу: лист шире предела
  // можно отдать, уменьшив его.
  const size = doc ? pdfSize(doc, target) : null;
  const sizeProblem = size ? pdfSizeProblem(size) : null;
  const minPt = doc && size?.custom ? smallestTextPt(doc) : null;
  // Поле, которое правят прямо сейчас, показывает набранное как есть («6», «60», «600»), а не
  // пересчитанное; соседнее — выведенное из пропорции. Потеря фокуса возвращает оба к размеру файла.
  const [sizeEdit, setSizeEdit] = useState<{ side: 'w' | 'h'; text: string } | null>(null);
  const sideValue = (side: 'w' | 'h') =>
    sizeEdit?.side === side ? sizeEdit.text : size ? String(size[side]) : '';
  const onSideChange = (side: 'w' | 'h', text: string) => {
    setSizeEdit({ side, text });
    const mm = Math.round(parseFloat(text) * 10) / 10;
    if (Number.isFinite(mm) && mm > 0) setChoice({ target: { side, mm } });
  };

  const { ready, degraded } = usePrintReady([
    { label: 'tech card', status: depStatus(isLoading, isError) },
    // Каталог с сервера не приехал — имена шагов печатаются по снимку бандла (незнакомая работа —
    // токеном). Это деградация, и бумага обязана её назвать, а не молча печатать другое слово.
    { label: 'work catalog', status: catalogLoading ? 'pending' : catalogLive ? 'ok' : 'error' },
    { label: 'releases', status: depStatus(releasesLoading, releasesError) },
    ...docDeps,
  ]);

  // Наибольший номер релиза — «последний» не гарантирован порядком ответа.
  const latestRelease = (releasesData?.releases ?? []).reduce<number>(
    (best, r) => Math.max(best, r.releaseNumber ?? 0),
    0,
  );
  const printedOn = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const meta = useMemo<SheetMeta>(() => {
    const insert = techCard?.techCard;
    return {
      code: insert?.styleNumber ?? '',
      name: insert?.name ?? '',
      season: skuToSeasonLabel(insert?.skuSeason),
      revision: latestRelease
        ? `LIVE CARD · LATEST RELEASE REV.${latestRelease}`
        : releasesError
          ? 'RELEASES UNKNOWN'
          : 'UNRELEASED',
      // Баннер — только по ЗНАНИЮ, что релизов нет: пока список едет или отказал, молчим, а
      // отказ и так уходит на бумагу строкой warnings.
      unreleased: !releasesLoading && !releasesError && latestRelease === 0,
      warnings: degraded,
      printedOn,
    };
  }, [techCard, latestRelease, releasesLoading, releasesError, degraded, printedOn]);

  // Экран: лист шире любого монитора, по умолчанию вписываем по ширине; «100 %» — для проверки
  // глазом того, что уйдёт в файл.
  const [view, setView] = useState<'fit' | 'one'>('fit');
  const sheetRef = useRef<HTMLDivElement>(null);
  const changeView = (next: 'fit' | 'one') => {
    setView(next);
    if (next === 'one') {
      // A short diagram is centred on its paper. Skip the blank margin at 100%.
      requestAnimationFrame(() => {
        const viewport = sheetRef.current;
        if (!viewport) return;
        viewport.scrollLeft = Math.max(0, size?.tiles[0]?.tx ?? 0) * PX_PER_MM;
        viewport.scrollIntoView({ block: 'start' });
      });
    }
  };
  const [winW, setWinW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // Сцена — все страницы файла сеткой склейки (одна страница — просто страница).
  const stageWmm = size ? size.cols * size.w + (size.cols - 1) * PAGE_GAP_MM : 420;
  const stageHmm = size ? size.rows * size.h + (size.rows - 1) * PAGE_GAP_MM : 0;
  const sheetWpx = stageWmm * PX_PER_MM;
  const sheetHpx = stageHmm * PX_PER_MM;
  const k = view === 'fit' ? Math.min(1, (winW - 48) / sheetWpx) : 1;

  const report = doc?.report;
  const readout = report
    ? [
        `sheet ${report.sheetW} × ${report.sheetH} mm`,
        report.lanes != null ? `${report.lanes} lanes × ${report.pitch} mm` : '',
        report.cols != null ? `${report.cols} columns × ${report.colW} mm` : '',
        `${report.crossings} crossings`,
        report.overWidth ? 'wider than A0 — print from a roll' : '',
        size?.custom
          ? `pdf ${size.tiles.length > 1 ? `${size.tiles.length} pages · ` : ''}${size.paper ? `${size.paper} ${size.landscape ? 'landscape' : 'portrait'} ` : ''}${size.w} × ${size.h} mm${size.tiles.length > 1 ? ` · ${size.cols} across × ${size.rows} down — trim and tape` : ''} · ${Math.round(size.scale * 1000) / 10} %` +
            (minPt != null ? ` · smallest text ${Math.round(minPt * size.scale * 10) / 10} pt` : '')
          : '',
        sizeProblem
          ? size?.custom
            ? `${sizeProblem} — change the pdf size`
            : `sheet ${sizeProblem} — set a smaller pdf size`
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const download = async () => {
    if (!doc) return;
    setExporting(true);
    try {
      await exportPaperPdf(doc, pdfSize(doc, target));
    } catch (e) {
      notify({
        sev: 'error',
        subject: 'ASSEMBLY PDF',
        text: 'not exported',
        detail: e instanceof Error ? e.message : String(e),
        action: { label: 'retry', onClick: () => void download() },
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className='flex min-h-screen flex-col'>
      <style>{SCREEN_CSS}</style>

      <div className='ap-toolbar lg:sticky lg:top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-3 max-md:gap-y-2 border-b border-borderColor bg-bgColor px-4 py-3'>
        <div className='flex items-center gap-3'>
          <BackLink to={id ? `/tech-cards/${id}` : ROUTES.techCards} />
          <Text variant='uppercase' size='large' className='max-sm:text-textBaseSize'>
            assembly order — print
          </Text>
        </div>
        <div className='flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 max-md:w-full max-md:gap-x-2 max-md:[&>div]:flex-wrap max-md:[&>div]:justify-between max-md:[&>div:last-child]:justify-start sm:max-md:grid sm:max-md:grid-cols-2 sm:max-md:items-start sm:max-md:[&>div:first-child]:col-span-2 sm:max-md:[&>div:last-child]:col-span-2'>
          <div className='flex items-center gap-2 max-md:w-full'>
            <Text variant='label' size='small'>
              diagram
            </Text>
            <ChipRow className='max-sm:w-full sm:max-md:flex-1 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center'>
              <Chip
                nonForm
                pressed={form === 'route'}
                selected={form === 'route'}
                onClick={() => setChoice({ form: 'route' })}
                title='operations in order with unit lanes on the right — 420 mm wide, grows to 594 / 841 when the lanes need it'
              >
                route ledger
              </Chip>
              <Chip
                nonForm
                pressed={form === 'map'}
                selected={form === 'map'}
                onClick={() => setChoice({ form: 'map' })}
                title='tree of unit cards, leaves on the left — 420 / 594 / 841 mm wide by the number of columns'
              >
                map tree
              </Chip>
              <Chip
                nonForm
                pressed={form === 'seams'}
                selected={form === 'seams'}
                onClick={() => setChoice({ form: 'seams' })}
                title='every piece once at 1:12, each sewn edge numbered by the step that sews it — A4 landscape, grows to A3 when the pieces do not fit'
              >
                seam map
              </Chip>
            </ChipRow>
          </div>
          <div className='flex items-center gap-2 max-md:w-full'>
            <Text variant='label' size='small'>
              pictograms
            </Text>
            <ChipRow>
              <Chip
                nonForm
                pressed={shapes && shapesAvailable !== false}
                selected={shapes && shapesAvailable !== false}
                disabled={shapesAvailable === false}
                onClick={() => setChoice({ shapes: true })}
                title='piece contours from the DXF next to each piece name, 28 × 16 mm, 0.5 mm line'
              >
                on
              </Chip>
              <Chip
                nonForm
                pressed={!shapes || shapesAvailable === false}
                selected={!shapes || shapesAvailable === false}
                onClick={() => setChoice({ shapes: false })}
                title='names only'
              >
                off
              </Chip>
            </ChipRow>
            {shapesAvailable === false && (
              <Text variant='label' size='small'>
                no DXF — contours omitted
              </Text>
            )}
          </div>
          <div className='flex items-center gap-2 max-md:w-full'>
            <Text variant='label' size='small'>
              view
            </Text>
            <ChipRow>
              <Chip
                nonForm
                pressed={view === 'fit'}
                selected={view === 'fit'}
                onClick={() => changeView('fit')}
              >
                fit width
              </Chip>
              <Chip
                nonForm
                pressed={view === 'one'}
                selected={view === 'one'}
                onClick={() => changeView('one')}
              >
                100 %
              </Chip>
            </ChipRow>
          </div>
          <div className='flex items-center gap-2 max-md:w-full'>
            <Text variant='label' size='small'>
              pdf size
            </Text>
            <ChipRow className='max-md:grid max-sm:w-full max-md:grid-cols-3 sm:max-md:grid-cols-6 sm:max-md:flex-1'>
              <Chip
                nonForm
                pressed={!target}
                selected={!target}
                onClick={() => {
                  setSizeEdit(null);
                  setChoice({ target: null });
                }}
                title='the file is exactly the sheet'
              >
                sheet
              </Chip>
              {PAPER_NAMES.map((paper) => {
                const on = !!target && 'paper' in target && target.paper === paper;
                const [pw, ph] = PAPERS[paper];
                return (
                  <Chip
                    key={paper}
                    nonForm
                    pressed={on}
                    selected={on}
                    onClick={() => {
                      setSizeEdit(null);
                      setChoice({ target: { paper } });
                    }}
                    title={`${paper} pages (${pw} × ${ph} mm): the whole sheet on one page, centred — unless that makes it smaller than one paper size down (70.7 %); then it is split across several ${paper} pages at 70.7 % with trim marks, to tape together`}
                  >
                    {paper}
                  </Chip>
                );
              })}
            </ChipRow>
            <div className='flex max-w-full flex-wrap items-center gap-2'>
              {(['w', 'h'] as const).map((side, i) => (
                <div key={side} className='flex items-center gap-1'>
                  {i === 1 && <Text size='small'>×</Text>}
                  <Text variant='label' size='small'>
                    {side}
                  </Text>
                  <Input
                    type='number'
                    min={0}
                    step={1}
                    inputMode='decimal'
                    aria-label={side === 'w' ? 'pdf width, mm' : 'pdf height, mm'}
                    title={`type the ${side === 'w' ? 'width' : 'height'} in mm — the other side follows the sheet's proportions, the whole sheet is scaled`}
                    className='w-19 tabular-nums'
                    disabled={!doc}
                    value={sideValue(side)}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      onSideChange(side, e.target.value)
                    }
                    onBlur={() => setSizeEdit(null)}
                    onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </div>
              ))}
              <Text variant='label' size='small'>
                mm
              </Text>
            </div>
          </div>
        </div>
        <div className='ml-auto flex min-w-0 flex-wrap items-center gap-3 max-md:w-full max-sm:[&>button]:w-full sm:max-md:justify-between sm:max-md:[&>:first-child]:flex-1'>
          {readout && (
            <Text variant='label' size='small'>
              {readout}
            </Text>
          )}
          <Button
            variant='main'
            size='lg'
            className='uppercase'
            // Не «пришла ли карта», а «готов ли весь лист»: данные и контуры. По таймауту гейт
            // отпускает кнопку сам и называет недостающее строкой на листе.
            disabled={!doc || !ready || exporting || !!sizeProblem}
            onClick={download}
            title={
              doc && size
                ? `${pdfFileName(doc, size)} · ${size.w} × ${size.h} mm · vector, black only`
                : undefined
            }
          >
            {exporting ? 'preparing pdf…' : 'download pdf'}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Loader label='loading tech card…' />
      ) : isError || !techCard ? (
        <div className='flex flex-col items-center gap-4 py-20'>
          <Text variant='inactive' className='uppercase'>
            tech card not found
          </Text>
          <BackLink to={ROUTES.techCards}>tech cards</BackLink>
        </div>
      ) : (
        <div
          ref={sheetRef}
          className={`ap-stage-wrap relative min-w-0 p-6 ${view === 'fit' ? 'overflow-clip' : 'overflow-auto'}`}
          style={{
            height: sheetHpx ? sheetHpx * k + 48 : undefined,
            scrollMarginTop: -Math.max(0, size?.tiles[0]?.ty ?? 0) * PX_PER_MM,
          }}
        >
          {/* Плашка деградации дублируется на листе строкой в шапке (meta.warnings) — экран видел
              не тот, кто держит лист. */}
          <div className='ap-toolbar'>
            <PrintDegradedNotice items={degraded} />
          </div>
          <div
            className='ap-stage origin-top-left'
            style={{ transform: `scale(${k})`, width: `${stageWmm}mm` }}
          >
            <FormProvider {...methods}>
              <PrintUnitPictures enabled={shapes || form === 'seams'} techCard={techCard}>
                <Document
                  techCard={techCard}
                  form={form}
                  shapes={shapes}
                  workCatalog={workCatalog}
                  meta={meta}
                  onDeps={setDocDeps}
                  onShapesAvailable={setShapesAvailable}
                  onDoc={onDoc}
                  docKey={currentKey}
                  target={target}
                />
              </PrintUnitPictures>
            </FormProvider>
          </div>
        </div>
      )}
    </div>
  );
}
