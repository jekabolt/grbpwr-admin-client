import type {
  GetProductionRunCutPlanResponse,
  common_TechCardGarmentZone,
  common_TechCardMachineType,
  common_TechCardOperationType,
  common_TechCardSeamClass,
  common_TechCardTopstitch,
} from 'api/proto-http/admin';
import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import {
  common_AdminColorwayRef,
  common_Category,
  common_Color,
  common_Material,
  common_MediaFull,
  common_TechCard,
  common_TechCardBomItem,
  common_TechCardCallout,
  common_TechCardColorwayUsage,
  common_TechCardMachineProfile,
  common_TechCardOperation,
  common_TechCardOperationMedia,
  common_TechCardPiece,
  common_TechCardPressProfile,
  common_TechCardReleaseMeta,
  common_TechCardSizePattern,
  googletype_Decimal,
  StyleAssemblyLine,
} from 'api/proto-http/admin';
import { PageFurniture, furnitureLine } from 'components/managers/print/page-furniture';
import { cutPlanAuthoritative } from 'components/managers/print/labels';
import { PackagingSheet } from 'components/managers/print/sheets/packaging';
import { packagingItemInScope } from 'components/managers/print/sheets/packaging-items';
import {
  PRINT_CUT_SYMMETRY_LEGEND,
  printCutSymmetryCaption,
  printKindLabel,
} from 'components/managers/print/labels';
import {
  ALL_BOOKLETS,
  EMPTY_QUERY,
  bookletOn,
  buildPrintScope,
  internalAllowed,
  moneyAllowed,
  scopedColorways,
  scopedSizeIds,
  type BookletId,
  type PrintScope,
} from 'components/managers/print/scope';
import {
  depStatus,
  type PrintDep,
  type PrintDepStatus,
} from 'components/managers/print/use-print-ready';
import { KV, Sheet, TD, TH } from 'components/managers/print/sheet';
import { CARE_ARTWORK } from 'components/managers/product/components/care/care-artwork';
import {
  fabricScopes,
  isRollGoodsSection,
  bindingScopes,
  scopeKeyOfBinding,
  bomPurposeLabel,
  type RollGoodsLine,
} from './bom-purpose';
import { assemblyBlocks } from './assembly-blocks';
import { assemblySweep, classifyAssemblyInputs } from './assembly-frontier';
import { formatBomMoney, resolveBomPrice } from './bom-price';
import { uniOf } from './nesting/block-code';
import { runStatusLabel } from 'components/managers/production-runs/components/options';
import { workspacePath } from 'lib/host';

import { formatCompositionEntries } from './composition-entries';
import { wireFabricPurpose } from './pattern-size-index';
import {
  annotationColorFromWire,
  annotationFromWire,
  annotationKindFromWire,
  wireInt,
  type AnnotationForm,
} from './schema';
import { kindDef } from 'components/managers/tech-card/annotation/kinds';
import {
  ArtworkImage,
  DetailInset,
  SectionInset,
  SectionLetters,
} from 'components/managers/tech-card/annotation/insets';
import {
  StitchPictogram,
  stitchIsoOf,
} from 'components/managers/tech-card/annotation/stitch-pictogram';
import {
  artworkQuad,
  boundsOf,
  parseSpec,
  purposeLabel,
  sectionLetter,
  specSummary,
} from 'components/managers/tech-card/annotation/purpose';
import { annotationCapsFromWire } from 'components/managers/tech-card/annotation/wire';
import { AnnotationCanvas } from './annotation-canvas';
import { skuToSeasonLabel } from './season-util';
import { useAllModels } from 'components/managers/models/components/useModelQuery';
import { useWorkshopSettings } from 'components/managers/workshop/useWorkshopSettings';
import { formatSizeName } from 'components/managers/product/utility/sizes';
import { useMeasurements } from 'components/managers/product/utility/useMeasurements';
import { unitDisplayName } from 'lib/assembly-unit-name';
import {
  approvalStateLabel,
  formatTechCardDate,
  stageLabel,
} from 'components/managers/tech-cards/components/utils';
import {
  techCardBomSectionOptions,
  techCardFabricDirectionOptions,
  techCardGenderOptions,
  techCardIssueSeverityOptions,
  techCardIssueStatusOptions,
  techCardMeasurementUnitOptions,
  techCardMediaKindOptions,
  techCardSignoffSectionOptions,
  techCardSignoffStateOptions,
} from 'constants/filter';
import { useCareVocabulary } from 'components/managers/product/components/care/use-care-vocabulary';
import { formatCompositionCell } from 'components/managers/materials/components/material-code';
import { useMaterials } from 'components/managers/materials/components/useMaterials';
import { useResolvedMediaQuery } from 'components/managers/media/utils/useMediaQuery';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowMarkerDef, CalloutShape } from 'components/managers/tech-card/annotation/shapes';
import { decimalToInput } from 'utils/decimal';
import type { SizeChartPictureDraft } from 'lib/pom/size-chart-picture';
// ORIGIN, КОТОРЫЙ УЕДЕТ НА БУМАГУ И ОСТАНЕТСЯ ТАМ НАВСЕГДА — жил здесь локальной функцией, пока
// печатных документов с QR было ровно один. Наряд на партию (run-pack-document.tsx) печатает такой
// же код на такой же публичный вьюер, и вторая копия этой функции означала бы вторую копию правила
// «не бери window.location.origin», из которых одну однажды поправят, а другую нет.
import { viewerOrigin } from 'utils/viewer-origin';
import { PatternQR } from 'components/managers/tech-card/patterns/pattern-qr';
import { PaperMark, usePaperBrand } from 'lib/workspace/paper-brand-context';
import { SizeChartPictureGraphic } from './size-chart-picture';
import { bomLinesOfStep, cutStripsOfCard, stripRefsOf } from './cut-strips/strip-pieces';
import { isAttachStep, isCountedLine, qtyStepFromOperation } from './button-qty';
import { detailKeyLabel } from './tech-card-options';
import { techCardMarkerViewerPath } from 'constants/routes';
import { artworkScope, labelArtworkTiles } from 'components/managers/print/sheets/label-facts';
import { useSizeOrdering } from 'components/managers/model/components/use-size-systems';
import { cardLabelAxes } from './card-label-axes';
import { isCompositionLabel } from './sewn-label-model';
import { TechPackLabelSheets, useCareArt, useTechPackCompositionLabel } from './tech-pack-labels';
import { labelMediaOf } from '../care-labels/label-media';
// cutSymmetryUnanswered — предикат, а не текст: он одинаков для экрана и бумаги, и дублировать
// его в печатном слое значило бы завести второе определение «вопрос цеху не отвечен».
import { slotNormRows, slotTakesWastage } from './bom-norm';
import { cutSymmetryUnanswered, fusingPrintCaption, grainlineText } from './piece-codes';
import { derivePieceLayerRole, isMainLayerRole, pieceLayerRoleLabel } from './piece-layer-role';
import { useTechCardReleases } from './useSamples';

const mapOf = (opts: ReadonlyArray<{ value: string; label: string }>) =>
  Object.fromEntries(opts.map((o) => [o.value, o.label])) as Record<string, string>;

const genderL = mapOf(techCardGenderOptions);
const unitL = mapOf(techCardMeasurementUnitOptions);
const mediaKindL = mapOf(techCardMediaKindOptions);
const bomSectionL = mapOf(techCardBomSectionOptions);
const fabricDirL = mapOf(techCardFabricDirectionOptions);
const issueSevL = mapOf(techCardIssueSeverityOptions);
const issueStatusL = mapOf(techCardIssueStatusOptions);
const signoffSectionL = mapOf(techCardSignoffSectionOptions);
const signoffStateL = mapOf(techCardSignoffStateOptions);

// No shared option list for these two (colourway lifecycle / aux subtype) — strip the enum
// prefix for a compact print label, same convention as the maps above.
const enumLabel = (v: string | undefined, prefix: string): string =>
  v && v !== `${prefix}UNKNOWN` ? v.replace(prefix, '').replace(/_/g, ' ').toLowerCase() : '';
const lifecycleLabel = (v?: string) => enumLabel(v, 'COLORWAY_LIFECYCLE_STATUS_');
const auxSubtypeLabel = (v?: string) => enumLabel(v, 'TECH_CARD_AUX_SUBTYPE_');

import {
  isMachineStepType,
  isPressStepType,
  machineProfileName,
  machineTypeLabel,
  machineTypeLabelWithStitch,
  pressEquipmentLabel,
  pressProcessShort,
  pressProfileName,
  resolveMachineProfile,
  resolvePressProfile,
  stepLaysStitches,
  stepTypeOwnsBlock,
} from './equipment-options';
import {
  densityText,
  effectiveMachineSettings,
  effectivePressSettings,
  effectiveSeamClass,
  operationHasSeam,
  machineProfileSummary,
  legacyMachineFact,
  operationHeading,
  pressProfileSummary,
  seamAllowanceReading,
  seamClassLabel,
  stepDiscriminatorText,
  stepPlacementText,
  stepPressText,
  stepSeamFactTexts,
  stepToolFactParts,
  topstitchLine,
  zoneLabel,
  zoneOptions,
  type EffectiveSetting,
  type StepFacts,
} from './operation-options';
import type { WorkCatalog } from './operation-work';
import { useOperationWorkCatalog } from './useOperationWorkCatalog';

const dec = (d?: googletype_Decimal): string => decimalToInput(d) || '';

// THE WIRE STEP, AS THE FACT COMPOSERS READ IT — one border crossing, in one place. The composers
// live beside machineProfileParts (so the editor and the sheet cannot word a setting differently)
// and take decimals as STRINGS, the way the form holds them; the wire carries Decimal messages. That
// is the whole of this function: decimalToInput on every decimal of the twelve blocks, and nothing
// else. A second copy of it inside the table would be a second chance to forget a field, and a
// forgotten field here does not fail to compile — it silently fails to print.
//
// И ЭТО УЖЕ ОДИН РАЗ СЛУЧИЛОСЬ, ровно так, как обещано абзацем выше: блок `press` волны 0325 сюда
// не попал, члена `press` не было и в `StepFacts`, компилятор промолчал — и семь ВТО-приёмов
// (приутюжить, заутюжить, отпарить, окончательная ВТО, посадить, оттянуть, сформовать) уезжали в
// цех ОДНИМ словом «press». Добавляя семейство в контракт, добавляй его ЗДЕСЬ первым делом.
const wireStepFacts = (o: common_TechCardOperation): StepFacts => ({
  // РАБОТА ЕДЕТ В ФАКТЫ ИЗ ТОГО ЖЕ ДОКУМЕНТА, ЧТО И ВСЁ ОСТАЛЬНОЕ, — и это ответ на вопрос про
  // РЕЛИЗНЫЕ СНАПШОТЫ. `o` здесь — строка шага ЛИБО живой карточки, ЛИБО замороженного протоблоба
  // (`print-page` подставляет снапшот на место карты одной строкой `snapshot ?? techCard`), и
  // читается она одинаково. Снапшот, подписанный ДО оси работ, поля `work` не несёт — значит у
  // шага его нет, — и лестница `cutLengthNoun` берёт первую ступень, сегодняшнюю деривацию: бумага
  // говорит ровно то, что говорила в день подписи. Снапшот, подписанный ПОСЛЕ, работу несёт, и
  // тогда бумага обязана звать шаг ею же — иначе каждая будущая ревизия печаталась бы не тем
  // словом, каким её подписывали, то есть дефект R8 вернулся бы через архив.
  //
  // ОТЛИЧАТЬ «РАБОТЫ НЕТ У ШАГА» ОТ «РАБОТЫ НЕТ У ИСТОЧНИКА» ЗДЕСЬ НЕЧЕМ, И НЕ НУЖНО: отсутствие
  // поля в подписанном блобе — это и есть утверждение «у этого шага работа не была названа». Оно
  // не пробел в данных, оно и есть данные. Признак `printScope.revision.source` («live» / «release»)
  // рядом существует и НАМЕРЕННО не спрашивается: он сказал бы, замороженный ли это документ, но
  // не то, предшествует ли он оси, — а глушить работу по нему значило бы отобрать имя у всех
  // будущих релизов ради прошлых. Запрещено здесь ровно одно: ДОСОЧИНЯТЬ работу источнику, который
  // её не хранит (вывести токен из машинки, подсмотреть в живой карточке, угадать по каталогу).
  // Такая «услужливость» заставила бы подписанную бумагу назваться именем, которого в подписанном
  // документе нет.
  work: o.work,
  operationType: o.operationType,
  printMethod: o.printMethod,
  wetProcessKind: o.wetProcessKind,
  stitching: o.stitching && {
    needleCount: o.stitching.needleCount,
    needleGaugeMm: dec(o.stitching.needleGaugeMm),
    seamSecuring: o.stitching.seamSecuring,
    rowSpacingMm: dec(o.stitching.rowSpacingMm),
    fullnessRatio: dec(o.stitching.fullnessRatio),
    bindingStyle: o.stitching.bindingStyle,
    labelAttachStitch: o.stitching.labelAttachStitch,
  },
  placementLayout: o.placementLayout && {
    count: o.placementLayout.count,
    pitchMm: dec(o.placementLayout.pitchMm),
  },
  hardware: o.hardware && {
    attachMethod: o.hardware.attachMethod,
    holePrep: o.hardware.holePrep,
    reinforcement: o.hardware.reinforcement,
    foldbackMm: dec(o.hardware.foldbackMm),
    cycleStitchCount: o.hardware.cycleStitchCount,
  },
  print: o.print && {
    peelMode: o.print.peelMode,
    secondPressSec: o.print.secondPressSec,
  },
  weld: o.weld && {
    airTemperatureC: o.weld.airTemperatureC,
    feedSpeedMMin: dec(o.weld.feedSpeedMMin),
  },
  trim: o.trim && {
    action: o.trim.action,
    residualAllowanceMm: dec(o.trim.residualAllowanceMm),
  },
  threadTrim: o.threadTrim && { residualTailMaxMm: dec(o.threadTrim.residualTailMaxMm) },
  clean: o.clean && { kind: o.clean.kind },
  inspect: o.inspect && { coverageMode: o.inspect.coverageMode },
  press: o.press && { action: o.press.action, toward: o.press.toward },
  fastening: o.fastening && {
    buttonholeStyle: o.fastening.buttonholeStyle,
    cutLengthMm: dec(o.fastening.cutLengthMm),
    buttonholeOrientation: o.fastening.buttonholeOrientation,
    bartackLengthMm: dec(o.fastening.bartackLengthMm),
    attachPattern: o.fastening.attachPattern,
    zipperApplication: o.fastening.zipperApplication,
  },
});

// БЕРЁТ ЛИ ХОТЬ КТО-ТО ПРОЦЕНТ РАСКРОЯ ЭТОЙ СТРОКИ — правило сервера, повторённое здесь для БУМАГИ.
//
// Процент умножает МЕРНУЮ и НЕ марочную норму: счётную строку костинг отсекает раньше любого
// гросс-апа (4 пуговицы остаются четырьмя), а marker-норма отходы уже содержит внутри измеренной
// длины. Печатать «+15%» там, где ни один расчёт его не берёт, — значит отдать в цех число, которое
// там некому опровергнуть.
//
// СМОТРИМ РЕЦЕПТ, А НЕ ЕДИНИЦУ СТРОКИ: словарь единиц формы шире того, что умеют разбирать
// инструменты («пог.м», «м²», «г»), и гейт по единице СПРЯТАЛ БЫ живую надбавку на строке, которую
// сервер гроссит. Ошибаться надо в сторону «показать»: лишнее число — шум, спрятанное — молча
// заниженная закупка.
//
// ЛЮБАЯ строка рецепта слота, а не только garment-level: легаси-расход, записанный на строке
// детали, сервер по-прежнему суммирует в расход слота, и он тоже гроссится.
// Тип СТРУКТУРНЫЙ, а не именованный: карточка приезжает сюда и как common_TechCard, и как её
// вложенный insert, и связывать печать с одним из двух ради сигнатуры незачем — предикату нужны
// ровно строки рецепта.
// ГЕОМЕТРИЯ УКАЗАНИЙ НА ПЕЧАТИ (0309). Мерка между двумя точками, скобка над участком и дуга по
// окату — инструкция швее, и лист без них несёт половину сказанного: номер есть, а «по какому
// размеру» — нет.
//
// Размер коробки МЕРЯЕТСЯ, а фигуры кладутся в viewBox тех же пикселей: в процентах засечки мерки
// на альбомном эскизе стали бы косыми, а окружность — эллипсом. Печать меняет ширину коробки
// ПОСЛЕ замера, и ResizeObserver на это не стреляет, — с viewBox холст масштабируется вместе с
// коробкой, пропорции которой равны пропорциям картинки, и указание остаётся на своём узле.
function SketchGeometryLayer({
  callouts,
  src,
  letterOf,
}: {
  callouts: common_TechCardCallout[];
  /** Картинка листа — её увеличенный кусок печатает вставка детали. */
  src: string;
  /** Буква разреза по порядку на карточке — та же, что на экране. */
  letterOf: (c: common_TechCardCallout) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const drawn = callouts.filter((c) => (c.points?.length ?? 0) > 0);
  const at = (x?: googletype_Decimal, y?: googletype_Decimal) => ({
    x: num(dec(x)) * box.w,
    y: num(dec(y)) * box.h,
  });
  return (
    <div ref={ref} className='pointer-events-none absolute inset-0'>
      {/* АРТВОРК НА БУМАГЕ — та же картинка в той же зоне, что на экране (`ArtworkImage`), под
          пунктиром: цех видит, ЧТО ставится, а не только где. */}
      {box.w > 0 &&
        drawn.map((c, i) => {
          const spec = parseSpec(c.spec);
          if (spec?.t !== 'artwork' || !spec.url) return null;
          return (
            <ArtworkImage
              key={`a${i}`}
              src={spec.url}
              quad={(c.points ?? []).map((p) => at(p.x, p.y))}
              box={box}
            />
          );
        })}
      {box.w > 0 && drawn.length > 0 && (
        <svg
          // `absolute` — чтобы картинка артворка (позиционированная) не легла ПОВЕРХ пунктира.
          className='absolute inset-0 h-full w-full'
          viewBox={`0 0 ${box.w} ${box.h}`}
          preserveAspectRatio='none'
          aria-hidden
        >
          <defs>
            <ArrowMarkerDef />
          </defs>
          {drawn.map((c, i) => (
            <CalloutShape
              key={i}
              kind={annotationKindFromWire(c.kind)}
              pts={(() => {
                const pts = (c.points ?? []).map((p) => ({
                  x: num(dec(p.x)) * box.w,
                  y: num(dec(p.y)) * box.h,
                }));
                // Пунктир зоны артворка — там же, где картинка: вывернутая старая зона рисуется
                // габаритом и на бумаге (`artworkQuad`, T27).
                return parseSpec(c.spec)?.t === 'artwork' ? artworkQuad(pts) : pts;
              })()}
              // Подпись фигуры — сам нумерованный маркер: лидер тянется к нему, и на бумаге он
              // единственное, что можно прочесть глазами.
              label={{ x: num(dec(c.posX)) * box.w, y: num(dec(c.posY)) * box.h }}
              color={annotationColorFromWire(c.color) || undefined}
              // Пунктир и штриховка НА БУМАГЕ ОБЯЗАТЕЛЬНЫ: сплошная и пунктир на чертеже говорят
              // разное, а контур и заливка — «эта граница» против «эта площадь». Потерять их при
              // печати значит отдать в цех другое указание, чем видно на экране.
              dashed={!!c.dashed}
              filled={!!c.filled}
              // НАКОНЕЧНИК НА БУМАГЕ ОБЯЗАТЕЛЕН ПО ТОМУ ЖЕ ДОВОДУ, что пунктир: засечка говорит
              // «этот участок измерен», стрелка — «смотри сюда», точка — «вот здесь». Напечатать
              // мерку там, где на экране стрелка, значит отдать в цех другое указание.
              //
              // Читается с провода, где пусто значит «по виду»: `CalloutShape` раскрывает это сам
              // (`effectiveCaps`), поэтому лист, напечатанный до круга 18, выглядит как выглядел.
              caps={annotationCapsFromWire(c.caps)}
            />
          ))}
        </svg>
      )}
      {/* ВСТАВКИ ДЕТАЛИ И РАЗРЕЗА — ТОТ ЖЕ РЕНДЕР, ЧТО НА ЛИСТЕ ARTIFACTS (`annotation/insets`):
          бумага, на которой вместо увеличенного узла стоит один номер, отдаёт в цех половину
          указания. Без `glass` вставка неинтерактивна и печатается чернилами по белому. */}
      {box.w > 0 &&
        drawn.map((c, i) => {
          const spec = parseSpec(c.spec);
          const pts = (c.points ?? []).map((p) => at(p.x, p.y));
          const label = at(c.posX, c.posY);
          const n = wireInt(c.number) || undefined;
          if (spec?.t === 'detail') {
            const b = boundsOf(pts);
            return (
              <DetailInset
                key={`d${i}`}
                at={label}
                region={b}
                frame={box}
                src={spec.url || src}
                own={!!spec.url}
                scale={spec.scale}
                number={n}
                text={c.description ?? ''}
              />
            );
          }
          if (spec?.t === 'section' && pts.length >= 2) {
            const letter = letterOf(c);
            return (
              <Fragment key={`s${i}`}>
                <SectionLetters a={pts[0]} z={pts[1]} letter={letter} />
                <SectionInset
                  at={label}
                  frame={box}
                  letter={letter}
                  number={n}
                  layers={spec.layers.map((l) => l.name)}
                  text={c.description ?? ''}
                />
              </Fragment>
            );
          }
          return null;
        })}
    </div>
  );
}

/**
 * Вид указания словом в таблице выносок. Пин — не подпись: он и так «просто номер».
 *
 * Название берётся из ОБЩЕГО РЕЕСТРА, а не из своего словаря: свой был четвёртой копией того же
 * списка и первым же новым видом отстал бы — на бумаге появилась бы пустая клетка вида там, где
 * на экране стоит зона.
 */
function calloutKindLabel(kind?: string, spec?: string): string {
  // НАЗНАЧЕНИЕ СТАРШЕ ФИГУРЫ (волна callout kinds): «stitch» говорит цеху больше, чем «leader».
  const purpose = purposeLabel(parseSpec(spec));
  if (purpose) return purpose;
  const k = annotationKindFromWire(kind);
  return k === 'pin' ? '' : kindDef(k).label;
}

// The printed sheet renders dictionary TOKENS, so it needs the same labels the editor shows. They
// come from the one options module rather than a second table here — the tech pack and the screen
// disagreeing about what a token means is exactly the failure a shared vocabulary prevents.

// The TOTAL label map, not the picker list: the picker offers only the types a step may be GIVEN,
// while paper has to render every type that can arrive — including the nine legacy tokens frozen
// into archived releases, which through the picker list would each have printed as «—».
//
// EXCEPT FOR `MACHINE`, whose label in that map is the picker's prompt («machine — sewn on…») and
// belongs on a select, not on paper. Since 0306 every sewing step carries that one type, so the
// column would also read the same word forty times over: the VERB is what a step does, and it comes
// from the machine (operationHeading is the one place that lookup lives). The machine itself is the
// next column along.
//
// AND THE THREE ВТО TYPES GO ON IN ENGLISH: their labels carry a Russian gloss for the technologist
// («press (заутюжить / отпарить)»), which is right in a picker whose reader is the person who wrote
// the card and wrong on a sheet that is read in a Polish sewing room. pressProcessShort is that same
// label with the parenthetical cut off — the derived short form, not a second vocabulary.
//
// AND THE NINE VERBS OF THE OPERATION-KINDS WAVE PRINT THEIR VERB, not their picker label, for the
// reason MACHINE does: every one of those labels carries a parenthetical enumerating exactly what
// the step's own required field has already answered. «print (screen / transfer / foil)» over a step
// whose print_method says `foil` offers the floor a choice that was made — the same defect as
// «overlock 504 / 514 / 516», and the answer is the same one: name the fact, once, in the column
// that owns it (the method heads «machine / mode»).
//
// A TENTH VERB falls through to its picker label until it is listed here. That is the cheap
// direction: wordier than it should be, never wrong — and OPERATION_TYPE_LABELS is total, so the
// label itself cannot be missing.
const WAVE_VERBS: ReadonlySet<common_TechCardOperationType> = new Set([
  'TECH_CARD_OPERATION_TYPE_HARDWARE_SET',
  'TECH_CARD_OPERATION_TYPE_PRINT',
  'TECH_CARD_OPERATION_TYPE_TRIM',
  'TECH_CARD_OPERATION_TYPE_THREAD_TRIM',
  'TECH_CARD_OPERATION_TYPE_CLEAN',
  'TECH_CARD_OPERATION_TYPE_INSPECT',
  'TECH_CARD_OPERATION_TYPE_FOLD',
  'TECH_CARD_OPERATION_TYPE_PACK',
  'TECH_CARD_OPERATION_TYPE_WET_PROCESS',
]);
//
// РАБОТА (0330) ОТВЕЧАЕТ РАНЬШЕ ВСЕХ ТРЁХ ВЕТОК НИЖЕ — И ЭТО НЕ ЧЕТВЁРТАЯ ВЕТКА, А ПЕРВАЯ. Шаг, у
// которого работа НАЗВАНА, зовётся её подписью независимо от того, каким глаголом он записан:
// разутюжка с работой `press_open` печатается «Press open», а не подглаголом, выведенным из полей.
// Иначе бумага звала бы шаг иначе, чем экран, — а бумага и есть та единственная копия карточки,
// что стоит у машины, и швея с технологом говорили бы разными словами об одной строке.
//
// СЧЁТ ТОТ ЖЕ, ЧТО НА ЭКРАНЕ: `operationHeading`. Своей лестницы имени здесь нет и быть не может —
// вторая копия подписи разошлась бы с первой на первой же правке, молча и только на бумаге.
const operationTypeText = (
  o: {
    operationType?: common_TechCardOperationType;
    machineType?: common_TechCardMachineType;
    seamClass?: common_TechCardSeamClass;
    topstitchMode?: common_TechCardTopstitch['mode'];
    work?: string;
    /** Заметка — ПОСЛЕДНЯЯ ступень имени, и только у двух глаголов она до неё доходит. См. ниже. */
    note?: string;
  },
  workCatalog?: WorkCatalog,
): string => {
  const v = o.operationType;
  if ((o.work ?? '').trim()) {
    return operationHeading({
      operationType: v,
      machineType: o.machineType,
      seamClass: o.seamClass,
      topstitchMode: o.topstitchMode,
      work: o.work,
      workCatalog,
      pieceNames: [],
    });
  }
  if (isMachineStepType(v)) {
    // ОБА СЫРЫХ ВХОДА ВИДА ЕДУТ В КОМПОЗИТОР: mode якорит новые A2, OS читает легаси-строки.
    return operationHeading({
      operationType: v,
      machineType: o.machineType,
      seamClass: o.seamClass,
      topstitchMode: o.topstitchMode,
      // РАБОТЫ ЗДЕСЬ ЗАВЕДОМО НЕТ — ветка выше её перехватила, — и `undefined` написан вслух,
      // потому что композитор требует ответа: «называю по-старому» обязано быть решением, а не
      // забытым аргументом.
      work: undefined,
      workCatalog: undefined,
      pieceNames: [],
    });
  }
  // ВТО И ДЕВЯТЬ ГЛАГОЛОВ ВОЛНЫ — ОДНА ВЕТКА, И ОБЕ ЗОВУТ КОМПОЗИТОР. Здесь стояло
  // `pressProcessShort(v)`, и это была не сокращённая подпись, а ЧУЖОЙ ВОПРОС: та функция отвечает
  // «для какого процесса написан ПРОФИЛЬ ПРЕССА» и живёт на пилюле пикера профилей (её собственный
  // комментарий так и говорит — «for a tile that has room for a pill»). Заголовок шага спрашивает
  // другое: «что этот шаг делает».
  //
  // ЦЕНА ПОДМЕНЫ БЫЛА РОВНО В ОДНО СЛОВО, И ИМЕННО ПОЭТОМУ ЕЁ НЕ ЗАМЕЧАЛИ. `isPressStepType`
  // включает ДУБЛИРОВАНИЕ, а два словаря зовут его по-разному: список процессов пресса — «fusing»,
  // глагол шага (`OPERATION_TYPE_VERB`) — «fuse». Так шаг дублирования БЕЗ назначенной работы
  // печатался на бумаге «fusing», а в рельсе, в шапке, на карте примерки и на схеме сборки звался
  // «fuse». Прочие два ВТО-глагола совпадали дословно («press», «press open»), и совпадение это
  // держало ветку живой: расхождение выглядело опечаткой в одной клетке, а не второй лестницей.
  if (isPressStepType(v) || (v && WAVE_VERBS.has(v)))
    return operationHeading({
      operationType: v,
      work: undefined,
      workCatalog: undefined,
      pieceNames: [],
    });
  // ТИП НЕ НАЗВАН — «не сказано», а не выдуманное слово. Композитор на такой строке дошёл бы до
  // фолбэка и напечатал «step»: имя, которого никто не выбирал, и хуже прочерка ровно тем, что
  // выглядит ответом.
  if (!v || v === 'TECH_CARD_OPERATION_TYPE_UNKNOWN') return '—';
  // ВСЁ ОСТАЛЬНОЕ — ОДНИМ ХВОСТОМ ЧЕРЕЗ КОМПОЗИТОР: девять легаси-членов, ручная работа и «прочее».
  //
  // У РУЧНОЙ РАБОТЫ И «ПРОЧЕГО» ЗДЕСЬ БЫЛА СВОЯ ВЕТКА, И ОНА СТАЛА ЛИШНЕЙ РОВНО В ТОТ МОМЕНТ, когда
  // хвост перестал печатать подпись типа и начал звать композитор с заметкой. Две записи одного
  // поведения — это ещё одна копия, только внутри одной функции; убрана. (Замечено гейтом:
  // мутация, отключавшая ту ветку, позеленела — значит ветка уже ничего не решала.)
  //
  // ЗАМЕТКА — ПОСЛЕДНЯЯ СТУПЕНЬ ИМЕНИ, и до неё композитор доходит только там, где глагола нет:
  // у ручной работы («hand») и у «прочего» («step») он сам себя признаёт невнятным. У легаси-членов
  // глагол есть, и заметка им не понадобится — передаётся она всё равно, потому что решает это
  // композитор, а не эта функция.
  //
  // И ДЕВЯТЬ ЛЕГАСИ-ЧЛЕНОВ ТОЖЕ ЗОВУТ КОМПОЗИТОР. Здесь они оставались на полной подписи
  // («join — lockstitch 301») ради номера по ISO 4915, которого в глаголе нет, — и цена была та,
  // что бумага звала шаг иначе, чем панель релизов рядом, а это ЕДИНСТВЕННЫЕ два места, где такой
  // шаг вообще виден.
  //
  // НОМЕР ПРИ ЭТОМ НЕ ПОТЕРЯН, А ПЕРЕЕХАЛ В СВОЮ КОЛОНКУ. Панель релизов давно устроена так:
  // заголовок говорит ГЛАГОЛ, а строка рядом — «на чём это шло», и у записи до 0306 отвечает на
  // второе подпись типа. У листа те же две клетки, и «machine / mode» теперь знает тот же фолбэк
  // (см. `head` ниже). То есть номер стежка стоит там же, где он стоит у современного шага, —
  // в колонке, которую оператор ради него и читает, — а имя шага совпало с экраном.
  return operationHeading({
    operationType: v,
    work: undefined,
    workCatalog: undefined,
    pieceNames: [],
    note: o.note,
  });
};
// ЗОНА И КЛАСС ШВА — ОБЩИМИ ЯРЛЫКАМИ (`zoneLabel`, `seamClassLabel`). Здесь стояли две local'ные
// копии через `optionLabel`, и они были копиями БУКВАЛЬНО: `!v || v === none ? '' : find(...)?.label
// ?? ''` — то же правило слово в слово, что в обоих общих составителях. Ни фолбэка на токен, ни
// иного вопроса — то есть развилки, которую стоило бы сохранить, между ними не было вовсе (в
// отличие от панели релизов, где фолбэк на токен НАМЕРЕН и потому её ярлык живёт отдельно).
//
// ЧЕМ ЭТО ПЛАТИЛОСЬ: первая же ступень, дописанная в общий ярлык, попадала бы в заголовок шага и в
// карту примерки — и НЕ попадала в колонку того же самого листа. Расхождение бумаги с экраном,
// возникающее не от правки бумаги, а от правки чего-то другого.

// MILLIMETRES throughout, and ABSENT stays absent: an unset allowance inherits the card standard,
// and printing «0 mm» for it would tell the floor to cut on the line as drawn.
const allowanceText = (d?: googletype_Decimal): string => {
  const v = dec(d);
  return v ? `${v} mm` : '';
};
// «TOPSTITCH … FROM THE EDGE» / «… FROM THE SEAM LINE», never a bare «width»: the step carries a
// second width — stitch_width_mm, the zigzag amplitude / overlock bite — and the two are different
// facts (§10). Confusing them is paid for in a whole batch, so each says on paper which one it is.
// ВСЯ СТРОЧКА — ОБЩИМ СОСТАВИТЕЛЕМ (`topstitchLine`), а здесь остаётся только граница провода:
// десятичные приходят сообщением и проходят через `dec`. Слово «topstitch» и множитель рядов
// собирались тут руками — и это была ВТОРАЯ ручная сборка той же строки: карта примерки собирала
// свою, БЕЗ рядов, потому что `topstitch.rows` знал только лист. Технолог видел на карте один ряд
// там, где швея по этой бумаге прокладывала два.
//
// ВСЁ, ЧТО ЭТОТ ХЕЛПЕР ГОВОРИЛ КОММЕНТАРИЯМИ — какую линию называет режим, почему «at the edge»
// больше не особый случай, почему неклассифицированный режим печатается голым словом, — переехало
// К СОСТАВИТЕЛЮ вместе с правилами. Здесь этих доводов больше нет не потому, что они отменены, а
// потому, что они теперь в одном месте с кодом, который их исполняет.
const topstitchText = (t?: common_TechCardTopstitch): string =>
  topstitchLine(t?.mode, dec(t?.widthMm), t?.rows);
// A setting and the one bit that says where it came from: the marker means «the step's own value»,
// and anything unmarked is inherited off the card's equipment park and printed all the same — see
// stepEquipment.
//
// AN ASTERISK, NOT THE BULLET the plan drew: the settings of a step are joined with « · », and on
// paper at 7pt a bullet standing after a space is the separator, letter for letter. Printed, «4
// threads • · Nm 90» read as three settings, one of them blank. The marker hangs on the value with
// no space in front of it for the same reason — it belongs to the number, not between numbers.
const settingText = (s: EffectiveSetting<string>): string => (s.overridden ? `${s.text}*` : s.text);
const has = (a?: unknown[]): boolean => Array.isArray(a) && a.length > 0;

// Lowercase extension of a pattern sheet: filename first, url path as the legacy fallback —
// the same source order as the server manifest's sheetExt and the viewer's sheetKind. The
// caption branches on it because a SIZELESS sheet means two different things by format: a DXF
// carries its sizes inside (in its block names) OR declares its pieces ungraded (the UNI token),
// while a PDF simply has no size — «градуированный» on a PDF would promise a size switcher the
// viewer will not show.
const patternExt = (p: { filename?: string; url?: string }): string => {
  const fromName = /\.([a-z0-9]+)$/i.exec((p.filename ?? '').trim());
  if (fromName) return fromName[1].toLowerCase();
  const fromUrl = /\.([a-z0-9]+)$/i.exec((p.url ?? '').split(/[?#]/)[0]);
  return fromUrl ? fromUrl[1].toLowerCase() : '';
};
const num = (s?: string): number => {
  const n = parseFloat(s ?? '');
  return Number.isNaN(n) ? NaN : n;
};

// Full printable tech-pack document for one tech card. Pure presentational — reads the
// loaded card (server truth, so save before exporting). Self-contained black-on-white so
// it prints/PDFs identically regardless of the app theme. See print-page for the @media
// print isolation that hides app chrome. `assembly` (on-garment items) is fetched by the
// caller (print-page) — a separate per-style RPC, not part of GetTechCard.
export function TechPackDocument({
  techCard,
  assembly = [],
  patternViewerToken = '',
  onDataStatus,
  scope,
  cutPlan,
}: {
  techCard: common_TechCard;
  assembly?: StyleAssemblyLine[];
  /** Статусы запросов, которые документ делает сам, — для гейта готовности печатной страницы. */
  onDataStatus?: (deps: PrintDep[]) => void;
  // Card-level capability token from GetTechCardResponse (never on common_TechCard — a token
  // must not reach a persisted release snapshot). Non-empty → the patterns section prints one
  // QR per fabric scope opening the public viewer /p/{token}; empty (older backend, service
  // unwired) → transitional per-sheet QR fallback.
  patternViewerToken?: string;
  /**
   * Скоуп печати: прогон, колорвей, размеры, профиль. Не задан — прежний внутренний документ
   * обо всём сразу (все колорвеи, все размеры, деньги на месте).
   */
  scope?: PrintScope;
  /**
   * Кат-лист партии (GetProductionRunCutPlan). Приходит только при скоупе на прогон и даёт
   * ЕДИНСТВЕННЫЙ источник количеств: сколько панелей кроить по каждому размеру. Считает сервер —
   * тот же ответ печатает наряд, поэтому две бумаги одной партии не могут разойтись в числах.
   */
  cutPlan?: GetProductionRunCutPlanResponse;
}) {
  const paper = usePaperBrand();
  const tc = techCard.techCard;
  // Скоуп по умолчанию: тот же документ, что печатался до появления скоупа. Так у каждой секции
  // ниже ровно один источник правды о том, что ей печатать, — даже когда скоупа не передали.
  const printScope = useMemo(
    () => scope ?? buildPrintScope({ techCard, query: EMPTY_QUERY }),
    [scope, techCard],
  );
  const { dictionary } = useDictionary();
  // КАТАЛОГ РАБОТ — ИМЕНА ШАГОВ НА БУМАГЕ (R8). Один ключ на приложение: тот же справочник уже
  // прочитан редактором, и второго обращения к сети здесь не будет.
  const {
    catalog: workCatalog,
    live: workCatalogLive,
    loading: workCatalogLoading,
  } = useOperationWorkCatalog();

  // ВСЕ ХУКИ ОБЪЯВЛЕНЫ ДО раннего `if (!tc) return null` ниже. Иначе карта, приехавшая сначала
  // обёрткой без вложенного insert, а потом целиком (кэш → рефетч), меняла бы число вызовов
  // хуков между рендерами — а это не «иногда неверный вывод», это падение всего компонента.
  // ФОЛБЭК ДЛЯ НЕРАЗМЕЧЕННОЙ КАРТОЧКИ: группировка по зонам в порядке словаря. На размеченной
  // карточке заголовки даёт `assemblyGroups` — настоящие узлы в порядке производящих шагов.
  // Шаги без зоны идут последней группой, а не растворяются в первой.
  // РАЗМЕЧЕННАЯ КАРТОЧКА ПЕЧАТАЕТСЯ БЛОКАМИ УЗЛОВ, неразмеченная — по зонам, как раньше.
  //
  // Зона отвечает на вопрос «где на изделии», узел — «что собирают». Когда автор сказал второе,
  // печатать первое значило бы выбросить сказанное: швея собирает КОРПУС, а не «шаги зоны
  // outer shell». Но подменять группировку там, где узлов нет, нельзя — вышли бы пустые
  // заголовки над каждым шагом, и лист стал бы хуже прежнего.
  const assemblyGroups = useMemo(() => {
    const ops = tc?.operations ?? [];
    if (!ops.some((o) => (o.outputUnitKey ?? '').trim())) return null; // карточка не размечена
    const pieces = [
      ...(tc?.pieces ?? []).map((pc) => ({
        lineKey: pc.lineKey ?? '',
        name: pc.name ?? '',
      })),
      ...stripRefsOf(cutStripsOfCard(techCard), tc?.bomItems ?? []),
    ];
    const pieceKeys = new Set(pieces.map((pc) => pc.lineKey));
    const steps = ops.map((o) => ({
      inputs: classifyAssemblyInputs(
        pieceKeys,
        o.inputKeys?.length ? o.inputKeys : o.pieceLineKeys ?? [],
      ),
      outputUnitKey: (o.outputUnitKey ?? '').trim(),
      outputUnitName: (o.outputUnitName ?? '').trim(),
      assemblyBlockDetached: !!o.assemblyBlockDetached,
    }));
    const res = assemblySweep(pieces, steps);
    const grouped = assemblyBlocks(steps, res);
    // ГЕЙТ ТОТ ЖЕ, ЧТО У ДОСЬЕ: узлы должны РОДИТЬСЯ, а не быть объявленными. Объявленный ключ
    // ещё не узел — джойн с одним входом его не рождает. По слабому гейту такая карточка
    // печаталась бы целиком под одним заголовком «вне узлов», потеряв и узлы, и зоны: бумага
    // оказалась бы хуже, чем до разметки, ровно на сломанной карточке, где она нужнее.
    if (grouped.blocks.length === 0) return null;
    const nameOf = (k: string) => pieces.find((pc) => pc.lineKey === k)?.name?.trim() || k;
    const indexed = ops.map((op, index) => ({ op, index }));
    const out: Array<{ key: string; label: string; sub: string; operations: typeof indexed }> = [];
    for (const b of grouped.blocks) {
      if (b.steps.length === 0) continue;
      out.push({
        key: b.key,
        label: `▣ ${unitDisplayName({ key: b.key, outputUnitName: b.name })}`,
        // СОСТАВ УЗЛА — то, ради чего блок и печатают: швея видит, из чего собирается эта
        // подсборка, не листая обратно к списку деталей.
        sub: b.leaves.length ? `from: ${b.leaves.map(nameOf).join(' + ')}` : '',
        operations: b.steps.map((i) => indexed[i]).filter(Boolean),
      });
    }
    // The block projection keeps explicitly detached rows separate from the inferred loose tail so
    // the schematic never draws them in its waiting box. The printed route still needs every step,
    // so both outside-block lists share this neutral final section in their original order.
    const outside = [...grouped.loose.steps, ...grouped.standalone].sort((a, b) => a - b);
    if (outside.length > 0) {
      out.push({
        key: '',
        label: '◌ outside units',
        // Нейтрально намеренно: сюда попадают и обработки (у них выхода нет), и производящие
        // шаги, чей узел НЕ РОДИЛСЯ. У вторых в строке стоит «produces ▣ SHELL», и заголовок
        // «выход шага — не узел» спорил бы с их же строкой.
        sub: 'steps outside recognised units',
        operations: outside.map((i) => indexed[i]).filter(Boolean),
      });
    }
    // Без страховки `out.length > 0`: после гейта выше блок гарантированно есть, и мнимый
    // фолбэк, который никогда не срабатывает, читался бы как защита, которой нет.
    return out;
  }, [techCard, tc?.operations, tc?.pieces, tc?.bomItems]);

  const operationGroups = useMemo(() => {
    const indexed = (tc?.operations ?? []).map((op, index) => ({ op, index }));
    // Раскладываем ПО ОСТАТКУ, а не по совпадению со словарём. Прошлая версия перебирала словарь,
    // пропускала в нём UNKNOWN — и та же строка исключала UNKNOWN из «остальных», потому что
    // формально она в словаре ЕСТЬ. Шаг с зоной по умолчанию не попадал ни в одну группу и
    // исчезал с листа швеи целиком: не «печатался не там», а не печатался вовсе.
    const rest = new Set(indexed.map((x) => x.index));
    const groups: Array<{ zone: string; label: string; operations: typeof indexed }> = [];
    for (const z of zoneOptions.map((o) => o.value as string)) {
      if (z === 'TECH_CARD_GARMENT_ZONE_UNKNOWN') continue;
      const operations = indexed.filter((x) => (x.op.zone ?? '') === z);
      if (operations.length === 0) continue;
      operations.forEach((x) => rest.delete(x.index));
      groups.push({ zone: z, label: zoneLabel(z as common_TechCardGarmentZone) || z, operations });
    }
    // Всё, что не разошлось по узлам (UNKNOWN, пустая зона, значение вне словаря клиента),
    // печатается последней группой. Порядок внутри групп — исходный порядок шагов.
    const orphans = indexed.filter((x) => rest.has(x.index));
    if (orphans.length > 0) groups.push({ zone: '', label: 'zone not set', operations: orphans });
    return groups;
  }, [tc?.operations]);

  /** Что печатать заголовками: узлы, если карточка размечена, иначе зоны. */
  const printGroups =
    assemblyGroups ??
    operationGroups.map((g) => ({
      key: g.zone,
      label: g.label,
      sub: '',
      operations: g.operations,
    }));

  // Раскладки скоупа: раскладка привязана к колорвею, а colorwayId = 0 означает общую для всех
  // цветов. Общая печатается всегда — она и есть норма этого стиля.
  const scopedMarkers = useMemo(() => {
    const all = techCard.markers ?? [];
    const cwId = wireInt(printScope.colorway?.colorwayId);
    const scopeSizes = scopedSizeIds(printScope);
    const inSizeScope = (m: { sizeId?: number }) =>
      wireInt(m.sizeId) === 0 || scopeSizes.includes(wireInt(m.sizeId));
    return all.filter(
      (m) =>
        (!cwId || wireInt(m.colorwayId) === 0 || wireInt(m.colorwayId) === cwId) && inSizeScope(m),
    );
  }, [techCard.markers, printScope]);

  // Уход в каноническом порядке словаря. Записи карты приходят в порядке ввода, а на этикетке и
  // на бумаге символы обязаны стоять в одном и том же, узнаваемом порядке.
  const careEntries = useMemo(() => {
    const entries = techCard.careEntries ?? [];
    const order = new Map<string, number>();
    (dictionary?.careSymbols ?? []).forEach((sym, i) => {
      if (sym.code) order.set(sym.code, i);
    });
    return [...entries].sort(
      (a, b) =>
        (order.get(a.code ?? '') ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.code ?? '') ?? Number.MAX_SAFE_INTEGER),
    );
  }, [techCard.careEntries, dictionary?.careSymbols]);

  const careVocabulary = useCareVocabulary();
  const careArt = useCareArt();
  const orderSizes = useSizeOrdering();
  const labelAxes = useMemo(
    () => cardLabelAxes(techCard, dictionary, orderSizes),
    [techCard, dictionary, orderSizes],
  );
  const { data: models, isLoading: modelsLoading, isError: modelsError } = useAllModels();
  // Rev.N (task: header proof-of-version) — techCard.id === styleId (R1), same call ReleasesField
  // already makes; free once the constructor tab warmed the cache.
  const {
    data: releasesData,
    isLoading: releasesLoading,
    isError: releasesError,
  } = useTechCardReleases(techCard.id);

  const sizeById = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of dictionary?.sizes ?? [])
      if (s.id != null) m.set(s.id, formatSizeName(s.name ?? `#${s.id}`));
    return m;
  }, [dictionary?.sizes]);

  const categoryName = useMemo(() => {
    const c = (dictionary?.categories ?? []).find((x) => x.id === tc?.categoryId);
    return c?.name ?? (tc?.categoryId ? `#${tc.categoryId}` : '');
  }, [dictionary?.categories, tc?.categoryId]);

  const modelName = useMemo(() => {
    const m = (models ?? []).find((x) => x.id === tc?.baseModelId);
    return m?.model?.name ?? (tc?.baseModelId ? `#${tc.baseModelId}` : '');
  }, [models, tc?.baseModelId]);

  const mediaById = useMemo(() => {
    const m = new Map<number, common_MediaFull>();
    for (const rm of [
      ...(techCard.resolvedTechnicalMedia ?? []),
      ...(techCard.resolvedMoodboardMedia ?? []),
    ])
      if (rm.media?.id != null) m.set(rm.media.id, rm.media);
    return m;
  }, [techCard.resolvedTechnicalMedia, techCard.resolvedMoodboardMedia]);
  // Адреса операционных снимков карточка НЕ хранит — форма шага несёт только media_id, а адрес
  // отдаёт read-модель отдельным списком (0308 и далее). Словарь id → адрес собирается один раз,
  // а не на каждый шаг таблицы операций.
  const opMediaUrlById = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of techCard.resolvedOperationMedia ?? []) {
      const id = wireInt(r.media?.id);
      const url = r.media?.media?.fullSize?.mediaUrl || r.media?.media?.thumbnail?.mediaUrl;
      if (id && url) m.set(id, url);
    }
    return m;
  }, [techCard.resolvedOperationMedia]);
  // Имя детали кроя по её ключу — для указаний на снимках шага. Указание может называть деталь
  // (`piece_line_key`), и на бумаге читается именно ИМЯ: ключ в цеху не значит ничего.
  // Выноска печатается на листе ЭСКИЗА, если приколота к техническому изображению или не
  // приколота вовсе. Мудбордовые (приколотые к картинке мудборда) на лист швеи не идут: мудборд —
  // внутренний документ, и его нумерация своя.
  const sketchMediaIds = useMemo(
    () => new Set((tc?.technicalMedia ?? []).map((m) => wireInt(m.mediaId))),
    [tc?.technicalMedia],
  );
  // Буквы разрезов — по порядку на карточке, тем же счётом, что лист ARTIFACTS.
  const sectionLetters = new Map<common_TechCardCallout, string>();
  for (const c of tc?.callouts ?? [])
    if (parseSpec(c.spec)?.t === 'section')
      sectionLetters.set(c, sectionLetter(sectionLetters.size));
  const sectionLetterOf = (c: common_TechCardCallout) => sectionLetters.get(c) ?? 'A';

  const printedOnSketch = (c: common_TechCardCallout) => {
    const mid = wireInt(c.mediaId);
    return mid === 0 || sketchMediaIds.has(mid);
  };

  const pieceNameByKey = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const p of tc?.pieces ?? []) {
      const k = p.lineKey?.trim();
      if (k) byKey.set(k, p.name?.trim() || '(unnamed)');
    }
    return (lineKey: string) => byKey.get(lineKey);
  }, [tc?.pieces]);
  // detail reference images (and swatches) are library media ids not carried in the resolved
  // sketch maps — resolve them from the library so they print.
  // Label mockups are not listed: `resolvedLabelMedia` resolves every saved one on the read.
  const libraryIds = useMemo(
    () => (tc?.details ?? []).flatMap((d) => d.mediaIds ?? []),
    [tc?.details],
  );
  // Every referenced id, not only the newest 500 library files (live bug 06.10): the library window
  // plus the pages past it for the ids neither it nor the card resolves. The status (window + walk)
  // gates the print: without it the detail images would simply be absent from the DOM, with nothing
  // to wait a decode on.
  const {
    byId: libraryMap,
    isPending: mediaLoading,
    isError: mediaError,
  } = useResolvedMediaQuery(libraryIds, mediaById);
  const resolveMedia = (id: number) => mediaById.get(id) ?? libraryMap.get(id);

  // Size/measurement grading chart (task: point-of-measure table never printed). Walk the stored
  // leaf category up to {top, sub, type} — same derivation SizeChartField uses — so the columns
  // resolve exactly as the live editor's grid did.
  const catPath = useMemo(() => {
    const byId = new Map<number, common_Category>();
    for (const c of dictionary?.categories ?? []) if (c.id != null) byId.set(c.id, c);
    const out = { top: 0, sub: 0, type: 0 };
    let cur = tc?.categoryId ? byId.get(tc.categoryId) : undefined;
    let guard = 0;
    while (cur && guard++ < 8) {
      if (cur.level === 'top_category') out.top = cur.id ?? 0;
      else if (cur.level === 'sub_category') out.sub = cur.id ?? 0;
      else out.type = cur.id ?? 0;
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return out;
  }, [dictionary?.categories, tc?.categoryId]);
  const { measurements } = useMeasurements(dictionary, catPath.top, catPath.sub, catPath.type);
  const {
    data: sizeChartData,
    isLoading: chartLoading,
    isError: chartError,
  } = useQuery({
    queryKey: ['styleSizeChart', techCard.id],
    queryFn: () => adminService.GetStyleSizeChart({ styleId: techCard.id ?? 0 }),
    enabled: !!techCard.id,
  });
  const chartCellByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of sizeChartData?.chart?.cells ?? []) {
      if (c.sizeId == null || c.measurementNameId == null) continue;
      m.set(`${c.sizeId}:${c.measurementNameId}`, c.value?.value ?? '');
    }
    return m;
  }, [sizeChartData]);
  const measurementNameById = useMemo(
    () =>
      new Map(
        (dictionary?.measurements ?? []).flatMap((measurement) =>
          measurement.id && measurement.name ? [[measurement.id, measurement.name] as const] : [],
        ),
      ),
    [dictionary?.measurements],
  );
  const chartMeasurements = useMemo(() => {
    const points = [...(sizeChartData?.chart?.points ?? [])]
      .filter((point) => !!point.measurementNameId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .flatMap((point) => {
        const id = point.measurementNameId ?? 0;
        const name = measurementNameById.get(id);
        return id && name ? [{ id, name }] : [];
      });
    return points.length ? points : measurements;
  }, [measurementNameById, measurements, sizeChartData?.chart?.points]);
  const chartPicture = useMemo<SizeChartPictureDraft | null>(() => {
    const stored = sizeChartData?.chart?.picture;
    if (
      !stored ||
      (stored.source !== 'icon' && stored.source !== 'sketch' && stored.source !== 'upload')
    )
      return null;
    return {
      source: stored.source,
      iconKey: stored.iconKey ?? '',
      mediaId: stored.mediaId ?? 0,
      mediaUrl: stored.mediaUrl ?? '',
      lines: (stored.lines ?? []).map((line, index) => ({
        measurementNameId: line.measurementNameId ?? 0,
        x1: line.x1 ?? 0,
        y1: line.y1 ?? 0,
        x2: line.x2 ?? 0,
        y2: line.y2 ?? 0,
        position: line.position ?? index + 1,
      })),
    };
  }, [sizeChartData?.chart?.picture]);

  const colorByCode = useMemo(() => {
    const m = new Map<string, common_Color>();
    for (const c of dictionary?.colors ?? []) if (c.code) m.set(c.code, c);
    return m;
  }, [dictionary?.colors]);

  // The materials catalog, for the colourways sheet: the printed colour is the EFFECTIVE article's
  // (usage pin, else the slot default) own colour/pantone — the usage-level color/pantone inputs
  // are gone from the recipe editor and survive only on legacy rows. Archived included: a pinned
  // article that was later archived must still print its colour.
  const {
    data: materialsData,
    isLoading: materialsLoading,
    isError: materialsError,
  } = useMaterials('', true);
  const materialById = useMemo(() => {
    const m = new Map<number, common_Material>();
    for (const mat of materialsData?.materials ?? [])
      if (wireInt(mat.id)) m.set(wireInt(mat.id), mat);
    return m;
  }, [materialsData?.materials]);

  // ЦЕХОВОЙ СТАНДАРТ ПРИПУСКА — ПОСЛЕДНЯЯ СТУПЕНЬ ЛЕСТНИЦЫ, и до этой правки лист её не читал вовсе:
  // карточка без своего стандарта печаталась «card standard not set» ровно тогда, когда редактор и
  // карта примерки уже показывали цеховое число. Раскройщик читает ЛИСТ, а не экран, и «стандарт не
  // задан» на бумаге при заданном цеховом стандарте — это указание резать не так.
  //
  // ЗАПРОС ОБЪЯВЛЕН В ГЕЙТЕ ГОТОВНОСТИ (`onDataStatus` ниже) — ВМЕСТЕ со ступенью, одной правкой.
  // Ступень без своей строки в гейте превратила бы стабильный дефект в ПЛАВАЮЩИЙ: лист печатался бы
  // верно ровно тогда, когда ответ singleton-запроса успел, и уезжал бы в цех со старой ложью,
  // когда не успел. Плавающий хуже стабильного — стабильный виден всегда, плавающий выглядит
  // случайностью и переживает несколько поколений исполнителей.
  const {
    data: workshop,
    isLoading: workshopLoading,
    isError: workshopError,
  } = useWorkshopSettings();
  const shopAllowance = dec(workshop?.settings?.defaultSeamAllowanceMm).trim();

  // СОСТАВНИК КОЛОРВЕЯ ПО УМОЛЧАНИЮ (I-17): первый колорвей скоупа — тот же, что блок на вкладке
  // показывает первым. Страна — из полного ответа колорвея, он тоже в гейте готовности ниже.
  const labelColorwayId = wireInt(scopedColorways(printScope)[0]?.colorwayId);
  const { summary: labelSummary, status: labelColorwayStatus } = useTechPackCompositionLabel({
    techCard,
    colorwayId: labelColorwayId,
    materials: materialsData ? materialsData.materials ?? [] : null,
    dictionary: dictionary ?? undefined,
  });

  // Статусы запросов, которые документ делает сам, — наверх, в гейт печати. Ключ-строка не даёт
  // эффекту срабатывать на каждый рендер (массив пересоздаётся всегда, статусы — нет).
  // ЛИСТ, КОТОРЫЙ МОЖЕТ НАЗВАТЬ ШАГ НЕ ТЕМ СЛОВОМ, ЧТО ЭКРАН, — ЭТО ДЕГРАДАЦИЯ, И ОНА ОБЯЗАНА БЫТЬ
  // НАЗВАНА НА БУМАГЕ. Но только там, где ей есть что испортить: на карточке, где НИ ОДИН шаг
  // работы не несёт (сегодня — все до единой), снимок бандла даёт ровно сегодняшние имена, и
  // плашка «work catalog» была бы ложной тревогой на каждой печати.
  const cardHasWork = (tc?.operations ?? []).some((o) => (o.work ?? '').trim() !== '');
  const workCatalogStatus: PrintDepStatus = workCatalogLoading
    ? 'pending'
    : cardHasWork && !workCatalogLive
      ? 'error'
      : 'ok';
  const depsKey = [
    modelsLoading,
    modelsError,
    workCatalogStatus,
    releasesLoading,
    releasesError,
    chartLoading,
    chartError,
    materialsLoading,
    materialsError,
    mediaLoading,
    mediaError,
    workshopLoading,
    workshopError,
    labelColorwayStatus,
  ].join(',');
  useEffect(() => {
    onDataStatus?.([
      { label: 'models', status: depStatus(modelsLoading, modelsError) },
      { label: 'releases', status: depStatus(releasesLoading, releasesError) },
      { label: 'size chart', status: depStatus(chartLoading, chartError) },
      { label: 'material catalog', status: depStatus(materialsLoading, materialsError) },
      { label: 'media library', status: depStatus(mediaLoading, mediaError) },
      { label: 'work catalog', status: workCatalogStatus },
      // ЦЕХОВЫЕ СТАНДАРТЫ — РОВНО ТАКАЯ ЖЕ ЗАВИСИМОСТЬ, КАК СОСЕДИ ВЫШЕ, и заведена она вместе со
      // ступенью припуска, которая её читает. Пока ответ не приехал, лист НЕ ГОТОВ — а не печатает
      // «припуск не назван» и уезжает в цех. Отказ сервера печать не запирает (правило 1 гейта) и
      // называется на бумаге в `degraded` — это честное «стандарт цеха прочитать не удалось»,
      // которое читающий лист может проверить, в отличие от молчаливой пустой клетки.
      { label: 'workshop standards', status: depStatus(workshopLoading, workshopError) },
      { label: 'composition label colourway', status: labelColorwayStatus },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey]);

  if (!tc) return null;

  // Responsible people come from the role-assignment table now (Q5), not free-text header fields.
  const roleNames = (role: string) =>
    (techCard.roleAssignments ?? [])
      .filter((a) => a.role === role)
      .map((a) => a.adminUsername || `#${a.adminId}`)
      .join(', ') || '—';
  const designer = roleNames('TECH_CARD_ROLE_DESIGNER');
  const patternMaker = roleNames('TECH_CARD_ROLE_PATTERN_MAKER');
  const technologist = roleNames('TECH_CARD_ROLE_TECHNOLOGIST');
  const approver = roleNames('TECH_CARD_ROLE_APPROVER');
  const sizeName = (id?: number) => (id ? sizeById.get(id) ?? `#${id}` : '—');
  const unitAbbr = tc.measurementUnit === 'TECH_CARD_MEASUREMENT_UNIT_MM' ? 'mm' : 'cm';
  // ЕДИНСТВЕННАЯ точка фильтрации размеров и колорвеев на весь документ. Ниже `sizeIds` и
  // `colorways` читают все секции — размерная таблица, детали кроя, рецепты, выкройки, костинг, —
  // поэтому скоуп применяется ЗДЕСЬ, а не в каждой секции. Фильтр, размноженный по секциям, забудут
  // в одной из них, и на бумаге окажется деталь одного цвета рядом с рецептом всех цветов.
  // Тетради комплекта. Модалка даёт выбрать, что печатать; без выбора (booklets не задан)
  // печатается весь документ, как раньше. Короткое имя — оно стоит в семнадцати гардах подряд.
  const b = (id: BookletId) => bookletOn(printScope, id);

  const sizeIds = scopedSizeIds(printScope);
  // Скоуп только по размерам — тоже скоуп, и он тоже обязан быть назван на бумаге: лист с
  // урезанной градацией иначе читается как «у стиля такая градация».
  const sizesNarrowed = sizeIds.length !== (tc.sizeIds ?? []).length;
  // Версии карты (lockVersion) в QR выкроек больше нет: штамп для сверки теперь считается от
  // состава самой группы листов — см. комментарий у PatternQR ниже.

  // Панели по размерам: ключ — line_key детали, значение — размер → сколько кроить. Строки
  // чужих колорвеев отбрасываются тем же правилом, что и везде (productId ‖ outputVariantId).
  const cutBySize = (() => {
    const byPiece = new Map<string, Map<number, number>>();
    for (const r of cutPlan?.rows ?? []) {
      if (printScope.colorway) {
        const cw = wireInt(r.colorwayId) || wireInt(r.outputVariantId);
        if (cw !== wireInt(printScope.colorway.colorwayId)) continue;
      }
      const key = r.pieceLineKey ?? '';
      if (!key) continue;
      const row = byPiece.get(key) ?? new Map<number, number>();
      for (const c of r.bySize ?? []) {
        const sizeId = wireInt(c.sizeId);
        // Сервер не назвал количество — это НЕ ноль. Твёрдый «0» на бумаге раскроя читается как
        // указание не кроить, которого никто не давал; наряд от этого защищается явно.
        if (c.piecesToCut == null) continue;
        row.set(sizeId, (row.get(sizeId) ?? 0) + wireInt(c.piecesToCut));
      }
      byPiece.set(key, row);
    }
    return byPiece;
  })();
  // Авторитетность ответа — общим правилом с нарядом (print/labels.ts): две бумаги одной партии
  // не имеют права по-разному отвечать на вопрос «получен ли кат-лист».
  const cutPlanIsAuthoritative = cutPlanAuthoritative(cutPlan?.generatedAt);
  // ДРЕЙФ РЕВИЗИИ. Кат-лист посчитан по какой-то версии плана прогона, а прогон читается СЕЙЧАС —
  // и это две разные величины, расходящиеся ровно тогда, ради чего наряд свою ревизию и называет:
  // кто-то поправил сетку, пока лист печатался. Наряд это предупреждение печатает; тех-пак молчал
  // и печатал панели из устаревшего снимка рядом с листом приёмки, где план взят из ЖИВЫХ линий, —
  // один комплект, числа двух ревизий, ни слова об этом.
  const cutPlanDrift =
    cutPlanIsAuthoritative &&
    wireInt(cutPlan?.runLockVersion) !== wireInt(printScope.run?.lockVersion);
  const cutColumns = cutPlanIsAuthoritative && printScope.run ? sizeIds : [];
  // Имена размеров — из ОТВЕТА кат-листа, а не из словаря клиента: строка наряда и колонка
  // тех-пака обязаны называть размер одним словом, даже если словарь отстал.
  const cutSizeName = (() => {
    const byId = new Map<number, string>();
    for (const r of cutPlan?.rows ?? [])
      for (const c of r.bySize ?? []) {
        const id = wireInt(c.sizeId);
        if (id > 0 && c.sizeName) byId.set(id, c.sizeName);
      }
    return (id: number) => byId.get(id) ?? sizeName(id);
  })();
  // Блокеры кат-листа: деталь, не привязанная к артикулу в этом колорвее. В наряде она стоит в
  // блоке «стоп», а здесь без неё строка выглядела бы как «в этой партии не кроится» — прочерки
  // по всей длине и ни одного признака, что это НЕ ответ, а отказ.
  const cutBlockers = (cutPlan?.blockers ?? []).filter(
    (bl) =>
      !printScope.colorway || wireInt(bl.colorwayId) === wireInt(printScope.colorway.colorwayId),
  );

  // Тираж по размерам — из линий прогона, уже суженных скоупом колорвея. Колонки только те
  // размеры, по которым в партии есть клетки: пустая колонка у раскройного стола читается как
  // «размер забыли проставить».
  // Тираж партии ЦЕЛИКОМ по выбранному колорвею, без сужения по печатаемым размерам. Именно он
  // уходит в лист упаковки: короба и вес — факт отгрузки всей партии, а не свойство листа, и
  // посчитанные от поднабора размеров они разошлись бы с нарядом.
  const batchTotal = (printScope.run?.run?.lines ?? []).reduce((sum, l) => {
    if (printScope.colorway) {
      const cw = wireInt(l.productId) || wireInt(l.outputVariantId);
      if (cw !== wireInt(printScope.colorway.colorwayId)) return sum;
    }
    return sum + wireInt(l.plannedQty);
  }, 0);

  const runQty = (() => {
    const bySize = new Map<number, number>();
    // Линии, которые НЕ вошли в тираж: без назначенного колорвея (product_id = 0 легален, пока
    // партию планируют до публикации цветов) или с размером вне скоупа. Молча вычесть их значило
    // бы напечатать заниженный тираж под словом «всего».
    let dropped = 0;
    for (const l of printScope.run?.run?.lines ?? []) {
      const qty = wireInt(l.plannedQty);
      if (printScope.colorway) {
        const cw = wireInt(l.productId) || wireInt(l.outputVariantId);
        if (cw !== wireInt(printScope.colorway.colorwayId)) {
          dropped += qty;
          continue;
        }
      }
      const sizeId = wireInt(l.sizeId);
      if (!sizeIds.includes(sizeId)) {
        dropped += qty;
        continue;
      }
      bySize.set(sizeId, (bySize.get(sizeId) ?? 0) + qty);
    }
    return {
      rows: sizeIds
        .filter((id) => bySize.has(id))
        .map((sizeId) => ({ sizeId, qty: bySize.get(sizeId) ?? 0 })),
      dropped,
    };
  })();
  const runSizeQty = runQty.rows;

  const BOOKLET_NAMES: Record<BookletId, string> = {
    cover: 'route sheet',
    cut: 'cutting',
    sew: 'sewing',
    qc: 'QC and packing',
    internal: 'internal',
  };
  // Состав комплекта обязан совпадать с тем, что реально напечатано: профиль `factory` вырезает
  // внутреннюю тетрадь целиком, и обещать её на обложке значило бы отправить получателя искать
  // листы, которых в пачке нет.
  const bookletList = (printScope.query.booklets ?? ALL_BOOKLETS)
    .filter((id) => id !== 'internal' || internalAllowed(printScope))
    .map((id) => BOOKLET_NAMES[id])
    .join(' · ');

  // The live colourway data — this is the actual fix for #71/M10: previously hardcoded to `[]`,
  // so the colourways sheet and per-colourway cost labels below never rendered for any card.
  const colorways = scopedColorways(printScope);
  const colorwayLabel = (cw?: common_AdminColorwayRef): string => {
    if (!cw) return '—';
    const dc = cw.colorCode ? colorByCode.get(cw.colorCode) : undefined;
    return (
      dc?.name?.trim() || cw.colorCode?.trim() || cw.baseSku?.trim() || `#${cw.colorwayId ?? ''}`
    );
  };
  // Mirrors the backend's resolveUsageBom ladder: durable FK, then stable line_key, then the legacy
  // positional index. A line_key-authored usage round-trips with bomItemIndex unset, so resolving
  // positionally alone printed "—" in the material column for every recipe saved by this client.
  const resolveUsageArt = (u: {
    bomItemId?: number;
    bomLineKey?: string;
    bomItemIndex?: number;
  }): common_TechCardBomItem | undefined => {
    const items = tc.bomItems ?? [];
    const id = wireInt(u.bomItemId);
    if (id > 0) {
      const byId = items.find((b) => wireInt(b.id) === id);
      if (byId) return byId;
    }
    if (u.bomLineKey) {
      const byKey = items.find((b) => b.lineKey === u.bomLineKey);
      if (byKey) return byKey;
    }
    return u.bomItemIndex != null && u.bomItemIndex >= 0 ? items[u.bomItemIndex] : undefined;
  };
  // СЛОИ ДЕТАЛИ — РЕЦЕПТНАЯ ПРОЕКЦИЯ (T4). tech_card_piece_material (p.materials) заморожена:
  // админка её не редактирует, на живых карточках она пуста, и колонка «fabric (by colourway)»
  // печаталась прочерком (карта 38 жила одним рецептом). Источник связи «деталь ↔ ткань» —
  // детальные строки рецепта; роль слоя — вывод из строки BOM (piece-layer-role.ts, зеркало
  // entity.DerivePieceLayerRole); клеевая — interlining-строка, привязанная к детали, иначе
  // единственный interlining-слот колорвея у fused-детали — правило серверного кат-плана.
  const pieceRecipeLayers = (
    p: common_TechCardPiece,
  ): Array<{
    cw: common_AdminColorwayRef;
    slot: common_TechCardBomItem;
    role: string;
    fusingName: string;
  }> => {
    const out: Array<{
      cw: common_AdminColorwayRef;
      slot: common_TechCardBomItem;
      role: string;
      fusingName: string;
    }> = [];
    const pieceKey = (p.lineKey ?? '').trim();
    if (!pieceKey) return out;
    for (const c of colorways) {
      const bound = (c.usages ?? []).filter((u) => (u.pieceLineKey ?? '').trim() === pieceKey);
      const seen = new Set<common_TechCardBomItem>();
      const layers: common_TechCardBomItem[] = [];
      const pieceFusing: common_TechCardBomItem[] = [];
      for (const u of bound) {
        const slot = resolveUsageArt(u);
        if (!slot || seen.has(slot)) continue;
        seen.add(slot);
        if (slot.section === 'TECH_CARD_BOM_SECTION_INTERLINING') {
          pieceFusing.push(slot);
          continue;
        }
        if (!derivePieceLayerRole(slot.section, slot.purpose).rollGoods) continue;
        layers.push(slot);
      }
      let fusing: common_TechCardBomItem | undefined;
      if (p.fused) {
        if (pieceFusing.length === 1) fusing = pieceFusing[0];
        else if (pieceFusing.length === 0) {
          const cwFusing = new Set(
            (c.usages ?? [])
              .map((u) => resolveUsageArt(u))
              .filter((s) => s?.section === 'TECH_CARD_BOM_SECTION_INTERLINING'),
          );
          if (cwFusing.size === 1) fusing = [...cwFusing][0] ?? undefined;
        }
      }
      const roles = layers.map((s) => derivePieceLayerRole(s.section, s.purpose));
      const mainIdx = Math.max(
        0,
        roles.findIndex((r) => isMainLayerRole(r)),
      );
      layers.forEach((slot, j) =>
        out.push({
          cw: c,
          slot,
          role: pieceLayerRoleLabel(roles[j]),
          // Клеевая едет на слое ОСНОВНОЙ ткани (без основной — на первом): дублируют шелл.
          fusingName: fusing && j === mainIdx ? fusing.name ?? '' : '',
        }),
      );
    }
    return out;
  };

  // EVERY material a step consumes, not just the first. An operation links BOM lines many-to-many
  // (bom_line_keys → tech_card_operation_bom, 0200) — «втачать молнию» takes the zip AND the thread
  // — but this sheet resolved only the LEGACY singular triple through resolveUsageArt. That printed
  // one material for a step that has several, and nothing at all for a step whose links live purely
  // in bomLineKeys with the legacy mirror empty. The singular ref stays as the fallback, for rows
  // authored before the plural field existed.

  // Пустой чарт печатался таблицей из одних прочерков — то есть выглядел как заполненный
  // документ, в котором все значения равны «нет». Лист без единого значения не нужен никому.
  const chartHasAnyValue = [...chartCellByKey.values()].some((v) => (v ?? '').trim() !== '');

  // ЦЕХУ — только открытые вопросы: закрытый вопрос на его листе читается как задача, и его
  // начинают решать заново. ВНУТРЕННЕМУ документу нужны все, вместе со статусом и решением, —
  // он же и архив карты. Раньше все шли всем; резать историю у внутреннего читателя значило бы
  // молча удалить из документа то, что в нём было.
  const issuesArchive = internalAllowed(printScope);
  const printedIssues = issuesArchive
    ? tc.issues ?? []
    : (tc.issues ?? []).filter((iss) => (iss.status ?? '') === 'TECH_CARD_ISSUE_STATUS_OPEN');

  // Стандарт припуска карты — печатается в каждой строке, у которой своего значения нет.
  const cardAllowance = dec(tc.requiredSeamAllowanceMm);

  // ── THE EQUIPMENT PARK, AND WHAT EACH STEP ACTUALLY RUNS AT (0306) ───────────────────────────
  //
  // ЭФФЕКТИВНЫЕ ЗНАЧЕНИЯ СЧИТАЮТСЯ ЗДЕСЬ, НА КЛИЕНТЕ, и ждать их с провода бессмысленно: сервер
  // принципиально НЕ материализует унаследованное (NULL в колонке = «спроси профиль», и он остаётся
  // NULL, даже когда технолог набрал бы то же число — §3). Печать строки как она хранится показала
  // бы корректно унаследованную настройку пустой на той самой бумаге, по которой машинку и
  // настраивают. Лестница пройдена теми же резолверами, что и в редакторе
  // (resolveMachineProfile / resolvePressProfile), поэтому экран и лист не могут разойтись в том,
  // ОТКУДА взялось число.
  const parkMachines = tc.construction?.equipmentDefaults?.machines ?? [];
  const parkPresses = tc.construction?.equipmentDefaults?.presses ?? [];
  const cardDensity = dec(tc.construction?.defaultStitchesPerCm);
  // Профили приезжают с провода с Decimal-сообщениями, а один композитор настроек на экран и на
  // бумагу принимает строки — decimalToInput и есть эта граница.
  const machineSettingsOf = (m: common_TechCardMachineProfile) => ({
    threadCount: m.threadCount,
    needleType: m.needleType,
    needleSizeNm: m.needleSizeNm,
    bedType: m.bedType,
    automation: m.automation,
    threadTension: m.threadTension,
    threadTensionNote: m.threadTensionNote,
    attachmentKind: m.attachmentKind,
    stitchesPerCm: dec(m.stitchesPerCm),
    stitchWidthMm: dec(m.stitchWidthMm),
  });
  const pressSettingsOf = (p: common_TechCardPressProfile) => ({
    pressTemperatureC: p.pressTemperatureC,
    pressDwellSec: p.pressDwellSec,
    pressPressureNCm2: dec(p.pressPressureNCm2),
    pressSteam: p.pressSteam,
    pressCloth: p.pressCloth,
  });

  // Одна строка операции: на чём она идёт, с какими настройками и что из них — её собственное.
  // Плотность вынимается отдельно: она печатается в колонке шва (там же, где припуск и класс),
  // потому что она есть у шага ЛЮБОГО типа, а не только у машинного.
  const stepEquipment = (o: common_TechCardOperation) => {
    const machineStep = isMachineStepType(o.operationType);
    // PRESSING AND «MAY CARRY PRESS SETTINGS» ARE TWO QUESTIONS SINCE THE PRINT VERB ARRIVED, and
    // the sheet has to ask the second one. A heat transfer is pressed — temperature, dwell, pressure
    // and a silicone-paper release sheet — so a PRINT step legally carries the whole ВТО block while
    // pressing is not what it IS (press_equipment stays optional there, required for the three press
    // verbs). Asking isPressStepType here would have left every one of those numbers off the paper
    // the platen is set up from, which is the one failure this column exists to prevent.
    const ownsPress = stepTypeOwnsBlock(o.operationType, 'pressSettings');
    const pressStep = isPressStepType(o.operationType);
    const machineProfile = machineStep
      ? resolveMachineProfile(parkMachines, o.machineType, o.machineProfileKey)
      : undefined;
    // The step's own type still narrows the ladder: a profile written for разутюжка does not answer
    // for a print step either, and only a profile that declares no process at all is universal.
    const pressProfile = ownsPress
      ? resolvePressProfile(parkPresses, o.pressEquipment, o.pressProfileKey, o.operationType)
      : undefined;
    const stepMachine = {
      threadCount: o.threadCount,
      needleType: o.needleType,
      needleSizeNm: o.needleSizeNm,
      threadTension: o.threadTension,
      threadTensionNote: o.threadTensionNote,
      attachmentKind: o.attachmentKind,
      attachmentSizeMm: dec(o.attachmentSizeMm),
      stitchesPerCm: dec(o.stitchesPerCm),
      stitchWidthMm: dec(o.stitchWidthMm),
    };
    // ВТО-шаг не шьют, поэтому карточная плотность на него НЕ распространяется: «4 ст/см» под
    // строкой «разутюжить» — число, которому на этом шаге нечего описывать. Своё значение шага (или
    // машинного профиля, если он почему-то есть) печатается как есть.
    //
    // И ТО ЖЕ ВЕРНО ДЛЯ ДЕВЯТИ НОВЫХ ГЛАГОЛОВ. Карточная плотность — это ШВЕЙНЫЙ дефолт, нижняя
    // ступень лестницы для шага, который кладёт строчку; ни упаковка, ни контроль, ни промывка
    // строчки не кладут. Без этого гейта каждая такая строка печатала бы «4 st/cm (2.5 mm)» в
    // колонке шва — число, взятое с потолка карточки и приписанное работе, к которой оно не
    // относится. СВОЯ плотность шага при этом печатается по-прежнему: гасится только наследование.
    //
    // И ТО ЖЕ У ДВУХ СВАРОЧНЫХ МАШИН: они соединяют теплом, а не ниткой, — стежка у них нет вовсе
    // (потому у них нет и номера по ISO 4915). «hot air 550 °C · feed 4.5 m/min» и рядом «4 st/cm»
    // с карточки — плотность строчки, которой на этой машине нечего описывать. Это факт о МАШИНКЕ,
    // а не о глаголе, поэтому спрашивается отдельным вопросом, а не через таблицу семейств.
    // ОДИН ВОПРОС НА ДВА ЭКРАНА (`stepLaysStitches`). Здесь стоял приватный предикат листа, и
    // второй потребитель того же составителя — сводка открытого шага в редакторе — карточную
    // плотность передавал БЕЗУСЛОВНО: на шаге ультразвука экран показывал унаследованные
    // «4 st/cm (2.5 mm)», бумага не показывала ничего. Правило было верным и было ОДНО.
    const sews = stepLaysStitches(o.operationType, o.machineType);
    const machine = effectiveMachineSettings(
      stepMachine,
      machineProfile ? machineSettingsOf(machineProfile) : undefined,
      sews ? cardDensity : undefined,
    );
    const density = machine.find((s) => s.field === 'density');
    // ФАКТЫ СЕМЕЙСТВ ВОЛНЫ — программа инструмента: иглы и их расстановка, подготовка отверстия и
    // усилитель, съём носителя и второй прижим, горячий воздух и подача, петля с прорезью,
    // закрепка, рисунок пуговицы, установка молнии, допустимый хвост нитки. Наследовать им не от
    // чего (профиля такого семейства не бывает), поэтому маркера «своё» они не несут — и это не
    // умолчание, а отсутствие второй ступени.
    const facts = wireStepFacts(o);
    // КАТАЛОГ — ТОТ ЖЕ, ЧТО НАЗЫВАЕТ ШАГ В ЗАГОЛОВКЕ ЭТОГО ЖЕ ЛИСТА. Второго обращения к сети нет
    // (ключ на приложение один), и второго словаря тоже: колонка «machine / mode» обязана звать
    // разрез тем же словом, каким его зовёт шапка строки над ней.
    const toolFacts = stepToolFactParts(facts, workCatalog).map((p) => ({
      ...p,
      overridden: false,
    }));
    const settings = [
      ...(ownsPress
        ? [
            ...effectivePressSettings(
              {
                pressTemperatureC: o.pressTemperatureC,
                pressDwellSec: o.pressDwellSec,
                pressPressureNCm2: dec(o.pressPressureNCm2),
                pressSteam: o.pressSteam,
                pressCloth: o.pressCloth,
              },
              pressProfile ? pressSettingsOf(pressProfile) : undefined,
            ),
            // Лапка/приспособление живёт на шаге любого типа (сервер её у ВТО не отбирает), а у
            // press-профиля такого поля нет — поэтому она добирается со швейной стороны, чтобы не
            // пропасть с бумаги молча.
            ...machine.filter((s) => s.field === 'attachment'),
          ]
        : machine.filter((s) => s.field !== 'density')),
      ...toolFacts,
    ];
    // ИМЯ МАШИНКИ — человеческое, если профиль назван («оверлок у окна»), иначе имя самой машинки
    // из словаря. Ключ не печатается никогда: ULID цеху ничего не говорит.
    //
    // У ДЕВЯТИ НОВЫХ ГЛАГОЛОВ ИМЯ МАШИНКИ ЗАМЕНЯЕТ ДИСКРИМИНАТОР — обязательное поле, которое и
    // говорит, что это за работа: «press-set», «AQL plan», «enzyme wash». Оно печатается ровно там,
    // где швейный шаг называет машинку, потому что отвечает на тот же вопрос («на чём и в каком
    // режиме»), и берётся из ОДНОЙ функции с замороженным релизом — иначе подписанный документ и
    // бумага той же карточки описали бы шаг по-разному.
    //
    // У ПЕЧАТИ ОБА: метод («heat transfer») И пресс, на котором её прижимают. Метод первым — он
    // говорит, что делают; имя пресса вторым — на чём.
    //
    // И У ВТО ОБА, ПО ТОМУ ЖЕ ПРАВИЛУ (0325): под-глагол с направлением говорит, ЧТО делают
    // утюгом («press to one side, toward the front»), имя пресса — на чём. До этой волны у
    // ВТО-шага здесь стояло одно имя оборудования, а колонка «operation» называла все семь
    // приёмов словом «press»: разница между заутюживанием и оттяжкой на лист не попадала вовсе.
    const head = machineStep
      ? machineProfile
        ? machineProfileName(machineProfile)
        : // НОМЕР СТЕЖКА — КОНКРЕТНЫЙ, А НЕ ПЕРЕЧИСЛЕНИЕ. «overlock 504 / 514 / 516» на листе для
          // цеха предлагало оператору выбрать стежок самому; число ниток шага уже говорит, какой
          // из трёх, — надо было только сказать это вслух.
          machineTypeLabelWithStitch(o.machineType, o.threadCount)
      : [
          stepDiscriminatorText(o),
          stepPressText(facts),
          ownsPress
            ? pressProfile
              ? pressProfileName(pressProfile)
              : pressEquipmentLabel(o.pressEquipment)
            : '',
        ]
          .filter(Boolean)
          // ЗАПИСЬ ДО 0306 ГОВОРИТ «НА ЧЁМ» СВОИМ ТИПОМ. Машинки у неё нет отдельным полем — она
          // В САМОМ ТИПЕ, — и до переезда клетка у такого шага оставалась ПУСТОЙ, а номер по
          // ISO 4915 держался в имени шага. Теперь имя зовёт композитор, как везде, а факт о
          // машине стоит здесь.
          //
          // ХВОСТ ПОДПИСИ, А НЕ ПОДПИСЬ: `legacyMachineFact` отрезает глагол, с которого подпись
          // начинается. Печатая её целиком, клетка пересказывала бы имя шага из соседней колонки —
          // у семи членов повтор прятался за приклеенным к нему фактом, а у петли и пришивания
          // пуговицы подпись РАВНА глаголу, и бумага печатала одно слово дважды подряд. С хвостом
          // легаси-клетка стала той же формы, что современная («zigzag 304» / «lockstitch 301»), —
          // ровно то, ради чего переезд и делался, — а два члена без факта честно пусты.
          //
          // Фолбэк ПОСЛЕДНИЙ и только для легаси: у современного ВТО-шага без под-глагола подпись
          // типа пересказала бы его худшими словами — перечислением в скобках, из которого
          // оператору предлагалось бы выбрать.
          .join(' · ') || legacyMachineFact(o.operationType);
    return {
      head,
      settings,
      density,
      overridden: settings.some((s) => s.overridden) || !!density?.overridden,
    };
  };
  // Не мемоизируется намеренно: массив пересобирается на каждый рендер и в самом документе, так что
  // useMemo по нему пересчитывался бы всё равно, лишь обещая стабильность, которой нет.
  const opEquipment = (tc.operations ?? []).map(stepEquipment);
  // Маркер без легенды — шум: точка рядом с числом обязана где-то на листе объясниться.
  const anyOverride = opEquipment.some((e) => e.overridden);

  // The step's pieces, by name — the "pieces" column of the operations table. Resolved through the
  // card's own piece list, which is why the removed free-text `placement` is not missed: it was this
  // same join, computed in the editor and stored in the row.
  //
  // ЧИТАЕТСЯ ОБЪЕДИНЕНИЕ (input_keys), а не только легаси-проекция: с узлами сборки вход шага —
  // деталь ИЛИ узел, и шаг, сшивающий два узла, по одной проекции напечатался бы вовсе без
  // состава. Фолбэк на piece_line_keys оставлен для архивных снапшотов: они отданы ровно так,
  // как были записаны, и поля 46 у них нет.
  const unitNameByKey = new Map<string, string>();
  for (const operation of tc.operations ?? []) {
    const key = (operation.outputUnitKey ?? '').trim();
    if (key && !unitNameByKey.has(key)) {
      unitNameByKey.set(key, unitDisplayName({ key, outputUnitName: operation.outputUnitName }));
    }
  }

  const opParts = (o: { pieceLineKeys?: string[]; inputKeys?: string[] }): string[] => {
    const pieces = tc.pieces ?? [];
    // Источник ключей решает, что означает ненайденный ключ: в union'е это ссылка на узел, а в
    // старой проекции `piece_line_keys` узлов не бывает — там ненайденный ключ есть деталь,
    // которую не нашли. Дефект был здесь и до Ф6; печать по нему выдавала деталь за узел.
    const legacy = !o.inputKeys?.length;
    const keys = legacy ? o.pieceLineKeys ?? [] : o.inputKeys ?? [];
    return keys
      .map((k) => {
        if (!k) return '';
        const piece = pieces.find((pc) => pc.lineKey === k);
        if (piece) return piece.name?.trim() || k;
        return legacy ? k : `▣ ${unitNameByKey.get(k) ?? unitDisplayName({ key: k })}`;
      })
      .filter(Boolean);
  };

  // Колонка «выход»: что шаг ПРОИЗВОДИТ. Пусто = шаг ничего не собирает — это обработка, и пустая
  // ячейка здесь утверждение, а не пробел.
  const opOutput = (o: { outputUnitKey?: string; outputUnitName?: string }): string => {
    const key = (o.outputUnitKey ?? '').trim();
    if (!key) return '';
    return `▣ ${unitNameByKey.get(key) ?? unitDisplayName({ key, outputUnitName: o.outputUnitName })}`;
  };

  // The "part" column: the piece link is the durable ref (line_key, then the legacy piece_id);
  // free-text placement survives only on legacy rows, and an unlinked row is per-garment.
  const resolveUsagePart = (u: common_TechCardColorwayUsage): string => {
    const pieces = tc.pieces ?? [];
    const piece =
      (u.pieceLineKey ? pieces.find((p) => p.lineKey === u.pieceLineKey) : undefined) ??
      (wireInt(u.pieceId)
        ? pieces.find((p) => wireInt((p as unknown as { id?: unknown }).id) === wireInt(u.pieceId))
        : undefined);
    return piece?.name?.trim() || u.placement?.trim() || 'per garment';
  };
  // The "colour" column: the effective article's own colour/pantone (pin, else slot default),
  // then the legacy usage-level text, then the slot's colour snapshot.
  const resolveUsageColour = (
    u: common_TechCardColorwayUsage,
    art?: common_TechCardBomItem,
  ): string => {
    const effId = wireInt(u.materialId) || wireInt(art?.materialId);
    const m = effId ? materialById.get(effId) : undefined;
    return (
      m?.color?.trim() ||
      m?.pantone?.trim() ||
      u.color?.trim() ||
      u.pantone?.trim() ||
      art?.color?.trim() ||
      ''
    );
  };

  // Материалы шага: имя + ВИД позиции (молния, пуговица, нитка…) + цвет в скоуповом колорвее.
  //
  // Раньше отсюда возвращались одни имена, а ключ без выжившей строки BOM ВЫБРАСЫВАЛСЯ молча — с
  // рассуждением, что «(удалён)» на спецификации хуже тишины. Это неверно ровно наоборот: шаг,
  // потерявший ссылку на молнию, печатается как шаг вообще без фурнитуры, и цех шьёт без неё, не
  // получив ни одного признака, что что-то пропало. Тишина здесь — не отсутствие ошибки, а
  // отсутствие сообщения о ней.
  type OpMaterial = { name: string; kind?: string; colour?: string; missing?: boolean };
  const resolveOpMaterials = (o: {
    bomLineKeys?: string[];
    bomItemId?: number;
    bomLineKey?: string;
    bomItemIndex?: number;
  }): OpMaterial[] => {
    const items = tc.bomItems ?? [];
    // Цвет — из рецепта ЭТОГО колорвея: нитка и фурнитура меняются с цветом, и именно это швея
    // должна прочитать на своём листе. Без скоупа колорвея цвет не печатается вовсе — печатать
    // цвет «какого-то» колорвея хуже, чем не печатать никакого.
    const scopedUsages = printScope.colorway?.usages ?? [];
    const colourOf = (b?: common_TechCardBomItem): string => {
      if (!printScope.colorway || !b) return '';
      const u = scopedUsages.find(
        (x) =>
          (b.lineKey && x.bomLineKey === b.lineKey) ||
          (wireInt(b.id) && wireInt(x.bomItemId) === wireInt(b.id)),
      );
      return u ? resolveUsageColour(u, b) : '';
    };
    const described = (b: common_TechCardBomItem): OpMaterial => ({
      name: b.name?.trim() || '—',
      kind: printKindLabel(b.kind),
      colour: colourOf(b),
    });

    const out: OpMaterial[] = [];
    for (const k of (o.bomLineKeys ?? []).filter(Boolean)) {
      const b = items.find((x) => x.lineKey === k);
      if (b) out.push(described(b));
      else out.push({ name: 'material link lost', missing: true });
    }
    // Фолбэк срабатывает, когда множественное поле не разрешило НИЧЕГО, а не когда оно пусто:
    // legacy-ссылка несёт durable bom_item_id и способна разрешить строку с уехавшим ключом.
    if (out.some((m) => !m.missing)) return out;
    const legacy = resolveUsageArt(o);
    return legacy ? [described(legacy)] : out;
  };

  // Выноски картинки шага — с провода на форму примитива. Зеркалит конвертацию mapTechCardToForm
  // (schema.ts): координаты остаются decimal-строкой без округлений, тот же круговой рейс. Не
  // импортируется оттуда — примитив печати читает read-модель (o.media), а не форму карточки.
  const mediaAnnotations = (m: common_TechCardOperationMedia): AnnotationForm[] =>
    (m.annotations ?? []).map(annotationFromWire);
  // Highest-numbered release, if any — "latest" isn't guaranteed by response order.
  const latestRelease = (releasesData?.releases ?? []).reduce<
    common_TechCardReleaseMeta | undefined
  >(
    (best, r) => (best == null || (r.releaseNumber ?? 0) > (best.releaseNumber ?? 0) ? r : best),
    undefined,
  );
  const captionById = new Map<number, { caption?: string; kind?: string }>();
  for (const m of [...(tc.technicalMedia ?? []), ...(tc.moodboardMedia ?? [])])
    if (m.mediaId != null) captionById.set(m.mediaId, { caption: m.caption, kind: m.kind });

  // #71 root cause: on-garment assembly (labels/tags attached to the garment) and the packaging
  // recipe (materials consumed on ship) each live behind their own per-style RPC that neither
  // this component nor the print route ever called — printing only inactive/disabled lines would
  // misstate the spec, so both are filtered to active before rendering.
  // Строка сборки может быть привязана к КОНКРЕТНОМУ размеру (размерная этикетка). При скоупе на
  // размеры прогона чужие размерные строки на лист не идут: этикетка «L» в комплекте, где кроят
  // только M, — это указание пришить не ту этикетку. Строки без размера («all sizes») остаются.
  const activeAssembly = assembly.filter(
    (a) => a.active !== false && (!wireInt(a.sizeId) || sizeIds.includes(wireInt(a.sizeId))),
  );

  // ── PATTERNS (Ф4): fold the sheets into DISPLAY fabric scopes — one QR per scope. ──
  // A row with no file is not a sheet yet; skipped exactly as before, and as the server
  // manifest skips it, so «N листов» counts what the viewer will actually list.
  const patternSheets = (tc.patterns ?? []).filter((p) => p.url?.trim());
  // Roll-goods lines EXACTLY as the patterns editor builds them (patterns-field.tsx
  // fabricBomLines): the four roll-goods sections AND a line key. isRollGoodsSection is the
  // same four-section set as the editor's ROLE_OF_SECTION. A different filter here would
  // print a different set of groups than both the editor and the server's viewerGroups
  // (internal/patternaccess/viewer.go) derive — and the caption would lie about what the QR
  // opens. The editor additionally re-sorts by role for its shelf; membership is what must
  // agree, and print keeps BOM order (which is also the manifest's group order).
  const rollGoodsLines: RollGoodsLine[] = (tc.bomItems ?? [])
    .filter((b) => isRollGoodsSection(b.section) && b.lineKey)
    .map((b) => ({
      lineKey: b.lineKey!,
      purpose: b.purpose ?? '',
      name: b.name ?? '',
      section: b.section ?? '',
    }));
  const patternScopes = fabricScopes(rollGoodsLines);
  const sheetSet = bindingScopes(patternScopes, tc.patterns ?? []);
  const linkSet = bindingScopes(patternScopes, tc?.pieceDxfAliases?.items ?? []);
  // scopeKeyOfBinding resolves the MID-SORT case the same way the panel and the server do: a
  // sheet bound to line L, where L has since been sorted into назначение P, files under P's
  // group. '' = resolves to nothing → «листы без привязки».
  const sheetsByScope = new Map<string, common_TechCardSizePattern[]>();
  for (const p of patternSheets) {
    const k = scopeKeyOfBinding(p.fabricPurpose, p.bomLineKey, sheetSet);
    sheetsByScope.set(k, [...(sheetsByScope.get(k) ?? []), p]);
  }
  // THE WIRE KEY IS THE SERVER'S SPELLING — the whole correctness risk of this section. The
  // client stores a purpose as the proto enum name (TECH_CARD_BOM_PURPOSE_MAIN); the server's
  // manifest groups are keyed by the lowercase stored value (main). A purpose scope therefore
  // converts through wireFabricPurpose; an unsorted-line scope's key is its line_key verbatim
  // (already the stored spelling); unbound is the literal _unbound. A wrong spelling does not
  // error — the viewer silently falls back to the first group, i.e. the QR opens the wrong one.
  const patternGroups: Array<{
    wireKey: string;
    label: string;
    /** Uni подтверждён СОДЕРЖИМЫМ этого скоупа — см. uniScopeKeys ниже. */
    uniKnown: boolean;
    sheets: common_TechCardSizePattern[];
  }> = [];
  // СКОУПЫ, ГДЕ UNI ДЕЙСТВИТЕЛЬНО ЕСТЬ. Доказательство — сохранённая связь блок→деталь: в ней лежит
  // ИМЯ БЛОКА ИЗ ФАЙЛА, то есть ровно то, чем лекальщик заявил неградуируемость. Разобрать DXF на
  // бумаге нечем (печать данные не качает), а карточка без единого uni-имени обязана печататься
  // ровно как раньше — поэтому подпись про UNI не ставится «на всякий случай».
  const uniScopeKeys = new Set<string>();
  for (const a of tc?.pieceDxfAliases?.items ?? []) {
    if (!uniOf((a.blockName ?? '').trim())) continue;
    uniScopeKeys.add(scopeKeyOfBinding(a.fabricPurpose, a.bomLineKey, linkSet));
  }
  const seenScopeKeys = new Set<string>();
  for (const s of patternScopes) {
    if (seenScopeKeys.has(s.key)) continue; // duplicate line_key guard — one figure per key
    seenScopeKeys.add(s.key);
    const sheets = sheetsByScope.get(s.key) ?? [];
    if (sheets.length === 0) continue; // no sheets → no QR (the manifest omits the group too)
    patternGroups.push({
      wireKey: s.byPurpose ? wireFabricPurpose(s.key) : s.key,
      label: s.byPurpose ? bomPurposeLabel(s.key) : (s.lines[0]?.name ?? '').trim() || 'BOM line',
      uniKnown: uniScopeKeys.has(s.key),
      sheets,
    });
  }
  const unboundSheets = sheetsByScope.get('') ?? [];
  if (unboundSheets.length > 0) {
    patternGroups.push({
      wireKey: '_unbound',
      label: 'unbound sheets',
      uniKnown: uniScopeKeys.has(''),
      sheets: unboundSheets,
    });
  }
  // Which sizes a group covers: named sizes in the card's size-range order (strays after),
  // plus «градуированные» for sizeless DXF and «без размера» for sizeless PDF — two different
  // facts, branched on the file format the same way the viewer's sheet list does.
  //
  // Безразмерный DXF подписывается «graded» ровно до тех пор, пока uni в этом скоупе не подтверждён
  // содержимым (`uniKnown`): файл ОДНИХ uni-деталей размеров не несёт вовсе, и «градуирован» про
  // него — неправда, но формат листа этих двух случаев не различает (строка выкройки хранит только
  // размер и файл). Поэтому там, где uni доказан, подпись называет ОБА варианта — «multi-size or
  // UNI», — а там, где его нет, бумага остаётся прежней. Печать карточек, которых эта фича не
  // касается, меняться не имеет права.
  const patternGroupSizes = (sheets: common_TechCardSizePattern[], uniKnown: boolean): string => {
    const named = new Set<number>();
    let graded = false;
    let sizeless = false;
    for (const p of sheets) {
      if (p.sizeId) named.add(p.sizeId);
      else if (patternExt(p) === 'dxf') graded = true;
      else sizeless = true;
    }
    const inRange = sizeIds.filter((id) => named.has(id));
    const stray = [...named].filter((id) => !sizeIds.includes(id));
    return [
      ...inRange.map(sizeName),
      ...stray.map(sizeName),
      graded ? (uniKnown ? 'multi-size or UNI' : 'graded') : '',
      sizeless ? 'sizeless' : '',
    ]
      .filter(Boolean)
      .join(', ');
  };

  return (
    <div
      // Ширина экрана = ширина листа: альбомный лист не зажимается в книжную колонку.
      className={`mx-auto bg-white px-8 py-6 text-black ${
        printScope.query.orient === 'land' ? 'max-w-[297mm]' : 'max-w-[210mm]'
      }`}
    >
      {/* Постраничный колонтитул: лист, вынутый из середины стопки, обязан называть свой стиль
          и версию. Один PageFurniture на документ — @page глобален (см. page-furniture.tsx). */}
      <PageFurniture
        orient={printScope.query.orient}
        line={furnitureLine(
          tc.styleNumber ? `style ${tc.styleNumber}` : '',
          tc.name,
          // Колорвей и партия — то, чем два одинаковых на вид листа отличаются друг от друга на
          // столе. Без скоупа обе части пусты, и колонтитул остаётся прежним.
          printScope.colorway ? colorwayLabel(printScope.colorway) : '',
          printScope.run ? `PR-${wireInt(printScope.run.id)}` : '',
          printScope.revision.source === 'release'
            ? `rev.${printScope.revision.number || '—'}`
            : latestRelease
              ? 'live card'
              : 'unreleased',
        )}
      />
      {/* КАРТА УШЛА ВПЕРЁД ОТ РЕЛИЗА. Печатая живую карту у стиля, где релиз есть, документ обязан
          сказать, что он НЕ равен подписанной ревизии: без этого лист неотличим от релизного, а
          кат-лист партии сервер считает как раз по релизу — то есть по другим данным. */}
      {/* ЧТО В СНАПШОТНОЙ БУМАГЕ НЕ ЗАМОРОЖЕНО. Снапшот подменяет только саму карту. Размерная
          таблица, сборка на изделии, рецепт упаковки и эффективные цвета артикулов приезжают
          отдельными живыми запросами — и под шапкой «Rev.N · snapshot» напечатались бы
          сегодняшними без единого признака. Лист, по которому ОТК меряет, обязан сказать, что
          он сегодняшний. */}
      {printScope.revision.source === 'release' && (
        <p className='mb-3 break-inside-avoid border-2 border-black px-2 py-1 text-control uppercase'>
          frozen: card spec, pieces, operations, BOM (incl. prices), colourway recipes, markers,
          care, the pattern sheet list. live (not frozen): size chart, on-garment assembly, article
          colours from the material catalog, the pattern files behind the QR — the viewer says so if
          they changed since this revision
        </p>
      )}
      {printScope.revision.source === 'live' && latestRelease && (
        <p className='mb-3 break-inside-avoid border-2 border-black px-2 py-1 text-control uppercase'>
          printed from the LIVE card — Rev.{latestRelease.releaseNumber ?? '—'} exists and this
          paper is not it; a batch cut list is computed from the release
        </p>
      )}
      {/* ЧЕМ ОГРАНИЧЕН ЭТОТ ДОКУМЕНТ. Скоупнутый тех-пак выглядит как полный: у него та же
          шапка и те же листы, просто короче таблицы. Не назови он свой скоуп вслух — и лист,
          напечатанный по одному колорвею, читается как «у стиля один цвет», а лист по размерам
          партии — как «у стиля эта градация». Обе ошибки молчаливые и обе дорогие. */}
      {(printScope.colorway ||
        printScope.run ||
        printScope.profile === 'factory' ||
        sizesNarrowed) && (
        <p className='mb-3 break-inside-avoid border-2 border-black px-2 py-1 text-control uppercase'>
          printed for:{' '}
          {[
            printScope.colorway ? `colourway ${colorwayLabel(printScope.colorway)}` : '',
            printScope.run ? `batch PR-${wireInt(printScope.run.id)}` : '',
            sizesNarrowed ? `sizes ${printScope.sizeIds.map(sizeName).join(', ')}` : '',
            printScope.profile === 'factory' ? 'factory pack (no costing)' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {/* МАРШРУТНЫЙ ЛИСТ КОМПЛЕКТА. Первый лист пачки, которая уезжает в цех: чей стиль, какой
          цвет, какая партия, сколько чего по размерам и по какой ревизии. Печатается только
          когда у документа есть скоуп — у внутреннего тех-пака обо всём сразу маршрутного листа
          нет и быть не может. */}
      {b('cover') && (printScope.run || printScope.colorway) && (
        <Sheet title='route sheet'>
          <div className='grid grid-cols-2 gap-x-8'>
            <div>
              <KV k='style' v={`${tc.styleNumber || '—'} · ${tc.name || ''}`} />
              <KV
                k='colourway'
                v={
                  printScope.colorway ? (
                    <span className='inline-flex items-center gap-2'>
                      {/* Свотч — вспомогательный: на ч/б лазере он бесполезен, поэтому имя цвета
                          стоит рядом ВСЕГДА, а не вместо него при отсутствии заливки. */}
                      {printScope.colorway.devHex && (
                        <span
                          className='inline-block size-3 border border-black'
                          style={{ backgroundColor: printScope.colorway.devHex }}
                        />
                      )}
                      {colorwayLabel(printScope.colorway)}
                      {printScope.colorway.pantone ? ` · ${printScope.colorway.pantone}` : ''}
                    </span>
                  ) : (
                    'all colourways of the card'
                  )
                }
              />
              <KV k='sizes' v={sizeIds.map(sizeName).join(', ')} />
            </div>
            <div>
              <KV k='batch' v={printScope.run ? `PR-${wireInt(printScope.run.id)}` : '—'} />
              <KV k='status' v={printScope.run ? runStatusLabel(printScope.run.run?.status) : ''} />
              <KV
                k='factory'
                v={
                  wireInt(printScope.run?.run?.supplierId)
                    ? `#${wireInt(printScope.run?.run?.supplierId)}`
                    : ''
                }
              />
              <KV
                k='revision'
                v={
                  printScope.revision.source === 'release'
                    ? `Rev.${printScope.revision.number || '—'} · snapshot`
                    : 'live card'
                }
              />
            </div>
          </div>

          {runSizeQty.length > 0 && (
            <table className='mt-3 w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={TH}>size</th>
                  {runSizeQty.map((r) => (
                    <th key={r.sizeId} className={`${TH} text-center`}>
                      {sizeName(r.sizeId)}
                    </th>
                  ))}
                  <th className={`${TH} text-center`}>total</th>
                </tr>
              </thead>
              <tbody>
                <tr className='break-inside-avoid'>
                  <td className={`${TD} font-semibold uppercase`}>planned qty, pcs</td>
                  {runSizeQty.map((r) => (
                    <td key={r.sizeId} className={`${TD} text-center`}>
                      {r.qty}
                    </td>
                  ))}
                  <td className={`${TD} text-center font-bold`}>
                    {runSizeQty.reduce((sum, r) => sum + r.qty, 0)}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          {runQty.dropped > 0 && (
            <p className='mt-1 text-nano uppercase'>
              + {runQty.dropped} pcs on batch lines outside this scope (no colourway assigned, or a
              size not printed here)
            </p>
          )}

          <div className='mt-3 flex items-start justify-between gap-4'>
            <div className='text-micro'>
              <div className='uppercase text-labelColor'>in this pack</div>
              {/* Без номеров страниц: сколько страниц займёт тетрадь, при потоковой печати
                  заранее неизвестно, а обещанное на обложке число, не совпавшее с пачкой,
                  хуже отсутствия числа. */}
              <div>{bookletList}</div>
            </div>
            {printScope.runPackToken && (
              <figure className='shrink-0 break-inside-avoid border border-black p-2 text-center'>
                <PatternQR
                  size={96}
                  value={`${viewerOrigin()}/r/${printScope.runPackToken}?v=${wireInt(
                    printScope.run?.lockVersion,
                  )}`}
                />
                <figcaption className='mt-1 max-w-[110px] text-nano uppercase'>
                  live batch order
                </figcaption>
              </figure>
            )}
          </div>
        </Sheet>
      )}

      {/* COVER / IDENTITY */}
      <header className='mb-5 border-b-2 border-black pb-3'>
        <div className='flex items-start justify-between gap-4'>
          <div className='flex items-start gap-3'>
            <PaperMark brand={paper} className='mt-0.5 h-10 w-10 shrink-0 text-black' />
            <div>
              <div className='text-micro uppercase tracking-[0.2em] text-labelColor'>
                {tc.brand || paper.name ? <>{tc.brand || paper.name} · tech pack</> : 'tech pack'}
              </div>
              <div className='text-2xl font-bold uppercase leading-tight'>
                {tc.name || 'untitled'}
              </div>
              <div className='text-sm'>
                style <span className='font-semibold'>{tc.styleNumber || '—'}</span>
                {/* Season is `skuSeason` (the structured SkuSeason) since the R1 merge — the flat
                    `season` string this header used to print is gone, which left the printed pack
                    without the one fact its style number encodes. */}
                {skuToSeasonLabel(tc.skuSeason) ? ` · ${skuToSeasonLabel(tc.skuSeason)}` : ''}
                {tc.collection ? ` · ${tc.collection}` : ''}
              </div>
            </div>
          </div>
          <div className='text-right text-control leading-tight'>
            <div className='font-semibold uppercase'>{stageLabel(tc.stage)}</div>
            <div>{approvalStateLabel(tc.approvalState)}</div>
            {/* ЧЕМ ЭТА БУМАГА ЯВЛЯЕТСЯ. Раньше здесь печаталось «Rev.N» по наибольшему номеру
                релиза — то есть номер ревизии над данными, взятыми с ЖИВОЙ карты. Карту правили
                после релиза, а бумага продолжала называть себя релизом. Теперь номер печатается
                только когда данные действительно из снапшота; иначе лист честно говорит, что он
                с живой карты. */}
            <div className='font-semibold'>
              {printScope.revision.source === 'release'
                ? `Rev.${printScope.revision.number || '—'} · snapshot`
                : latestRelease
                  ? 'live card (not a release)'
                  : 'unreleased'}
            </div>
            <div className='text-labelColor'>{formatTechCardDate(techCard.updatedAt)}</div>
          </div>
        </div>
      </header>

      <div className='grid grid-cols-2 gap-x-8'>
        <div>
          <KV k='gender' v={genderL[tc.targetGender ?? ''] ?? '—'} />
          <KV k='category' v={categoryName} />
          <KV k='base model' v={modelName} />
          <KV k='sample size' v={sizeName(tc.baseSampleSizeId)} />
          <KV k='measurement unit' v={unitL[tc.measurementUnit ?? ''] ?? unitAbbr} />
          <KV k='size range' v={sizeIds.map(sizeName).join(', ')} />
          {/* structured fibre composition (S17/M1 typed composition_entries); omitted when empty */}
          {has(techCard.compositionEntries) && (
            <KV k='composition' v={formatCompositionEntries(techCard.compositionEntries)} />
          )}
        </div>
        <div>
          <KV k='designer' v={designer} />
          <KV k='pattern maker' v={patternMaker} />
          <KV k='technologist' v={technologist} />
          <KV k='approved by' v={approver} />
        </div>
      </div>

      {/* DESCRIPTION */}
      {((tc.concept && internalAllowed(printScope)) || has(tc.details) || tc.notes) &&
        b('internal') && (
          <div className='mb-5 mt-4'>
            <Sheet title='description'>
              {tc.concept && internalAllowed(printScope) && (
                <p className='mb-2 text-xs italic'>{tc.concept}</p>
              )}
              <div className='space-y-2'>
                {(tc.details ?? []).map((d, i) => {
                  const imgs = (d.mediaIds ?? [])
                    .map((id) => resolveMedia(id))
                    .map((f) => f?.media?.thumbnail?.mediaUrl || f?.media?.fullSize?.mediaUrl || '')
                    .filter(Boolean);
                  if (!d.text?.trim() && imgs.length === 0) return null;
                  return (
                    <div key={i} className='break-inside-avoid'>
                      <KV k={detailKeyLabel(d.key)} v={d.text} />
                      {imgs.length > 0 && (
                        <div className='mt-1 flex flex-wrap gap-2'>
                          {imgs.map((url, j) => (
                            <img
                              key={j}
                              src={url}
                              alt=''
                              className='block max-h-[140px] w-auto border border-black'
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {tc.notes && <KV k='notes' v={tc.notes} />}
              </div>
            </Sheet>
          </div>
        )}

      {/* SKETCHES + CALLOUTS — лист швеи. Эскиз печатается во всю ширину контентной коробки, а не
          миниатюрой на 280px: по нему ищут узел глазами, стоя у машины, и номер выноски на
          миниатюре не читается. Ширина фигуры = ширине страницы, поэтому эскизы идут по одному в
          ряд, а не плиткой. */}
      {has(tc.technicalMedia) && b('sew') && (
        <Sheet title='technical sketch'>
          <div className='flex flex-col gap-4'>
            {(tc.technicalMedia ?? []).map((m, i) => {
              const full = m.mediaId != null ? mediaById.get(m.mediaId) : undefined;
              const url = full?.media?.fullSize?.mediaUrl || full?.media?.thumbnail?.mediaUrl || '';
              const meta = captionById.get(m.mediaId ?? -1);
              const pins = (tc.callouts ?? []).filter((c) => c.mediaId === m.mediaId);
              if (!url) return null;
              return (
                <figure key={i} className='w-full break-inside-avoid'>
                  {/* Контейнер обязан повторять коробку картинки: пины позиционируются в
                      процентах от него, и любой object-fit, меняющий соотношение сторон,
                      увёл бы номера с их узлов. */}
                  <div className='relative block w-full border border-black'>
                    <img src={url} alt='' className='block h-auto w-full' />
                    {/* ГЕОМЕТРИЯ УКАЗАНИЙ — на бумаге тоже. Мерка «6 мм» между двумя точками и
                        скобка над участком это инструкция швее; напечатать только номер, оставив
                        фигуру на экране, значило бы выдать в цех половину указания. */}
                    <SketchGeometryLayer callouts={pins} src={url} letterOf={sectionLetterOf} />
                    {pins.map((c, j) => {
                      const x = num(dec(c.posX));
                      const y = num(dec(c.posY));
                      if (Number.isNaN(x) || Number.isNaN(y)) return null;
                      // Фолбэк номера — индекс в ОБЩЕМ списке выносок, тот же, что в таблице ниже
                      // и в джойне деталей. Локальный индекс внутри картинки (j) расходился бы с
                      // ними, как только эскизов больше одного: пин сказал бы «2», строка — «5».
                      const pinNumber = wireInt(c.number) || (tc.callouts ?? []).indexOf(c) + 1;
                      // У ДЕТАЛИ И РАЗРЕЗА НОМЕР СТОИТ НА САМОЙ ВСТАВКЕ — второй кружок поверх неё
                      // закрыл бы увеличенный узел.
                      const pt = parseSpec(c.spec)?.t;
                      if ((pt === 'detail' || pt === 'section') && (c.points?.length ?? 0) > 0)
                        return null;
                      // ЗАПИСКА — ПРЯМОУГОЛЬНИК С ТЕКСТОМ и на бумаге: без номера и без кружка.
                      if (pt === 'note') {
                        return (
                          <span
                            key={j}
                            className='absolute max-w-[45%] -translate-x-1/2 -translate-y-1/2 whitespace-pre-wrap border border-black bg-white px-1 py-0.5 text-[8px] leading-tight text-black'
                            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                          >
                            {c.description || '—'}
                          </span>
                        );
                      }
                      return (
                        <span
                          key={j}
                          className='absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-black text-[8px] font-bold text-white'
                          style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                        >
                          {pinNumber}
                        </span>
                      );
                    })}
                  </div>
                  <figcaption className='mt-1 text-micro uppercase text-labelColor'>
                    {mediaKindL[meta?.kind ?? ''] ?? 'view'}
                    {meta?.caption ? ` · ${meta.caption}` : ''}
                  </figcaption>
                </figure>
              );
            })}
          </div>

          {has(tc.callouts) && (
            <table className='mt-3 w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={`${TH} w-8`}>#</th>
                  <th className={TH}>part</th>
                  <th className={TH}>cut pieces</th>
                  <th className={TH}>description</th>
                </tr>
              </thead>
              <tbody>
                {/* ТОЛЬКО ВЫНОСКИ ЭТОГО ЛИСТА. Номера пер-листовые — эскиз и мудборд нумеруются
                    независимо, — а фигуры выше уже отфильтрованы по `mediaId`. Таблица же брала
                    ВСЕ выноски карточки, и записки, приколотые к мудборду, приезжали на лист швеи
                    с номерами, которых на этом листе нет, вперемешку и с дублями. Непривязанная
                    выноска остаётся здесь: она про изделие, а не про картинку. */}
                {(tc.callouts ?? []).filter(printedOnSketch).map((c, i) => {
                  // СВЯЗЬ ВЫНОСКИ С ДЕТАЛЬЮ — половина, которой на бумаге не было. Номер на
                  // эскизе и строка в «cut pieces» жили порознь, и соединить их можно было только
                  // в голове. Номер выноски берём тем же фолбэком (`c.number || i + 1`), что и
                  // пин на картинке, иначе пин и строка разъедутся.
                  const number = wireInt(c.number) || i + 1;
                  // callout_number = 0/undefined означает «не привязано», а НЕ «выноска №0»:
                  // джойн к нулю дал бы каждой непривязанной детали ложную связь с первой выноской.
                  const pieces = (tc.pieces ?? []).filter(
                    (p) => wireInt(p.calloutNumber) > 0 && wireInt(p.calloutNumber) === number,
                  );
                  return (
                    <tr key={i} className='break-inside-avoid'>
                      <td className={`${TD} text-center font-semibold`}>{number}</td>
                      <td className={TD}>
                        {/* ВСЕ ДЕТАЛИ, А НЕ ПЕРВАЯ. У бумаги нет наведения и нет подсказки: список,
                            сокращённый до «и ещё две», на листе швеи означает две потерянные
                            детали. Указание законно называет несколько — узел собирает их вместе. */}
                        {(c.parts?.length ? c.parts : c.part ? [c.part] : []).join(', ') || '—'}
                        {calloutKindLabel(c.kind, c.spec) && (
                          <span className='ml-1 text-labelColor'>
                            · {calloutKindLabel(c.kind, c.spec)}
                          </span>
                        )}
                      </td>
                      <td className={TD}>
                        {pieces.length === 0
                          ? '—'
                          : pieces.map((p) => p.name || '(unnamed)').join(', ')}
                      </td>
                      <td className={TD}>
                        {specSummary(parseSpec(c.spec)) && (
                          <span className='block font-semibold'>
                            {/* Вид шва рядом с номером ISO — тот же рисунок, что на плашке. */}
                            <StitchPictogram
                              iso={stitchIsoOf(c.spec)}
                              className='mr-1 inline-block align-middle'
                            />
                            {specSummary(parseSpec(c.spec))}
                          </span>
                        )}
                        {c.description || (specSummary(parseSpec(c.spec)) ? '' : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Sheet>
      )}

      {/* MOODBOARD — внутреннее: цеху он не адресован и только удлиняет комплект. */}
      {has(tc.moodboardMedia) && internalAllowed(printScope) && b('internal') && (
        <Sheet title='moodboard'>
          <div className='flex flex-wrap gap-4'>
            {(tc.moodboardMedia ?? []).map((m, i) => {
              const full = m.mediaId != null ? mediaById.get(m.mediaId) : undefined;
              const url = full?.media?.fullSize?.mediaUrl || full?.media?.thumbnail?.mediaUrl || '';
              const meta = captionById.get(m.mediaId ?? -1);
              if (!url) return null;
              return (
                <figure key={i} className='break-inside-avoid'>
                  <img
                    src={url}
                    alt=''
                    className='block max-h-[240px] w-auto border border-black'
                  />
                  <figcaption className='mt-1 text-micro uppercase text-labelColor'>
                    {mediaKindL[meta?.kind ?? ''] ?? 'reference'}
                    {meta?.caption ? ` · ${meta.caption}` : ''}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </Sheet>
      )}

      {/* MEASUREMENTS — point-of-measure grading chart (GetStyleSizeChart), the single most
          standard artifact of a garment tech pack; previously never fetched/printed. */}
      {has(sizeIds) && chartMeasurements.length > 0 && chartHasAnyValue && b('qc') && (
        <Sheet title={`measurements (${unitAbbr})`}>
          {/* ЖИВАЯ ЧАСТЬ РЕЛИЗНОЙ БУМАГИ, помеченная НА СВОЁМ ЛИСТЕ, а не только сводкой на
              первой странице: размерная таблица живёт в GetStyleSizeChart и в снапшот релиза не
              попадает (снапшот — это common.TechCard, проверено по контракту). Тетради печатаются
              и выдаются по отдельности, поэтому лист, вынутый из середины стопки, обязан сам
              сказать, что он сегодняшний. */}
          {printScope.revision.source === 'release' && (
            <p className='mb-1 text-nano uppercase text-labelColor'>
              live data — the size chart is not part of the revision snapshot and is printed as of
              today
            </p>
          )}
          {/* ТРАНСПОНИРОВАНА: точки замера в строки, размеры в колонки.
              Раньше колонка была на КАЖДУЮ точку замера категории — на карточке с полутора
              десятками POM таблица уезжала за правое поле A4 и печаталась обрезанной, причём
              обрезанной молча. Размеров же всегда единицы, и их число ограничено сверху
              градацией — по этой оси таблица не растёт. */}
          <div
            className={
              chartPicture
                ? 'grid grid-cols-[minmax(0,2fr)_minmax(180px,1fr)] items-start gap-4'
                : undefined
            }
          >
            <table className='w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={TH}>#</th>
                  <th className={TH}>point of measure</th>
                  {sizeIds.map((sizeId) => (
                    <th key={sizeId} className={`${TH} text-center`}>
                      {sizeName(sizeId)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {chartMeasurements.map((m, index) => (
                  <tr key={m.id} className='break-inside-avoid'>
                    <td className={TD}>{index + 1}</td>
                    <td className={`${TD} font-semibold`}>{m.name}</td>
                    {sizeIds.map((sizeId) => (
                      <td key={sizeId} className={`${TD} text-center`}>
                        {chartCellByKey.get(`${sizeId}:${m.id}`) || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {chartPicture && (
              <div className='break-inside-avoid'>
                <SizeChartPictureGraphic
                  picture={chartPicture}
                  measurementNameById={measurementNameById}
                  rows={chartMeasurements.map((m, index) => ({
                    measurementNameId: m.id,
                    position: index + 1,
                  }))}
                  className='max-h-[420px]'
                />
              </div>
            )}
          </div>
        </Sheet>
      )}

      {/* НОРМЫ И РАСКЛАДКИ. `markers` лежали на карте с самого начала и не печатались НИГДЕ —
          ни здесь, ни в наряде: норма расхода, то есть главное число раскройного стола, жила
          только на экране. Лист печатается только при скоупе колорвея, совпадающем с раскладкой,
          либо для общих раскладок (colorwayId = 0). */}
      {scopedMarkers.length > 0 && b('cut') && (
        <Sheet title='markers and consumption norms'>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={TH}>marker</th>
                <th className={TH}>material</th>
                <th className={`${TH} text-right`}>width, cm</th>
                <th className={`${TH} text-right`}>length, cm</th>
                <th className={`${TH} text-right`}>efficiency</th>
                <th className={TH}>norm per garment</th>
              </tr>
            </thead>
            <tbody>
              {scopedMarkers.map((mk, i) => {
                const scalar = dec(mk.consumptionPerUnitCm);
                // ЧЕРНОВИК (0299) НА БУМАГЕ ОБЯЗАН БЫТЬ ПОДПИСАН. Этот лист уходит на раскройный
                // стол, а частичная раскладка отличается от измеренной ровно двумя вещами: длина
                // короче настоящей и клетка нормы пуста. Пустая клетка на бумаге читается как «ещё
                // не посчитали», короткая длина — как норма; вместе они дают заниженный расчёт
                // ткани, сделанный по бумаге, которую никто не оспорит.
                const draft = mk.isDraft === true;
                // Скаляр НАМЕРЕННО не приходит у смешанной раскладки: сервер отказывается свести
                // расход к одному числу, когда в настиле лежат разные размеры, и объясняет отказ
                // текстом. Пустая клетка вместо этого читалась бы как «нормы нет».
                const perSize = (mk.composition ?? []).filter(
                  (c) => dec(c.consumptionPerUnitCm) !== '',
                );
                return (
                  <tr key={mk.id ?? i} className='break-inside-avoid'>
                    <td className={TD}>
                      <div className='flex items-start gap-2'>
                        {wireInt(mk.id) > 0 && (
                          <PatternQR
                            size={52}
                            value={`${viewerOrigin()}${workspacePath(
                              techCardMarkerViewerPath(wireInt(techCard.id), wireInt(mk.id)),
                            )}`}
                          />
                        )}
                        <div>
                          <div className='font-medium'>{mk.name || `#${mk.id ?? ''}`}</div>
                          {draft && (
                            <div className='font-bold uppercase'>
                              ⚠ draft · do not cut
                              {wireInt(mk.totalCount) > wireInt(mk.placedCount)
                                ? ` (${wireInt(mk.placedCount)} of ${wireInt(mk.totalCount)} pieces placed)`
                                : ''}
                            </div>
                          )}
                          {mk.normConflict && (
                            <div className='font-bold uppercase'>⚠ {mk.normConflict}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className={TD}>{mk.bomItemName || '—'}</td>
                    <td className={`${TD} text-right`}>{dec(mk.fabricWidthCm) || '—'}</td>
                    <td className={`${TD} text-right`}>
                      {dec(mk.usedLengthCm) || '—'}
                      {/* Длина черновика — НЕ длина изделия: недостающие детали ещё займут место,
                          которого в этом числе нет. Оговорка стоит вплотную к числу, а не в
                          примечании внизу листа: бумагу читают по колонке. */}
                      {draft && <div className='uppercase'>incomplete</div>}
                    </td>
                    <td className={`${TD} text-right`}>
                      {dec(mk.efficiencyPct) ? `${dec(mk.efficiencyPct)} %` : '—'}
                    </td>
                    <td className={TD}>
                      {draft ? (
                        // Норму черновик не даёт ни в каком виде — сервер её и не публикует. Слово
                        // вместо прочерка: прочерк читается как «не заполнили».
                        <span className='uppercase'>no norm — draft</span>
                      ) : scalar !== '' ? (
                        `${scalar} cm`
                      ) : perSize.length > 0 ? (
                        <div className='flex flex-col gap-0.5'>
                          {perSize.map((c, j) => (
                            <div key={j}>
                              {sizeName(wireInt(c.sizeId))}: {dec(c.consumptionPerUnitCm)} cm
                            </div>
                          ))}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Sheet>
      )}

      {/* PATTERNS (выкройки) — one QR per FABRIC SCOPE, opening the public viewer /p/{token}.
          The per-size breakdown is gone from paper: sheet choice, size switching and download
          all live in the viewer, so the print names the выкройка (the scope), not its files. */}
      {patternSheets.length > 0 && b('cut') && (
        <Sheet title='patterns'>
          {patternViewerToken ? (
            <>
              <div className='flex flex-wrap gap-4'>
                {patternGroups.map((g) => {
                  const maxVersion = g.sheets.reduce((m, p) => Math.max(m, p.version ?? 0), 0);
                  // &v= + &n= — штамп СОСТАВА ГРУППЫ на бумаге, который вьюер сверяет с живым
                  // манифестом (pattern-viewer/page.tsx) — тем же приёмом, что наряд на партию
                  // сверяет ?v= с run_lock_version. Версии листов нумеруются per-size, поэтому
                  // max здесь не годится: замена листа не-максимального размера его не меняет.
                  // Сумма растёт на любой замене файла (новый url = новый номер), число листов
                  // ловит удаление и добавление. Версия КАРТЫ (lockVersion) сюда не пишется
                  // осознанно: она прыгает на каждой правке карточки, и вьюер кричал бы
                  // «выкройки изменились» из-за правки операций. Пара пишется всегда: v=0 у
                  // легаси-листов без номера — тоже сверяемое значение (замена присвоит номер).
                  const versionStamp = g.sheets.reduce((s, p) => s + (p.version ?? 0), 0);
                  const sizesLine = patternGroupSizes(g.sheets, g.uniKnown);
                  return (
                    <figure
                      key={g.wireKey}
                      className='break-inside-avoid border border-black p-2 text-center'
                    >
                      <PatternQR
                        size={96}
                        value={`${viewerOrigin()}/p/${patternViewerToken}?g=${encodeURIComponent(
                          g.wireKey,
                        )}&v=${versionStamp}&n=${g.sheets.length}`}
                      />
                      <figcaption className='mt-1 max-w-[150px] text-micro uppercase'>
                        <div className='break-words font-semibold'>{g.label}</div>
                        <div>
                          {g.sheets.length} {g.sheets.length === 1 ? 'sheet' : 'sheets'}
                          {maxVersion > 0 ? ` · v${maxVersion}` : ''}
                        </div>
                        {sizesLine && (
                          <div className='break-words text-labelColor'>{sizesLine}</div>
                        )}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
              <p className='mt-2 text-nano text-labelColor'>
                scan the QR to open this pattern in the viewer: sheet choice, size switching and
                download all live there
                {/* Снапшот замораживает СПИСОК листов, но не файлы за токеном: токен минтится на
                    ответе чтения и в снапшот не попадает по контракту (см. GetTechCardResponse),
                    так что вьюер всегда отдаёт сегодняшние файлы. Молчать об этом под шапкой
                    Rev.N нельзя; штамп в QR даёт вьюеру сказать это и самому. */}
                {printScope.revision.source === 'release'
                  ? ' — the viewer serves the CURRENT files, not the ones frozen in this revision; if they differ from this paper, the viewer says so on scan'
                  : ''}
              </p>
            </>
          ) : (
            <>
              {/* ТОКЕНА ВЬЮЕРА НЕТ — QR НЕ ПЕЧАТАЕТСЯ. Здесь раньше стояла транзишн-ветка,
                  кодировавшая в QR СЫРОЙ storage-url листа, в обход presign-хопа. Она не могла
                  подставить p.viewUrl вместо него: тот минтится с ВНУТРЕННИМ ('i') скоупом, весь
                  смысл которого в том, что отзыв утёкшей бумаги не должен ломать админку, — то
                  есть выбор был между публичной ссылкой на файл и нарушением контракта отзыва.
                  Правильный ответ — не печатать QR вовсе: листы перечисляются именами, а
                  выкройки берутся из админки. Ветка удалена вместе с обеими плохими опциями. */}
              <p className='mb-2 break-inside-avoid border-2 border-black px-2 py-1 text-control uppercase'>
                pattern viewer is not wired on this environment — no QR is printed
              </p>
              <table className='w-full border-collapse text-micro'>
                <thead>
                  <tr>
                    <th className={TH}>size</th>
                    <th className={TH}>sheet</th>
                    <th className={TH}>file</th>
                  </tr>
                </thead>
                <tbody>
                  {patternSheets.map((p, i) => (
                    <tr key={i} className='break-inside-avoid'>
                      <td className={TD}>{p.sizeId ? sizeName(p.sizeId) : 'full range'}</td>
                      <td className={TD}>{p.name || '—'}</td>
                      <td className={TD}>{p.filename || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Sheet>
      )}

      {/* BILL OF MATERIALS — article catalog (recipe/consumption is per colourway below) */}
      {has(tc.bomItems) && (b('cut') || b('sew')) && (
        <Sheet title='bill of materials (article catalog)'>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={`${TH} w-6`}>#</th>
                <th className={TH}>section</th>
                <th className={TH}>material</th>
                {/* Поставщик и цена — коммерческие сведения. Профиль `factory` печатает BOM как
                    спецификацию материалов, а не как закупку. */}
                {moneyAllowed(printScope) && <th className={TH}>supplier</th>}
                <th className={TH}>base colour</th>
                <th className={TH}>fabric</th>
                <th className={TH}>unit</th>
                {moneyAllowed(printScope) && <th className={`${TH} text-right`}>unit price</th>}
              </tr>
            </thead>
            <tbody>
              {(tc.bomItems ?? []).map((b, i) => {
                const fabric = [
                  dec(b.fabricWidth) && `${dec(b.fabricWidth)}cm`,
                  dec(b.fabricWeightGsm) && `${dec(b.fabricWeightGsm)}g/m²`,
                  b.fabricDirection && b.fabricDirection !== 'TECH_CARD_FABRIC_DIRECTION_UNKNOWN'
                    ? fabricDirL[b.fabricDirection]
                    : '',
                  // ПРОЦЕНТ ПЕЧАТАЕТСЯ ТОЛЬКО ТАМ, ГДЕ ЕГО КТО-ТО БЕРЁТ. На счётной строке его не
                  // берёт ни один расчёт (костинг выходит из строки с `quantity` РАНЬШЕ любого
                  // гросс-апа), на marker-строке — тоже (измеренная длина отходы уже содержит), и
                  // «+15%» рядом с пуговицами уезжало на фабрику числом, которое там некому
                  // опровергнуть.
                  //
                  // СВИДЕТЕЛЬ — РЕЦЕПТ, А НЕ ЕДИНИЦА. Первая версия этого гейта смотрела на
                  // `bomUnitKind(b.unit)` и была ХУЖЕ отсутствия гейта: форма предлагает «пог.м»,
                  // «м²» и «г», которых тот словарь не знает, — и строка, которую сервер гроссит,
                  // молча теряла бы надбавку на бумаге. Спрятанный живой множитель занижает
                  // закупку; лишний мёртвый — всего лишь шум.
                  //
                  // ЛЕСТНИЦА ЖЕ ТЕПЕРЬ ОБЩАЯ С ПАНЕЛЬЮ РЕДАКТОРА (`bom-norm.ts`), и здесь стояла
                  // ЕЁ НЕПРАВАЯ РЕДАКЦИЯ. Своя копия не отбрасывала строки рецепта, привязанные к
                  // ДЕТАЛИ, — а сервер исключает их из всех норм-роллапов, включая план материалов
                  // прогона: строка, привязанная к детали, это назначение материала, а не норма, и
                  // гросс-апу нечего умножать (T8). Так бумага печатала «+15 %» на слотах, где
                  // редактор не показывал надбавки вовсе, — то есть рекламировала процент от нормы,
                  // которой по серверу нет. Обоснование, стоявшее тут, описывало сервер ДО T8 и
                  // снято как устаревшее.
                  slotTakesWastage(slotNormRows(colorways, b.id ?? 0, b.lineKey ?? '')) &&
                  dec(b.wastagePercent)
                    ? `+${dec(b.wastagePercent)}%`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                // Та же лестница, что на плитке и в панели редактора (bom-price.ts): снапшот
                // строки → иначе текущая каталожная цена артикула. Бумага печатала только снапшот,
                // поэтому проценённый уже после привязки артикул уезжал на фабрику с прочерком.
                // НА РЕЛИЗНОЙ БУМАГЕ каталожной ступени НЕТ: цена строки заморожена в снапшоте, а
                // каталожный фолбэк подставил бы под шапку Rev.N сегодняшнюю цену — ровно та смесь
                // версий, от которой релизная печать и существует. Непроценённая в релизе строка
                // честно печатает прочерк.
                const price = resolveBomPrice(
                  {
                    section: b.section ?? '',
                    unitPrice: dec(b.unitPrice),
                    currency: b.currency ?? '',
                    unit: b.unit ?? '',
                  },
                  printScope.revision.source === 'release'
                    ? undefined
                    : materialById.get(wireInt(b.materialId)),
                );
                return (
                  <tr key={i} className='break-inside-avoid'>
                    <td className={`${TD} text-center font-semibold`}>{i + 1}</td>
                    <td className={TD}>{bomSectionL[b.section ?? ''] ?? '—'}</td>
                    <td className={TD}>
                      <div className='font-medium'>{b.name || '—'}</div>
                      {/* ЧЕРЕЗ ФОРМАТТЕР, А НЕ НАПРЯМУЮ: на строке, привязанной к артикулу
                          каталога, это поле — JSON, и цеховая бумага печатала фигурные скобки
                          вместо «100% Polyester». */}
                      {formatCompositionCell(b.composition) && (
                        <div className='text-labelColor'>
                          {formatCompositionCell(b.composition)}
                        </div>
                      )}
                    </td>
                    {moneyAllowed(printScope) && (
                      <td className={TD}>
                        {b.supplier || '—'}
                        {b.supplierRef ? ` (${b.supplierRef})` : ''}
                      </td>
                    )}
                    <td className={TD}>{b.color || '—'}</td>
                    <td className={TD}>{fabric || '—'}</td>
                    {/* Единица ТОЙ цены, что напечатана в соседней колонке: если цена пришла с
                        каталожной ступени, то и «за что» у неё каталожное. Печатать unit строки
                        рядом с каталожным числом — это лист «m | 95 PLN», где 95 за килограмм, и
                        уезжает он на фабрику. Без колонки цены (профиль factory) печатается
                        собственная единица строки — выравнивать не с чем. */}
                    <td className={TD}>
                      {(moneyAllowed(printScope) ? price.unit : b.unit) || '—'}
                    </td>
                    {moneyAllowed(printScope) && (
                      <td className={`${TD} whitespace-nowrap text-right`}>
                        {/* Без единицы: она стоит своей колонкой слева. */}
                        {formatBomMoney(price.value, price.currency) || '—'}
                        {/* Бумага не имеет права молчать о том, ЧЬЯ это цена: каталожная на карте
                            не зафиксирована и до следующей закупки может уехать. Дрейф снапшота
                            сюда НЕ печатается — это рабочая заметка экрана, а лист документа
                            обязан показывать одно число, согласованное на карте. */}
                        {price.source === 'catalog' && (
                          <div className='text-labelColor'>catalog</div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Sheet>
      )}

      {/* CUT PIECES — structural pieces (детали кроя) + per-colourway fabric mapping (NF-05).
          Sat unrendered right alongside the BOM/colourways data it references (task: M10). */}
      {has(tc.pieces) && b('cut') && (
        <Sheet title='cut pieces'>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={`${TH} w-6`}>#</th>
                {/* Номер ВЫНОСКИ, а не порядковый номер строки: он и есть тот номер, который швея
                    видит на эскизе. Порядковый номер строки не значит на бумаге ничего. */}
                <th className={`${TH} w-10`}>callout</th>
                <th className={TH}>piece</th>
                <th className={`${TH} text-center`}>qty / garment</th>
                <th className={TH}>grainline</th>
                <th className={`${TH} text-center`}>fused</th>
                <th className={TH}>{printScope.colorway ? 'fabric' : 'fabric (by colourway)'}</th>
                {/* Панели на ЭТУ партию по размерам — из кат-листа сервера. Без прогона колонок
                    нет вовсе: количества стиля не существует, есть только количество партии. */}
                {cutColumns.map((sizeId) => (
                  <th key={sizeId} className={`${TH} text-center`}>
                    {cutSizeName(sizeId)}
                  </th>
                ))}
                <th className={TH}>note</th>
              </tr>
            </thead>
            <tbody>
              {(tc.pieces ?? []).map((p, i) => {
                // Рецептная проекция (T4): по записи на каждый кроимый слой каждого колорвея.
                // Скоуп колорвея уже применён — `colorways` = scopedColorways(printScope), так что
                // отдельный фильтр списка (как был у p.materials) не нужен.
                const layers = pieceRecipeLayers(p);
                return (
                  <tr key={p.lineKey || i} className='break-inside-avoid'>
                    <td className={`${TD} text-center font-semibold`}>{i + 1}</td>
                    <td className={`${TD} text-center font-semibold`}>
                      {wireInt(p.calloutNumber) > 0 ? wireInt(p.calloutNumber) : '—'}
                    </td>
                    <td className={TD}>
                      <div className='font-medium'>{p.name || '—'}</div>
                      {p.detached && (
                        <div className='text-labelColor'>sketch callout link lost</div>
                      )}
                      {/* НЕ ГРАДУИРУЕТСЯ — то, что цех обязан прочесть до раскроя: этой детали
                          не бывает «своего» размера, один и тот же контур идёт в комплект
                          каждого. Единственное место, куда доезжает РУЧНАЯ галка (манифест
                          публичного вьюера её не несёт), — поэтому она печатается словами, а не
                          выводится читателем из имён блоков. Язык листа — фабричный английский,
                          как у соседней строки про потерянную выноску. */}
                      {p.ungraded && (
                        <div className='text-labelColor'>not graded — same in all sizes</div>
                      )}
                    </td>
                    {/* КОЛИЧЕСТВО И ЕГО ПОЯСНЕНИЕ В ОДНОЙ КЛЕТКЕ — это и есть весь смысл Ф1.3 на
                        бумаге. Тех-пак печатает pieces_per_garment и НИКОГДА total, поэтому после
                        миграции 0266 зеркальная пара приходила на фабрику как голая «2», без
                        единого признака парности: шапка 0266 сама называет это своим худшим
                        последствием. Подпись стоит вплотную к числу, которое она уточняет, —
                        отдельная колонка на другом конце строки читалась бы как ещё один атрибут,
                        а не как оговорка к количеству. */}
                    <td className={`${TD} text-center`}>
                      <div>{p.piecesPerGarment ?? '—'}</div>
                      {(() => {
                        const caption = printCutSymmetryCaption(p.cutSymmetry, p.piecesPerGarment);
                        if (!caption) return null;
                        // Неразмеченная парная деталь — это ВОПРОС к цеху, а не факт о ней, и
                        // выглядеть он должен иначе, чем указание: рамка вместо простой подписи.
                        return cutSymmetryUnanswered(p.cutSymmetry, p.piecesPerGarment) ? (
                          <div className='mt-0.5 border border-black px-0.5 text-nano uppercase'>
                            {caption}
                          </div>
                        ) : (
                          <div className='mt-0.5 text-nano uppercase text-labelColor'>
                            {caption}
                          </div>
                        );
                      })()}
                    </td>
                    {/* ДОЛЕВАЯ — СТРЕЛКОЙ И СЛОВОМ, тем же составителем, что на вкладке деталей
                        и в видах кроя. Здесь печаталось голое слово, и это раскройный лист:
                        `lengthwise` и `crosswise` в столбик различаются одной буквой В СЕРЕДИНЕ,
                        а ошибка в долевой — это перекошенная деталь, замеченная после раскроя. */}
                    <td className={TD}>{grainlineText(p.grainline) || '—'}</td>
                    <td className={`${TD} text-center`}>
                      {p.fused ? (
                        <>
                          yes
                          {/* КАК ИМЕННО (0304) — под словом «yes», а не вместо него. Голое «yes» у
                              детали, которая дублируется полосой 25 мм, читается раскройщиком как
                              «клеевая по всему лекалу»: он выкроит дубль всей детали и потратит в
                              разы больше материала, чем заложено в норму. Печатается и у «вся
                              деталь» тоже — подтвердить то, что и так сделают, дешевле, чем
                              промолчать там, где молчание означает другое действие. */}
                          <div className='mt-0.5 text-nano uppercase text-labelColor'>
                            {fusingPrintCaption(p.fusingMode, p.fusingWidthMm?.value)}
                          </div>
                        </>
                      ) : (
                        'no'
                      )}
                    </td>
                    <td className={TD}>
                      {layers.length === 0 ? (
                        '—'
                      ) : (
                        <div className='flex flex-col gap-0.5'>
                          {layers.map((l, j) => (
                            <div key={j}>
                              {/* При скоупе на один колорвей имя цвета в каждой клетке — шум:
                                  он уже стоит в колонтитуле и на обложке. */}
                              {printScope.colorway ? null : (
                                <>
                                  <span className='font-medium'>{colorwayLabel(l.cw)}</span>:{' '}
                                </>
                              )}
                              {l.slot.name || '—'}
                              {/* Подпись роли слоя: у детали со слоями (шелл + подклад) без неё
                                  две строки одного цвета читаются как дубль. */}
                              {l.role ? ` · ${l.role}` : ''}
                              {l.fusingName ? ` (+ fusing: ${l.fusingName})` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    {cutColumns.map((sizeId) => (
                      <td key={sizeId} className={`${TD} text-center`}>
                        {cutBySize.get(p.lineKey ?? '')?.get(sizeId) ?? '—'}
                      </td>
                    ))}
                    <td className={TD}>{p.note || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Словарь колонки «qty / garment» — один раз под таблицей. Печатается только если в
              таблице реально есть что объяснять: на карточке, где ни одна деталь не размечена и все
              идут по одной, легенда была бы строкой ни о чём. */}
          {cutPlanDrift && (
            <p className='mb-2 break-inside-avoid border-2 border-black px-2 py-1 text-control uppercase'>
              batch plan changed after this cut list was computed — panel counts below are from an
              older snapshot; re-print before cutting
            </p>
          )}
          {cutBlockers.length > 0 && (
            <div className='mb-2 break-inside-avoid border-2 border-black p-2 text-micro'>
              <div className='mb-1 text-control font-bold uppercase'>
                stop — {cutBlockers.length} piece × colourway not linked to an article
              </div>
              {cutBlockers.map((bl, i) => (
                <p key={i}>
                  {bl.pieceName || `piece #${wireInt(bl.pieceId)}`}
                  {bl.colorwayName ? ` · ${bl.colorwayName}` : ''} —{' '}
                  {bl.reason || 'no reason given'}
                </p>
              ))}
            </div>
          )}
          {printScope.run && !cutPlanIsAuthoritative && (
            <p className='mt-1 break-inside-avoid border border-black px-2 py-1 text-micro uppercase'>
              cut list for this batch was not received — panel counts per size are not printed (this
              is not «nothing to cut»)
            </p>
          )}
          {cutColumns.length > 0 && (
            <p className='mt-1 text-nano text-labelColor'>
              size columns are panels to cut for THIS batch, from the run cut list — not per garment
            </p>
          )}
          {(tc.pieces ?? []).some((p) =>
            printCutSymmetryCaption(p.cutSymmetry, p.piecesPerGarment),
          ) && <p className='mt-1 text-nano text-labelColor'>{PRINT_CUT_SYMMETRY_LEGEND}</p>}
        </Sheet>
      )}

      {/* COLOURWAYS — each colourway is a recipe (usages over the BOM catalog) */}
      {has(colorways) && b('internal') && (
        <Sheet title='colourways'>
          <div className='space-y-4'>
            {colorways.map((c, i) => {
              const usages = c.usages ?? [];
              const dictColor = c.colorCode ? colorByCode.get(c.colorCode) : undefined;
              return (
                <div key={c.colorwayId ?? i} className='break-inside-avoid'>
                  <div className='mb-1 flex items-center gap-2 border-b border-black pb-1 text-control'>
                    {dictColor?.hex && (
                      <span
                        className='inline-block size-4 border border-black'
                        style={{ backgroundColor: dictColor.hex }}
                      />
                    )}
                    <span className='font-bold uppercase'>{colorwayLabel(c)}</span>
                    {c.colorCode && <span className='text-labelColor'>{c.colorCode}</span>}
                    {c.baseSku && internalAllowed(printScope) && (
                      <span className='text-labelColor'>· {c.baseSku}</span>
                    )}
                    <span className='ml-auto text-labelColor'>{lifecycleLabel(c.status)}</span>
                  </div>
                  {usages.length === 0 ? (
                    <p className='text-micro text-labelColor'>no materials</p>
                  ) : (
                    <table className='w-full border-collapse text-micro'>
                      <thead>
                        <tr>
                          <th className={TH}>part</th>
                          <th className={TH}>material</th>
                          <th className={TH}>colour</th>
                          <th className={`${TH} text-right`}>cons. / qty</th>
                          {/* No «run total»: it printed size_run_total, the spend on the card's
                              typical calculation batch. A style has no batch — the run does. */}
                          {/* per garment = line_total, ДЕНЬГИ (сервер срезает их аккаунту без
                              costing:read). Админ с этим правом, печатая «комплект в цех», отдавал
                              фабрике себестоимость материалов на изделие построчно. */}
                          {moneyAllowed(printScope) && (
                            <th className={`${TH} text-right`}>per garment</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {usages.map((u, j) => {
                          const art = resolveUsageArt(u);
                          const cons =
                            dec(u.quantity) ||
                            dec(u.consumption) ||
                            (has(u.sizeConsumptions) ? 'per size' : '');
                          const colour = resolveUsageColour(u, art) || '—';
                          return (
                            <tr key={j} className='break-inside-avoid'>
                              <td className={TD}>
                                {resolveUsagePart(u)}
                                {/* Роль слоя у детальной строки (T4) — вывод из строки BOM: без
                                    неё две строки одной детали (шелл + подклад) читаются дублем. */}
                                {(() => {
                                  if (!(u.pieceLineKey ?? '').trim()) return null;
                                  const role = derivePieceLayerRole(art?.section, art?.purpose);
                                  if (!role.rollGoods) return null;
                                  return (
                                    <div className='text-nano uppercase text-labelColor'>
                                      {pieceLayerRoleLabel(role)}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className={TD}>{art?.name || '—'}</td>
                              <td className={TD}>{colour}</td>
                              <td className={`${TD} whitespace-nowrap text-right`}>
                                {cons ? `${cons} ${art?.unit ?? ''}`.trim() : '—'}
                              </td>
                              {moneyAllowed(printScope) && (
                                <td className={`${TD} whitespace-nowrap text-right`}>
                                  {dec(u.lineTotal) || '—'}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        </Sheet>
      )}

      {/* CONSTRUCTION + OPERATIONS */}
      {(tc.construction || has(tc.operations) || tc.requiredSeamAllowanceMm) && b('sew') && (
        <Sheet title='construction'>
          {/* CARD-LEVEL, so it prints on its own. It used to sit inside the construction block, which
              meant a card that sets the standard and leaves the defaults empty printed its steps and
              not the standard they inherit — and «0 mm» (cut on the line as drawn) became
              indistinguishable from «no standard» on the paper the floor works from. */}
          {allowanceText(tc.requiredSeamAllowanceMm) && (
            <div className='mb-2'>
              <KV k='required seam allowance' v={allowanceText(tc.requiredSeamAllowanceMm)} />
            </div>
          )}
          {tc.construction && (
            <div className='mb-3 grid grid-cols-2 gap-x-8'>
              <div>
                <KV k='default seam class' v={seamClassLabel(tc.construction.defaultSeamClass)} />
                <KV k='default density' v={densityText(cardDensity)} />
                {/* NO `overlock` / `pressing` ROWS. Both left the contract with the equipment park
                    (0306), and printing them «for the archives» never worked: this document renders
                    a frozen release from the SERVER'S parse of the snapshot, and that parse is
                    protojson with DiscardUnknown — the retired fields are dropped before the
                    response is built, so the two rows printed blank on every sheet ever produced.
                    The park table below is what both a live card and a release say instead. */}
              </div>
              <div>
                <KV k='hem finish' v={tc.construction.hemFinish} />
                <KV k='notes' v={tc.construction.notes} />
              </div>
            </div>
          )}
          {/* THE CARD'S EQUIPMENT PARK — «this style is sewn on THESE machines, pressed in THESE
              modes». It replaces the one line of `pressing` prose the park retired, and it is not a
              decoration: every blank setting in the steps below is inherited from exactly one of
              these rows, so without them the sheet quotes numbers with no stated source. */}
          {(has(parkMachines) || has(parkPresses)) && (
            <table className='mb-3 w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={`${TH} w-24`}>kind</th>
                  <th className={`${TH} w-1/3`}>profile</th>
                  <th className={TH}>settings</th>
                </tr>
              </thead>
              <tbody>
                {parkMachines.map((m, i) => (
                  <tr key={`machine-${i}`} className='break-inside-avoid'>
                    <td className={TD}>machine</td>
                    <td className={TD}>
                      <div className='font-medium'>{machineProfileName(m)}</div>
                      {/* Только у НАЗВАННОГО профиля: без имени жирная строка выше и есть имя
                          машинки, и вторая такая же прочиталась бы как другая машинка. */}
                      {m.label?.trim() && (
                        <div className='text-labelColor'>
                          {machineTypeLabel(m.machineType) || '—'}
                        </div>
                      )}
                    </td>
                    <td className={TD}>
                      <div>{machineProfileSummary(machineSettingsOf(m)) || '—'}</div>
                      {m.note?.trim() && <div className='italic text-labelColor'>{m.note}</div>}
                    </td>
                  </tr>
                ))}
                {parkPresses.map((p, i) => (
                  <tr key={`press-${i}`} className='break-inside-avoid'>
                    <td className={TD}>press</td>
                    <td className={TD}>
                      <div className='font-medium'>{pressProfileName(p)}</div>
                      {/* Для какого процесса режим написан: «press open» и «fusing» на одном утюге —
                          разные режимы, и профиль без этой пометки читался бы как любой из них.
                          УНИВЕРСАЛЬНЫЙ профиль процесс не печатает: его «любой ВТО-шаг» — это
                          отсутствие ограничения, а не ещё одна настройка. */}
                      <div className='text-labelColor'>
                        {[
                          p.label?.trim() ? pressEquipmentLabel(p.pressEquipment) : '',
                          p.operationType && p.operationType !== 'TECH_CARD_OPERATION_TYPE_UNKNOWN'
                            ? pressProcessShort(p.operationType)
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>
                    <td className={TD}>
                      <div>{pressProfileSummary(pressSettingsOf(p)) || '—'}</div>
                      {p.note?.trim() && <div className='italic text-labelColor'>{p.note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {has(tc.operations) && (
            <table className='w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={`${TH} w-8`}>#</th>
                  <th className={TH}>operation</th>
                  <th className={TH}>machine / mode</th>
                  <th className={TH}>zone</th>
                  <th className={TH}>pieces</th>
                  <th className={TH}>produces</th>
                  <th className={TH}>seam</th>
                  <th className={TH}>materials</th>
                  <th className={`${TH} text-right`}>SMV</th>
                </tr>
              </thead>
              <tbody>
                {printGroups.map((g) => (
                  <Fragment key={g.key ? `u:${g.key}` : 'tail'}>
                    {/* ЗАГОЛОВОК ГРУППЫ. Швея собирает изделие узлами, а не сплошным списком из
                        сорока строк. На размеченной карточке это НАСТОЯЩИЕ узлы сборки со своим
                        составом; на неразмеченной — зоны, как было до Ф1: подменять одно другим
                        там, где узлов нет, значило бы напечатать пустые заголовки над каждым
                        шагом. Порядок узлов — порядок их производящих шагов, порядок зон —
                        порядок словаря; бумага и экран обязаны перечислять одинаково. */}
                    <tr className='break-inside-avoid'>
                      <td
                        colSpan={9}
                        className='border border-black bg-neutral-100 px-1.5 py-1 text-control font-bold uppercase tracking-wide'
                      >
                        {g.label}
                        {g.sub && (
                          <span className='ml-2 font-normal normal-case tracking-normal text-labelColor'>
                            {g.sub}
                          </span>
                        )}
                      </td>
                    </tr>
                    {g.operations.map(({ op: o, index: i }) => {
                      // THE THREAD DE-DUPLICATION THAT USED TO LIVE HERE IS GONE, and so is the
                      // reason for it: the editor auto-filled `thread` from the linked BOM line, so
                      // the same string printed twice — once as the step's thread, once in its
                      // material list. There is one answer now, and it is the material list.
                      const materials = resolveOpMaterials(o);
                      // ИМЯ ШАГА СЧИТАЕТСЯ ОДИН РАЗ: его читает и сама строка, и условие ниже,
                      // решающее, не станет ли заметка вторым экземпляром самой себя.
                      // Карточный класс шва — только шагу, у которого шов есть (не упаковке).
                      const seamClass = operationHasSeam(o.operationType, o.seamClass)
                        ? effectiveSeamClass(o.seamClass, tc.construction?.defaultSeamClass)
                        : undefined;
                      const stepName = operationTypeText(
                        { ...o, topstitchMode: o.topstitch?.mode },
                        workCatalog,
                      );
                      // ПЛОТНОСТЬ — ЭФФЕКТИВНАЯ И ПАРОЙ: «4 st/cm (2.5 mm)». Раньше печаталось
                      // только собственное значение шага, то есть корректно унаследованная от
                      // машинки или карточки плотность уходила в цех пустой клеткой — ровно тем же,
                      // чем выглядит «не задано». Лапка переехала в колонку машинки: это настройка
                      // машины, а не шва.
                      const equip = opEquipment[i];
                      const facts = wireStepFacts(o);
                      // ЭТОТ МАССИВ — ПЕРЕЧИСЛЕНИЕ ФАКТОВ РУКАМИ, и другого механизма у ячейки нет:
                      // чего здесь не названо, того на бумаге не будет вовсе, а tsc об этом
                      // промолчит. Поэтому семейство, попавшее на шов (закрепка, шаг между рядами,
                      // посадка, бейка, схема пришивания этикетки, остаток припуска после подрезки),
                      // добавляется сюда одной строкой stepSeamFactTexts — одной, чтобы следующее
                      // семейство правило список в одном месте, а не в двух.
                      const detail = [
                        equip?.density ? settingText(equip.density) : '',
                        topstitchText(o.topstitch),
                        ...stepSeamFactTexts(facts),
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      // СКОЛЬКО ИХ И ЧЕРЕЗ СКОЛЬКО — под словом зоны, в той же колонке: «closure»
                      // и «× 6 · pitch 90 mm» — один ответ на вопрос «где на изделии», а не два.
                      // Колонок на листе девять и они уже плотные; десятая, пустая у всех швейных
                      // шагов, отняла бы ширину у состава и материалов ради одного факта.
                      const cutStrips = cutStripsOfCard(techCard);
                      const linkedBom = bomLinesOfStep(o, cutStrips)
                        .map((lineKey) => tc.bomItems?.find((item) => item.lineKey === lineKey))
                        .filter((item): item is NonNullable<typeof item> => !!item);
                      const cutBomLines = new Set(
                        cutStrips.map((strip) => strip.bomLineKey?.trim() ?? '').filter(Boolean),
                      );
                      const attachCounted =
                        !isAttachStep(qtyStepFromOperation(o)) ||
                        !linkedBom.length ||
                        linkedBom.some((item) =>
                          isCountedLine({
                            section: item.section,
                            cutToLength: cutBomLines.has(item.lineKey?.trim() ?? ''),
                          }),
                        );
                      const placement = attachCounted ? stepPlacementText(facts) : '';
                      // ПРИПУСК ПЕЧАТАЕТСЯ ВЕЗДЕ, ГДЕ ОН ЕСТЬ ХОТЬ НА ОДНОЙ СТУПЕНИ. Раньше пустая
                      // клетка означала «наследует стандарт карты», но выглядела ровно как «не
                      // задано», и число приходилось помнить из строки над таблицей — стоя у
                      // машины, по листу, вынутому из стопки. Ноль при этом ЛЕГАЛЕН («кроить по
                      // линии») и обязан печататься нулём — отсутствие поля отличается от значения
                      // 0 сравнением с пустой строкой, а не по truthy; правило это живёт теперь в
                      // самой лестнице, одним экземпляром на бумагу и оба экрана.
                      //
                      // ЛЕСТНИЦА — ОБЩАЯ, ТА ЖЕ, ЧТО У РЕДАКТОРА И КАРТЫ ПРИМЕРКИ. Своя копия
                      // стояла здесь и расходилась с экранами двумя способами разом. СЛОВОМ: лист
                      // говорил «(card standard)», экраны — «(card)», то есть один источник
                      // назывался на бумаге не так, как на экране, у которого его сверяют. И —
                      // хуже — ФАКТОМ: у листа НЕ БЫЛО ЦЕХОВОЙ СТУПЕНИ вовсе, и карточка без
                      // своего стандарта печаталась «card standard not set» ровно тогда, когда обе
                      // поверхности уже показывали цеховое число. Раскройщик читает лист, а не
                      // экран: «стандарт не задан» на бумаге при заданном цеховом стандарте — это
                      // указание резать не так.
                      //
                      // ФРАЗА ЦЕЛИКОМ, СО СЛОВОМ «allowance», А НЕ ОДНО ЧИСЛО: колонка называется
                      // «seam» и держит ТРИ чтения (класс шва, припуск, факты шва), так что
                      // существительное шапкой не написано ни у одного из них. Прежнее голое «10
                      // mm» второй строкой под классом шва означало припуск лишь по месту, а
                      // теперь оно ещё и обязано читаться тем же, чем на экране, — иначе сверка
                      // бумаги с картой примерки снова стала бы переводом с языка на язык.
                      const allowance = seamAllowanceReading({
                        own: dec(o.seamAllowanceMm),
                        card: cardAllowance,
                        workshop: shopAllowance,
                        operationType: o.operationType,
                        seamClass: o.seamClass,
                      });
                      // «НИКТО НЕ НАЗВАЛ» ГОВОРИТСЯ ВСЛУХ — но только там, где лестница вообще
                      // применима, и это РАЗНИЦА БУМАГИ С ЭКРАНОМ, а не остаток своей лестницы.
                      // Экрану молчать можно: пустое поле формы видимо не заполнено. Клетка листа
                      // рисуется всегда, и её пустота неотличима от «не напечаталось». А на шаге
                      // без шва (упаковка, чистка) молчит и лист: «allowance 12 mm (card)» там
                      // верно и бессмысленно разом. Вердикт о гейте приезжает ИЗ ЛЕСТНИЦЫ тем же
                      // вызовом — спросить его отдельно значило бы завести копию гейта здесь.
                      const allowanceCell =
                        allowance.text || (allowance.inherits ? 'allowance not stated' : '');
                      // ФОТОГРАФИИ ШАГА. Адрес резолвится через словарь разрешённых картинок
                      // карточки (opMediaUrlById) — картинка без разрешённого адреса НЕ печатается
                      // вовсе: пустая рамка на бумаге хуже, чем отсутствующий снимок.
                      const stepMedia = (o.media ?? [])
                        .map((m) => ({ m, url: opMediaUrlById.get(wireInt(m.mediaId)) }))
                        .filter(
                          (x): x is { m: common_TechCardOperationMedia; url: string } => !!x.url,
                        );
                      return (
                        <Fragment key={i}>
                          <tr className='break-inside-avoid'>
                            <td className={`${TD} text-center`}>
                              {o.operationNumber || (i + 1) * 10}
                            </td>
                            <td className={TD}>
                              <div data-sheet-step={i}>{stepName}</div>
                              {/* ЗАМЕТКА — НО НЕ ВТОРЫМ РАЗОМ. У ручной работы и «прочего» именем
                                  становится первая строка заметки (композитор доходит до неё,
                                  потому что глагола у этих двух нет), и та же фраза стояла бы в
                                  клетке дважды подряд. Сравнение точное и потому безопасное:
                                  многострочная заметка имени не равна — её печатают целиком, и
                                  строки со второй по последнюю не теряются. */}
                              {o.note && o.note.trim() !== stepName && (
                                <div className='italic text-labelColor'>{o.note}</div>
                              )}
                            </td>
                            {/* НА ЧЁМ И В КАКОМ РЕЖИМЕ. Со стороны машинки — короткое имя машинки
                                (человеческое, если профиль назван) и её эффективные настройки; со
                                стороны ВТО — режим числами, которые оператор выставляет на прессе.
                                До 0306 этой колонки не было вовсе: тип шага сам назывался машинкой,
                                и настройки не печатались нигде. */}
                            {/* `data-sheet-mode` — РУКОЯТКА ПРОБЫ, как `data-sheet-step` строкой
                                выше. Фраза длины прорези печатается ИМЕННО ЗДЕСЬ, и без имени у
                                клетки проба читала бы её из строки таблицы целиком, где рядом
                                стоят зона, детали и материалы: «слово про петлю» нашлось бы в
                                соседней колонке и позеленело бы впустую. */}
                            <td className={TD} data-sheet-mode={i}>
                              {equip?.head ? <div>{equip.head}</div> : null}
                              {equip && equip.settings.length > 0 ? (
                                <div className='text-labelColor'>
                                  {equip.settings.map(settingText).join(' · ')}
                                </div>
                              ) : null}
                              {!equip?.head && !equip?.settings.length ? '—' : null}
                            </td>
                            <td className={TD}>
                              <div>{zoneLabel(o.zone) || '—'}</div>
                              {placement && <div className='text-labelColor'>{placement}</div>}
                            </td>
                            <td className={TD}>{opParts(o).join(' + ') || '—'}</td>
                            {/* ЧТО ШАГ ПРОИЗВОДИТ. Пустая ячейка — утверждение, а не пробел: шаг
                                ничего не собирает, это обработка, и его входы остаются на столе
                                следующим шагам. */}
                            <td className={TD}>{opOutput(o) || '—'}</td>
                            <td className={TD}>
                              <div>{seamClassLabel(seamClass) || '—'}</div>
                              <div className='font-medium'>{allowanceCell}</div>
                              {detail && <div className='text-labelColor'>{detail}</div>}
                            </td>
                            <td className={TD}>
                              {materials.length === 0 ? (
                                '—'
                              ) : (
                                <div className='flex flex-col gap-0.5'>
                                  {materials.map((m, j) => (
                                    <div key={j} className={m.missing ? 'font-bold uppercase' : ''}>
                                      {m.missing ? `⚠ ${m.name}` : m.name}
                                      {m.kind ? (
                                        <span className='text-labelColor'> · {m.kind}</span>
                                      ) : null}
                                      {m.colour ? (
                                        <span className='text-labelColor'> · {m.colour}</span>
                                      ) : null}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className={`${TD} text-right`}>{dec(o.smv) || '—'}</td>
                          </tr>
                          {/* СНИМКИ ШАГА — ВО ВСЮ ШИРИНУ ЛИСТА, отдельной строкой на каждую
                              картинку: лист швеи так и читают, по эскизу узла, а не по колонке
                              таблицы. Только для чтения (AnnotationCanvas без onChange) — печать
                              не редактирует. */}
                          {stepMedia.map(({ m, url }, mi) => (
                            <tr key={`media:${i}:${mi}`} className='break-inside-avoid'>
                              <td colSpan={9} className={TD}>
                                {/* Потолок высоты: портретный снимок во всю ширину листа выше
                                    страницы, а `break-inside-avoid` не переносит — он бы просто
                                    обрезался. Ширина при этом ужимается вместе с высотой, и
                                    выноски остаются на своих местах: они в долях кадра. */}
                                <div className='mx-auto w-fit'>
                                  <AnnotationCanvas
                                    src={url}
                                    alt={m.caption || undefined}
                                    annotations={mediaAnnotations(m)}
                                    maxHeightClass='max-h-[120mm]'
                                    // ИМЯ ДЕТАЛИ НА БУМАГЕ. Без резолвера связь «указание про эту
                                    // деталь» хранится, но не читается: у пина, где заполнена
                                    // только деталь, легенда пуста, а у остальных видов имя не
                                    // показывается вовсе. Ключ в цеху не значит ничего — имя значит.
                                    pieceLabel={pieceNameByKey}
                                  />
                                </div>
                                {m.caption?.trim() && (
                                  <p className='mt-1 text-nano text-labelColor'>
                                    {m.caption.trim()}
                                  </p>
                                )}
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
          {/* ЛЕГЕНДА МАРКЕРА. Точка без объяснения — шум, который цех прочитает как опечатку.
              Печатается только когда на листе есть хотя бы один переопределённый параметр. */}
          {has(tc.operations) && anyOverride && (
            <p className='mt-1 text-nano text-labelColor'>
              * = set on the step itself; everything else is the card default or the machine /
              pressing profile above.
            </p>
          )}
        </Sheet>
      )}

      {/* СОСТАВНИК + ЭТИКЕТКИ + ПРЕДМЕТЫ УПАКОВКИ (labels rework I-17): заменили легаси-таблицу
          `labels`. Мокапы — из `resolvedLabelMedia` карточки (сервер разрешает каждый id), затем
          медиатека. */}
      <TechPackLabelSheets
        summary={labelSummary}
        hasColorway={labelColorwayId > 0}
        labels={tc.garmentLabels ?? []}
        bomItems={tc.bomItems ?? []}
        artwork={labelArtworkTiles({
          rows: (tc.garmentLabels ?? []).filter((label) => !isCompositionLabel(label.key)),
          axes: labelAxes,
          ...artworkScope(
            // A paper printed for a run is about that run's colours, even with none picked.
            printScope.colorway
              ? [wireInt(printScope.colorway.colorwayId)]
              : [
                  ...new Set(
                    (printScope.run?.run?.lines ?? [])
                      .map((line) => wireInt(line.productId))
                      .filter((id) => id > 0),
                  ),
                ],
            scopedSizeIds(printScope),
          ),
        })}
        items={(tc.packagingItems ?? []).filter((item) =>
          packagingItemInScope(
            item,
            printScope.colorway ? [wireInt(printScope.colorway.colorwayId)] : [],
          ),
        )}
        colourName={(id) => {
          const colorway = techCard.colorways?.find((cw) => wireInt(cw.colorwayId) === id);
          return colorway?.devName?.trim() || colorwayLabel(colorway);
        }}
        urlOf={(id) => {
          const m = labelMediaOf(id, techCard.resolvedLabelMedia, libraryMap)?.media;
          return m?.compressed?.mediaUrl || m?.fullSize?.mediaUrl || m?.thumbnail?.mediaUrl || '';
        }}
        careArt={careArt}
        showLabels={b('sew') || b('qc')}
        showItems={b('qc')}
      />

      {/* ASSEMBLY — ON-GARMENT ITEMS: labels/tags/hangtags attached on or into the garment
          (ListStyleAssembly). Root cause of #71 — this RPC was never fetched, so the section
          was structurally impossible to render regardless of what this component did. */}
      {has(activeAssembly) && b('sew') && (
        <Sheet title='assembly — on-garment items'>
          {/* Как у размерной таблицы выше: сборка живёт в ListStyleAssembly и в снапшот релиза не
              попадает — лист тетради «пошив» обязан пометить себя сам. */}
          {printScope.revision.source === 'release' && (
            <p className='mb-1 text-nano uppercase text-labelColor'>
              live data — on-garment assembly is not part of the revision snapshot and is printed as
              of today
            </p>
          )}
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={TH}>component</th>
                <th className={TH}>type</th>
                <th className={TH}>size</th>
                <th className={`${TH} text-right`}>qty</th>
                <th className={TH}>position</th>
                <th className={TH}>print note</th>
              </tr>
            </thead>
            <tbody>
              {activeAssembly.map((a, i) => (
                <tr key={a.id ?? i} className='break-inside-avoid'>
                  <td className={TD}>
                    <div className='font-medium'>
                      {a.componentName || `#${a.componentTechCardId}`}
                    </div>
                    {/* Same rule as the assembly tile: a per-colour component has no single
                        destination, so the pack reports the count rather than one bucket. */}
                    {(a.outputVariantCount ?? 0) > 0 ? (
                      <div className='text-labelColor'>
                        → {a.outputVariantCount} {a.outputVariantCount === 1 ? 'colour' : 'colours'}
                      </div>
                    ) : (
                      a.outputMaterialName && (
                        <div className='text-labelColor'>→ {a.outputMaterialName}</div>
                      )
                    )}
                  </td>
                  <td className={TD}>{auxSubtypeLabel(a.componentAuxSubtype) || '—'}</td>
                  <td className={TD}>{a.sizeId ? sizeName(a.sizeId) : 'all sizes'}</td>
                  <td className={`${TD} text-right`}>{dec(a.qty) || '—'}</td>
                  <td className={TD}>{a.positionNote || '—'}</td>
                  <td className={TD}>{a.printNote || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      )}

      {/* УПАКОВКА — один лист на обе бумаги (print/sheets/packaging.tsx). Раньше описательная
          половина печаталась здесь, а считаемая от тиража — в наряде, двумя вёрстками одного
          предмета. Считаемая часть появляется только при скоупе на партию. */}
      {b('qc') && tc.packaging && (
        <PackagingSheet title='packaging' packaging={tc.packaging} plannedTotal={batchTotal} />
      )}

      {/* COSTING — только внутренний профиль. Бумага профиля `factory` уезжает внешнему
          подрядчику, и себестоимость ему не адресована: до скоупа этот лист печатался в том же
          документе, который отдают на фабрику. */}
      {tc.costing && moneyAllowed(printScope) && b('internal') && (
        <Sheet title='costing'>
          <div className='grid grid-cols-2 gap-x-8'>
            <div>
              <KV k='cmt' v={dec(tc.costing.cmtCost)} />
              <KV k='logistics' v={dec(tc.costing.logisticsCost)} />
              <KV k='overhead' v={dec(tc.costing.overheadCost)} />
              <KV k='defect %' v={dec(tc.costing.defectPercent)} />
            </div>
            <div>
              <KV k='materials / unit (primary cw)' v={dec(tc.costing.materialsPerUnit)} />
              <KV k='unit cost' v={dec(tc.costing.unitCost)} />
              {/* No «order qty» / «order cost» on paper. They were the card's typical calculation
                  size run and unit cost × that run; the run is gone, so printing them would put a
                  zero-priced batch on a sheet a workshop reads as an order. The batch figures are
                  printed by the run pack (наряд на партию), from the run's own plan lines. */}
              <KV k='total SAM (min)' v={dec(tc.costing.totalSam)} />
            </div>
          </div>

          {/* per-colourway material cost */}
          {has(tc.costing.colorwayCosts) && (
            <table className='mt-3 w-full border-collapse text-micro'>
              <thead>
                <tr>
                  <th className={TH}>colourway</th>
                  <th className={`${TH} text-right`}>materials / unit</th>
                  <th className={`${TH} text-right`}>unit cost</th>
                </tr>
              </thead>
              <tbody>
                {(tc.costing.colorwayCosts ?? [])
                  .filter(
                    // Только при скоупе: без него печатаем всё, как раньше, включая строки с
                    // неразрешимым id.
                    (cc) =>
                      !printScope.colorway ||
                      wireInt(cc.colorwayId) === wireInt(printScope.colorway.colorwayId),
                  )
                  .map((cc, i) => {
                    // colorway_id is a real FK (product id), not a positional index into
                    // `colorways` — resolve by id, not by array offset.
                    const cw = colorways.find(
                      (c) => wireInt(c.colorwayId) === wireInt(cc.colorwayId),
                    );
                    return (
                      <tr key={i} className='break-inside-avoid'>
                        <td className={TD}>
                          {cw ? colorwayLabel(cw) : `#${cc.colorwayId ?? '—'}`}
                        </td>
                        <td className={`${TD} whitespace-nowrap text-right`}>
                          {dec(cc.materialsPerUnit) || '—'}
                          {cc.hasUnconvertedCurrencies ? ' ⚠' : ''}
                        </td>
                        <td className={`${TD} whitespace-nowrap text-right`}>
                          {dec(cc.unitCost) || '—'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}

          {/* The sheet's closing total is the UNIT cost now that «order cost» is gone, so it
              takes the heavy 2px rule that used to close the sheet under the batch figure. */}
          <div className='mt-2 flex items-center justify-between border-t-2 border-black pt-1 text-sm'>
            <span className='font-bold uppercase'>unit cost</span>
            <span className='font-bold'>
              {dec(tc.costing.unitCost) || '—'} {tc.costing.currency ?? ''}
            </span>
          </div>
          {tc.costing.hasUnconvertedCurrencies && (
            <p className='mt-1 text-micro text-labelColor'>
              ⚠ contains unconverted currencies — totals are per-currency, not summed
            </p>
          )}
        </Sheet>
      )}

      {/* ОТКРЫТЫЕ ВОПРОСЫ. На бумагу идут только те, что ещё открыты: закрытый вопрос на листе
          цеха читается как задача, а не как история, и его начинают решать заново. Колонка
          «resolution» вместе с ними уходит — у открытого вопроса её нет по определению. */}
      {has(printedIssues) && b('sew') && (
        <Sheet title={issuesArchive ? 'issues' : 'open issues'}>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={TH}>severity</th>
                {issuesArchive && <th className={TH}>status</th>}
                <th className={TH}>ref</th>
                <th className={TH}>description</th>
                {issuesArchive && <th className={TH}>resolution</th>}
              </tr>
            </thead>
            <tbody>
              {printedIssues.map((iss, i) => {
                // Ссылка issue→операция хрупкая: клиент перенумеровывает шаги при перестановке, а
                // AI-регенерация осиротляет ссылки все разом. Потерянная ссылка обязана называться
                // вслух — «op 40», которого в списке нет, отправляет швею искать несуществующий шаг.
                const opNo = wireInt(iss.operationNumber);
                const opLost =
                  opNo > 0 &&
                  !(tc.operations ?? []).some((o) => wireInt(o.operationNumber) === opNo);
                return (
                  <tr key={i} className='break-inside-avoid'>
                    <td className={TD}>{issueSevL[iss.severity ?? ''] ?? '—'}</td>
                    {issuesArchive && (
                      <td className={TD}>{issueStatusL[iss.status ?? ''] ?? '—'}</td>
                    )}
                    <td className={TD}>
                      {[
                        opNo ? `op ${opNo}${opLost ? ' — link lost' : ''}` : '',
                        iss.calloutNumber ? `callout ${iss.calloutNumber}` : '',
                      ]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </td>
                    <td className={TD}>{iss.description || '—'}</td>
                    {issuesArchive && <td className={TD}>{iss.resolutionNote || '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Sheet>
      )}

      {/* УХОД — отдельным листом. До этого символы ухода печатались ТОЛЬКО внутри CARE-этикетки,
          то есть лишь когда их продублировали в её содержимое: карточный факт ухода
          (care_entries) на бумагу не попадал вовсе. Порядок — канонический порядок словаря, а не
          порядок записей карты: на вшивной этикетке символы идут стирка → отбеливание → сушка →
          глажка → химчистка, и бумага обязана называть их в том же порядке. */}
      {has(careEntries) && b('qc') && (
        <Sheet title='care'>
          <div className='flex flex-wrap gap-3'>
            {careEntries.map((e, i) => {
              const code = (e.code ?? '').trim();
              const voc = careVocabulary.byCode[code];
              // Локальный фолбэк артворка: пустой словарь на бэкенде не должен превращать лист в
              // столбик кодов — символ узнают глазами, код не узнаёт никто.
              const img = voc?.img ?? CARE_ARTWORK[code];
              return (
                <div key={i} className='flex w-24 break-inside-avoid flex-col items-center gap-1'>
                  {img ? (
                    <img src={img} alt={e.name ?? code} className='h-8 w-8' />
                  ) : (
                    <span className='text-control font-bold'>{code}</span>
                  )}
                  <span className='text-center text-nano uppercase leading-tight'>
                    {e.name || voc?.name || code}
                  </span>
                </div>
              );
            })}
          </div>
        </Sheet>
      )}

      {/* ЛИСТ ПРИЁМКИ. Единственная бумага комплекта, которая НЕ несёт данных, — её заполняют
          от руки в цеху. Данных приёмки здесь нет намеренно: ListProductionRunCutReceipts
          отвечает на «что уже сдано», а этот лист существует ровно для того, чтобы сдавать. */}
      {b('qc') && printScope.run && sizeIds.length > 0 && (
        <Sheet title='acceptance sheet'>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={TH}>size</th>
                <th className={`${TH} text-center`}>planned</th>
                <th className={`${TH} text-center`}>cut</th>
                <th className={`${TH} text-center`}>sewn</th>
                <th className={`${TH} text-center`}>accepted</th>
                <th className={`${TH} text-center`}>defects</th>
                <th className={TH}>signature / date</th>
              </tr>
            </thead>
            <tbody>
              {sizeIds.map((sizeId) => (
                <tr key={sizeId} className='break-inside-avoid'>
                  <td className={`${TD} font-semibold`}>{sizeName(sizeId)}</td>
                  <td className={`${TD} text-center`}>
                    {runSizeQty.find((r) => r.sizeId === sizeId)?.qty ?? '—'}
                  </td>
                  {/* Пустые клетки ростом под руку: ниже 8 мм в них не пишут, а дописывают
                      сбоку — и лист перестаёт быть таблицей. */}
                  <td className={`${TD} h-8`} />
                  <td className={`${TD} h-8`} />
                  <td className={`${TD} h-8`} />
                  <td className={`${TD} h-8`} />
                  <td className={`${TD} h-8`} />
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      )}

      {/* SIGN-OFFS */}
      {has(tc.signoffs) && b('qc') && (
        <Sheet title='sign-off'>
          <table className='w-full border-collapse text-micro'>
            <thead>
              <tr>
                <th className={TH}>section</th>
                <th className={TH}>state</th>
                <th className={TH}>still valid?</th>
                <th className={TH}>signed by</th>
                <th className={TH}>date</th>
                <th className={TH}>note</th>
              </tr>
            </thead>
            <tbody>
              {(tc.signoffs ?? []).map((s, i) => {
                // СВЕРКА ПОДПИСИ С СОДЕРЖИМЫМ. Оба конца лежат на карте: подпись хранит digest
                // секции на момент подписания, карта — её digest сейчас. До этого печаталось
                // только слово «approved», и секция, правленная ПОСЛЕ подписи, выглядела на
                // бумаге ровно как подписанная.
                // sectionDigests живут на ОБЁРТКЕ карты (common_TechCard), а не на insert:
                // это read-only проекция сервера, а не поле, которое кто-то редактирует.
                const live = (techCard.sectionDigests ?? []).find(
                  (d) => d.section === s.section,
                )?.digest;
                const signed = s.signedDigest?.trim();
                const validity = !signed
                  ? '—'
                  : !live
                    ? '—'
                    : signed === live
                      ? 'yes'
                      : 'EDITED AFTER SIGN-OFF';
                return (
                  <tr key={i} className='break-inside-avoid'>
                    <td className={TD}>{signoffSectionL[s.section ?? ''] ?? '—'}</td>
                    <td className={TD}>{signoffStateL[s.state ?? ''] ?? '—'}</td>
                    <td className={`${TD} ${validity.startsWith('EDITED') ? 'font-bold' : ''}`}>
                      {validity}
                    </td>
                    <td className={TD}>{s.signedBy || '—'}</td>
                    <td className={TD}>{formatTechCardDate(s.signedAt)}</td>
                    <td className={TD}>{s.note || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* ГРАНИЦЫ ПОДПИСИ, названные вслух. Хеши секций покрывают не всю карту: выкройки и их
              привязки, рецепты колорвеев (включая пины артикулов), маркеры и нормы, размерная
              таблица и уход в них не входят. Пока это так, «подписано» на бумаге не означает
              «лекала и рецепт те же» — и умолчать об этом значит дать подписи больше веса, чем
              она несёт. */}
          <p className='mt-2 text-nano text-labelColor'>
            a sign-off covers the contents of the listed sections only; patterns and their bindings,
            colourway recipes, markers and norms, the size chart and care are not hashed
          </p>
        </Sheet>
      )}

      <footer className='mt-6 border-t border-borderColor pt-2 text-nano uppercase tracking-wide text-labelColor'>
        {(tc.brand || paper.name) && <>{tc.brand || paper.name} · </>}
        {tc.styleNumber || ''} · {tc.name || ''} · generated{' '}
        {formatTechCardDate(techCard.updatedAt)}
      </footer>
    </div>
  );
}
