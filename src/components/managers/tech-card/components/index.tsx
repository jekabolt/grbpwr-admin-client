import commands from './commands.module.css';
import { CardValue } from './card-value';
import { wsLocal } from 'lib/workspace/storage';
{
  /* «concept & construction description» ПЕРЕЕХАЛ В STUDIO ЦЕЛИКОМ.
                  Он ушёл туда не ради симметрии с прототипом, а потому что там из выносок карточки
                  выводятся строки описания — то есть там единственное место, где пометка на эскизе
                  превращается в текст для фабрики. Держать здесь второй набор тех же полей значило
                  бы два `register` на одно имя формы: значение одно, а на экране два поля, из
                  которых одно молча отстаёт. Редактор аспектов уехал вместе с ними и передаётся
                  в студию узлом — печатный порядок concept → aspects → notes сохранён. */
}

import { usePaperBrand } from 'lib/workspace/paper-brand-context';
import { fusingBaseResolver, hasUnsavedFusingKeys } from 'lib/grade-map/fusing-base-store';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import {
  common_AdminColorwayRef,
  common_AuxMadeBy,
  common_TechCard,
  common_TechCardInsert,
} from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import {
  techCardKeys,
  useCreateTechCard,
  useExitTechCardGuide,
  useTechCardReadiness,
  useUpdateTechCard,
} from 'components/managers/tech-cards/components/useTechCardQuery';
import {
  formatTechCardDate,
  techCardErrorMessage,
} from 'components/managers/tech-cards/components/utils';
import { techCardStageOptions } from 'constants/filter';
import { ROUTES, SECTION } from 'constants/routes';
import {
  applyServerFieldErrors,
  errorRootKey,
  extractFieldViolations,
  flattenFieldErrors,
  revealField,
  transportRefusal,
} from 'utils/field-errors';
import { foldRefusalOf } from './assembly-folds/fold-step';
import { notify, updateNotify } from 'lib/stores/store';
import type { NotifyInput, NotifySev } from 'lib/stores/store-types';
import { firstMarkedOperation, type CardOperation } from 'lib/dxf-reconcile';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useForm, useWatch, type FieldErrors, type UseFormReturn } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckboxCommon,
  BackLink,
  Button,
  Pill,
  Section,
  SectionStack,
  HeaderNext,
  GroupLabel,
  Row,
  CalloutBox,
  ConfirmationModal,
  Text,
  Form,
  useDoneFlash,
} from 'ui';
import { TechCardImportBanner } from '../import/import-banner';
import { ReleaseBlocker, ReleaseBlockersModal } from './release-blockers-modal';
import { BomField } from './bom-field';
import { ColorwayRecipes } from './colorway-recipe';
import { LabDipTab } from './lab-dip-tab';
import { AssemblyTableTab } from './assembly-table-tab';
import { CostEstimateField } from './cost-estimate-field';
import { CostingField } from './costing-field';
import { DetailsEditor } from './details-editor';
import { IssuesField } from './issues-field';
import { AssemblyField } from './assembly-field';
import {
  GuardedPieceRenameContext,
  verifyGuardedSavedPieceRenameAttachment,
  writeGuardedSavedPieceRename,
  type GuardedSavedPieceRename,
} from './guarded-piece-rename';
import {
  GuardedPieceJoinContext,
  writeGuardedSavedPieceJoin,
  type SaveJoin,
} from './guarded-piece-join';
import { LabelsBlock, PackagingBlock } from './labels-blocks';
import { StyleProjects } from './style-projects';
import { TechCardTasksPanel } from './tech-card-tasks-panel';
import { activeVariantCount, Makes, seedColourVariants } from './output-variants-field';
import { isBoughtAux, makesMaterialId } from './aux-card';
import { PatternsField } from './patterns-field';
import { MarkersSection } from './nesting/markers-section';
import { DevExpensesField } from './dev-expenses-field';
import { ReleasesField } from './releases-field';
import { RevisionsField } from './revisions-field';
import { SignoffsField } from './signoffs-field';
import { useEditHistory } from 'components/managers/tech-card/annotation/history';
import { gateTechCardPayload, isDesignOnlyMediaKind } from './design/payload-gate';
import { useDesignBand } from './design/use-design-band';
import { newCardAddBusyProps } from './new-card-add-state';
import { CardDetails } from './design/card-details';
import { ArtifactsTab, StudioTab } from './design/studio-tab';
import {
  TechCardFormData,
  mapFormToTechCardInsert,
  mapTechCardToForm,
  operationWriteOrder,
  techCardDefaultData,
  techCardSchema,
  toPurposeEnum,
  wireInt,
} from './schema';
import { useProductionRuns } from 'components/managers/production-runs/components/useProductionRuns';
import { ProductionTab } from './production-tab';
import { SamplesTab } from './samples-tab';
import { BaseModelFields } from './header-meta-fields';
import { SizeIdsField } from './size-ids-field';
import { SizeChartField } from './size-chart-field';
import { BuiltRibbonsProvider } from './composition-label/built-ribbons-context';
import { CompositionLabelBlock } from './composition-label/composition-label-block';
import { StyleFactsField } from './style-facts-field';
import { STYLE_FACT_KEYS } from './tech-card-options';
import { createReady } from './create-ready';
import { parseSeasonToSku } from './season-util';
import { TechCardFittings } from './tech-card-fittings';
import {
  acceptOperationDrops,
  auditOperationPresence,
  carryManagedStepKeys,
  contradictsScreen,
  hasPresenceLoss,
  mergeOperationsAfterSave,
  type PresenceAudit,
} from './operations-presence';
import { fusingOverrideText, fusingSaveOverrides } from './fusing-override';
import { PresenceLossBanner, VersionSkewBanner, type VersionSkew } from './save-audit-banners';
import { useTechCardStagingRequired, type CommitOutcome } from './useTechCardStaging';
import { fuseOwed } from './card-owed';
import { useSeamsStore } from './assembly-seams/seams-store';
import { linksByOperation } from './assembly-seams/seam-change-plan';
import { NOT_SAVED } from './assembly-seams/seam-change';
import {
  adoptStepLinks,
  baseAfterSeamChange,
  registerSeamFormBridge,
  seamFlushAnswer,
  stepNumberOf,
  seamStepsAgreeOf,
  type SeamDoorOpts,
  type SeamFormBridge,
} from './assembly-seams/seam-form-bridge';
import { dropTopstitchMeasured } from './topstitch-lines';
import {
  FUSING_SHEETS_KEY,
  fusingSheetsChange,
  fusingSignature,
  hasFusedPiece,
} from './nesting/fusing-sheets-stage';
import {
  AutosaveContext,
  flushRefusalSentence,
  type AutosaveApi,
} from './design/autosave-contract';
import {
  bodyWorkOf,
  deepEqual,
  failureClassOf,
  failureClassOfError,
  failureFields,
  failureFieldsOf,
  failureStatus,
  formOnTheWire,
  onlyVersionMoved,
  serverSentenceOf,
  settleFormAfterSave,
  useTechCardAutosaveController,
  watchOwnFailure,
  type GestureProps,
  type OwnFailure,
  type SaveMode,
  type SaveOutcome,
  type SaveResult,
} from './useTechCardAutosave';
import { CONVERT_WAIT_MS, convertVerdict, waitForTheWrite, type ConvertWait } from './convert-wait';
import { SaveFailureLine } from './save-failure-line';
import { SaveStatusChip } from './save-status-chip';
import {
  UndoHistoryProvider,
  useTechCardUndoHistory,
  type UndoHistoryApi,
  type UndoHistoryCaptureProps,
} from './undo-history';
import { historyArrayIdentityChanged } from './undo-history-core';
import { consumeReuploadSnapshot, peekReuploadSnapshot } from './nesting/reupload-session';
import {
  decideAutoStage,
  resolveNextStep,
  StageProgress,
  stageLabel,
  type FormErrorRow,
} from './stage-progress';
import {
  TECH_CARD_FOLDED_TABS,
  TECH_CARD_TAB_GROUPS,
  TECH_CARD_TABS,
  type TechCardTabId,
} from './tech-card-tabs';

// U-2 / C-5: the fit select and its `FIT_OPTIONS` import left this file with the classification FKs
// — they render in GENERAL INFORMATION on CONSTRUCTION now (construction-general-info.tsx, which
// takes the same exported copy from `design/render/model.ts`).

const TABS = TECH_CARD_TABS;
type TabId = TechCardTabId;
const TAB_GROUPS = TECH_CARD_TAB_GROUPS;
const FOLDED_TABS = TECH_CARD_FOLDED_TABS;

// Maps a form-error root key to the tab that owns it; unmapped keys are header fields.
const ERROR_TAB: Record<string, TabId> = {
  // All three moved with the surface that renders them: the moodboard grid, the technical sketch
  // grid and every callout on either of them now live on STUDIO. A row left pointing at a retired
  // tab does not fall back quietly — it routes the failed save to a tab the rail no longer draws,
  // and the toast then names a field nobody can see.
  moodboardMedia: 'studio',
  // `technicalMedia` ВЕДЁТ В `artifacts`, А НЕ В `studio` — потому что отказ обязан приводить туда,
  // где его можно ИСПРАВИТЬ. Список плит перечислен и правится на ARTIFACTS: там его открепляют,
  // там же открывается редактор указаний. Студия этот список не пишет вовсе — её верстак работает
  // со слотами полосы, а в документ они попадают минтом.
  technicalMedia: 'artifacts',
  callouts: 'studio',
  patterns: 'patterns',
  // The size range moved to its own SIZES tab (spec band), with the measurement chart.
  sizeIds: 'sizes',
  bomItems: 'bom',
  cutStrips: 'studio',
  // Cut pieces (and their DXF block aliases) render on PATTERNS. A `pieces.N.*` violation routed
  // anywhere else raises a toast naming a field nobody can see.
  pieces: 'patterns',
  pieceDxfAliases: 'patterns',
  details: 'studio',
  construction: 'assembly-order',
  // A CARD-level field (it deliberately does not live inside `construction` — see schema.ts), but it
  // RENDERS on the construction tab next to the free-text seam-allowance note it disambiguates.
  // Without this row it would fall through to the header default and the toast would name a field
  // that tab does not contain.
  requiredSeamAllowanceMm: 'assembly-order',
  // C-5 (круг 19) → ⚠ ИСПРАВЛЕНО В КРУГЕ 20. Эти четыре строки указывали на `construction` и после
  // круга 20 стали ЛОЖЬЮ — ровно тем видом лжи, от которого предостерегает комментарий выше:
  // нарушение сервера приводило на вкладку, которая этого поля больше не показывает.
  //   · `fit` и `categoryId` живут в GENERAL INFORMATION (`construction-general-info.tsx`), а он
  //     смонтирован РОВНО ОДИН раз — `design/studio-tab.tsx:290`. Значит вкладка — STUDIO.
  //   · `baseModelId` и `baseSampleSizeId` ушли в СВОЙ блок шапки (B-27, `BaseModelFields` ниже в
  //     этом же файле), а шапка с Ф1 уезжает слотом `cardDetails` в `StudioTab`, который смонтирован
  //     ТОЛЬКО при `activeTab === 'studio'` (до Ф1 — `<SectionStack hidden={activeTab !== 'studio'}>`,
  //     тот же ответ). Значит `studio` здесь не «сойдёт любая», а
  //     единственное верное значение, ровно как и у первых двух. Строки оставлены, а не удалены:
  //     молчаливое падение в фолбэк выглядело бы как «про эти поля никто не думал».
  //     ⚠ ЗДЕСЬ РАНЬШЕ СТОЯЛ ЛОЖНЫЙ ДОВОД: «шапка стоит вне условия вкладки, поэтому годится
  //     любая». Значение он давал правильное СЛУЧАЙНО, и следующий переезд шапки на нём бы и
  //     сломался. Довод, который приводит к верному ответу по неверной причине, опаснее явной
  //     ошибки: его не проверяют.
  // Урок на следующий переезд: ERROR_TAB обязан обходиться вместе с монтажами, иначе он тихо
  // протухает — сломать его нельзя ни типом, ни сборкой, он врёт только в тосте у пользователя.
  fit: 'studio',
  categoryId: 'studio',
  baseModelId: 'studio',
  baseSampleSizeId: 'studio',
  operations: 'assembly-order',
  labels: 'labels',
  packaging: 'labels',
  careLabel: 'labels',
  garmentLabels: 'labels',
  packagingItems: 'labels',
  costing: 'costing',
  issues: 'issues',
  signoffs: 'signoff',
  revisions: 'history',
};

// Where each server release requirement (GetTechCardReadiness `key`) is fixed. The backend names and
// judges the condition; which tab clears it is this admin's navigation and cannot come over the
// wire. An unmapped key falls back to the header tab — a requirement added server-side later is
// still shown and still leads somewhere, rather than being silently dropped from the gate.
//
// Walked key by key when STUDIO/ARTIFACTS replaced moodboard/sketch: not one row here pointed at
// either of them, so the map is unchanged. Recorded rather than left implicit — the next tab move
// has to walk this map too, and «nothing to do» is only worth knowing if someone checked.
//
// Волна 25.09 (G2): `costing_computes` и `construction_graph` сюда не доходили и падали в фолбэк
// `studio` — блокер «себестоимость не считается» вёл на доску настроения. Теперь каждый ведёт туда,
// где его чинят.
const RELEASE_BLOCKER_TAB: Record<string, TabId> = {
  style_number: 'studio',
  size_range: 'sizes',
  bom_fabric: 'bom',
  bom_linked: 'bom',
  costing: 'costing',
  costing_computes: 'costing',
  construction_graph: 'assembly-order',
  colorway_linked: 'colorways',
  lab_dip: 'colorways',
  signoffs: 'signoff',
};

// Tabs whose first block is drawn here: their `→ next:` sits in that block's header slot.
const TAB_NEXT_IN_HEADER = new Set<TabId>(['sizes', 'patterns', 'costing']);

const RELEASED = 'TECH_CARD_APPROVAL_STATE_RELEASED';
const DRAFT = 'TECH_CARD_APPROVAL_STATE_DRAFT';
const SIGNOFF_APPROVED = 'TECH_CARD_SIGNOFF_STATE_APPROVED';

/**
 * АВТО-СТЕЙДЖ (D-14, волна 25.09). Одна константа, которой он выключается целиком: селекта стейджа
 * больше нет, и `false` здесь оставляет стейдж там, где он сохранён, — до следующей волны.
 */
const AUTO_STAGE = true;
/** D-14': каскад не длиннее пяти шагов за жизнь страницы (IDEA → PROD — ровно пять). */
const AUTO_STAGE_MAX_STEPS = 5;

/** What one write of the card did (see writeTechCard). */
type WriteResult = {
  bodySaved: boolean;
  ok: boolean;
  outcome: SaveOutcome;
  message?: string;
} & Pick<SaveResult, 'failure' | 'refusalMessage'>; // D-66′: what a failure was, and the server's words

/**
 * What a read of the card means for this page (M-3): `same` — nothing newer than the card it stands on;
 * `adopted` — the version moved and the body did not (a panel, a roll-up); `rebased` — another editor
 * moved the body and this form, pristine, now stands on theirs; `conflict` — they moved it under this
 * page's unsaved work.
 */
type ReadVerdict = 'same' | 'adopted' | 'rebased' | 'conflict';

/**
 * A deep copy of the form values, or null when the values cannot be cloned (then the caller skips
 * whatever needed the copy — never a reason to fail a save). RHF writes nested values IN PLACE, so
 * «what the form held at time T» needs a real copy, not `getValues()`'s shallow one.
 */
function cloneFormValues(v: TechCardFormData): TechCardFormData | null {
  try {
    return structuredClone(v);
  } catch {
    return null;
  }
}

/**
 * D-63 (27.09, O-64): the card keeps no local drafts. What the draft journal of earlier builds left in
 * this browser — every key under its prefix: the v2 slots with their «beside», «session» and «earlier»
 * slots, and the pre-v2 ones — goes on the first open of a card, without a word. (The CONSTRUCTION
 * DRAFT's own keys, `plm.techcard.drafted.*` / `…dismissed.*`, are another thing and stay.)
 */
const LOCAL_DRAFT_PREFIX = 'plm.techcard.draft.';
let localDraftsForgotten = false;
function forgetLocalDrafts() {
  if (localDraftsForgotten) return;
  localDraftsForgotten = true;
  try {
    const stale = wsLocal.keys(LOCAL_DRAFT_PREFIX);
    stale.forEach((key) => wsLocal.removeItem(key));
  } catch {
    /* a private window or blocked storage — nothing to forget, nothing to break */
  }
}

/** M-02: what the quiet check found, one row per field (a field can fail several rules at once). */
function quietIssues(error: {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}): Array<{ path: string; message: string }> {
  const byPath = new Map<string, { path: string; message: string }>();
  for (const i of error.issues) {
    const path = i.path.map(String).join('.');
    if (!byPath.has(path)) byPath.set(path, { path, message: i.message });
  }
  return [...byPath.values()];
}

/**
 * The page's two providers as ONE element: the form, and the one autosave the header chip and the
 * studio's organs share (design/autosave-contract.ts). One element on purpose: nesting a second
 * provider inline would re-indent the ~900 lines of the page body for no change in behaviour.
 */
function FormWithAutosave({
  form,
  autosave,
  gestures,
  undoHistory,
  historyCapture,
  guardedPieceRename,
  guardedPieceJoin,
  children,
}: {
  form: UseFormReturn<TechCardFormData>;
  autosave: AutosaveApi;
  /** m5: the operator's gestures, heard on the page's own root (portals of the page included). */
  gestures: GestureProps;
  undoHistory: UndoHistoryApi;
  historyCapture: UndoHistoryCaptureProps;
  guardedPieceJoin: SaveJoin | null;
  guardedPieceRename: React.ContextType<typeof GuardedPieceRenameContext>;
  children: React.ReactNode;
}) {
  return (
    <Form {...form}>
      <AutosaveContext.Provider value={autosave}>
        <UndoHistoryProvider value={undoHistory}>
          {/* `contents`: an element for the capture handlers, no box — the page's layout is unchanged. */}
          <div
            className={`contents ${commands.editor}`}
            data-tech-card-history-root=''
            onBlurCapture={historyCapture.onBlurCapture}
            onChangeCapture={(event) => {
              gestures.onChangeCapture(event);
              historyCapture.onChangeCapture(event);
            }}
            onClickCapture={historyCapture.onClickCapture}
            onCutCapture={(event) => {
              gestures.onCutCapture(event);
              historyCapture.onCutCapture(event);
            }}
            onDropCapture={(event) => {
              gestures.onDropCapture(event);
              historyCapture.onDropCapture(event);
            }}
            onFocusCapture={historyCapture.onFocusCapture}
            onInputCapture={(event) => {
              gestures.onInputCapture(event);
              historyCapture.onInputCapture(event);
            }}
            onKeyDownCapture={(event) => {
              gestures.onKeyDownCapture(event);
              historyCapture.onKeyDownCapture(event);
            }}
            onKeyUpCapture={historyCapture.onKeyUpCapture}
            onPasteCapture={(event) => {
              gestures.onPasteCapture(event);
              historyCapture.onPasteCapture(event);
            }}
            onPointerDownCapture={(event) => {
              gestures.onPointerDownCapture(event);
              historyCapture.onPointerDownCapture(event);
            }}
            onPointerUpCapture={historyCapture.onPointerUpCapture}
          >
            <GuardedPieceRenameContext.Provider value={guardedPieceRename}>
              <GuardedPieceJoinContext.Provider value={guardedPieceJoin}>
                {children}
              </GuardedPieceJoinContext.Provider>
            </GuardedPieceRenameContext.Provider>
          </div>
        </UndoHistoryProvider>
      </AutosaveContext.Provider>
    </Form>
  );
}

function UndoRedoControls({ history }: { history: UndoHistoryApi }) {
  const undoTitle = history.undoLabel ? `undo ${history.undoLabel}` : 'undo';
  const redoTitle = history.redoLabel ? `redo ${history.redoLabel}` : 'redo';
  return (
    <div className='flex items-center gap-2'>
      <Button
        type='button'
        variant='underline'
        size='xs'
        disabled={!history.canUndo}
        title={undoTitle}
        aria-label={undoTitle}
        onClick={() => void history.undo()}
      >
        undo
      </Button>
      <Button
        type='button'
        variant='underline'
        size='xs'
        disabled={!history.canRedo}
        title={redoTitle}
        aria-label={redoTitle}
        onClick={() => void history.redo()}
      >
        redo
      </Button>
    </div>
  );
}

// Shown on the LABELS & PKG tab for a brand-new (unsaved) card: the assembly bill, packaging recipe
// and dust-bag option are per-style and need a saved card id (their own RPCs, not the main insert),
// so instead of silently hiding them we say so and offer Save — which lands the user right back
// here on the saved card (see doSubmit's create branch).
function PreSavePrompt({
  canWrite,
  saving,
  onSave,
}: {
  canWrite: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  // Secondary, not main: on a new card the header's `add` is the one main action of the screen.
  return (
    <div className='flex items-center gap-2.5'>
      <Text variant='inactive' size='small'>
        save the card first
      </Text>
      {canWrite && (
        <Button type='button' variant='secondary' size='sm' loading={saving} onClick={onSave}>
          save tech card
        </Button>
      )}
    </div>
  );
}

export function TechCardForm({
  isEditMode,
  id,
  techCard,
  onCreated,
}: {
  isEditMode: boolean;
  id?: string;
  techCard?: common_TechCard;
  /**
   * Told the id of a card THIS form created, right before it opens that card's address — so the page
   * keeps this form mounted instead of re-reading it (page.tsx, onboarding S4).
   */
  onCreated?: (id: number) => void;
}) {
  const navigate = useNavigate();
  const createTechCard = useCreateTechCard();
  const exitGuide = useExitTechCardGuide(id ? parseInt(id, 10) : undefined);
  const updateTechCard = useUpdateTechCard();
  const { canWrite, canReadCosting, canWriteCosting } = usePermissions();
  // Одно чтение полосы на страницу: студия и артефакты читают тот же ключ React Query, поэтому
  // лишнего запроса здесь не появляется — только ответ на вопрос «можно ли слать поля полосы».
  const { serverSpeaks: bandAnswered } = useDesignBand(
    id ? parseInt(id, 10) || undefined : undefined,
  );
  // И ЕЩЁ ОДИН СВИДЕТЕЛЬ, БЕЗ КОТОРОГО ГЕЙТ ТЕРЯЕТ ДАННЫЕ В ОКНЕ ЗАГРУЗКИ.
  //
  // `serverSpeaks` ложен, пока чтение полосы ещё идёт. Сохранение в это окно прошло бы через ветку
  // «сервер не знает полосу», а она не только снимает `mood_note` — она СВОРАЧИВАЕТ новые виды
  // медиа к старым. То есть живая карточка на бете, сохранённая через две секунды после открытия,
  // потеряла бы вид своих картинок молча.
  //
  // Ответ берётся не из тайминга, а из самой карточки: если сервер уже отдал нам поле полосы, этот
  // сервер про полосу знает — свидетельство, а не догадка. Карточке без единого такого факта
  // терять нечего, и для неё окно загрузки безвредно.
  const cardCarriesDesignFacts = useMemo(() => {
    // Читается через ту же форму записи, что и `mapTechCardToForm`: на проводе оба списка живут
    // на `TechCardInsert`, а прочитанная карточка отдаётся той же формой. Каст здесь — тот же
    // приём, которым `splitSketchMedia` достаёт легаси-список.
    const tc = techCard?.techCard as (common_TechCardInsert & { moodNote?: string }) | undefined;
    if (!tc) return false;
    if ((tc.moodNote ?? '').trim()) return true;
    const media = [...(tc.moodboardMedia ?? []), ...(tc.technicalMedia ?? [])];
    return media.some((m) => isDesignOnlyMediaKind(m?.kind));
  }, [techCard]);
  const designBandSpeaks = bandAnswered || cardCarriesDesignFacts;
  const queryClient = useQueryClient();
  // Sub-panels stage their mutation here instead of firing it; the header's one save commits the
  // card body and then this queue (phase 19).
  const staging = useTechCardStagingRequired();
  // A partial failure is a fact about a save that already half-happened, so it stays on screen
  // until the next save rather than passing through a toast.
  const [stagingError, setStagingError] = useState<string | null>(null);
  // A save refused on the form itself (validation, a server 4xx) of a card with no autosave line:
  // one callout over the form, the fields go red. Stays until the next attempt.
  const [formError, setFormError] = useState<string | null>(null);
  // РАСХОЖДЕНИЕ ВЕРСИЙ (Ф5): сервер не узнал того, что видно на экране. Это не ошибка поля и не
  // ошибка человека, поэтому живёт баннером, а не краснотой у контрола.
  const [versionSkew, setVersionSkew] = useState<VersionSkew | null>(null);
  // АУДИТ ПРИСУТСТВИЯ (Ф7): сохранение прошло, а часть отправленных фактов не вернулась. Держится
  // на странице как `stagingError` — это факт о записи, и он требует решения, а не уведомления.
  const [presenceLoss, setPresenceLoss] = useState<PresenceAudit | null>(null);

  const numId = id ? parseInt(id, 10) : undefined;
  // The card's name in a toast and the inbox: its style number, else its id.
  const cardSubject = () => {
    const code = String(form.getValues('styleNumber') ?? '').trim();
    return `TECH CARD ${code || numId || ''}`.trim();
  };
  // A failure of this card: always into the inbox; a toast only when nothing on the page says it
  // (the conflict modal, a banner, the autosave chip and its failure line).
  const reportFailure = (
    n: Omit<NotifyInput, 'subject' | 'sev'> & { sev?: NotifySev },
    onPage: boolean,
  ) => notify({ sev: 'error', subject: cardSubject(), ...n }, { toast: !onPage });

  // URL-driven state. ?stage=… seeds a freshly-created card's stage ([new idea] → IDEA); ?tab=…
  // and ?sample=/?fits= make the open section / sample / fittings-filter deep-linkable (R-1).
  // Both params are validated — a mistyped shared link must not seed a garbage enum into the
  // form (the backend would 400 with no field pointer) or park the page on a blank tab.
  const [params, setParams] = useSearchParams();
  const stageParam = params.get('stage');
  // ═══ CREATE NEW — THE GUIDED CREATE (onboarding S4, owner Q1/Q4) ═══════════════════════════════
  // A card opened from the list's CREATE NEW (`?guided=1`) is created the moment its four fields are
  // filled (`createReady`), lands on its own address without a remount and walks the studio's guide.
  // Every other new card («new idea», a typed /add-tech-card) keeps its `add` button (A5).
  const guidedCreate = !isEditMode && params.get('guided') === '1';
  // The chip quiz CARD DETAILS opens with on a guided create. Owned here, not in CardDetails, because
  // the studio's step footer (`next · moodboard ›`) must stay away while it is open: the quiz has its
  // own `create`, and a disabled second door under it read as a dead end.
  const [createQuizDone, setCreateQuizDone] = useState(false);
  const createQuizOpen = guidedCreate && !createQuizDone;
  // One key per create session of this mount: a lost answer or a doubled trigger replays the card the
  // first call made instead of minting a second one (CreateTechCard `client_request_id`).
  const clientRequestId = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `tc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  // One server coalescing identity for the life of this mounted edit screen. Every ordinary card
  // PUT from this screen carries it, including retries after a partially-created card.
  const [saveSessionId] = useState(() => crypto.randomUUID());
  // a new card starts with the team's card brand: `grbpwr` for teams OFF and the first team only
  const { cardBrand } = usePaperBrand();
  const initialStage = techCardStageOptions.some((o) => o.value === stageParam)
    ? (stageParam as TechCardFormData['stage'])
    : undefined;

  const form = useForm<TechCardFormData>({
    resolver: zodResolver(techCardSchema),
    defaultValues: techCard
      ? mapTechCardToForm(techCard)
      : initialStage
        ? { ...techCardDefaultData, brand: cardBrand, stage: initialStage }
        : { ...techCardDefaultData, brand: cardBrand },
    mode: 'onSubmit',
  });
  // A fusing key waiting to be written (a re-upload's re-check mark, an «ok») is body work too: it
  // moves no form field, so the form alone would read clean and the save would skip the body.
  const bodyWorkWithFusing = () =>
    bodyWorkOf(form) ||
    (!!numId && hasUnsavedFusingKeys(numId, (base.current.card ?? storedCard())?.techCard?.pieces));

  // NF-07 auxiliary items: an aux card produces a packaging material, links no products, and needs
  // an output material set before its first run. Read HERE, above the tab plumbing, because which
  // tabs exist depends on it — the folded-alias resolution and isTabVisible both branch on isAux.
  const purpose = toPurposeEnum(
    useWatch({ control: form.control, name: 'purpose' }) as string | undefined,
  );
  const isAux = purpose === 'TECH_CARD_PURPOSE_AUXILIARY';
  const auxMadeBy = useWatch({ control: form.control, name: 'auxMadeBy' }) as
    | common_AuxMadeBy
    | undefined;
  const boughtAux = isBoughtAux(purpose, auxMadeBy);

  // Switching tabs drops a stale ?sample= / ?fits=; extra params (a sample to open, a fittings
  // filter) can be set in the same navigation (spine deep links).
  const rawTab = params.get('tab');
  // A folded alias has to resolve to a tab that EXISTS on this card. Both fold targets (costing,
  // patterns) do on every card, including an auxiliary one — ?tab=pieces used to fold onto
  // colorways, which an aux card does not have, and that needed a per-card rewrite here. Since the
  // cut-piece table moved to PATTERNS the alias is unconditional.
  const tabParam = rawTab ? FOLDED_TABS[rawTab] ?? rawTab : rawTab;
  const activeTab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : 'studio';
  // A bookmark or validation jump can select an off-screen tab. Scroll only the
  // rail, leaving the page (and the destination field's focus) untouched.
  const railRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const rail = railRef.current;
    const strip = rail?.firstElementChild as HTMLElement | null;
    const tab = rail?.querySelector('[aria-current="page"]');
    if (!rail || !strip || !tab) return;
    // A clipped label marks more sections. Keep both outermost labels fully opaque at rest.
    const updateEdges = () => {
      const left = strip.scrollLeft > 1;
      const right = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
      strip.style.maskImage =
        left || right
          ? `linear-gradient(to right, ${left ? 'transparent' : 'black'}, black 1rem, black calc(100% - 1rem), ${right ? 'transparent' : 'black'})`
          : '';
    };
    const reveal = () => {
      const current = tab.getBoundingClientRect();
      const bounds = rail.getBoundingClientRect();
      if (current.left < bounds.left || current.right > bounds.right) {
        strip.scrollLeft += current.left - bounds.left - (rail.clientWidth - current.width) / 2;
      }
      if (current.top < bounds.top) rail.scrollTop += current.top - bounds.top;
      else if (current.bottom > bounds.bottom) rail.scrollTop += current.bottom - bounds.bottom;
      updateEdges();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(rail);
    observer.observe(tab);
    strip.addEventListener('scroll', updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      strip.removeEventListener('scroll', updateEdges);
    };
  }, [activeTab]);

  // The PATTERNS block header: PatternsField portals its counts and warnings into it.
  const [patternsHeaderEl, setPatternsHeaderEl] = useState<HTMLSpanElement | null>(null);
  const [bomHeaderEl, setBomHeaderEl] = useState<HTMLSpanElement | null>(null);
  // The STYLE PLAN block header: CostingField portals its calculation problems (`! N`) into it.
  const [costingHeaderEl, setCostingHeaderEl] = useState<HTMLSpanElement | null>(null);
  // Whether this page is still on screen — for the side effects of a write that outlives it (R-13).
  // m6: true from the first render — a child's mount effect runs BEFORE this one, and a tab it asks
  // for on mount must not be dropped as «the page is gone».
  const pageMounted = useRef(true);
  useEffect(() => {
    pageMounted.current = true;
    return () => {
      pageMounted.current = false;
    };
  }, []);
  // R-13: a write that outlives the page (the create's panels, the autosave's unmount flush) must not
  // move the operator: react-router's navigate does not die with the page, and a replace-navigation
  // from here would pull them back to this card — or to a blank create form — from wherever they went.
  const navTo = (id: TabId, extra?: Record<string, string>) => {
    if (!pageMounted.current) return;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('tab', id);
        if (id !== 'samples') p.delete('sample');
        p.delete('fits');
        for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v);
        return p;
      },
      { replace: true },
    );
  };
  const setActiveTab = (id: TabId) => navTo(id);
  /**
   * УСПЕХ ОСТАВЛЯЕТ ФУЛСКРИН ОТКРЫТЫМ, ЛЮБОЙ НЕУСПЕХ ЗАКРЫВАЕТ. Правило одно, и механика его живёт
   * ЗДЕСЬ, а не в фулскрине: об исходе сохранения знает только эта страница.
   *
   * Почему закрывает. Всё, чем отказ объясняется и лечится, стоит ПОД оверлеем: переключение на
   * вкладку с ошибочным полем и его пульс (`revealField`), баннер частично сохранённых панелей,
   * модалка конфликта версий, кнопка «снять разметку узлов» — единственный выход из серверного
   * щита. Оставить фулскрин открытым значит показать тост и спрятать от человека ответ на него.
   * Тост при этом виден в обоих случаях: `--z-toast` (70) выше `--z-modal` (50).
   *
   * Функциональный апдейтер и `replace` — по той же причине, что у `navTo`: снимок параметров в
   * замыкании затирает соседей, а push засоряет Back.
   */
  //
  // R-13: never after the page is gone (see navTo) — react-router 7.2 never resets its activeRef, so
  // its navigate outlives the page.
  const leaveFullscreen = () => {
    if (!pageMounted.current) return;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete('fs');
        return p;
      },
      { replace: true },
    );
  };
  const [conflict, setConflict] = useState(false);
  // ревью mn-5: the conflict decision is PENDING from the moment it opens until «keep mine» answers it
  // (the modal's own close only hides it; the chip shows it again). While it is pending nothing is
  // written — a write that was already on its way to the wire (the check before it awaited) included.
  const conflictOpen = useRef(false);
  const openConflict = () => {
    undoHistory.api.clear();
    conflictOpen.current = true;
    setConflict(true);
  };
  // THE SELLABLE→AUXILIARY SWITCH, CONFIRMED IN ITS DIALOG (NF-07 purpose lock; O-60 / D-59). The dialog
  // opens at the gesture — the purpose field changing — and not at a save: there is no save button to
  // wait for. It answers for the live colourways the switch has to retire first, and cancelling it puts
  // `previousPurpose` back into the form. `data` is the validated payload when an explicit save opened
  // it (⌘S over a switch nobody confirmed yet): «archive & switch» then re-runs exactly the save that
  // was intercepted. Opened at the gesture there is no payload yet — the form is checked on confirm.
  const [convert, setConvert] = useState<{
    data?: TechCardFormData;
    colorways: common_AdminColorwayRef[];
    previousPurpose?: string;
  } | null>(null);
  const [converting, setConverting] = useState(false);
  const [restoringSnapshotId, setRestoringSnapshotId] = useState<number | null>(null);
  const restoreFlight = useRef(false);
  // O-60 r4 (P1-2): THE WAIT before the switch — for a write that was already on the wire when «archive
  // & switch» was pressed. Nothing irreversible has happened yet, so it is cancelable (✕, Esc and «keep
  // sellable» abort it and put the purpose back) and bounded (CONVERT_WAIT_MS). Only the archive loop and
  // the write after it (`converting`) hold the dialog shut.
  const [convertWaiting, setConvertWaiting] = useState(false);
  const convertWait = useRef<AbortController | null>(null);
  // D-66′ (T61 r5): the page leaving ends the wait — the confirm hears `aborted` and archives nothing.
  useEffect(() => {
    const wait = convertWait;
    return () => wait.current?.abort();
  }, []);
  // Said inside the dialog when the wait ran out; the confirm is live again and nothing was archived.
  const [convertRefusal, setConvertRefusal] = useState<string | null>(null);
  // What a half-finished convert left behind. Like stagingError this is a fact about a write that
  // already partly happened, so it stays on screen instead of passing through a toast.
  const [convertReport, setConvertReport] = useState<string | null>(null);
  // 0252: offer to carry the colours over. The colourways being archived ARE the card's colour
  // range, and re-picking them one by one afterwards is the same list typed twice. Opt-out rather
  // than opt-in — the operator who converts a multi-colour style almost always wants the buckets —
  // but it runs strictly AFTER the flip has landed, so a declined or failed flip seeds nothing.
  const [seedColours, setSeedColours] = useState(true);
  // Colourways THIS page archived, which the `techCard` prop does not know about yet. Without it the
  // window between the archive loop and the refetch landing is a trap: a save that 409s, answered
  // with «keep mine & overwrite», re-enters doSubmit against the stale prop, re-opens the convert
  // dialog and re-archives already-ARCHIVED colourways — and archive is not idempotent (ARCHIVED has
  // no outgoing archive edge), so the retry hard-fails and the report lies about where it stopped.
  const archivedIds = useRef(new Set<number>());
  // The set holds ONLY "archived by us, not yet confirmed by a read": each id drops out the moment
  // the server's own copy says ARCHIVED. Without this it would outlive the fact — a colourway
  // restored from its own page would stay invisible here for the rest of the session.
  useEffect(() => {
    if (archivedIds.current.size === 0) return;
    for (const c of techCard?.colorways ?? []) {
      if (c.status === 'COLORWAY_LIFECYCLE_STATUS_ARCHIVED')
        archivedIds.current.delete(c.colorwayId ?? 0);
    }
  }, [techCard?.colorways]);
  // The version the NEXT body save must claim. Null = the loaded card's, the normal case. A 409 that
  // the operator answered with «keep mine & overwrite» parks the server's CURRENT version here: the
  // techCard prop stays stale after a failed save (nothing invalidates it, and the query neither
  // refetches on focus nor remounts), so without this the retry resent the same rejected version and
  // 409'd forever — the modal's overwrite affordance could never do what it said. A ref, not state:
  // the handler re-runs the save immediately after setting it.
  const lockOverride = useRef<number | null>(null);
  const [blockersOpen, setBlockersOpen] = useState(false);
  // Экспорт архива: держим только «идёт запрос», чтобы не выпустить второй по двойному клику.
  // Ссылку НЕ храним — она presigned и живёт 10 минут, а хранимая ссылка молча протухает в руках.
  const [exportingArchive, setExportingArchive] = useState(false);
  const exported = useDoneFlash();
  // The field a failed save should walk the user to. `nonce` re-arms the effect when the SAME field
  // fails twice in a row (a second Save without fixing anything must pulse again, not sit silent).
  const [focusTarget, setFocusTarget] = useState<{ path: string; nonce: number } | null>(null);
  // bump to jump to the BOM tab and pulse the empty composition fields (from labels care-gen)
  const [bomHighlight, setBomHighlight] = useState(0);
  const goToBomComposition = () => {
    setActiveTab('bom');
    setBomHighlight((n) => n + 1);
  };

  // The loaded card's server state freezes the body; the user's in-form approval value
  // drives the Release gate.
  const frozen = techCard?.techCard?.approvalState === RELEASED;
  const styleNumber = useWatch({ control: form.control, name: 'styleNumber' });

  // ИСТОРИЯ ОТКАТА УКАЗАНИЙ — ОДНА НА ФОРМУ, а не на вкладку.
  //
  // Эскиз и мудборд смонтированы ОДНОВРЕМЕННО (переключение вкладок — это `hidden`) и пишут ОДИН
  // массив `callouts`. Две истории над одним массивом означали, что откат на эскизе возвращает
  // снимок, снятый ДО правок мудборда, — и три заметки, поставленные на другой вкладке, исчезают
  // молча, потому что их не видно.
  const calloutValues = (useWatch({ control: form.control, name: 'callouts' }) ?? []) as never[];
  const calloutHistory = useEditHistory(calloutValues, (prev) =>
    form.setValue('callouts', prev, { shouldDirty: true }),
  );
  const name = useWatch({ control: form.control, name: 'name' });
  const issues = (useWatch({ control: form.control, name: 'issues' }) ?? []) as Array<{
    status?: string;
  }>;
  const openIssues = issues.filter((i) => i.status === 'TECH_CARD_ISSUE_STATUS_OPEN').length;
  const signoffs = (useWatch({ control: form.control, name: 'signoffs' }) ?? []) as Array<{
    state?: string;
  }>;
  // Every present sign-off must be APPROVED (a REJECTED / PENDING row blocks release) and at least
  // one must exist — so a card can no longer be released with zero sign-offs (M10).
  const signoffsApproved =
    signoffs.length > 0 && signoffs.every((s) => s.state === SIGNOFF_APPROVED);

  // Lifecycle spine inputs: current stage/approval drive the stepper.
  const stage = (useWatch({ control: form.control, name: 'stage' }) ?? '') as string;
  const isIdea = stage === 'TECH_CARD_STAGE_IDEA';
  // The server's readiness checklist. The lifecycle strip reads the SAME cached query for its stage
  // rows; this call is here for `releaseRequirements`, which is a second, independent list.
  const {
    data: readiness,
    isPending: readinessPending,
    isError: readinessError,
  } = useTechCardReadiness(isEditMode ? numId : undefined);
  // The style's batches. Read here as well as inside the production tab so the rail's completion
  // glyph knows whether the tab has content — React Query serves both from ONE cached list, keyed by
  // the same arguments, so this is not a second request.
  const { data: productionRunsData } = useProductionRuns(
    numId ?? 0,
    '',
    0,
    false,
    isEditMode && !!numId,
  );
  const productionRunCount = productionRunsData?.runs?.length ?? 0;
  // Release freezes the card as the factory-facing spec, so what it takes is stated once, below.
  // The old M8/M3 gap note is gone with the guesswork it described: colourway lab-dip approval could
  // never be gated here (the read model exposes no labDipStatus — the field lives only on the
  // write-only ColorwayDevelopmentInsert), and the readiness RPC now scores it server-side.
  const bomItemsW = (useWatch({ control: form.control, name: 'bomItems' }) ?? []) as Array<{
    materialId?: number;
    id?: number;
    lineKey?: string;
    name?: string;
  }>;
  // ONE release-blocker list, rendered three ways (the header's release organ, the blockers
  // modal, the ReleasesField gate). Its spine is now the SERVER's release checklist —
  // `releaseRequirements` from GetTechCardReadiness — which knows things this screen never could
  // (costing currency, an unapproved lab dip, an empty size range) and phrases each failure as a
  // fact.
  // Server rows are scored against SAVED data, so a fix made in the form counts once it is saved.
  // That is the right reading here: release freezes the saved spec as the factory-facing document.
  // Each blocker still carries the tab that fixes it, so every rendering navigates identically.
  const serverReleaseRows = (readiness?.releaseRequirements ?? []).filter(
    // The one fact the readiness RPC cannot know (same filter, same reason as stage-progress.tsx:
    // the facts query has no notion of `purpose`): an NF-07 auxiliary card produces a packaging
    // material and links no products BY DESIGN, so `colorway_linked` — and the `lab_dip` row that
    // only exists to score those colourways — would sit permanently unmet. Worse than merely wrong
    // since the colourways tab became aux-hidden: both chips route to RELEASE_BLOCKER_TAB
    // 'colorways', which for an aux card bounces straight back to header, i.e. a dead control that
    // states an unfixable requirement. Dropped, not failed.
    (r) => !(isAux && (r.key === 'colorway_linked' || r.key === 'lab_dip')),
  );
  // `key` names the row (a server key, or one of the client rules below) so the next-step line can
  // word it as an action instead of the server's statement.
  const releaseBlockers: (ReleaseBlocker & { tab: TabId; key?: string })[] = serverReleaseRows
    .filter((r) => !r.met)
    .map((r) => ({
      key: r.key,
      label: r.label ?? 'a release requirement is unmet',
      detail: r.detail,
      tab: RELEASE_BLOCKER_TAB[r.key ?? ''] ?? 'studio',
    }));
  // The two facts no readiness row answers: the stage is a live form value the server has not been
  // handed yet, and issues are not part of the readiness facts at all.
  if (isIdea)
    releaseBlockers.push({
      key: 'idea',
      label: 'advance past idea to release',
      tab: 'studio',
    });
  if (openIssues > 0)
    releaseBlockers.push({
      key: 'issues',
      label: `resolve ${openIssues} issue${openIssues > 1 ? 's' : ''}`,
      tab: 'issues',
    });
  // #64 under slots: a slot needs an ARTICLE to be releasable — its own default, or a pin in EVERY
  // live (non-archived) colourway. Mirrors the server's bom_linked rule word-for-word; that rule
  // sits on the PP stage checklist, not on release, so this stays a client rule and no duplicate.
  // The old blanket "link a material on every line" wrongly blocked a role-only slot that every
  // colourway pins — under the slot model that slot is fully specified.
  // The style's LIVE colourways — archived ones are retired work. The single source for both the
  // release gate below and the purpose lock warning on the header tab: the server's purpose lock
  // counts `product.lifecycle_status <> archived` too, so a card whose colourways are all archived
  // is free to flip and must not be told otherwise.
  const liveColorways = (techCard?.colorways ?? []).filter(
    (c) =>
      c.status !== 'COLORWAY_LIFECYCLE_STATUS_ARCHIVED' &&
      !archivedIds.current.has(c.colorwayId ?? 0),
  );
  const slotCovered = (b: { materialId?: number; id?: number; lineKey?: string }) => {
    if ((b.materialId ?? 0) > 0) return true;
    if (liveColorways.length === 0) return false;
    return liveColorways.every((c) =>
      (c.usages ?? []).some(
        (u) =>
          ((wireInt(u.bomItemId) > 0 && wireInt(u.bomItemId) === wireInt(b.id)) ||
            (!!b.lineKey && u.bomLineKey === b.lineKey)) &&
          wireInt(u.materialId) > 0,
      ),
    );
  };
  const firstUncoveredSlot = bomItemsW.findIndex((b) => !slotCovered(b));
  if (firstUncoveredSlot >= 0)
    releaseBlockers.push({
      key: 'bom_slots',
      label: 'assign a default article or pin one per active colourway',
      tab: 'bom',
    });
  // Sign-offs are the one rule both sides know, and the server states it better ("2 of 5 sign-offs
  // are not approved"). The form-derived check survives ONLY as the fallback for a checklist that
  // has not arrived (in flight, or the call failed): an advisory RPC must never WIDEN the gate.
  // Tested against the RAW rows, not the aux-filtered ones — "the checklist has not arrived" and
  // "every row in it was dropped as inapplicable" are different states, and only the first one
  // justifies falling back to the weaker client-side rule.
  if ((readiness?.releaseRequirements?.length ?? 0) === 0 && !signoffsApproved)
    releaseBlockers.push({
      key: 'signoffs',
      label: signoffs.length === 0 ? 'approve required sections' : 'approve all sections',
      tab: 'signoff',
    });
  // `purpose` / `isAux` are read further up — the tab plumbing branches on them.
  const outputMaterialId = (useWatch({ control: form.control, name: 'outputMaterialId' }) ??
    0) as number;
  // 0252 colour variants. Read off the CARD, never the form: they are written by their own RPCs
  // (a variant owns warehouse stock, so the full-replace save must not be able to re-mint or drop
  // one), which also means they are already saved — there is nothing here for Save to carry.
  const outputVariants = techCard?.outputVariants ?? [];
  const primaryMakesMaterialId = makesMaterialId(outputVariants, outputMaterialId);
  // ═══ NO LOCAL DRAFTS (27.09 · O-64, D-63) ═══════════════════════════════════════════════════════
  // The owner: «оно просто должно автосохранять все и все если сохранение не прошло просто на этом
  // месте должна быть ошибка». The card keeps no draft journal — no localStorage copy, no «unsaved work
  // was found» banner, no restore / discard. The autosave saves; a write that did not pass is said at
  // the top of the form (SaveFailureLine). What earlier builds left in this browser goes, silently.
  useEffect(() => forgetLocalDrafts(), []);
  // THE ONE GUARD LEFT in place of the drafts: the browser asks before a tab with unsaved work is closed
  // or reloaded. Asked at the moment of leaving (mn-3: dirt nobody can write is no reason to hold the
  // page); a new card's create writes the style facts too, so all of its dirt counts.
  // L16: a fusing rebuild alone holds nothing — it is owed in this browser (card-owed.ts) and a
  // reloaded page takes it back. A seam write on the wire holds: the page that sent it adopts its links.
  const canWriteCard = canWrite(SECTION.techCards) && !frozen;
  useEffect(() => {
    if (!canWriteCard) return;
    const guard = (e: BeforeUnloadEvent) => {
      const work = isEditMode ? bodyWorkWithFusing() : !!form.control._formState.isDirty;
      const queued = staging
        .peek()
        .some((c) => c.key !== FUSING_SHEETS_KEY || !numId || !fuseOwed(numId));
      const seams = useSeamsStore.getState();
      const seamInFlight =
        Object.keys(seams.pending).length > 0 || Object.keys(seams.posePending).length > 0;
      if (!work && !queued && !seamInFlight) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
    // `form` and `staging` are read live, at the moment of leaving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWriteCard, isEditMode, numId]);

  // Section-completion progress (Q9): a visible "how filled is this card" signal, per tab + overall.
  const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  const moodboardMedia = useWatch({ control: form.control, name: 'moodboardMedia' });
  const technicalMedia = useWatch({ control: form.control, name: 'technicalMedia' });
  const sizeIdsW = useWatch({ control: form.control, name: 'sizeIds' });
  // The measurement chart lives outside react-hook-form (its own Get/UpdateStyleSizeChart), so the
  // SIZES glyph hears about it from the grid itself: true once any cell of the range holds a value.
  const [sizeChartFilled, setSizeChartFilled] = useState(false);
  const [sizeChartHeaderEl, setSizeChartHeaderEl] = useState<HTMLSpanElement | null>(null);
  // Watched for the patterns glyph only. Cheap in practice: a rename commits on blur/Enter and a
  // rebind on select, so this re-renders the form on an upload or a deliberate edit — not per
  // keystroke (the inline rename holds its draft in the panel's own state).
  const patternsW = useWatch({ control: form.control, name: 'patterns' });
  const operationsW = useWatch({ control: form.control, name: 'operations' });
  const markedOperationCount = ((operationsW ?? []) as CardOperation[]).filter((operation) =>
    (operation.review ?? '').trim(),
  ).length;
  // A step marked by a DXF re-upload holds the release (the server refuses it too): the control
  // keeps its blocked look, and pressing it goes to the first marked step.
  const canRelease = releaseBlockers.length === 0 && markedOperationCount === 0;
  const labelsW = useWatch({ control: form.control, name: 'labels' });
  // Which tabs count toward "the card's core spec is filled", and whether each currently has content.
  const sectionFilled: Partial<Record<TabId, boolean>> = {
    // STUDIO holds both grids now, so it is ticked by either: a card with a moodboard and no flat
    // has started the work this tab is for. ARTIFACTS is deliberately left UNSET rather than
    // `false` — nothing is minted yet in this wave, and claiming an outstanding section that
    // cannot be filled would peg every card below done for no reason a human could act on.
    // ЛИЧНОСТЬ КАРТОЧКИ И ЕЁ КАРТИНКИ — ОДНА ГАЛОЧКА, потому что теперь это одна вкладка.
    // Прежде их было две: `header` тикался по имени и номеру стиля, `studio` — по любой картинке.
    // Слить их через ИЛИ значило бы объявить вкладку заполненной по половине её содержимого.
    studio:
      !!name?.trim() &&
      (stage === 'TECH_CARD_STAGE_IDEA' || !!styleNumber?.trim()) &&
      (len(technicalMedia) > 0 || len(moodboardMedia) > 0),
    // A size range alone stopped answering for this tab. The выкройки panel below it files DXF
    // sheets BY MATERIAL and names every fabric line with no sheet as a hole, so a card carrying a
    // full size range and not one pattern was ticked done while the tab itself said otherwise.
    // The truthful rule is the panel's own — every rollgoods BOM line carries at least one DXF —
    // but that rule is ROLE_OF_SECTION in patterns-field.tsx, and restating it here would be a
    // second implementation to keep in step (and would peg a card whose sheets are still on paper
    // below done for good). This is the cheap, strictly-less-wrong half: the range AND a sheet.
    patterns: len(sizeIdsW) > 0 && len(patternsW) > 0,
    // A range alone is a list of names; the tab is done when the chart also measures at least one.
    sizes: len(sizeIdsW) > 0 && sizeChartFilled,
    bom: len(bomItemsW) > 0,
    // colourways are products, read from techCard.colorways (the RHF `colorways` array is always []).
    // Cut pieces are deliberately NOT part of any tab's test (they answer for `patterns` now): no
    // release gate requires them, so a style that genuinely has none (an accessory) would be pegged
    // below 100% for good. Its own half-empty table says so on the tab.
    // Left UNSET for an auxiliary card: it can never have a colourway, its tab is hidden
    // (isTabVisible), and stating `false` for a section that cannot exist would be a claim about
    // work that is not outstanding.
    colorways: isAux ? undefined : (techCard?.colorways?.length ?? 0) > 0,
    'assembly-order': len(operationsW) > 0,
    labels: len(labelsW) > 0,
    // "filled" = actually signed off, not merely present — 7 REJECTED rows must not read as done (M10).
    signoff: signoffsApproved,
    // A style has "production" once at least one batch of it exists. Read off the runs query rather
    // than the form — runs are not part of the tech-card payload.
    production: productionRunCount > 0,
  };
  const isFilled = (t: TabId) => sectionFilled[t] === true;

  // Every lookup goes through here so the rail's error dot, the failed-save tab switch and the
  // walk-to-the-field routine all land on the tab that actually renders the field. The map is now
  // purely static: it used to re-route `pieces` (colorways → construction for an auxiliary card,
  // which has no colourways), and that special case died with the move of the cut-piece table onto
  // PATTERNS — a tab every card has. Nothing in ERROR_TAB points at `colorways` any more, which is
  // what lets isTabVisible hide it for an aux card with no error escape.
  const errorTabFor = (rootKey: string): TabId => ERROR_TAB[rootKey] ?? 'studio';

  // Full dotted paths, not root keys: `bomItems.3.name` used to collapse to `bomItems`, so the rail
  // could only ever say "something on the BOM tab is wrong" and the count was always 1 per tab.
  const flatErrors = flattenFieldErrors(form.formState.errors as FieldErrors);
  const errorCountByTab = new Map<TabId, number>();
  for (const e of flatErrors) {
    const tab = errorTabFor(errorRootKey(e.path));
    errorCountByTab.set(tab, (errorCountByTab.get(tab) ?? 0) + 1);
  }
  const errorTabs = new Set(errorCountByTab.keys());

  // IDEA is a "light" card (screen E): only the concept-relevant tabs show; the rest reappear when
  // the stage advances, their echoed fields untouched. Not disabled — hidden. A tab carrying a
  // validation error stays visible even at IDEA, or the error dot would point at an invisible tab.
  const IDEA_TABS: TabId[] = ['studio', 'artifacts', 'samples', 'history'];
  // Costing is field-shaped: hidden entirely without costing:read (server nulls the cost block; an
  // empty tab would read as "zero cost"). R&D dev-expenses now live as a section inside it. Samples
  // need a saved card (id).
  const isTabVisible = (t: TabId) => {
    // An auxiliary card produces a MATERIAL, not products: it has no colourways (CreateColorway
    // refuses an aux style), so the whole tab — the colourway recipes, the lab dips, the SKU-shaped
    // machinery — is furniture for a thing that cannot exist. Nothing else shares the tab any more:
    // the cut-piece editor (a кофр is cut and sewn like any garment) lives on PATTERNS, which every
    // card has, so hiding this one takes nothing an aux card needs with it.
    // No error escape here, unlike the IDEA rule below: no ERROR_TAB row points at `colorways` any
    // more, so nothing can be filed against this tab while it is invisible.
    if (t === 'colorways' && isAux) return false;
    if (boughtAux && (t === 'sizes' || t === 'labels' || t === 'signoff')) return false;
    if (isIdea && !IDEA_TABS.includes(t)) return errorTabs.has(t);
    if (t === 'costing' && !canReadCosting) return false;
    if (t === 'samples' && !isEditMode) return false;
    // Production needs a saved card (the runs query is keyed by its id). Deliberately NOT gated on
    // costing:read, unlike costing above: the server strips money out of a run payload but keeps the
    // quantities and the defect rate, so a warehouse role gets a coherent view rather than an empty
    // tab — and receiving stock is precisely that role's job.
    if (t === 'production' && !isEditMode) return false;
    return true;
  };
  // ═══ NEXT STEP (TABS-LITE R1) ═══════════════════════════════════════════════════════════════
  // One step for the whole page, three views: the stage bar's `next:` line, the `›` box on its tab
  // in the rail, the `→ next:` line over that tab. Nothing to press on a released card or a new one.
  const uncoveredSlot = firstUncoveredSlot >= 0 ? bomItemsW[firstUncoveredSlot] : undefined;
  const slotStep = uncoveredSlot
    ? {
        label: `link ${uncoveredSlot.name?.trim() || `bom slot ${firstUncoveredSlot + 1}`}`,
        field: `bomItems.${firstUncoveredSlot}.materialId`,
      }
    : undefined;
  const serverNextStep =
    isEditMode && numId && !frozen
      ? resolveNextStep({
          readiness,
          isAux,
          blockers: releaseBlockers,
          concrete: { bom_linked: slotStep, bom_slots: slotStep },
          visible: (t) => isTabVisible(t as TabId),
        })
      : null;
  const nextStep =
    isEditMode && numId && !frozen && isAux
      ? activeVariantCount(outputVariants) === 0 && !outputMaterialId
        ? { key: 'aux_colour', label: '+ colour', tab: 'studio', goal: 'proto' }
        : !boughtAux && firstUncoveredSlot >= 0
          ? {
              key: 'aux_bom',
              label: 'link bom',
              tab: 'bom',
              goal: 'proto',
              field: slotStep?.field,
            }
          : productionRunCount === 0
            ? {
                key: 'aux_run',
                label: 'plan run',
                tab: 'production',
                goal: 'production',
                action: 'run' as const,
              }
            : null
      : serverNextStep;
  const goNext = () => {
    if (!nextStep) return;
    const { action, field } = nextStep;
    leaveFullscreen();
    if (action === 'sample') return navTo('samples', { sample: 'new' });
    if (action === 'fittings-unresolved') return navTo('history', { fits: 'unresolved' });
    if (action === 'fitting') {
      const back = window.location.pathname + window.location.search;
      return navigate(
        `${ROUTES.addFitting}?techCardId=${numId}&returnTo=${encodeURIComponent(back)}`,
      );
    }
    if (action === 'run') return navigate(`${ROUTES.productionRuns}?techCardId=${numId}&new=1`);
    setActiveTab(nextStep.tab as TabId);
    if (field) setFocusTarget((prev) => ({ path: field, nonce: (prev?.nonce ?? 0) + 1 }));
  };
  // The style has SOME cost: the plan rollup carries a figure. The tech-card payload has no
  // per-colourway product cost_price, so this is the style-level signal.
  const costingW = techCard?.techCard?.costing;
  const hasCost = !!(
    costingW?.unitCost?.value ||
    costingW?.materialsPerUnit?.value ||
    (costingW?.colorwayCosts?.length ?? 0) > 0 ||
    (costingW?.materialsTotal?.length ?? 0) > 0
  );
  // The tab-level door: shown over the active tab only when the step lives there.
  const tabNext =
    nextStep && nextStep.tab === activeTab ? (
      <HeaderNext label={nextStep.label} onClick={goNext} />
    ) : null;
  // Rewrite a legacy ?tab=dev / ?tab=pieces to the tab that absorbed it, so the URL matches what is
  // rendered (the alias above already resolves it; this cleans the address bar / a bookmark).
  useEffect(() => {
    const folded = rawTab ? FOLDED_TABS[rawTab] : undefined;
    if (folded) navTo(folded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawTab]);
  // If the open tab becomes hidden (switching a card to IDEA while on the BOM tab, or permissions
  // resolving and taking the costing tab away), fall back to header so the body isn't blank.
  useEffect(() => {
    if (!isTabVisible(activeTab)) navTo('studio');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isIdea, canReadCosting, isEditMode, isAux, boughtAux]);
  // Фулскрин сборки (`?fs=1`) — вид вкладки CONSTRUCTION. Там, где эта вкладка невидима (IDEA
  // без поданных на неё ошибок), параметр снимается ЗДЕСЬ и первым: иначе энфорсер
  // `tab=construction` в OperationsField и фолбэк `navTo('studio')` выше зациклились бы,
  // бесконечно переписывая адрес друг за другом — каждый прав в своём правиле, и уступить некому.
  useEffect(() => {
    if (params.get('fs') === '1' && !isTabVisible('assembly-order')) leaveFullscreen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, isIdea, canReadCosting, isEditMode, isAux, boughtAux]);

  // Walk the user to the field a failed save flagged. This has to run AFTER the tab switch commits
  // (it's a router param update) and after any collapsed container that owns the field expands
  // itself — a BomTile opens on its own error, one render later — so the target simply may not
  // exist yet. Retry a few frames before giving up; the toast already names the path either way.
  useEffect(() => {
    if (!focusTarget) return;
    const { path } = focusTarget;
    let cancelled = false;
    let timer = 0;
    const attempt = (attemptsLeft: number) => {
      if (cancelled) return;
      try {
        form.setFocus(path as Parameters<typeof form.setFocus>[0]);
      } catch {
        // Registered through a wrapper that keeps no focusable ref (Radix select, media picker).
        // Not fatal: revealField still scrolls and pulses the row via its [data-field] anchor.
      }
      if (revealField(path) || attemptsLeft <= 0) return;
      timer = window.setTimeout(() => attempt(attemptsLeft - 1), 80);
    };
    const raf = requestAnimationFrame(() => attempt(4));
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget]);

  // ═══ АВТОСЕЙВ — ОБВЯЗКА СТРАНИЦЫ (волна 25.09 · T21 · D-16/D-16') ═════════════════════════════
  // Only a SAVED card that this account may write and that is not frozen saves itself. A new card
  // keeps its `add` button (the create IS the save), a released one its «back to draft».
  const autosaveEnabled = isEditMode && !!numId && canWrite(SECTION.techCards) && !frozen;
  // ═══ THE CARD THIS FORM STANDS ON (ревью M-3) ═════════════════════════════════════════════════
  // `version` is what the next body write claims; `card` is the server's card at that version (null
  // when this page does not know it). Both move only with this page's own writes, with an explicit
  // adoption (keep mine, the auto-stage's quiet re-read, the rebase of a pristine form) and with a read
  // whose BODY is the one `card` already has — a panel's lock bump, a roll-up, a colourway: the version
  // moved, nothing a body write carries did (see bodyMoved). A read that moved the body is another
  // editor's write and is never adopted in silence: a pristine form is rebased onto it, a dirty one
  // stops at the conflict decision. The cache used to be the claim — every refetch that picked up
  // someone else's write handed THEIR version to this page's next PUT, which then wrote this page's
  // stale fields straight over theirs with nothing to refuse it.
  const base = useRef<{
    version: number;
    card: common_TechCard | null;
    // ревью mn-1: with no card at this version (the read after this page's own write failed, or brought a
    // newer one), the body this page SENT under it — a later reading whose body is that is not a move.
    sent?: { body: Record<string, unknown>; echo: common_TechCardInsert | undefined };
  }>({
    version: techCard?.lockVersion ?? 0,
    card: techCard ?? null,
  });
  const claimVersion = () => lockOverride.current ?? base.current.version;
  const adopt = (card: common_TechCard) => {
    base.current = { version: card.lockVersion ?? 0, card };
  };
  // A write chain of this page is on the wire: its own reads settle `base`; a background read waits.
  const writing = useRef(0);
  const guardedPatternWriteInFlight = useRef(false);
  // m1: a read this page needed after its own write did not come back — the next body write reads first.
  const needsRead = useRef(false);
  // The version this page's own staged rebuild (the fusing DXF) left when it actually wrote the card
  // body: a read of EXACTLY that version is not another editor's write, and the form is rebased onto
  // it instead of stopping at the conflict decision. Any other version is judged as usual.
  const ownBodyVersion = useRef<number | null>(null);
  // The stored card the same way: the cache first — every re-read of this page writes it before the
  // render that turns it into the `techCard` prop (R-2b).
  const storedCard = (): common_TechCard | undefined =>
    (numId ? queryClient.getQueryData<common_TechCard>(techCardKeys.detail(numId)) : undefined) ??
    techCard;
  // R-1 backstop: the body this page last wrote, and the version the server holds it under.
  const lastBody = useRef<{ payload: string; lock: number } | null>(null);
  const adoptExternalBase = (card: common_TechCard) => {
    adopt(card);
    lockOverride.current = null;
    needsRead.current = false;
    ownBodyVersion.current = null;
    if (lastBody.current) lastBody.current = { ...lastBody.current, lock: card.lockVersion ?? 0 };
  };
  // G1: the approval door's own question — did a body write that CARRIED the requested approval
  // land? Marked inside writeTechCard, so a concurrent autosave that did not carry it cannot answer.
  const approvalAttempt = useRef<{ next: string; landed: boolean } | null>(null);
  // B-08: set by the write that lands RELEASED — to the version it left — and cleared by the one that
  // lands anything else. The autosave reads it through `halted`: a frozen card stops saving at that
  // write, not a render later. R-4: a LATER read that is not released lifts it too (another editor's
  // re-open, refetched here); a read no newer than the release itself cannot.
  const haltedRef = useRef<number | null>(null);
  // M-02: what the autosave's quiet check found — counted on the chip and listed in the warnings
  // organ, but NOT on the fields until the operator asks for it.
  const [silentIssues, setSilentIssues] = useState<Array<{ path: string; message: string }>>([]);
  // A7 (Codex B-07): the id CreateTechCard answered with. State for the render that hands it to
  // StyleFactsField; a ref for the retry path, which must finish THIS card rather than mint another.
  const [createdId, setCreatedId] = useState<number | undefined>(undefined);
  const createdIdRef = useRef<number | undefined>(undefined);
  // The aux quiz picks the first MAKES colour before the card has an id. It is consumed once, after
  // CreateTechCard returns, by the dedicated output-variant RPC.
  const pendingCreateColour = useRef('');
  // Auto-stage bookkeeping (see the effect under the autosave controller).
  const autoStageInFlight = useRef(false);
  const autoStageSteps = useRef(0);
  // M-01: the form exactly as the auto-stage left it after raising the stage. If nothing has moved
  // since, a 409 on that write is the other tab's business and a quiet re-read is the whole answer.
  const autoStageBaseline = useRef<TechCardFormData | null>(null);
  const autoStageUntouched = () =>
    !!autoStageBaseline.current &&
    staging.peek().length === 0 &&
    deepEqual(form.getValues(), autoStageBaseline.current);
  // THE TWO DOOR-OWNED FACTS FOLLOW EVERY FRESH READ (R-4). Approval and stage move only through their
  // doors, and every body write carries them — so a value this form holds from BEFORE another editor
  // moved one (re-opened the card this page released, or raised its stage) went back out with the next
  // autosave: lifting the halt alone re-released, from this page, a card someone had just re-opened.
  // Taken from the card whenever the form's own value is untouched and no door of this page is moving
  // it right now; the field's baseline moves with it, so nothing reads as an edit. (Not `resetField`:
  // neither field has a registered control, and for such a field RHF's resetField does nothing — the
  // baseline goes where resetField would put it, and `setValue` re-derives the flags against it.)
  useEffect(() => {
    if (!techCard) return;
    const at = haltedRef.current;
    if (at !== null) {
      // The halt first (R-4): lifted only by a read NEWER than the release and not released.
      if (techCard.techCard?.approvalState === RELEASED || (techCard.lockVersion ?? 0) <= at)
        return;
      haltedRef.current = null;
    }
    // M-2 / M-3: a read the page did not make for itself is judged before anything is taken from it —
    // the re-open that lifted the halt above included: this page resumes on THEIR card, or at the
    // conflict decision, never by writing its release-time form over their work.
    reconcileLatest();
    if (approvalAttempt.current || autoStageInFlight.current) return;
    // A read OLDER than the card this page stands on (a refetch that lost the race to a newer read)
    // says nothing of the milestones now: taken from it, a release someone lifted since would go back
    // out with the next write (ревью CL-A r4, backlog 1).
    if ((techCard.lockVersion ?? 0) < base.current.version) return;
    const stored = mapTechCardToForm(techCard);
    const baseline = form.control._defaultValues as Partial<TechCardFormData>;
    const updates = (['approvalState', 'stage'] as const).filter((key) => {
      const server = stored[key];
      return baseline[key] !== server && form.getValues(key) === baseline[key];
    });
    if (updates.length > 0) {
      const finishHistoryReconciliation = undoHistory.api.beginServerReconciliation();
      try {
        for (const key of updates) {
          const server = stored[key];
          (baseline as Record<string, unknown>)[key] = server;
          form.setValue(key, server, { shouldDirty: true });
        }
      } finally {
        finishHistoryReconciliation();
      }
    }
    // `form` is stable for the page's life; the trigger is a new read of the card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [techCard]);
  // THE JUDGE OF A READ (M-3). Newer than the card this form stands on, with the same body → taken (the
  // version moved under a panel, a roll-up, a colourway — nothing a body write carries). With a moved
  // body — another editor's write — a PRISTINE form is rebased onto it (the same merge as after a
  // save: minimal writes, no row re-keyed); a form with unsaved work stops at the conflict decision.
  function reconcileRead(fresh: common_TechCard): ReadVerdict {
    const v = fresh.lockVersion ?? 0;
    const cur = base.current;
    if (v < cur.version) return 'same';
    if (v === cur.version) {
      // The card at this page's own version, when the read that should have brought it failed.
      if (!cur.card) adopt(fresh);
      return 'same';
    }
    // The body did not move since the card this page stands on — or, when that card was never read back,
    // since the body this page SENT under its version (mn-1): a panel's bump, a roll-up. Taken.
    const unmoved = onlyVersionMoved(cur, fresh, canWriteCosting);
    if (unmoved) {
      adopt(fresh);
      return 'adopted';
    }
    // MJ-1: only unsaved work of the BODY stops at the decision. Work outside it — a staged panel, a style
    // fact, dirt nobody can write (mn-3) — is not what their write moved: the body is rebased onto
    // theirs and the queue is kept.
    if (bodyWorkOf(form) && ownBodyVersion.current !== v) return 'conflict';
    // A refetch of the body version this page just wrote is not a history boundary. A genuinely
    // foreign body is: even a pristine form must not replay old patches over the newly adopted card.
    if (ownBodyVersion.current !== v) undoHistory.api.clear();
    rebaseOnto(fresh);
    adopt(fresh);
    lastBody.current = null;
    calloutHistory.reset();
    return 'rebased';
  }
  // THEIR CARD UNDER THIS FORM (ревью MJ-1). Every key the operator has not changed against the baseline
  // takes theirs, value and baseline; a changed key stays the operator's — dirty against their card, so
  // the next write carries it; the style facts are the style panel's and are not moved at all (M2).
  // Without it, a form that stood on the old body kept showing it after the page took their version,
  // and the next unrelated edit's full-replace write put the old body back over theirs, unrefused.
  function rebaseOnto(fresh: common_TechCard) {
    // The baseline object is not written by the merge (setValue writes the values), so it serves as
    // the comparison when it cannot be cloned.
    const baseline =
      cloneFormValues(form.control._defaultValues as TechCardFormData) ??
      (form.control._defaultValues as TechCardFormData);
    const values = form.getValues();
    const server = mapTechCardToForm(fresh);
    for (const k of STYLE_FACT_KEYS) (server as Record<string, unknown>)[k] = values[k];
    settleAfterBodySave(baseline, { values: server, server }, undefined, STYLE_FACT_KEYS);
  }
  // A read that arrived by itself (a refetch after someone's invalidation, a reconnect): judged when no
  // write chain of this page is on the wire — a chain settles `base` with its own reads, and this runs
  // again when it ends.
  function reconcileLatest() {
    if (!numId || writing.current > 0 || lockOverride.current != null) return;
    const fresh = storedCard();
    if (!fresh) return;
    if (reconcileRead(fresh) !== 'conflict') return;
    leaveFullscreen();
    openConflict();
    autosave.settleExternal(
      { outcome: 'conflict', message: 'another editor saved this card meanwhile' },
      'read',
    );
  }
  // The quiet answer to a 409 on the auto-stage's own write: take the card the other save left, and
  // let the next readiness answer decide the stage again. `before` is the form as the auto-stage
  // wrote it. Returns whether the card was re-read.
  async function quietReload(
    before: TechCardFormData | null,
  ): Promise<'reread' | 'failed' | 'typed'> {
    if (!numId) return 'failed';
    lockOverride.current = null;
    let fresh: common_TechCard | undefined;
    try {
      fresh = (
        await adminService.GetTechCard({
          id: numId,
          vatCountryCode: undefined,
          clothFormSizeId: undefined,
          clothFormModelId: undefined,
        })
      ).techCard;
    } catch {
      return 'failed';
    }
    if (!fresh) return 'failed';
    undoHistory.api.clear();
    // ревью mn-2: typed while the read was on the wire — the merge below would keep each typed key
    // WHOLE, with their card as its baseline, and the next write would put that key back over theirs
    // (another row of the same list). Nothing about that is quiet: the decision.
    if (!autoStageUntouched()) {
      queryClient.setQueryData(techCardKeys.detail(numId), fresh);
      return 'typed';
    }
    // The card this form stands on from here (M-3): the merge below takes it everywhere untouched.
    adopt(fresh);
    lastBody.current = null;
    queryClient.setQueryData(techCardKeys.detail(numId), fresh);
    const server = mapTechCardToForm(fresh);
    // B-07: applied against what the form holds NOW, not what it held when the 409 came back. The
    // old full reset erased every keystroke typed while this read was on the wire; the same merge as
    // after a body save keeps them the operator's — dirty against the server's card, written by the
    // next cycle — and takes the server's value everywhere else, the stage included.
    settleAfterBodySave(before, { values: server, server });
    calloutHistory.reset();
    void queryClient.invalidateQueries({ queryKey: techCardKeys.readiness(numId) });
    return 'reread';
  }

  // After a body save the server owns values this form cannot compute, and `data` — the payload
  // that just went over the wire — still carries the pre-save placeholder for each of them.
  // Resetting the form to it leaves the card lying about itself, and for ONE of those fields the lie
  // is destructive: «approve» blanks a sign-off's signedDigest precisely because an EMPTY digest on
  // the wire MEANS "approve this now". Left blank in form state it is re-sent by every LATER save in
  // the same page session, silently re-blessing the section against whatever it has become since —
  // approve the BOM once and every subsequent save re-approves it against the new content.
  //
  // Deliberately a MERGE into what was sent rather than a wholesale reset to mapTechCardToForm(fresh):
  // the staged sub-panels commit AFTER this (styleFacts writes fit / brand / collection / season via
  // UpdateStyle, order 10), so their form fields are still unsaved at this point and a wholesale
  // reset would revert them to the server's pre-commit values — losing exactly the edits the staged
  // queue is about to write. Only the three server-assigned lists are taken. Cut pieces have nothing
  // to re-seed: their identity is the client-minted lineKey, not a server id.
  //
  // ЗДЕСЬ ЖЕ СТОИТ АУДИТ ПРИСУТСТВИЯ (Ф7), и стоит он именно здесь потому, что повторное чтение
  // УЖЕ СДЕЛАНО — своё второе `GetTechCard` заводить не пришлось. Сверяется отправленное с
  // прочитанным в координатах формы, ПРИСУТСТВИЕ против присутствия. `audit === null` означает
  // «чтения не было» (новая карточка, сбой рефетча) — сравнивать не с чем, и молчание здесь
  // честнее ложной тревоги.
  // The three server-assigned lists, merged onto whatever form values are handed in. Split out of
  // withServerAssignedValues (волна 25.09) because it now has TWO callers: the values that were sent,
  // and the edits typed while that save was on the wire (see reapplyEditsMadeDuringSave) — a BOM row
  // added by this very save must not go out again with id 0 just because the operator kept typing.
  function assignServerLists(sent: TechCardFormData, server: TechCardFormData) {
    // Sign-off digests, by section. A section normally holds one row; a duplicate ("other entries")
    // takes the NEXT server row for that section rather than a copy of the first.
    const serverDigests = new Map<string, string[]>();
    for (const s of server.signoffs ?? []) {
      const sec = s.section ?? '';
      serverDigests.set(sec, [...(serverDigests.get(sec) ?? []), s.signedDigest ?? '']);
    }
    const seenSection = new Map<string, number>();
    const signoffs = (sent.signoffs ?? []).map((s) => {
      const sec = s.section ?? '';
      const nth = seenSection.get(sec) ?? 0;
      seenSection.set(sec, nth + 1);
      const digest = serverDigests.get(sec)?.[nth];
      return digest === undefined ? s : { ...s, signedDigest: digest };
    });

    // Pattern revisions: a freshly uploaded sheet goes out as version 0 and the server assigns
    // MAX+1 for its size, so the form would otherwise keep asking for a new number on every save.
    // uploadedAt is server-owned as well (never sent, only displayed).
    const patternKey = (p: { sizeId?: number; url?: string }) =>
      `${p.sizeId ?? 0}|${(p.url ?? '').trim()}`;
    const serverPatterns = new Map((server.patterns ?? []).map((p) => [patternKey(p), p]));
    const patterns = (sent.patterns ?? []).map((p) => {
      const sp = serverPatterns.get(patternKey(p));
      return sp ? { ...p, version: sp.version ?? 0, uploadedAt: sp.uploadedAt ?? '' } : p;
    });

    // BOM primary keys, matched on the durable line_key: a row added in this session went out with
    // id 0 and comes back with the PK the insert assigned.
    const serverBomIds = new Map((server.bomItems ?? []).map((b) => [b.lineKey ?? '', b.id ?? 0]));
    const bomItems = (sent.bomItems ?? []).map((b) => {
      const id = serverBomIds.get(b.lineKey ?? '');
      return id === undefined ? b : { ...b, id };
    });
    return { signoffs, patterns, bomItems };
  }

  async function withServerAssignedValues(
    sent: TechCardFormData,
    // The version this page's body write claimed and got: the server holds `expected + 1` now (M-3).
    expected?: number,
    // The stored fields that write echoed (the mapper's `original`) — for the body it put on the wire (mn-1).
    echo?: common_TechCardInsert,
  ): Promise<{
    values: TechCardFormData;
    audit: PresenceAudit | null;
    /** The server's card in form coordinates — null when there was no read to take it from. */
    server: TechCardFormData | null;
  }> {
    // Намерение «снял разметку» гасится НА ВСЕХ ветках возврата, включая ранние. PUT к этому
    // моменту уже прошёл — намерение исполнено, и оставить флаг взведённым из-за транзиентного
    // сбоя рефетча значило бы отправить следующее сохранение в отказ «cleared против карточки без
    // разметки», из которого пользователю не выбраться иначе как перезагрузкой с потерей правок.
    // ОБА намерения гасятся здесь. Забыть второе — значит отправить следующее сохранение в
    // тупик: маппер увидит взведённый mediaCleared против карточки, у которой снимки уже есть,
    // и пришлёт «снял» вместе с фотографиями — серверный гейт отвергнет это как противоречие, а
    // жеста, снимающего флаг, в интерфейсе нет.
    // Аудит по умолчанию — null: ранние ветки возврата не читали карточку, и сравнивать им не с
    // чем. Ветка catch рефетча (:«Not fatal») тоже молчит НАМЕРЕННО: чтения не было, а «поле не
    // вернулось» про непрочитанную карточку — ложная тревога, которая учит не читать баннер.
    const done = (
      v: TechCardFormData,
      audit: PresenceAudit | null = null,
      server: TechCardFormData | null = null,
    ) => ({
      values: dropTopstitchMeasured({
        ...v,
        assemblyCleared: false,
        mediaCleared: false,
      }),
      audit,
      server,
    });
    if (!numId) return done(sent);
    // M-3: the write landed under `expected + 1` — that version is this page's, whatever the read says.
    // mn-1: and until its card is read, the body it sent is what this page knows of it.
    if (expected !== undefined) {
      base.current = {
        version: expected + 1,
        card: null,
        sent: { body: formOnTheWire(sent, echo, canWriteCosting), echo },
      };
    }
    let fresh: common_TechCard | undefined;
    try {
      const res = await adminService.GetTechCard({
        id: numId,
        vatCountryCode: undefined,
        clothFormSizeId: undefined,
        clothFormModelId: undefined,
      });
      fresh = res.techCard;
    } catch {
      // Not fatal — the save itself landed. Fall back to what was sent; useUpdateTechCard's own
      // invalidation still refetches the card, and a reload re-seeds the form from the server. The
      // card at our version is unknown until then: the next body write reads it first (m1).
      needsRead.current = true;
      return done(sent);
    }
    if (!fresh) return done(sent);
    // M-3: exactly this write's version is this write's card. Anything newer landed in the moment
    // between the write and this read: not adopted — the next write claims ours and hears the 409.
    if (expected !== undefined && (fresh.lockVersion ?? 0) === expected + 1) adopt(fresh);
    // Prime the cache with the read we already paid for (the prop follows a render later).
    queryClient.setQueryData(techCardKeys.detail(numId), fresh);
    const server = mapTechCardToForm(fresh);
    const { signoffs, patterns, bomItems } = assignServerLists(sent, server);

    // CONSTRUCTION IS TAKEN WHOLE FROM THE SERVER, not merged field by field, and it is the one
    // section where that is the honest answer. Its equipment park (0306) is a keyed list the write
    // mapper EDITS on the way out: a profile row that never got a machine picked is dropped rather
    // than refused (mapEquipmentDefaultsOut — a half-added row must not block a save carrying nine
    // other tabs' work), and a row with no key gets one minted. Reset to what was SENT, such a row
    // comes back as a pristine, clean row of a card that does not contain it: no unsaved-changes
    // guard, and it disappears at the next navigation without anything having said so.
    // The section carries nothing else the form owns and the server does not round-trip, so taking
    // the server's copy costs nothing and makes «saved» mean saved.
    // assemblyCleared — НАМЕРЕНИЕ ОДНОГО СОХРАНЕНИЯ, а не свойство карточки, и после успешной
    // записи оно обязано погаснуть. Оставь флаг взведённым — и следующее же сохранение сервер
    // отвергнет: осведомлённая запись с cleared против карточки, у которой разметки уже нет, это
    // теневое намерение, и гейт на него отвечает отказом. Кнопка «снять разметку» взводит флаг
    // ровно один раз, здесь он снимается.
    // АУДИТ ПРИСУТСТВИЯ. Сверяется то, что ушло из формы, с тем, что вернулось с сервера, —
    // ПРИСУТСТВИЕ против присутствия, по списку полей из самой zod-схемы шага. Утверждение
    // баннера «ваши значения всё ещё в форме» истинно по построению: строки операций берутся из
    // `sent` (сброс — МЕРДЖ в отправленное, серверные значения идут только в три списка выше).
    // L5 (fusing): steps are paired by content, not index, and the server's own draft Fusing steps
    // are not counted — the backend puts them at the front of the order. The form then stands on the
    // SERVER's list (with the sent values kept only where something did not come back): reset to
    // what was sent, it would drop the Fusing steps and the next unrelated save would wipe them.
    type OpRow = NonNullable<TechCardFormData['operations']>[number];
    const sourceSentOps = (sent.operations ?? []) as OpRow[];
    // The write mapper compacts assembly blocks before the full-replace payload leaves. Audit the
    // same sequence, otherwise the LCS can leave a moved operation unpaired and report its fields
    // as dropped even though the server returned the payload exactly.
    const sentOps = operationWriteOrder(sent).map((sourceIndex) => sourceSentOps[sourceIndex]);
    const readOps = [...(server.operations ?? [])] as OpRow[];
    const rawOperationAudit = auditOperationPresence(
      sentOps as unknown as Record<string, unknown>[],
      readOps as unknown as Record<string, unknown>[],
    );
    const fuseOverrides = fusingSaveOverrides(
      sentOps,
      readOps,
      rawOperationAudit.pairs,
      server.pieces ?? [],
    );
    const operationAudit = acceptOperationDrops(
      rawOperationAudit,
      fuseOverrides.map((override) => override.manualIndex),
    );
    // mapTechCardToForm minted fresh client-only keys for the read. Carry the sent key onto each
    // paired manual row; genuinely inserted server rows keep their new key, which makes the
    // reconciliation below an explicit history cut instead of an index-addressed undo hazard.
    operationAudit.pairs.forEach((readIndex, sentIndex) => {
      if (readIndex < 0 || !readOps[readIndex] || !sentOps[sentIndex]?.historyKey) return;
      readOps[readIndex] = { ...readOps[readIndex], historyKey: sentOps[sentIndex].historyKey };
    });
    const keyedReadOps = carryManagedStepKeys(sentOps, readOps);
    if (fuseOverrides.length > 0) {
      notify({
        sev: 'warn',
        subject: cardSubject(),
        text: fusingOverrideText(fuseOverrides),
      });
    }
    const merged = mergeOperationsAfterSave(sentOps, keyedReadOps, operationAudit);
    return done(
      {
        ...sent,
        operations: merged.operations,
        signoffs,
        patterns,
        bomItems,
        construction: server.construction,
      },
      merged.audit,
      server,
    );
  }

  // ═══ ОДНА ЗАПИСЬ КАРТОЧКИ — ТЕЛО, ПОТОМ ОЧЕРЕДЬ ПАНЕЛЕЙ ════════════════════════════════════════
  // The actual write: card body first (it carries the lock version), then the staged sub-panels.
  //
  // Two answers, not one, because "did it all land" and "is the card's PURPOSE now auxiliary" are
  // different questions with different consequences. A staged panel can fail AFTER the body PUT has
  // already committed the flip — at which point the convert flow must NOT tell the operator the card
  // is still sellable and their colourways are restorable, because an auxiliary style refuses every
  // un-archive edge (checkOwningStyleSellable). `bodySaved` is the honest half of that answer.
  //
  // ВОЛНА 25.09 (автосейв): и ТРЕТИЙ ответ — `outcome`. Автосейв решает по нему, что сказать и что
  // делать дальше, и «saved» он вправе сказать ТОЛЬКО на `complete` (Codex B-03): `restaged` значит,
  // что новые значения панели всё ещё в очереди, `partial` — что панель отказала. `ok` остался
  // прежним («ничего не сломалось») ради управляемого перевода в auxiliary, который по нему сеет цвета.
  //
  // `mode: 'silent'` — запись автосейва: ни тоста об успехе, ни переключения вкладки на поле с
  // ошибкой, ни выхода из фулскрина из-за сетевой ошибки, от которой человеку нечего делать, — обо
  // всём этом говорит чип статуса. Баннеры (расхождение версий, аудит присутствия) и модалка
  // конфликта остаются в обоих режимах: это решения, а не уведомления. Частичное сохранение
  // автосейва говорит строкой SaveFailureLine (L16).
  async function writeTechCard(
    data: TechCardFormData,
    opts: { mode: SaveMode; autoStage?: boolean; keepPurpose?: string } = { mode: 'explicit' },
  ): Promise<WriteResult> {
    if (guardedPatternWriteInFlight.current)
      return {
        bodySaved: false,
        ok: false,
        outcome: 'error',
        message: 'Finish the saved piece rename before saving the card.',
      };
    writing.current += 1;
    try {
      // mn-5: the decision is pending — nothing goes out but its answer («keep mine» closes it first).
      if (conflictOpen.current) {
        return {
          bodySaved: false,
          ok: false,
          outcome: 'conflict',
          message: 'this card moved on without you — decide first',
        };
      }
      // m1: the read this page needed after its last write never came back — the card it stands on is
      // unknown, so nothing is built on it until it is read.
      if (isEditMode && numId && needsRead.current) {
        const r = await readInChain();
        if (r === 'error') {
          return {
            bodySaved: false,
            ok: false,
            outcome: 'error',
            message: 'the card could not be re-read — nothing was saved',
          };
        }
        if (r === 'conflict') {
          const message = 'another editor saved this card meanwhile';
          leaveFullscreen();
          openConflict();
          if (opts.mode !== 'silent') reportFailure({ text: 'conflict', detail: message }, true);
          return { bodySaved: false, ok: false, outcome: 'conflict', message };
        }
        // Rebased onto another editor's card: `data` is the form from before it — the next pass
        // builds from the form as it is now.
        if (r === 'rebased') return { bodySaved: false, ok: true, outcome: 'nothing' };
      }
      return await writeTechCardPass(data, opts);
    } finally {
      writing.current -= 1;
      // A read that came in while this chain ran waited for it (M-3): judged now, against the card the
      // chain left this page standing on.
      if (writing.current === 0) queueMicrotask(reconcileLatest);
    }
  }

  // THE READ THIS PAGE MAKES FOR ITSELF, INSIDE A WRITE CHAIN (M-3 / m1): after its panels moved the
  // shared version, or before a write when the last such read failed. Errors are not swallowed — a
  // version nobody read is not a version to claim.
  async function readInChain(): Promise<ReadVerdict | 'error'> {
    if (!numId) return 'same';
    let fresh: common_TechCard | undefined;
    try {
      fresh = (
        await adminService.GetTechCard({
          id: numId,
          vatCountryCode: undefined,
          clothFormSizeId: undefined,
          clothFormModelId: undefined,
        })
      ).techCard;
    } catch {
      fresh = undefined;
    }
    if (!fresh) {
      needsRead.current = true;
      return 'error';
    }
    needsRead.current = false;
    const verdict = reconcileRead(fresh);
    ownBodyVersion.current = null;
    // After `base` moved: the prop this makes a render later reads as nothing new.
    queryClient.setQueryData(techCardKeys.detail(numId), fresh);
    return verdict;
  }

  // T3: after a 409 on the body write — read the card; when only its version moved since the card this
  // page stands on, stand on it (the write is then sent again by the caller). No «keep mine» override, no
  // approval in the write: those keep the conflict decision.
  async function versionOnlyMoved(data: TechCardFormData): Promise<boolean> {
    if (!numId || lockOverride.current != null) return false;
    if (approvalAttempt.current && data.approvalState === approvalAttempt.current.next)
      return false;
    let fresh: common_TechCard | undefined;
    try {
      fresh = (
        await adminService.GetTechCard({
          id: numId,
          vatCountryCode: undefined,
          clothFormSizeId: undefined,
          clothFormModelId: undefined,
        })
      ).techCard;
    } catch {
      return false;
    }
    if (!fresh || !onlyVersionMoved(base.current, fresh, canWriteCosting)) return false;
    adopt(fresh);
    needsRead.current = false;
    queryClient.setQueryData(techCardKeys.detail(numId), fresh);
    return true;
  }

  async function writeTechCardPass(
    data: TechCardFormData,
    opts: { mode: SaveMode; autoStage?: boolean; keepPurpose?: string; lockRetried?: boolean },
  ): Promise<WriteResult> {
    const silent = opts.mode === 'silent';
    setStagingError(null);
    setFormError(null);
    // Оба баннера — факты о ПРЕДЫДУЩЕЙ попытке. Новая попытка начинается с чистого экрана,
    // иначе «карточка не сохранена» продолжало бы стоять над уже сохранённой карточкой.
    setVersionSkew(null);
    setPresenceLoss(null);
    // ГЕЙТ ВОЗМОЖНОСТЕЙ СТОИТ МЕЖДУ СБОРЩИКОМ И ПРОВОДОМ, и он здесь не ради полосы DESIGN, а ради
    // ВСЕХ тех-карт. Гейтвей собран с `DiscardUnknown: false` (`internal/api/http/http.go`), поэтому
    // незнакомое поле от нового бандла — это 400 на ВЕСЬ документ, а не деградация одной вкладки:
    // админы перестали бы сохранять любые карточки разом. Гейт снимает поля полосы ровно тогда,
    // когда сервер про неё не знает, и «отсутствие» на этих полях означает «сохрани хранимое».
    //
    // Ответ берётся из чтения полосы этой же карточки: `serverSpeaks` ложен и пока чтение идёт, и
    // если оно провалилось. Направление отказа выбрано в эту сторону сознательно — цена ошибки
    // «не сохранили записку мудборда» несравнима с ценой «не сохранили ни одной карточки».
    //
    // `original` — the fields this form does not own and sends back as stored (the season, the costing
    // of an editor without costing:write) — is the FRESHEST stored card, the cache, not the render's
    // prop (R-2b): a pass chained right after a re-read runs before the render that brings the prop
    // up to date, and would put the other editor's fields back the way they were — under a fresh
    // version, so nothing would refuse it.
    const original = (base.current.card ?? storedCard())?.techCard;
    const { payload: techCardInsert } = gateTechCardPayload(
      mapFormToTechCardInsert(
        data,
        original,
        canWriteCosting,
        fusingBaseResolver(numId || createdIdRef.current),
      ),
      { serverSpeaksDesign: designBandSpeaks },
    );
    let bodySaved = false;
    try {
      if (isEditMode) {
        // Count what this run intends to write BEFORE anything moves, so a partial-failure banner
        // can say "2 of 4" and mean it. The LIVE dirty flag, not the render snapshot: the auto-stage
        // and the approval doors set a value and save in the same tick (see liveIsDirty). The style
        // facts are not the body's work (M2): the body never writes them.
        const bodyDirty = bodyWorkWithFusing();
        // L5 (fusing): the fusible sheets are rebuilt off the stored card, after the body — whenever
        // this body moves the fuse markup or the interlining lines, whichever panel moved them.
        // A rebuild already queued (the PIECES modal, a failed earlier one) is taken over the same way,
        // so its own write is told apart from another editor's (ownBodyVersion).
        const fuseQueued = staging.peek().some((c) => c.key === FUSING_SHEETS_KEY);
        const fuseStage =
          !!numId &&
          (fuseQueued ||
            (bodyDirty &&
              fusingSignature(form.control._defaultValues as TechCardFormData) !==
                fusingSignature(data) &&
              (hasFusedPiece(form.control._defaultValues as TechCardFormData) ||
                hasFusedPiece(data))));
        const planned =
          (bodyDirty ? 1 : 0) + staging.peek().length + (fuseStage && !fuseQueued ? 1 : 0);

        // B-08: an approval is the LAST write, never one of several. A release that went out beside a
        // staged panel could freeze the card and then watch that panel fail, its work stranded in a
        // browser that no longer saves. submitWithApproval flushes everything else first; a panel
        // staged in the moment between the two is refused here, before anything is sent.
        const carriesApproval =
          !!approvalAttempt.current && data.approvalState === approvalAttempt.current.next;
        // The fusing rebuild is pending work too: a release saved beside it would freeze the card the
        // rebuild then has to write.
        if (carriesApproval && (staging.peek().length > 0 || fuseStage)) {
          const message =
            'a panel changed while the approval was being saved; nothing was released, try again';
          if (!silent) reportFailure({ text: 'not released', detail: message }, autosaveEnabled);
          return { bodySaved: false, ok: false, outcome: 'error', message };
        }
        ownBodyVersion.current = null;
        if (fuseStage && numId)
          staging.stage(
            fusingSheetsChange(
              numId,
              (v) => {
                ownBodyVersion.current = v;
              },
              saveSessionId,
            ),
          );

        // The style facts are written by their own panel (StyleFactsField → UpdateStyle), which
        // commits AFTER the body — the body never writes them at all. A body save therefore never
        // moves their baseline (CL-C re-review M2): moved while the panel was staged, it made the panel
        // read its fields as clean and unstage itself mid-commit; moved while it was NOT staged (the
        // care mirror, a drafted fit, an account without products:write), a fact read «saved» that the
        // server never got. The panel's own settle is the only mover of those baselines.
        // R-1 BACKSTOP. The same body this page last wrote, against the version that write — and this
        // page's own panels after it — left, is on the server already. A form «dirty» over it is not an
        // edit but a difference RHF counts and the wire does not carry (a key present as undefined on
        // one side, absent on the other). Nothing is sent, the form takes what it holds as its
        // baseline, and the autosave does not re-send the same card every two seconds.
        const bodyKey = bodyDirty ? JSON.stringify(techCardInsert) : '';
        const phantomBody =
          bodyDirty &&
          !carriesApproval &&
          lockOverride.current == null &&
          lastBody.current?.payload === bodyKey &&
          lastBody.current.lock === claimVersion();
        if (phantomBody) {
          settleAfterBodySave(
            cloneFormValues(form.getValues()),
            { values: data, server: null },
            opts.keepPurpose,
            STYLE_FACT_KEYS,
          );
        }
        // The card body goes FIRST: it carries expectedLockVersion, so a 409 here must abort before
        // any child panel writes. Committing a recipe against a card body someone else has already
        // moved is how orphan references are made (19.4). The catch below handles that.
        if (bodyDirty && !phantomBody) {
          // What the form held when this write started — DEEP-copied, because RHF writes nested
          // values in place (`set(_formValues, 'bomItems.3.name', …)` mutates the row object), and a
          // shallow copy would already «contain» the edits typed while the request is in flight.
          const before = cloneFormValues(form.getValues());
          // The version this form stands on (M-3); after «keep mine & overwrite» the version read back
          // from the server, so that choice actually overwrites (see keepMineAndOverwrite).
          const expected = claimVersion();
          // The save whose payload carries a DXF re-upload (its new sheet url) carries the snapshot
          // reason — read off THIS write's `data`, so a save that gathered its data before the
          // re-upload never takes it (nesting/reupload-session.ts).
          const cardId = parseInt(id || '0', 10);
          const snapshot = peekReuploadSnapshot(
            cardId,
            (data.patterns ?? []).map((p) => p.url),
          );
          const assemblyGuard = snapshot?.assemblyGuard;
          if (assemblyGuard && assemblyGuard.expectedLockVersion !== expected)
            throw new Error('The saved card changed. Reopen the pattern review before applying.');
          await updateTechCard.mutateAsync({
            id: cardId,
            techCard: techCardInsert,
            expectedLockVersion: expected,
            saveSessionId,
            expectedServerAssemblyRevision: assemblyGuard?.expectedServerAssemblyRevision,
            ...(snapshot ? { snapshotReason: snapshot.reason } : {}),
          });
          consumeReuploadSnapshot(cardId, snapshot);
          // The body is committed server-side from here on — anything that fails below leaves the
          // card carrying the values this PUT just wrote (see the return type's comment).
          bodySaved = true;
          if (carriesApproval && approvalAttempt.current) {
            approvalAttempt.current.landed = true;
            // A released card is frozen from this very write: the autosave stops now, not one render
            // later when the prop catches up (a follow-up flush pass would otherwise write into it).
            // Held as the version the release left, so only a LATER read can lift it (R-4).
            haltedRef.current = data.approvalState === RELEASED ? expected + 1 : null;
          }
          // Spent: the write moved the server's version on, and useUpdateTechCard's invalidation
          // brings the new one back. Holding it would 409 the save after next.
          lockOverride.current = null;
          // Reset to what the SERVER now holds, not to what we sent — above all so a sign-off that
          // was just approved carries its stamped digest instead of the blank that MEANS "approve
          // now" (see withServerAssignedValues).
          const settled = await withServerAssignedValues(data, expected, original);
          // What the server holds as the body now, and the version it holds it under — the backstop
          // above compares the next body against it.
          lastBody.current = { payload: bodyKey, lock: base.current.version };
          // M-03: the silent write carried the STORED purpose; the operator's pending switch to
          // auxiliary goes back into the form, still dirty, still waiting for its confirmation.
          settleAfterBodySave(before, settled, opts.keepPurpose, STYLE_FACT_KEYS);
          // Ф7: сохранение прошло, но часть отправленных фактов не вернулась — молчать об этом
          // значит отдать человеку карточку, которая узнает о потере через неделю пустым полем.
          if (settled.audit && hasPresenceLoss(settled.audit)) setPresenceLoss(settled.audit);
          // ИСТОРИЯ ОТКАТА ЗАБЫВАЕТСЯ ВМЕСТЕ С СОХРАНЕНИЕМ. Она помнит массивы ДО отправки, а форма
          // теперь несёт то, что вернул сервер: ⌘Z воскресил бы пред-сейвовое состояние поверх
          // серверных значений — правку, которой никто не делал, поверх той, что уже уехала.
          calloutHistory.reset();
        }
        // Then the staged sub-panels, in commit order. These are separate RPCs — there is NO
        // transaction, and the banner below deliberately does not pretend otherwise.
        //
        // B-06: a 409 from a PANEL is the same fact as one from the body — someone else moved what this
        // write read — and gets the same answer: the modal, the autosave paused. Filed as `partial`
        // it was retried at 5 / 15 / 45 s, and the panels that re-read their version right before
        // writing (recipe, lab dip, sample) would have written over the other editor on the first
        // retry, with nobody asked. Those three re-throw with their own sentence and drop the HTTP
        // status on the way, so the status is also read off the mutation that failed during this run
        // (TanStack keeps the original error).
        //
        // R-5 / m2: but only the FAILING panel's own mutation — the one failing in the very task its
        // rethrow comes from (watchOwnFailure), not another mutation of the page that failed while the
        // commit ran, and nothing at all when the panel failed before sending one. An error that still
        // carries its HTTP status speaks for itself.
        const ownFailure = watchOwnFailure(queryClient.getMutationCache());
        let outcome: CommitOutcome;
        let failedOwn: OwnFailure | null = null;
        try {
          outcome = await staging.commitAll();
          failedOwn = ownFailure.current();
        } finally {
          ownFailure.stop();
        }
        // R-2a / R-3: a committed panel moves the SHARED tech_card.lock_version (UpdateStyle and
        // UpdateStyleSizeChart both do). The next write — a chained flush pass, the approval right
        // after the pre-flush — is built in this same chain, before any render, so the version it
        // claims is read back HERE: left to a background refetch, the release 409'd against this
        // page's own style write. A «keep mine» override is spent with it: its version is behind now.
        //
        // M-3 / m1: read back HERE, explicitly, and judged: a panel moves the version and not the body,
        // so a read whose body moved is another editor's write that landed while this run went on —
        // the conflict decision, not a version to take. A read that fails is not swallowed: this run
        // says so, and the next body write reads first.
        let reread: ReadVerdict | 'error' | null = null;
        if (numId && outcome.committed.length > 0) {
          lockOverride.current = null;
          reread = await readInChain();
          void queryClient.invalidateQueries({ queryKey: techCardKeys.readiness(numId) });
          // The body the server holds is unchanged by a panel; only its version moved, and it was
          // this page that moved it.
          if (lastBody.current && (reread === 'same' || reread === 'adopted'))
            lastBody.current = { ...lastBody.current, lock: base.current.version };
        }
        if (reread === 'conflict') {
          const message = 'another editor saved this card while it was being saved';
          leaveFullscreen();
          openConflict();
          if (!silent) reportFailure({ text: 'conflict', detail: message }, true);
          return { bodySaved, ok: false, outcome: 'conflict', message };
        }
        if (outcome.failed) {
          const { change, error } = outcome.failed;
          // D-66′: what the panel's failure was — its own status, the one its sentence wraps (`cause`),
          // or, for a rewrap that kept neither, the one its mutation failed with in this very task.
          const own = failureStatus(error) === undefined ? failedOwn : null;
          const failure = failureClassOf(failureStatus(error) ?? own?.status);
          if (failure === 'conflict') {
            const message = `«${change.label}» was changed by someone else meanwhile`;
            leaveFullscreen();
            openConflict();
            if (!silent) reportFailure({ text: 'conflict', detail: message }, true);
            return { bodySaved, ok: false, outcome: 'conflict', message };
          }
          const done = (bodyDirty ? 1 : 0) + outcome.committed.length;
          const why = techCardErrorMessage(error, 'unknown error');
          // L16: the autosave's failure has one status, SaveFailureLine, which also holds the door. A
          // banner beside it repeated the same words and outlived the attempt that wrote them.
          if (!silent)
            setStagingError(
              `saved ${done} of ${planned} — «${change.label}» failed: ${why}. Everything not yet saved is still staged.`,
            );
          // The «saved 2 of 4» banner says it on the page.
          if (!silent)
            reportFailure(
              {
                sev: 'warn',
                text: `saved ${done} of ${planned}`,
                bad: `«${change.label}» failed`,
                detail: why,
              },
              true,
            );
          // Баннер «сохранено 2 из 4» стоит на странице, то есть под оверлеем фулскрина.
          leaveFullscreen();
          return {
            bodySaved,
            ok: false,
            outcome: 'partial',
            message: `«${change.label}»: ${why}`,
            // D-66′: the panel's own write refused — held, not laddered; a 401/403 stops the card saving.
            ...failureFields(failure, serverSentenceOf(error) ?? own?.message),
          };
        }
        if (reread === 'error') {
          return {
            bodySaved,
            ok: false,
            outcome: 'error',
            message: 'saved — but the card could not be re-read; the next save reads it first',
          };
        }
        // No success toast, explicit or not: the header chip turning «saved 18:42» is the receipt.
        // A panel edited WHILE its own commit was in flight wrote the older values and kept the newer
        // ones staged (see commitAll); a panel staged for the first time meanwhile is queued too. With
        // the autosave on, the next cycle carries both without a word from anyone; the banner that
        // says «Press Save again» stays only where no autosave runs.
        const stillStaged = [...(outcome.restaged ?? []), ...(outcome.pending ?? [])];
        if (stillStaged.length > 0 && !autosaveEnabled) {
          setStagingError(
            `«${stillStaged.map((c) => c.label).join('», «')}» changed while the save was running — the newer values are still staged. Press Save again.`,
          );
        }
        // R-9: only a TRUE re-stage — a panel this run committed, moved again — is `restaged`, the one
        // outcome the autosave counts toward its cap. New work staged meanwhile is ordinary work: the
        // write is `complete`, and the autosave's own «work left» check (B-03) carries it next cycle.
        if (outcome.restaged?.length) return { bodySaved, ok: true, outcome: 'restaged' };
        // B-03 / B-04: history belongs to a QUIET card, and the autosave decides that — its onComplete
        // runs only when nothing is left to write (an edit typed while this write was on the wire is
        // not on the server yet).
        return { bodySaved, ok: true, outcome: 'complete' };
      }

      // ── CREATE ────────────────────────────────────────────────────────────────────────────────
      // A7 (Codex B-07): the card's style facts (fit, brand, collection, season, gender) are written
      // by StyleFactsField through its own UpdateStyle, which needs the card's id — and a new card had
      // none, so those fields were silently dropped by «add». Now: create, hand the new id to the
      // panel, commit its staged write, and only THEN leave. A failure keeps the operator here with
      // the «saved X of Y» banner; `createdIdRef` makes the retry finish THIS card instead of minting
      // a second one.
      let newId = createdIdRef.current;
      if (newId) {
        // B-09: the card already exists — a panel failed after «add» created it. The retry goes
        // through the UPDATE pipeline for THAT card before the panels: fields edited while the
        // operator was sorting out the failure are part of the card too, and «add» used to skip
        // straight to the panels and drop them on the way to the list.
        const current = await adminService.GetTechCard({
          id: newId,
          vatCountryCode: undefined,
          clothFormSizeId: undefined,
          clothFormModelId: undefined,
        });
        const { payload } = gateTechCardPayload(
          mapFormToTechCardInsert(
            data,
            current.techCard?.techCard,
            canWriteCosting,
            fusingBaseResolver(newId),
          ),
          { serverSpeaksDesign: designBandSpeaks },
        );
        const snapshot = peekReuploadSnapshot(
          newId,
          (data.patterns ?? []).map((p) => p.url),
        );
        // The version read a moment ago, including any panels written since create.
        const expected = current.techCard?.lockVersion ?? 0;
        const assemblyGuard = snapshot?.assemblyGuard;
        if (assemblyGuard && assemblyGuard.expectedLockVersion !== expected)
          throw new Error('The saved card changed. Reopen the pattern review before applying.');
        await updateTechCard.mutateAsync({
          id: newId,
          techCard: payload,
          expectedLockVersion: expected,
          saveSessionId,
          expectedServerAssemblyRevision: assemblyGuard?.expectedServerAssemblyRevision,
          ...(snapshot ? { snapshotReason: snapshot.reason } : {}),
        });
        consumeReuploadSnapshot(newId, snapshot);
        bodySaved = true;
      } else {
        const created = await createTechCard.mutateAsync({ techCard: techCardInsert });
        bodySaved = true;
        newId = created?.id ?? undefined;
        if (newId) {
          createdIdRef.current = newId;
          // A SYNC render: React flushes a sync render's passive effects before flushSync returns,
          // so StyleFactsField's staging effect has already run against the new id by the next line
          // (and useTechCardStaging writes its queue ref eagerly for exactly this reader).
          const minted = newId;
          flushSync(() => setCreatedId(minted));
        }
      }
      if (newId) {
        const planned = 1 + staging.peek().length;
        const outcome = await staging.commitAll();
        if (outcome.failed && !pageMounted.current) {
          // R-13: the operator left while the panels ran (a panel of a page that is gone refuses at
          // once, by name). Nothing here is theirs to look at any more — no banner, no params, no
          // navigation — and nothing is «still staged»: the queue went with the page. One sentence
          // says what is missing — the refused panel and every one queued after it — and where to put
          // it back.
          const queued = staging.peek();
          const missing = queued.length > 0 ? queued : [outcome.failed.change];
          const opened = newId;
          notify({
            sev: 'warn',
            subject: cardSubject(),
            text: 'created',
            bad: missing.every((c) => c.key === 'styleFacts')
              ? 'style facts missing'
              : `«${missing.map((c) => c.label).join('», «')}» missing`,
            detail: 'open the card to retry',
            action: { label: 'open', onClick: () => navigate(`${ROUTES.techCards}/${opened}`) },
          });
          return { bodySaved: true, ok: false, outcome: 'partial' };
        }
        if (outcome.failed) {
          const { change, error } = outcome.failed;
          setStagingError(
            `the card is created, saved ${1 + outcome.committed.length} of ${planned}. «${change.label}» failed: ${techCardErrorMessage(error, 'unknown error')}. Press add again to retry the rest.`,
          );
          reportFailure(
            {
              sev: 'warn',
              text: 'created',
              bad: `«${change.label}» failed`,
              detail: techCardErrorMessage(error, 'unknown error'),
            },
            true,
          );
          leaveFullscreen();
          return { bodySaved: true, ok: false, outcome: 'partial' };
        }
      }
      // No receipt toast: the card opening (or the list showing it) is the receipt.
      // R-13: landed after the operator left — they are somewhere else now, and stay there.
      if (!pageMounted.current) return { bodySaved: true, ok: true, outcome: 'complete' };
      // If they were working on labels & pkg, land on the saved card's labels tab so the
      // per-style assembly / packaging-recipe / dust-bag editors (which need the new id) are
      // right there — instead of bouncing to the list and losing the thread (see PreSavePrompt).
      if (newId && activeTab === 'labels') {
        navigate(`${ROUTES.techCards}/${newId}?tab=labels`);
      } else {
        navigate(ROUTES.techCards);
      }
      return { bodySaved: true, ok: true, outcome: 'complete' };
    } catch (error) {
      const status = (error as { status?: number })?.status;
      // M-01: a 409 on the AUTO-STAGE's own write, with nothing else of the operator's in flight,
      // is not a conflict anyone has to decide — the other tab already moved the card. Re-read it
      // quietly and let the next readiness answer decide again.
      if (status === 409 && opts.autoStage && autoStageUntouched()) {
        const reread = await quietReload(autoStageBaseline.current);
        if (reread === 'reread') {
          return { bodySaved, ok: false, outcome: 'nothing' };
        }
        // B-07: nothing re-read, nothing to reconcile against. The raised stage goes back to what is
        // saved (it did not land), and the chip says the save failed instead of «saved» over a form
        // that still carries it. The cached version is left as it was: pairing a fresher lock with
        // this page's stale values is how a write would silently overwrite the other editor.
        const saved = (form.control._defaultValues as Partial<TechCardFormData>).stage ?? '';
        const finishHistoryReconciliation = undoHistory.api.beginServerReconciliation();
        try {
          form.setValue('stage', saved, { shouldDirty: true });
        } finally {
          finishHistoryReconciliation();
        }
        // mn-2: typed during the read — their card moved under the typing; the decision, not a merge.
        if (reread === 'typed') {
          const message = 'another editor saved this card while you were typing';
          leaveFullscreen();
          openConflict();
          return { bodySaved, ok: false, outcome: 'conflict', message };
        }
        return {
          bodySaved,
          ok: false,
          outcome: 'error',
          message: 'another save moved this card, and re-reading it failed',
        };
      }
      // T3 (09.11, card 6): a 409 on the BODY write whose card moved only its version meanwhile — this
      // page's own background writes (the automatic piece-area measurement bumps tech_card.lock_version,
      // and the pattern import saves right after it), a panel, a roll-up. Nobody's body is under this
      // write: the page takes that version and sends the same body once more. A moved body (another
      // editor, another tab) is the conflict decision, as before; a second 409 too.
      if (status === 409 && !bodySaved && !opts.lockRetried && (await versionOnlyMoved(data))) {
        return writeTechCardPass(data, { ...opts, lockRetried: true });
      }
      // Серверный отказ: и модалка конфликта, и пришпиленные к полям нарушения, и — главное —
      // `ClearAssemblyButton`, единственный выход из щита «карточка несёт узлы», живут под
      // оверлеем. Фулскрин уходит раньше, чем что-либо из этого показывается.
      if (!silent || status === 409) leaveFullscreen();
      if (status === 409) openConflict();
      // ОТКАЗ ТРАНСПОРТА РАСПОЗНАЁТСЯ ПЕРВЫМ. Строгий маршалер (Ф2) отвечает на незнакомое поле
      // или незнакомое имя члена словаря 400 без единого поимённого нарушения: RPC не звали,
      // карточка не тронута. Показывать это «голым сообщением» значит показать человеку
      // `proto: (line 1:145)` и оставить его с ним наедине.
      const transport = transportRefusal(error);
      // Pin server field-violations (google.rpc.BadRequest) onto the exact inputs, then surface the
      // owning tab so the error dot + focus land where the user can act (Q1/S24).
      const { applied, unmapped, contradictions } = applyServerFieldErrors(error, form.setError, {
        stripPrefixes: ['tech_card'],
        // A step's fold link and layer order have no input to pin on: said in words below.
        allow: (path) => !/\.(foldKeys|layerOrder)(\.|$)/.test(path),
        // ОТКАЗ, ПРОТИВОРЕЧАЩИЙ ЭКРАНУ. `required` / `unknown_value` про поле, которое форма
        // держит ЗАПОЛНЕННЫМ, означает не «человек не заполнил», а «сервер не узнал значения» —
        // бэкенд старше приложения и выбросил незнакомый член словаря по дороге. Предикат тот же
        // самый, что проверяет проба: он объявлен ОДИН раз рядом с `isPresent`, потому что
        // отвечает на тот же вопрос, что аудит присутствия.
        contradicts: contradictsScreen((path) => form.getValues(path as never)),
      });
      // An autosave never yanks the operator to another tab: the chip says «N errors», and the first
      // line of its popover is the walk to the field.
      if (applied.length > 0 && !silent) {
        const root = applied[0].split('.')[0];
        setActiveTab(errorTabFor(root));
        // …and the walk itself, the one `onInvalid` takes for a client-side error (D-57). The
        // `shouldFocus` of `setError` above runs BEFORE this switch and reaches only a registered
        // input already on screen: a field of another tab, or one with no input at all — a plate of
        // the technical sheet (`technicalMedia.i.mediaId`) — was left for the operator to find.
        setFocusTarget((prev) => ({ path: applied[0], nonce: (prev?.nonce ?? 0) + 1 }));
      }
      if (transport || contradictions.length > 0) {
        if (silent) leaveFullscreen();
        setVersionSkew({
          quote: transport ?? undefined,
          fields: contradictions.map((c) => ({
            path: c.path,
            description: c.violation.description,
          })),
        });
      }
      // Непришпиленное нарушение дописывается к тосту В ЛЮБОЙ ветке, включая баннерную:
      // отказ, который никуда не встал — ни на контрол, ни в баннер, ни в тост, — и есть та
      // самая невидимая потеря, ради которой затевалась фаза. (У автосейва тоста нет — то же
      // предложение уезжает в поповер чипа через `message`.)
      // D-63′: over a 409 the decision is the conflict modal's (opened above), and this sentence is what
      // the chip's popover and the line at the top of the form print — not the list's «Reload to get
      // the latest version» (techCardErrorMessage), which names a door this page does not have.
      const foldRefusal = foldRefusalOf(error);
      const base =
        foldRefusal ??
        (transport || contradictions.length > 0
          ? 'the backend did not recognise part of this card — see the banner on the card'
          : status === 409
            ? 'another editor saved this card meanwhile'
            : techCardErrorMessage(error, 'Failed to submit tech card'));
      const message = foldRefusal
        ? foldRefusal
        : unmapped.length
          ? `${base} — ${unmapped.map((u) => u.description).join('; ')}`
          : base;
      if (!silent) {
        const cls = failureClassOfError(error);
        const banner = !!transport || contradictions.length > 0;
        // Refused on the form itself: on a card without the autosave's failure line, the callout
        // over the form says it (the pinned fields are red on their own).
        const onForm = status !== 409 && !banner && (applied.length > 0 || cls === 'refused');
        if (onForm && !autosaveEnabled) setFormError(message);
        reportFailure(
          {
            text: status === 409 ? 'conflict' : 'not saved',
            bad:
              status === 409 || onForm || banner
                ? undefined
                : status
                  ? `server ${status}`
                  : 'no connection',
            detail: message,
            action:
              cls === 'transient' && !autosaveEnabled
                ? { label: 'retry', onClick: () => void save() }
                : undefined,
          },
          status === 409 || banner || onForm || autosaveEnabled,
        );
      }
      console.error('Failed to submit tech card', error);
      const outcome: SaveOutcome =
        status === 409 ? 'conflict' : applied.length > 0 ? 'invalid' : 'error';
      // D-66 / D-66′: a 4xx the same body would earn again (the assembly backstop's FailedPrecondition, a
      // strict marshaller's 400) is held until the next change instead of re-sent on the retry ladder,
      // and a 401/403 stops the card saving — the class and the server's own words, as it said them
      // (the banner above keeps its friendlier sentence in `message`).
      return {
        bodySaved,
        ok: false,
        outcome,
        message,
        ...(outcome === 'error' ? failureFieldsOf(error) : {}),
      };
    }
  }

  // ═══ ПОСЛЕ ЗАПИСИ ТЕЛА: БАЗА ПЕРЕЕЗЖАЕТ, ЗНАЧЕНИЯ ОСТАЮТСЯ НА МЕСТЕ (волна 25.09) ═══════════════
  // До автосейва здесь стоял `form.reset(settled.values)`. Он честен о значениях, но с автосейвом
  // два его побочных действия стали бедой:
  //   · полный reset шлёт событие в array-подписку RHF, и КАЖДЫЙ useFieldArray чеканит новые ключи
  //     строк: строки BOM, операций, выносок размонтируются, фокус и каретка уходят из поля, раскрытые
  //     плитки сворачиваются. Раньше — раз на нажатие Save; с автосейвом — после каждой паузы в наборе;
  //   · он ставит форму в то, что УШЛО, и стирает нажатия, сделанные, пока летели PUT и повторное
  //     чтение.
  // Теперь это два разных шага. ЗНАЧЕНИЯ правятся точечно — лист за листом, где они разошлись с тем,
  // что теперь хранит сервер (лист никогда не пересоздаёт ключей массива; в корень массива пишется
  // только смена его ДЛИНЫ — строки и правда поменялись, и useFieldArray обязан это услышать). Поле,
  // которое человек успел изменить, пока запись летела, остаётся ЕГО значением (трём спискам с
  // серверными значениями — подписи, выкройки, BOM — серверное доливается и в него: строка BOM,
  // добавленная этим сохранением, не должна уйти следующим снова с id 0). БАЗА переезжает отдельно:
  // `reset(…, { keepValues: true })` меняет только то, с чем сравнивается «грязно».
  function settleAfterBodySave(
    before: TechCardFormData | null,
    settled: { values: TechCardFormData; server: TechCardFormData | null },
    // M-03: the purpose the write deliberately did NOT carry (a sellable→auxiliary switch waiting
    // for its dialog); it goes back into the form, still dirty against the new baseline.
    keepPurpose?: string,
    // Fields whose baseline this write must NOT move: they are written by a panel that commits after
    // the body and settles them itself once its own write lands.
    keepBaseline: readonly (keyof TechCardFormData)[] = [],
  ) {
    // Compare the form immediately before and after the synchronous reconciliation. Edits made
    // while the request was on the wire are already in `typed`; when the merge preserves them they
    // cannot become a false history boundary merely because they differ from the server snapshot.
    const typed = cloneFormValues(form.getValues());
    const finishHistoryReconciliation = undoHistory.api.beginServerReconciliation();
    // The merge, the baseline key by key (R-1) and the sparse dirty map (R-8) live beside the machine
    // (useTechCardAutosave.ts), where the probe runs them on a real RHF form.
    try {
      settleFormAfterSave(form, before, settled, {
        keepPurpose,
        keepBaseline,
        serverLists: assignServerLists,
      });
    } finally {
      finishHistoryReconciliation();
    }
    if (typed && historyArrayIdentityChanged(typed, form.getValues())) undoHistory.api.clear();
  }

  // NF-07 guided convert. The server's purpose lock counts LIVE colourways, and the client already
  // knows them — so the flip is intercepted BEFORE the request instead of coming back as a refusal
  // the operator can do nothing with. The lock's OTHER arms (non-cancelled runs, sold colourways,
  // assembly usage — and the registry grows) are invisible from here and stay the server's refusal;
  // archiving cannot clear those, which is why the dialog promises only the colourway arm.
  const flipsToAuxiliary = (data: TechCardFormData) =>
    isEditMode &&
    toPurposeEnum(data.purpose) === 'TECH_CARD_PURPOSE_AUXILIARY' &&
    toPurposeEnum(storedCard()?.techCard?.purpose) !== 'TECH_CARD_PURPOSE_AUXILIARY';

  const colorwayLabel = (c: { colorwayId?: number; colorCode?: string; baseSku?: string }) =>
    c.baseSku?.trim() || c.colorCode?.trim() || `#${c.colorwayId ?? 0}`;

  // Which colours a convert can seed. A colour is unique per card server-side, so two colourways
  // sharing one code would make the second a guaranteed refusal — dedup here rather than report a
  // "failure" the operator can do nothing about. UPPERCASED because the server uppercases before
  // its own duplicate check: 'blk' and 'BLK' are one colour there, so they must collapse into one
  // here too or the second is sent only to be refused. A colourway with no colour code is skipped
  // outright: there is nothing to register it under.
  const colourCodesOf = (colorways: common_AdminColorwayRef[]) => {
    const seen = new Set<string>();
    for (const c of colorways) {
      const code = c.colorCode?.trim().toUpperCase();
      if (code) seen.add(code);
    }
    return [...seen];
  };
  // Every colour this convert has ever queued, across retries. The archive loop is resumable and
  // `liveColorways` shrinks as it succeeds — so attempt 2's queue no longer contains the colours
  // attempt 1 already archived, and seeding from that queue alone would silently drop them while
  // reporting success. Accumulated BEFORE the loop runs, drained only by a colour that actually
  // landed.
  const seedCodes = useRef(new Set<string>());
  // What the dialog's checkbox promises — the union of what is queued now and what an earlier
  // attempt already archived, so the list names exactly what will be sent. Reading the ref here is
  // safe: it is written before the dialog can re-open, and re-opening is what changes `convert`.
  const seedableCodes = useMemo(
    () => [...new Set([...seedCodes.current, ...colourCodesOf(convert?.colorways ?? [])])],
    [convert],
  );
  // Whether the switch has live colourways to retire first. Without any it is a plain confirmation
  // (D-59: every switch to auxiliary is confirmed in the dialog, not only one that archives).
  const convertArchives = (convert?.colorways.length ?? 0) > 0;

  // THE ONE OPENER OF THE SWITCH DIALOG (D-59): the purpose field's gesture, the chip's «confirm the
  // switch ›», an explicit save over a switch nobody confirmed. Never a write by itself.
  const openConvert = (opts: { data?: TechCardFormData; previousPurpose?: string } = {}) => {
    if (converting) return;
    setConvertReport(null);
    setConvertRefusal(null);
    setConvert({ colorways: liveColorways, ...opts });
  };

  // THE GESTURE (D-59): the purpose field turning auxiliary on a card that saves itself opens the dialog
  // at once — the switch is confirmed where it is made, not at a save nobody presses any more. Only a
  // person's change counts: RHF tags a field's own onChange `change`, while a programmatic write (the
  // quiet save putting a held switch back) carries no type and lands in the safety
  // state instead (`needs-confirm`: the chip opens this same dialog).
  const onPurposeGesture = useRef<(prev: unknown, next: unknown) => void>(() => {});
  onPurposeGesture.current = (prev, next) => {
    if (!autosaveEnabled || convert || converting) return;
    const aux = 'TECH_CARD_PURPOSE_AUXILIARY';
    if (toPurposeEnum(next as string | undefined) !== aux) return;
    if (toPurposeEnum(prev as string | undefined) === aux) return;
    if (toPurposeEnum(storedCard()?.techCard?.purpose) === aux) return;
    openConvert({ previousPurpose: prev as string | undefined });
  };
  useEffect(() => {
    // The value before each change: the watch hands over the values AFTER it.
    let seen: unknown = form.getValues('purpose');
    const sub = form.watch((values, { name, type }) => {
      const now: unknown = (values as Partial<TechCardFormData>).purpose;
      const prev = seen;
      seen = now;
      if (name === 'purpose' && type === 'change' && now !== prev) {
        onPurposeGesture.current(prev, now);
      }
    });
    return () => sub.unsubscribe();
  }, [form]);

  // Cancelled (✕, Esc, «keep sellable»): the switch does not happen. The purpose goes back to what it was
  // before the gesture — or to the saved one when the dialog was opened later — and the auxiliary type
  // with it: the quiet save treats the two as one change (`withoutFlip`).
  function dismissConvert() {
    // Cancelled during the wait (O-60 r4): the confirm stops waiting and archives nothing.
    convertWait.current?.abort();
    setConvertRefusal(null);
    const stored = form.control._defaultValues as Partial<TechCardFormData>;
    const back = convert?.previousPurpose ?? stored.purpose ?? 'TECH_CARD_PURPOSE_SELLABLE';
    setConvert(null);
    if (toPurposeEnum(form.getValues('purpose')) !== 'TECH_CARD_PURPOSE_AUXILIARY') return;
    form.setValue('purpose', back, { shouldDirty: true });
    if (!deepEqual(form.getValues('auxSubtype'), stored.auxSubtype)) {
      form.setValue('auxSubtype', stored.auxSubtype, { shouldDirty: true });
    }
  }

  async function doSubmit(data: TechCardFormData): Promise<SaveResult> {
    // handleSubmit validated the whole form: whatever the quiet check listed is answered.
    setSilentIssues([]);
    // D-59: a switch to auxiliary is confirmed in its dialog, with colourways to retire or without. An
    // explicit save (⌘S, a release's pre-flush) over a switch nobody confirmed opens it, and writes nothing.
    if (flipsToAuxiliary(data)) {
      openConvert({ data });
      return { outcome: 'needs-confirm' };
    }
    const r = await writeTechCard(data, { mode: 'explicit' });
    return {
      outcome: r.outcome,
      message: r.message,
      failure: r.failure,
      refusalMessage: r.refusalMessage,
    };
  }

  // «archive & switch»: retire every live colourway, then run the same save again. Client-guided and
  // NOT atomic — there is no server RPC that does both — so every exit says exactly what happened.
  // Archiving a colourway touches `product` only (it does not bump tech_card.lock_version), so the
  // save that follows still claims the version this page loaded; a genuine 409 here is a real
  // concurrent edit and falls through to the existing conflict modal.
  async function confirmConvert() {
    if (!convert || converting || convertWaiting || convertWait.current) return;
    const queue = convert.colorways;
    const archived: string[] = [];
    // D-59: opened at the gesture, a quiet write of the edits before it may still be on the wire — the
    // switch goes out after it, never beside it. The flush writes nothing itself (the dialog holds the
    // autosave: its cycle answers `needs-confirm`); it only waits for the one in flight.
    // O-60 r4 (P1-2): the wait is cancelable and bounded — nothing has happened yet.
    setConvertRefusal(null);
    const wait = new AbortController();
    convertWait.current = wait;
    setConvertWaiting(true);
    let waited: ConvertWait;
    try {
      waited = await waitForTheWrite(autosave.flush('convert'), wait.signal, CONVERT_WAIT_MS);
    } finally {
      if (convertWait.current === wait) convertWait.current = null;
      setConvertWaiting(false);
    }
    // What the wait ended in, and the page as it stands NOW — read right here, immediately before the
    // irreversible part (D-66′, T61 r5): one table decides (convert-wait.ts). A cancel or a page that left
    // says nothing; a wait that ran out says so in the dialog, its confirm live again; a conflict, a
    // refused last write, a card that stopped saving (401/403, a release elsewhere) or an answer nobody
    // expected close the dialog with why — and archive nothing.
    const verdict = convertVerdict(waited, {
      mounted: pageMounted.current,
      saves: autosave.savesNow(),
      conflict: conflictOpen.current,
      refusal: autosave.refusalNow(),
    });
    if (!verdict.go) {
      if (verdict.keep) setConvertRefusal(verdict.say ?? null);
      else if (verdict.say) {
        setConvert(null);
        notify({ sev: 'error', subject: cardSubject(), text: 'not switched', detail: verdict.say });
      }
      return;
    }
    // Archiving colourways and changing purpose are one-way server actions. Nothing from the
    // editable card may be replayed across that boundary.
    undoHistory.api.clear();
    // Held across the check, the archive loop AND the save that follows: this path bypasses
    // form.handleSubmit, so `isSubmitting` never rises, and the dialog's own button, the history's
    // restore and the fullscreen's doors read `converting` to stay shut while the flip PUT is in flight.
    setConverting(true);
    try {
      // …and there is no payload yet: the form is checked now, with the walk to the first field when it
      // does not validate. The switch stays in the form; once the field is fixed, the quiet save holds it
      // and the chip's «confirm the switch ›» brings this dialog back.
      const data = convert.data ?? (await validatedValues());
      if (!data) {
        setConvert(null);
        return;
      }
      // Banked BEFORE anything can fail: whatever this attempt archives stops being a live colourway,
      // so a later retry would never see these codes again.
      for (const code of colourCodesOf(queue)) seedCodes.current.add(code);
      try {
        for (const c of queue) {
          // expectedVersion is echoed per the RPC contract; the server enforces the transition on the
          // colourway's own lifecycle_status, so a sequential loop needs no re-read between calls.
          await adminService.ArchiveColorwayByID({
            colorwayId: c.colorwayId,
            expectedVersion: c.lockVersion ?? 0,
          });
          // Remembered before the label: this is what keeps a retry from re-archiving it.
          archivedIds.current.add(c.colorwayId ?? 0);
          archived.push(colorwayLabel(c));
        }
      } catch (error) {
        const failed = queue[archived.length];
        setConvert(null);
        setConvertReport(
          `archived ${archived.length} of ${queue.length}${
            archived.length ? ` (${archived.join(', ')})` : ''
          } — «${colorwayLabel(failed ?? {})}» failed: ${
            // Deliberately NOT techCardErrorMessage: this is a COLOURWAY transition, and that helper's
            // copy talks about the tech card ("re-open it to Draft"), which would misdirect.
            error instanceof Error ? error.message : 'unknown error'
          }. ` +
            'The card is STILL SELLABLE and nothing was flipped — restore each archived colourway ' +
            'from its own page while it stays sellable, or confirm the switch again (the chip in the ' +
            'header) to retry the rest.',
        );
        // Тот же неуспех и тот же довод: отчёт о наполовину состоявшемся переводе — баннер на
        // странице, и под оверлеем его никто не прочтёт.
        leaveFullscreen();
        reportFailure({ text: 'convert stopped', detail: 'the card is still sellable' }, true);
        return;
      }
      // The card's colourway list drives the lock warning and the release gate; it is stale the
      // moment the loop finishes. Refetch (don't await — the save below reads the form, not the
      // query, and archivedIds already covers the gap).
      if (numId) queryClient.invalidateQueries({ queryKey: techCardKeys.detail(numId) });
      setConvert(null);
      const { bodySaved, ok, outcome, message, failure, refusalMessage } =
        await writeTechCard(data);
      // R-7: the autosave handed this write to the dialog and does not run it, so it hears the outcome
      // here — its status ends where the write did (no «unsaved · confirm the switch ›» over a card
      // that is saved), and a quiet card gets the same bookkeeping as after its own cycle (history).
      autosave.settleExternal({ outcome, message, failure, refusalMessage }, 'convert');
      if (ok) {
        // Only now: the card has to BE auxiliary before a colour variant is allowed on it (the
        // server refuses one on a sellable card), so seeding is a follow-up to the flip, not part
        // of it. Nothing here can un-flip the card — a failed colour is a retry from «output
        // material», which is exactly what the report says.
        // Every colour banked across ALL attempts, not just this queue: a resumed convert must
        // still seed what the earlier attempt archived.
        const codes = [...seedCodes.current];
        if (seedColours && codes.length > 0 && numId) {
          // Background work after the switch: one job, settled in place.
          const job = notify({
            sev: 'job',
            subject: cardSubject(),
            text: `registering ${codes.length} colours`,
          });
          const { created, failed } = await seedColourVariants(numId, codes);
          // Drain only what landed. A colour that failed stays banked so the next attempt retries
          // exactly it, and one already created is never re-sent (that would refuse as a duplicate).
          for (const code of created) seedCodes.current.delete(code);
          // The save's own invalidation already fired BEFORE these writes existed, so the seed has
          // to repeat it — same three keys the variants panel uses.
          queryClient.invalidateQueries({ queryKey: techCardKeys.detail(numId) });
          queryClient.invalidateQueries({ queryKey: techCardKeys.lists() });
          queryClient.invalidateQueries({ queryKey: techCardKeys.pipeline() });
          if (failed.length > 0) {
            setConvertReport(
              `the card IS auxiliary now and ${created.length} of ${codes.length} colour ` +
                `variant(s) were registered. Not registered: ${failed
                  .map((f) => `${f.code} — ${f.message}`)
                  .join('; ')}. ` +
                'Nothing else is pending — retry each one from «output material» on the header tab.',
            );
            // Неуспех ПОСЛЕ состоявшегося сохранения — но и отчёт с перечнем незарегистрированных
            // цветов, и путь к повтору («output material» на вкладке шапки) стоят под оверлеем:
            // правило «любой неуспех закрывает» покрывает и хвост управляемого перевода.
            leaveFullscreen();
            updateNotify(job, {
              sev: 'warn',
              text: `registered ${created.length} of ${codes.length}`,
              bad: `${failed.length} failed`,
              detail: failed.map((f) => `${f.code} — ${f.message}`).join('; '),
            });
          } else {
            updateNotify(job, {
              sev: 'ok',
              text: `auxiliary · ${created.length} colours`,
            });
          }
        }
        return;
      }
      // Two different truths, and telling them apart is the whole point of bodySaved. If the body
      // PUT landed, the card IS auxiliary now and those colourways can no longer be restored —
      // promising otherwise would send the operator to a page whose restore button refuses.
      setConvertReport(
        bodySaved
          ? `archived ${archived.length} colourway(s) (${archived.join(', ')}) and the switch to ` +
              'AUXILIARY DID save — but a staged panel did not (see the banner above; what failed is ' +
              'still staged, and the card retries it on its own). The archived colourways can ' +
              'no longer be restored: the card is auxiliary now and un-archiving is refused ' +
              'for an auxiliary style.'
          : `archived ${archived.length} colourway(s) (${archived.join(', ')}) but the switch to ` +
              'auxiliary did NOT save — see the error above. The card is still SELLABLE, so every one ' +
              'of them can still be restored from its own page; after a successful flip that stops ' +
              'working (an auxiliary style refuses to un-archive a colourway).',
      );
    } finally {
      setConverting(false);
    }
  }

  // Surface validation failures — otherwise clicking Save with an invalid field (e.g. a tab the
  // user can't see) does nothing and looks like a broken button. Every errored field renders red on
  // its own (aria-invalid, styled once in ui/form + ui/components/input); this routine additionally
  // walks the user to the FIRST one: switch to its tab, focus it, scroll it into view, pulse it.
  const onInvalid = (errors: FieldErrors<TechCardFormData>) => {
    const flat = flattenFieldErrors(errors as FieldErrors);
    if (flat.length === 0) {
      // Тот же закон «любой неуспех закрывает», что и ниже: отвести к полю нечем, но красные
      // рамки, которые тост просит проверить, стоят под оверлеем — совет смотреть на то, чего
      // не видно, хуже, чем просто показать страницу.
      leaveFullscreen();
      // The autosave's failure line says it on a saved card; a new card gets the callout.
      if (!autosaveEnabled) setFormError('check the fields with errors');
      return;
    }
    const first = flat[0];
    const tab = errorTabFor(errorRootKey(first.path));
    // Фулскрин уходит ПЕРВЫМ: и переключение вкладки, и пульс поля ниже происходят под оверлеем,
    // и без этого «save» из полноэкранной схемы кончался бы одним тостом над неизменившимся
    // экраном.
    leaveFullscreen();
    setActiveTab(tab);
    setFocusTarget((prev) => ({ path: first.path, nonce: (prev?.nonce ?? 0) + 1 }));
    // The toast ALWAYS carries the concrete dotted path AND the message — never just a tab name.
    // If the path has no reachable input (a container we forgot to open, a field behind a
    // permission, a schema key with no control), this line is the safety net that keeps the error
    // diagnosable instead of a dead end where Save silently does nothing.
    const tabLabel = TABS.find((t) => t.id === tab)?.label ?? tab;
    const more = flat.length > 1 ? ` (+${flat.length - 1})` : '';
    if (!autosaveEnabled)
      setFormError(`${tabLabel} → ${first.path} — ${first.message || 'invalid'}${more}`);
  };
  // THE EXPLICIT SAVE as one promise with a verdict: validation with the walk to the first error,
  // the convert dialog for a sellable→auxiliary flip, the success toast. On a saved card it runs
  // through the autosave's queue (⌘S, the form's implicit submit, «keep mine», the release doors) —
  // never from a button: the card has none (O-60) — so there is never a second write in flight beside
  // an autosave cycle.
  const explicitSave = () =>
    new Promise<SaveResult>((resolve) => {
      form
        .handleSubmit(
          async (data) => resolve(await doSubmit(data)),
          (errors) => {
            onInvalid(errors);
            resolve({ outcome: 'invalid' });
          },
        )()
        .catch((error) =>
          resolve({ outcome: 'error', message: techCardErrorMessage(error, 'save failed') }),
        );
    });
  // The same check without the write: the validated values, or null after the walk to the first error.
  // The switch dialog opened at the gesture uses it on confirm (D-59).
  const validatedValues = () =>
    new Promise<TechCardFormData | null>((resolve) => {
      form
        .handleSubmit(
          (data) => resolve(data as TechCardFormData),
          (errors) => {
            onInvalid(errors);
            resolve(null);
          },
        )()
        .catch(() => resolve(null));
    });
  // ═══ THE GUIDED CREATE — ONE PIPELINE, ONE FLIGHT (onboarding S4, amendments A3–A5) ══════════
  // create → the staged panels (the style facts) → a forced read of the card → the page adopts it
  // and the form settles against it → the card's own address, on the SAME mount. The autosave stays
  // off for all of it: it turns on only with the address (`autosaveEnabled` reads the route id), by
  // which time the page stands on the version the server holds, and an edit typed while the create
  // was in flight is still dirty against it (the deep `before` snapshot) and is the autosave's first
  // write. The flight is installed synchronously: two triggers in one tick (a blur and the footer)
  // share one promise, so neither a second row nor a second staging commit can start.
  //   `land` — where it opens: `card` when the fields themselves completed it (the person is still
  //   typing on CARD DETAILS), `mood` when the footer's `next · moodboard ›` asked for it.
  //   `loud` — the footer / Enter: refusals are published on the fields; the field commits are quiet.
  const createFlight = useRef<Promise<number | undefined> | null>(null);
  const createGuided = (land: 'card' | 'mood', loud: boolean): Promise<number | undefined> => {
    if (createFlight.current) return createFlight.current;
    const flight = runGuidedCreate(land, loud).catch((error) => {
      notify({
        sev: 'error',
        subject: cardSubject(),
        text: 'not created',
        detail: techCardErrorMessage(error, 'the card could not be created'),
        action:
          failureClassOfError(error) === 'transient'
            ? { label: 'retry', onClick: () => void createGuided(land, true) }
            : undefined,
      });
      return undefined;
    });
    createFlight.current = flight;
    void flight.then((id) => {
      // A refusal lets the next commit try again; a created card keeps its answer.
      if (!id && createFlight.current === flight) createFlight.current = null;
    });
    return flight;
  };
  async function runGuidedCreate(
    land: 'card' | 'mood',
    loud: boolean,
  ): Promise<number | undefined> {
    const parse = async (): Promise<TechCardFormData | null> => {
      if (loud) return validatedValues();
      const parsed = await techCardSchema.safeParseAsync(form.getValues());
      return parsed.success ? (parsed.data as TechCardFormData) : null;
    };
    let data = await parse();
    if (!data || !createReady(data).ok) return undefined;
    let resuggested = false;
    let newId: number | undefined;
    // What the form held when the create started, deep — the settle below keeps every edit made
    // since as the operator's own, still dirty.
    let before = cloneFormValues(form.getValues());
    for (;;) {
      const { payload } = gateTechCardPayload(
        mapFormToTechCardInsert(data, undefined, canWriteCosting, fusingBaseResolver(undefined)),
        { serverSpeaksDesign: designBandSpeaks },
      );
      try {
        const created = await createTechCard.mutateAsync({
          techCard: payload,
          clientRequestId: clientRequestId.current,
          guided: true,
        });
        newId = created?.id ?? undefined;
        break;
      } catch (error) {
        // A generated style number taken in the moment since it was proposed: propose again, once.
        const taken = extractFieldViolations(error).some(
          (v) => /style_number$/.test(v.field) && /already/i.test(v.description),
        );
        const sku = parseSeasonToSku(data.season);
        if (
          taken &&
          !resuggested &&
          data.styleNumberSource === 'STYLE_NUMBER_SOURCE_GENERATED' &&
          sku
        ) {
          resuggested = true;
          // Codex 2: only over the number that was SENT. One the person changed while the create
          // was on the wire is theirs — not overwritten, and the refusal is not about it: their own
          // commit (blur, SUGGEST) tries again.
          const untouched = () =>
            form.getValues('styleNumber') === data?.styleNumber &&
            form.getValues('styleNumberSource') === data?.styleNumberSource;
          if (!untouched()) return undefined;
          try {
            const next = (await adminService.SuggestStyleNumber({ skuSeason: sku })).styleNumber;
            if (!untouched()) return undefined;
            if (next?.trim()) {
              form.setValue('styleNumber', next.trim(), { shouldDirty: true });
              form.setValue('styleNumberSource', 'STYLE_NUMBER_SOURCE_GENERATED', {
                shouldDirty: true,
              });
              const again = await parse();
              if (again) {
                data = again;
                before = cloneFormValues(form.getValues());
                continue;
              }
            }
          } catch {
            // No fresh proposal: the refusal below is pinned to the field as it came.
          }
        }
        applyServerFieldErrors(error, form.setError, { stripPrefixes: ['tech_card'] });
        if (loud) {
          const said = techCardErrorMessage(error, 'the card could not be created');
          // A refusal of what was typed stands over the form; a lost request is news.
          if (failureClassOfError(error) === 'refused') setFormError(said);
          else
            notify({
              sev: 'error',
              subject: cardSubject(),
              text: 'not created',
              detail: said,
              action:
                failureClassOfError(error) === 'transient'
                  ? { label: 'retry', onClick: () => void createGuided(land, true) }
                  : undefined,
            });
        }
        return undefined;
      }
    }
    if (!newId) return undefined;
    createdIdRef.current = newId;
    // The style facts panel stages against the id (A7): a sync render lets its staging effect run
    // against the new id before the queue is committed.
    const minted = newId;
    flushSync(() => setCreatedId(minted));
    const firstColour = pendingCreateColour.current;
    if (firstColour) {
      const seeded = await seedColourVariants(newId, [firstColour]);
      if (seeded.created.length > 0) pendingCreateColour.current = '';
      if (seeded.failed.length > 0) {
        setStagingError(`card created · colour not added: ${seeded.failed[0].message}`);
      }
    }
    const outcome = await staging.commitAll();
    // The card exists; what failed stays staged and the autosave carries it through the UPDATE path
    // once the card's address is open.
    const stagedNote = outcome.failed
      ? `the card is created — «${outcome.failed.change.label}» failed: ${techCardErrorMessage(outcome.failed.error, 'unknown error')}. It is still staged and is saved again with the next change.`
      : null;
    if (stagedNote) setStagingError(stagedNote);
    // The forced read: the version every later write claims is the server's, not mount-time zero.
    // Codex 3: there is no going on without it. Opening the card cold would remount the form and drop
    // what was typed during the create; opening it warm would arm the autosave on version zero. So
    // the form stays as it is, the autosave stays off (the address is still /add-tech-card), and the
    // read is retried with a growing pause until it answers — said once, on the page's banner.
    let fresh: common_TechCard | undefined;
    let said = false;
    for (let attempt = 0; !fresh; attempt++) {
      if (!pageMounted.current) return newId;
      try {
        fresh = (
          await adminService.GetTechCard({
            id: newId,
            vatCountryCode: undefined,
            clothFormSizeId: undefined,
            clothFormModelId: undefined,
          })
        ).techCard;
      } catch {
        fresh = undefined;
      }
      if (fresh) break;
      if (attempt >= 2 && !said) {
        said = true;
        setStagingError(
          stagedNote
            ? `${stagedNote} Reading the card back failed — retrying.`
            : 'the card is created, but reading it back failed — retrying',
        );
      }
      await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** attempt, 10_000)));
    }
    if (said) setStagingError(stagedNote);
    if (!pageMounted.current) return newId;
    // The studio opens on the step asked for; a create pressed from another tab (the labels prompt,
    // the fullscreen save) stays on that tab.
    const address =
      activeTab === 'studio'
        ? `${ROUTES.techCards}/${newId}?tab=studio&step=${land}`
        : `${ROUTES.techCards}/${newId}?tab=${activeTab}`;
    adopt(fresh);
    queryClient.setQueryData(techCardKeys.detail(newId), fresh);
    const server = mapTechCardToForm(fresh);
    const { signoffs, patterns, bomItems } = assignServerLists(data, server);
    settleAfterBodySave(
      before,
      {
        values: dropTopstitchMeasured({
          ...data,
          signoffs,
          patterns,
          bomItems,
          construction: server.construction,
          assemblyCleared: false,
          mediaCleared: false,
        }),
        server,
      },
      undefined,
      STYLE_FACT_KEYS,
    );
    onCreated?.(newId);
    navigate(address, { replace: true });
    return newId;
  }
  // Field commits on a guided new card: a blur of name / style number, a pick of category / season
  // (both commit through `setValue`). Never a keystroke — a card is not created halfway through a name.
  const [commitTick, setCommitTick] = useState(0);
  useEffect(() => {
    if (!guidedCreate) return;
    const sub = form.watch((_v, { name, type }) => {
      // A typed style number is NOT a commit: its keystrokes arrive as `change` events (and the
      // first one flips `styleNumberSource` to MANUAL — not watched for that reason, review M1); it
      // commits on blur. A style number WRITTEN by SUGGEST (`setValue`, no event type) is a commit.
      if (
        name === 'categoryId' ||
        name === 'season' ||
        (name === 'styleNumber' && type !== 'change')
      )
        setCommitTick((t) => t + 1);
    });
    return () => sub.unsubscribe();
  }, [form, guidedCreate]);
  const onCardFieldBlur = (e: React.FocusEvent) => {
    // The field's form path: its `[data-field]` anchor (FormItem, the style number cell) — the inputs
    // themselves carry no `name` attribute.
    const target = e.target as HTMLElement;
    const field =
      target.closest?.('[data-field]')?.getAttribute('data-field') ?? target.getAttribute?.('name');
    if (guidedCreate && (field === 'name' || field === 'styleNumber')) setCommitTick((t) => t + 1);
  };
  useEffect(() => {
    // A5: the guided path is the ONLY one that creates by itself.
    if (!guidedCreate || commitTick === 0) return;
    if (createdIdRef.current || createFlight.current) return;
    if (!createReady(form.getValues()).ok) return;
    void createGuided('card', false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitTick, guidedCreate]);

  // Every «save» door of the page. A new card has no autosave: `add` IS the save — except on the
  // guided path, where the save is the guided create (Enter in a field, the fullscreen save).
  const save = () =>
    autosaveEnabled
      ? autosave.saveNow('button')
      : guidedCreate
        ? createGuided('card', true).then(
            (created): SaveResult => ({ outcome: created ? 'complete' : 'invalid' }),
          )
        : explicitSave();

  // THE AUTOSAVE'S WRITE (mode 'silent'). The controller has already validated QUIETLY (the schema's
  // own parse, nothing published onto the fields — Codex M-02); here the values are parsed exactly as
  // handleSubmit would hand them to doSubmit (zod OUTPUT, defaults and all).
  //
  // M-03 → D-59: a sellable→auxiliary flip is confirmed at its gesture — the purpose field opens its
  // dialog. A flip that still reaches a quiet write unconfirmed (a confirm that could not write the
  // card) is HELD: the write carries the STORED purpose so every other edit still lands,
  // the flip goes back into the form afterwards, and the status says `needs-confirm` — the safety
  // state, whose chip opens the dialog, never a write.
  async function silentSave(): Promise<SaveResult> {
    const parsed = await techCardSchema.safeParseAsync(form.getValues());
    if (!parsed.success) {
      const issues = quietIssues(parsed.error);
      setSilentIssues(issues);
      return { outcome: 'invalid', errorsCount: issues.length };
    }
    let data = parsed.data as TechCardFormData;
    let keepPurpose: string | undefined;
    if (flipsToAuxiliary(data)) {
      const stored = form.control._defaultValues as Partial<TechCardFormData>;
      const withoutFlip = (v: Partial<TechCardFormData>) => ({
        ...v,
        purpose: undefined,
        auxSubtype: undefined,
      });
      if (
        staging.peek().length === 0 &&
        deepEqual(withoutFlip(form.getValues()), withoutFlip(stored))
      ) {
        return { outcome: 'needs-confirm' };
      }
      keepPurpose = data.purpose;
      data = { ...data, purpose: stored.purpose ?? 'TECH_CARD_PURPOSE_SELLABLE' };
    }
    const r = await writeTechCard(data, {
      mode: 'silent',
      autoStage: autoStageInFlight.current,
      keepPurpose,
    });
    return {
      outcome: r.outcome,
      message: r.message,
      pendingConfirm: keepPurpose !== undefined && r.outcome === 'complete',
      failure: r.failure,
      refusalMessage: r.refusalMessage,
    };
  }

  // «keep mine & overwrite» — the conflict modal's other exit. Read the card's CURRENT version off
  // the server, then re-run the same save carrying it: the form's values are untouched, so the
  // operator's edits land on top of the other editor's, which is exactly what the button offers. The
  // old handler only closed the modal, leaving the stale version in place — every retry 409'd again
  // and the only way out was «reload theirs», discarding the work.
  const keepMineAndOverwrite = async () => {
    if (!numId) return;
    try {
      const res = await adminService.GetTechCard({
        id: numId,
        vatCountryCode: undefined,
        clothFormSizeId: undefined,
        clothFormModelId: undefined,
      });
      lockOverride.current = res.techCard?.lockVersion ?? 0;
      // The operator's own choice (M-3): this page stands on their card from here, and the write below
      // claims its version. MJ-1: what the operator did NOT change takes their card first — «keep mine»
      // keeps the operator's changes, not the body the conflict found under them; left as it was, that
      // body went out with this write (or, with no body work, with the next unrelated edit's write,
      // under their version, unrefused).
      if (res.techCard) {
        rebaseOnto(res.techCard);
        adopt(res.techCard);
        // ⌘Z right after «keep mine» must not put the pre-rebase callouts back over theirs.
        calloutHistory.reset();
      }
      // И САМУ КАРТОЧКУ, А НЕ ТОЛЬКО НОМЕР ВЕРСИИ. Прочитанное здесь — это то, ЧТО лежит на
      // сервере сейчас, и от него зависит не только замок: маппер записи спреадит `original`
      // (поля, которых форма не ведёт), а щиты совместимости решают по нему, объявлять ли
      // намерение снять узлы и снимки. Взяв одну версию и оставив в кэше вчерашнюю карточку, мы
      // получали ровно тот отказ, от которого эта кнопка спасает: соседняя вкладка добавила узлы,
      // наша карточка о них не знает, `assemblyCleared` зажат в false «потому что узлов нет» —
      // и сервер отвергает запись, а кнопка «не потеряй работу» упирается в «перезагрузи и потеряй».
      // `res.techCard`, NOT `res` (волна 25.09): the detail key holds the CARD, as useTechCard and
      // withServerAssignedValues write it. The whole response here turned the `techCard` prop into
      // `{ techCard: <card> }` — harmless only while the retry below ran through a closure from the
      // render BEFORE this write; the autosave runs the LATEST closure, which would have mapped the
      // wrapper as the card.
      queryClient.setQueryData(techCardKeys.detail(numId), res.techCard);
    } catch (error) {
      notify({
        sev: 'error',
        subject: cardSubject(),
        text: 'not overwritten',
        bad: 'version not read',
        detail: techCardErrorMessage(
          error,
          'could not read the server’s version, nothing was written',
        ),
        action: { label: 'retry', onClick: () => void keepMineAndOverwrite() },
      });
      return;
    }
    // Through the autosave's queue as an EXPLICIT save. The operator's own choice is what lifts the
    // pause on a conflict — the ONLY thing that does, ⌘S included (M-01; B-02: the autosave never
    // picks «keep mine» by itself) — and it is lifted only now, with the current version in hand.
    // Answered (mn-5): writes may go out again — this one first.
    conflictOpen.current = false;
    setConflict(false);
    autosave.resolveConflict();
    void save();
  };
  // G1 (волна 25.09): the approval travels as a FORM VALUE, set dirty before the save. It used to be
  // passed only into the validated payload — and on a pristine form writeTechCard skips the body
  // (`bodyDirty` false), so «release ▸» and «back to draft» wrote nothing. The old worry — a failed
  // validation leaving the card in an ungated state that a later plain save would persist — is
  // answered by putting the SAVED value back whenever a write carrying this approval did not land:
  // otherwise the autosave would ship RELEASED with the next unrelated edit, past the gate the
  // operator was shown.
  //
  // B-08: and the approval is the LAST write. Everything else is flushed first, to a quiet card: a
  // release that shared its write with the ordinary work could freeze the card with a panel failed
  // or an edit still in flight — and a released card no longer saves, so that work would be stranded.
  // If the ordinary flush does not end quiet, nothing is released: the chip, the modal or the walk to
  // the field already says why.
  const submitWithApproval = async (next: string) => {
    if (autosaveEnabled) {
      const before = await autosave.saveNow(`before:${next}`);
      if (before !== 'ok' && before !== 'nothing') {
        // R-10: nothing moved, and the door says why. A conflict has opened its decision already, and
        // an invalid card whose errors are on the fields was just walked to the first of them; every
        // other refusal used to leave the button doing nothing at all.
        const published =
          flattenFieldErrors(form.control._formState.errors as FieldErrors).length > 0;
        if (before === 'conflict' || (before === 'invalid' && published)) return;
        const why =
          before === 'off'
            ? 'this card is not saving right now — reload it'
            : flushRefusalSentence(before, autosave.errorsCount, autosave.refusalNow());
        notify({
          sev: 'error',
          subject: cardSubject(),
          text: next === RELEASED ? 'not released' : 'not back to draft',
          detail: why,
        });
        return;
      }
    }
    // Approval/release changes the lifecycle the editable history belongs to. The pre-flush above
    // has made the ordinary work durable; cut both stacks before writing the lifecycle transition.
    undoHistory.api.clear();
    approvalAttempt.current = { next, landed: false };
    form.setValue('approvalState', next, { shouldDirty: true });
    let landed = false;
    try {
      if (autosaveEnabled) await autosave.saveNow(`approval:${next}`);
      else await explicitSave();
    } finally {
      landed = approvalAttempt.current?.landed ?? false;
      approvalAttempt.current = null;
      // m3: back to the approval this page stands on NOW — the baseline, which a re-read during the
      // pre-flush may have moved — not the one read before it: that stale value would go out with the
      // next autosave and undo another editor's approval change.
      if (!landed) {
        const standing =
          ((form.control._defaultValues as Partial<TechCardFormData>).approvalState as
            | string
            | undefined) || DRAFT;
        form.setValue('approvalState', standing, { shouldDirty: true });
      }
    }
    // Typed while the release was on the wire: the card is frozen now and saves nothing more — and no
    // draft keeps it (O-64, D-63), so it is said plainly.
    if (landed && next === RELEASED && (bodyWorkOf(form) || staging.peek().length > 0)) {
      notify({
        sev: 'warn',
        subject: cardSubject(),
        text: 'released',
        bad: 'late edits not saved',
        detail: 'edits made while it was being released were not saved — the card is frozen',
      });
    }
  };

  // M-02: the autosave's check — the schema's own parse over the live values, nothing published onto
  // the fields. What it finds is counted on the chip and listed in the warnings organ; a field turns
  // red when the operator asks: ⌘S, opening the chip, a warnings row.
  const quietValidate = async () => {
    const parsed = await techCardSchema.safeParseAsync(form.getValues());
    const issues = parsed.success ? [] : quietIssues(parsed.error);
    setSilentIssues(issues);
    return { ok: parsed.success, errors: issues.length };
  };

  const autosave = useTechCardAutosaveController({
    enabled: autosaveEnabled,
    halted: () => haltedRef.current !== null,
    // The convert dialog owns the write it intercepted (confirmConvert re-runs it).
    paused: !!convert || converting || restoringSnapshotId !== null,
    form,
    stagingRevision: staging.revision,
    hasStaged: () => staging.peek().length > 0,
    save: (mode) => (mode === 'explicit' ? explicitSave() : silentSave()),
    validate: quietValidate,
    // LIVE errors (the published ones: an explicit save, a server violation), before any re-render.
    countErrors: () => flattenFieldErrors(form.control._formState.errors as FieldErrors).length,
    // M2: a style fact is work only through the style panel's queue — the body never writes it.
    bodyWork: () => bodyWorkWithFusing(),
    getBaseLockVersion: () => base.current.version,
    adoptBase: adoptExternalBase,
  });
  // L16: the rebuild a page before this one owed (the tab closed or reloaded before it succeeded). The
  // rebuild is idempotent: sheets that are already right are reused and nothing is written.
  useEffect(() => {
    if (!autosaveEnabled || !numId || !fuseOwed(numId)) return;
    if (staging.peek().some((c) => c.key === FUSING_SHEETS_KEY)) return;
    staging.stage(
      fusingSheetsChange(
        numId,
        (v) => {
          ownBodyVersion.current = v;
        },
        saveSessionId,
      ),
    );
    autosave.request('fusing-owed');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosaveEnabled, numId]);

  const undoHistory = useTechCardUndoHistory({
    scope: numId ?? clientRequestId.current,
    enabled: autosaveEnabled,
    form,
    autosave,
  });

  const restoreVersion = async (snapshotId: number) => {
    if (!numId || restoreFlight.current) return;
    restoreFlight.current = true;
    setRestoringSnapshotId(snapshotId);
    // A server restore replaces the editing universe. Cut immediately, before any wait or request,
    // then suppress only the synchronous reset that makes the returned card the new form baseline.
    undoHistory.api.clear();
    try {
      // Let a body write that was already on the wire settle first. The state update above pauses a
      // pending debounce, so an unsaved local form is deliberately discarded by this no-confirm door.
      await autosave.whenSettled();
      const response = await adminService.RestoreTechCardSnapshot({
        techCardId: numId,
        snapshotId,
        expectedLockVersion: claimVersion(),
      });
      const fresh = response.techCard;
      if (!fresh) throw new Error('no card returned');

      staging.clear();
      undoHistory.api.clear();
      adopt(fresh);
      lockOverride.current = null;
      ownBodyVersion.current = null;
      needsRead.current = false;
      lastBody.current = null;
      calloutHistory.reset();
      setStagingError(null);
      setFormError(null);
      setVersionSkew(null);
      setPresenceLoss(null);
      setSilentIssues([]);
      const finishHistoryReconciliation = undoHistory.api.beginServerReconciliation();
      try {
        form.reset(mapTechCardToForm(fresh));
      } finally {
        finishHistoryReconciliation();
      }
      queryClient.setQueryData(techCardKeys.detail(numId), fresh);
      autosave.settleExternal({ outcome: 'complete' }, 'version-restore');

      // detail also owns the snapshot/readiness children. The list refetch is what makes the
      // server-created `restore:…` version appear the next time the chip opens.
      void queryClient.invalidateQueries({ queryKey: techCardKeys.detail(numId) });
      void queryClient.invalidateQueries({ queryKey: techCardKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: techCardKeys.pipeline() });
    } catch (error) {
      const status = failureStatus(error);
      if (status === 409) {
        leaveFullscreen();
        openConflict();
        autosave.settleExternal(
          { outcome: 'conflict', message: 'saved elsewhere' },
          'version-restore',
        );
      } else {
        reportFailure(
          {
            text: 'not restored',
            detail: techCardErrorMessage(error, 'restore failed'),
          },
          false,
        );
      }
    } finally {
      restoreFlight.current = false;
      setRestoringSnapshotId(null);
    }
  };

  async function withCurrentPatternSave(
    cardId: number | undefined,
    lock: number | undefined,
    perform: (
      read: () => Promise<common_TechCard>,
      checkWrite: () => void,
    ) => Promise<common_TechCard>,
  ) {
    if (
      !cardId ||
      numId !== cardId ||
      !canWrite(SECTION.techCards) ||
      frozen ||
      writing.current ||
      conflictOpen.current ||
      lockOverride.current != null ||
      needsRead.current ||
      claimVersion() !== lock ||
      bodyWorkOf(form) ||
      staging.peek().length
    )
      throw new Error(
        'Save pending edits and reopen the current pattern before applying this change.',
      );
    const release = autosave.holdWrites();
    guardedPatternWriteInFlight.current = true;
    writing.current += 1;
    try {
      const fresh = await perform(
        async () => {
          const { techCard } = await adminService.GetTechCard({
            id: cardId,
            vatCountryCode: undefined,
            clothFormSizeId: undefined,
            clothFormModelId: undefined,
          });
          if (!techCard) throw new Error('The saved card could not be read.');
          return techCard;
        },
        () => {
          if (
            bodyWorkOf(form) ||
            staging.peek().length ||
            writing.current !== 1 ||
            claimVersion() !== lock ||
            conflictOpen.current ||
            lockOverride.current != null
          )
            throw new Error('The card changed. Reopen the current pattern.');
          needsRead.current = true;
        },
      );
      ownBodyVersion.current = fresh.lockVersion ?? null;
      reconcileRead(fresh);
      ownBodyVersion.current = null;
      needsRead.current = false;
      queryClient.setQueryData(techCardKeys.detail(cardId), fresh);
    } finally {
      guardedPatternWriteInFlight.current = false;
      writing.current -= 1;
      release();
      if (writing.current === 0) queueMicrotask(reconcileLatest);
    }
  }
  async function saveGuardedPieceRename(intent: GuardedSavedPieceRename) {
    await withCurrentPatternSave(
      intent.row.techCardId,
      intent.row.cardLockVersion,
      (read, checkWrite) =>
        writeGuardedSavedPieceRename(intent, {
          read,
          verifyAttachment: verifyGuardedSavedPieceRenameAttachment,
          update: async (guardedPieceRename) => {
            checkWrite();
            try {
              return (
                await updateTechCard.mutateAsync({
                  id: intent.row.techCardId,
                  expectedLockVersion: intent.row.cardLockVersion,
                  guardedPieceRename,
                })
              ).lockVersion;
            } catch (error) {
              throw new Error(techCardErrorMessage(error, 'The saved piece rename was refused.'));
            }
          },
        }),
    );
  }
  const saveGuardedPieceJoin: SaveJoin = async (command, requireCurrent) => {
    const row = command.expectedRow;
    await withCurrentPatternSave(row?.techCardId, row?.cardLockVersion, (read, checkWrite) =>
      writeGuardedSavedPieceJoin(command, {
        read,
        update: async (guardedPieceJoin) => {
          requireCurrent();
          checkWrite();
          return (
            await updateTechCard.mutateAsync({
              id: row!.techCardId!,
              expectedLockVersion: row!.cardLockVersion!,
              guardedPieceJoin,
            })
          ).lockVersion;
        },
      }),
    );
  };

  // ═══ THE SEAM WRITE'S DOOR (C7) ═══════════════════════════════════════════════════════════════════
  // A seam gesture writes rows AND step links in one ChangeTechCardSeams under this card's
  // lock_version — the version the body write claims too — so the two take turns here
  // (assembly-seams/seam-form-bridge.ts, seam-change.ts):
  //   flush — the form is saved first: a step is addressed by the number its last save gave it;
  //   hold  — no body write starts while the request flies (one already on the wire is waited out),
  //           and `writing` keeps a background read from judging the request's own bump as another
  //           editor's; refused while the conflict decision is open, or when the steps' numbers are
  //           not the card's (the read after the last save never came back);
  //   adopt — the committed change: the new version into `base` with the card patched by its links
  //           (a read at that version is «the same»), each step's links into the form's baseline AND
  //           values — clean. An edit typed meanwhile stays dirty against that baseline; the held
  //           autosave skipped its cycle and runs it on release, on the new version: nothing is lost,
  //           nothing 409s.
  const seamReadFailed = 'the card could not be re-read — nothing was saved';
  const seamConflict = () => {
    leaveFullscreen();
    openConflict();
    autosave.settleExternal(
      { outcome: 'conflict', message: 'another editor saved this card meanwhile' },
      'read',
    );
    return flushRefusalSentence('conflict');
  };
  // The form's steps against the card this page stands on (a keep-mine override was rebased onto the
  // card it read: its numbers are that card's).
  const seamStepsAgree = (o?: SeamDoorOpts) =>
    lockOverride.current != null ||
    !base.current.card ||
    seamStepsAgreeOf(form, base.current.card, o);
  const seamDoorNow: SeamFormBridge = {
    flush: async (reason) => {
      // A body write already on the wire is waited out first: if it fails, flush's queued pass would
      // answer «invalid» over that failure — and a gesture may go on past «invalid» (C9), never past
      // a failed save. So that failure is the answer.
      await autosave.whenSettled();
      const failed = autosave.statusNow() === 'error';
      const r = await autosave.flush(reason);
      return seamFlushAnswer(r, autosave.errorsCount, autosave.refusalNow(), failed);
    },
    hold: async (o) => {
      const releaseWrites = autosave.holdWrites();
      writing.current += 1;
      let held = true;
      const release = () => {
        if (!held) return;
        held = false;
        writing.current -= 1;
        releaseWrites();
        // A read that came in meanwhile waited for this (M-3): judged against the adopted card.
        if (writing.current === 0) queueMicrotask(reconcileLatest);
      };
      await autosave.whenSettled();
      if (conflictOpen.current) return { release, refused: flushRefusalSentence('conflict') };
      if (lockOverride.current == null && (needsRead.current || !base.current.card)) {
        const r = await readInChain();
        if (r === 'error' || (r !== 'conflict' && !base.current.card))
          return { release, refused: seamReadFailed };
        if (r === 'conflict') return { release, refused: seamConflict() };
      }
      if (!seamStepsAgree(o)) return { release, refused: NOT_SAVED };
      return { release };
    },
    version: () => claimVersion(),
    operationNumber: (step) => stepNumberOf(form, step),
    adopt: (a) => {
      if (lockOverride.current != null) {
        if (lockOverride.current === a.expected) lockOverride.current = a.lockVersion;
        else needsRead.current = true;
      } else {
        const next = baseAfterSeamChange(base.current, a);
        // Not the version the request claimed: the next body write reads the card first (m1).
        if (next) base.current = next;
        else needsRead.current = true;
      }
      // The body on the server moved (its links): the backstop's payload is not on the server now.
      lastBody.current = null;
      const finishHistoryReconciliation = undoHistory.api.beginServerReconciliation();
      try {
        adoptStepLinks(form, linksByOperation(a.links, a.seams));
      } finally {
        finishHistoryReconciliation();
      }
    },
    reread: async (o) => {
      const r = await readInChain();
      if (r === 'error') return { ok: false, why: seamReadFailed };
      if (r === 'conflict') return { ok: false, why: seamConflict() };
      const card = storedCard();
      if (!card) return { ok: false, why: seamReadFailed };
      if (!seamStepsAgree(o)) return { ok: false, why: NOT_SAVED };
      return { ok: true, card };
    },
  };
  const seamDoor = useRef(seamDoorNow);
  seamDoor.current = seamDoorNow;
  useEffect(() => {
    if (!isEditMode || !numId) return;
    return registerSeamFormBridge(numId, {
      flush: (reason) => seamDoor.current.flush(reason),
      hold: (o) => seamDoor.current.hold(o),
      version: () => seamDoor.current.version(),
      operationNumber: (step) => seamDoor.current.operationNumber(step),
      adopt: (a) => seamDoor.current.adopt(a),
      reread: (o) => seamDoor.current.reread(o),
    });
  }, [isEditMode, numId]);

  const saving = form.formState.isSubmitting || autosave.status === 'saving';
  // A card at rest has nothing to answer for: the quiet check's list goes with the work it was about
  // (a revert of the only invalid edit ends here without another check).
  useEffect(() => {
    if (autosave.status === 'saved' || autosave.status === 'idle') setSilentIssues([]);
  }, [autosave.status]);

  // ═══ АВТО-СТЕЙДЖ (D-14 / D-14' · Codex B-01, M-01) ════════════════════════════════════════════
  // STAGE IS A MILESTONE — monotonic. It marks how far the card has GOT; it is raised one step at a
  // time when the server's readiness says the next stage is reached, and it is never lowered here
  // (the server guards regressions besides). `decideAutoStage` holds the rules: fresh readiness, one
  // step, no `unknown` row. This effect adds the page's side: only on a settled card (nothing typed,
  // nothing staged — so a 409 on this write can be answered with a quiet re-read, M-01), at most five
  // steps per page life, each step its own save and its own «stage → …».
  const savedStage = techCard?.techCard?.stage;
  useEffect(() => {
    if (!AUTO_STAGE || !autosaveEnabled || autoStageInFlight.current) return;
    if (autosave.status !== 'idle' && autosave.status !== 'saved') return;
    if (bodyWorkOf(form) || staging.peek().length > 0) return;
    if (autoStageSteps.current >= AUTO_STAGE_MAX_STEPS) return;
    const next = decideAutoStage({
      readiness,
      savedStage,
      formStage: form.getValues('stage'),
      isAux,
    });
    if (!next) return;
    autoStageSteps.current += 1;
    autoStageInFlight.current = true;
    form.setValue('stage', next, { shouldDirty: true });
    autoStageBaseline.current = cloneFormValues(form.getValues());
    void autosave.flush('stage').then((r) => {
      autoStageInFlight.current = false;
      autoStageBaseline.current = null;
      // «ok» can also mean «the quiet re-read after a 409, then the operator's own edits» (B-07): the
      // stage is announced only if the saved card now carries it.
      const landedStage = (form.control._defaultValues as Partial<TechCardFormData>).stage;
      // Background result (nobody clicked): a toast, never an inbox entry.
      if (r === 'ok' && landedStage === next)
        notify({ sev: 'ok', subject: cardSubject(), text: `stage → ${stageLabel(next)}` });
    });
    // `form` and `staging` are read live inside; the triggers are the readiness answer, the saved
    // stage, the form's stage and the autosave settling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readiness, savedStage, stage, autosave.status, autosaveEnabled, isAux]);

  // A form error named in the warnings organ (or on the chip's first line) walks to its field — the same
  // walk onInvalid takes.
  const revealError = (path: string) => {
    // M-02: the quiet check publishes nothing; walking to a field is the moment its error shows. An
    // error already on the field (a server refusal) is not checked again: the client schema does not
    // know the server's reason, and the check would take the refusal off as the walk lands on it.
    if (!form.getFieldState(path as never).error) void form.trigger(path as never);
    leaveFullscreen();
    setActiveTab(errorTabFor(errorRootKey(path)));
    setFocusTarget((prev) => ({ path, nonce: (prev?.nonce ?? 0) + 1 }));
  };
  // Published errors (an explicit save, a server violation) first, then what the quiet check found
  // and nobody has asked to see yet — the warnings organ counts both (M-02).
  const publishedPaths = new Set(flatErrors.map((e) => e.path));
  const unpublished = silentIssues.filter((i) => !publishedPaths.has(i.path));
  const formErrorRows: FormErrorRow[] = [...flatErrors, ...unpublished].map((e) => {
    const tab = errorTabFor(errorRootKey(e.path));
    return { path: e.path, message: e.message, tab: TABS.find((t) => t.id === tab)?.label ?? tab };
  });
  // The chip opened over `invalid`: the operator is looking — what the quiet check found goes onto its
  // fields (M-02). Only those paths: a whole-form check would also take a server refusal off its field.
  const publishQuietIssues = () => {
    if (autosave.status !== 'invalid' || unpublished.length === 0) return;
    void form.trigger(unpublished.map((i) => i.path) as never);
  };

  /**
   * ЭКСПОРТ АРХИВА КАРТОЧКИ. Сервер кладёт zip в бакет и отдаёт presigned-ссылку; скачивает её
   * БРАУЗЕР, а не мы — не fetch с blob'ом: файл может весить сотни мегабайт, и тянуть его в
   * память вкладки, чтобы тут же отдать на диск, незачем.
   *
   * НО НЕ `window.open`. Ссылку выдаёт сервер, то есть открытие происходит ПОСЛЕ `await`, а
   * пользовательская активация вкладки к тому моменту может уже погаснуть — замерено, что
   * `navigator.userActivation.isActive` гаснет где-то между 4.9 и 5.2 секундами после клика, а
   * упаковка карты с медиа и выкройками эту секунду переживает не всегда. Погасший клик — это
   * блокировщик попапов, то есть экспорт, который «ничего не сделал».
   *
   * Клик по созданному `<a>` под блокировщик не попадает вовсе — тот же приём, что в
   * `accounting/reports/components/xml-export-button.tsx`. Атрибут `download` здесь только
   * заявление о намерении: ссылка ведёт на чужой origin (бакет), и там браузер его игнорирует —
   * и имя файла, и само «скачать, а не открыть» приезжают из `response-content-disposition`,
   * который presign проставляет всегда (`bucket/archive.go`, `download=true`).
   *
   * Ссылка живёт 10 минут и нигде не запоминается: протухшую повторяют новым экспортом.
   */
  async function handleExportArchive() {
    if (!numId || exportingArchive) return;
    setExportingArchive(true);
    try {
      const res = await adminService.ExportTechCardArchive({ techCardId: numId });
      // url приезжает с провода как `string | undefined`, но при EmitUnpopulated незаполненное
      // поле — ЯВНЫЙ null. Проверка на falsy покрывает оба, `=== undefined` не покрыло бы.
      if (!res.url) {
        notify({
          sev: 'error',
          subject: cardSubject(),
          text: 'not exported',
          bad: 'no link',
          action: { label: 'retry', onClick: () => void handleExportArchive() },
        });
        return;
      }
      const link = document.createElement('a');
      link.href = res.url;
      link.download = '';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Дыры архива (пропавшее медиа, нечитаемая выкройка) экспорт НЕ роняют — сервер перечисляет
      // их в манифесте. Молчать о них здесь значило бы отдать неполный архив как полный.
      const holes = res.manifest?.holes?.length ?? 0;
      exported.flash();
      if (holes > 0)
        notify({
          sev: 'warn',
          subject: cardSubject(),
          text: 'exported',
          bad: `${holes} missing`,
          detail: `${holes} item(s) could not be included`,
        });
    } catch (error) {
      notify({
        sev: 'error',
        subject: cardSubject(),
        text: 'not exported',
        detail: techCardErrorMessage(error, 'export failed'),
        action:
          failureClassOfError(error) === 'transient'
            ? { label: 'retry', onClick: () => void handleExportArchive() }
            : undefined,
      });
    } finally {
      setExportingArchive(false);
    }
  }

  // ═══ CARD DETAILS — STEP 0 OF THE CHAIN, HANDED TO THE STUDIO AS A SLOT (WAVE2 p.1) ═══════════
  // The header's blocks are drawn FIRST in the studio's stack, above the moodboard, by `StudioTab`
  // (`design/studio-tab.tsx`, prop `cardDetails`) — in all three of its return branches, so a card
  // that is not saved yet still shows the fields it is created with. The JSX is the header's own,
  // moved, not rewritten. `StyleFactsField` does NOT ride along: it is the one writer of brand /
  // collection / season / targetGender and stays mounted unconditionally below.
  const cardDetails = (
    /* `display: contents` — the blocks stay items of the studio's stack; the wrapper only hears a
       blur of name / style number, the commits that may create a guided card. */
    <div className='contents' onBlur={onCardFieldBlur}>
      {isAux && !createQuizOpen && (
        <Section title='makes'>
          <Makes
            techCardId={isEditMode ? numId : undefined}
            variants={outputVariants}
            legacyMaterialId={outputMaterialId}
            canEdit={canWrite(SECTION.techCards) && !frozen}
            hasRuns={productionRunCount > 0}
          />
        </Section>
      )}

      {/* ═══ ONE BLOCK, NOT FOUR (studio v3, step 0 «как в референсе») ════════════════════════════
        The prototype's `cardBlock()`: a single CARD DETAILS block with a `N of 10 fields` counter
        in its rule and the groups as rules inside it — IDENTIFICATION, CLASSIFICATION, BASE MODEL
        & SAMPLE SIZE, then RESPONSIBLE ROLES | LINKED PRODUCTS side by side. The composition lives
        in `design/card-details.tsx`; every field is the SAME RHF field it was, and the roles keep
        writing through their own RPCs the instant they change. What this file still decides is
        what only it knows: whether the card is saved (`numId`), its stage, its purpose, who may
        write, and the one door out (`navTo('colorways')` — the address has ONE writer).
        `StyleFactsField` does NOT ride along: it is the one writer of brand / collection / season /
        targetGender and stays mounted unconditionally below. */}
      <CardDetails
        techCardId={isEditMode ? numId : undefined}
        isIdea={isIdea}
        isAux={isAux}
        canEdit={canWrite(SECTION.techCards) && !frozen}
        outputMaterialId={outputMaterialId}
        makesMaterialId={primaryMakesMaterialId}
        roleAssignments={techCard?.roleAssignments}
        colorways={techCard?.colorways}
        /* K-19 · the consequence of changing the season, spoken on «pick» — the field's one writer.
         Undefined on a new card: there is nothing to re-issue yet, and the sentence would be a
         lie about colourways that do not exist. */
        seasonPickHint={
          isEditMode
            ? 'changing the season re-issues the SKU of every colourway — the save is rejected if one of them is already frozen (orders placed, or labels printed)'
            : undefined
        }
        onGoColourways={() => navTo('colorways')}
        quizOpen={createQuizOpen}
        onQuizDone={() => setCreateQuizDone(true)}
        onAuxColour={(code) => {
          pendingCreateColour.current = code;
        }}
      />
    </div>
  );

  return (
    <FormWithAutosave
      form={form}
      autosave={autosave}
      gestures={autosave.gestureProps}
      undoHistory={undoHistory.api}
      historyCapture={undoHistory.captureProps}
      guardedPieceJoin={
        isEditMode && canWrite(SECTION.techCards) && !frozen ? saveGuardedPieceJoin : null
      }
      guardedPieceRename={
        isEditMode && canWrite(SECTION.techCards) && !frozen ? saveGuardedPieceRename : null
      }
    >
      {/* ONE AUTOSAVE FOR THE WHOLE PAGE. The studio's organs read it through `useTechCardAutosave()`
          (design/autosave-contract.ts): the construction draft asks for a save after its autoFill,
          GENERATE awaits `flush()` before a paid run. The provider wraps the header too, so the chip
          and the organs can never disagree about what «saved» means. */}
      {/* THE HEADER — two rows, not sticky (волна 25.09 · T16/T19: minimum space, one control per
          action). Row 1 is identity and the page's own actions. Row 2 is where the card IS (the
          stage bar) and what it still needs (next stage · release · warnings) — the old stage and
          approval selects, the lifecycle strip and its «to reach …» checklist all folded into it.
          Gone from the header, reachable elsewhere (D-13): `tasks` (the drawer still opens on
          ?tasks=1 and from the tasks section), `pdf…` (print scopes live on the print page's URL and
          on the runs screen), `+ project` (the file library links projects; the StyleProjects block
          under the header stays whenever a link exists). */}
      <div className='-mx-2.5 border-b border-borderColor bg-bgColor max-md:[&_:is(button,a,summary)]:min-h-7! md:[@media(pointer:coarse)]:[&_:is(button,a)]:min-w-11 [@media(pointer:coarse)]:[&_a]:inline-flex [@media(pointer:coarse)]:[&_a]:items-center [@media(pointer:coarse)]:[&_a]:justify-center'>
        <div className='flex flex-wrap items-center gap-2 px-2.5 py-2 has-[details[open]]:items-start'>
          <BackLink to={ROUTES.techCards}>tech cards</BackLink>
          <div className='min-w-0 flex-[1_1_10rem]'>
            <div className='font-bold'>
              <CardValue
                label='style'
                value={[styleNumber || (isEditMode ? 'tech card' : 'new tech card'), name]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </div>
            <Text size='micro' variant='label' className='truncate'>
              {isEditMode && techCard
                ? `v${techCard.lockVersion ?? 0} · ${formatTechCardDate(techCard.updatedAt)}`
                : 'not saved yet'}
            </Text>
          </div>

          <div className='ml-auto flex flex-wrap items-center gap-2'>
            {/* The save state, in the place the save button used to stand. A released card has no
                autosave — its state is the freeze, said in words. */}
            {isEditMode && frozen ? (
              <Pill tone='ok'>released · frozen</Pill>
            ) : autosaveEnabled ? (
              <>
                <UndoRedoControls history={undoHistory.api} />
                <SaveStatusChip
                  status={autosave.status}
                  lastSavedAt={autosave.lastSavedAt}
                  errorsCount={autosave.errorsCount}
                  message={autosave.message}
                  cause={autosave.cause}
                  refusal={autosave.refusal}
                  // mn-3: dirt nobody can write is not «waiting» (read after the subscription).
                  bodyDirty={form.formState.isDirty && bodyWorkOf(form)}
                  staged={staging.changes}
                  techCardId={numId}
                  currentVersion={{
                    createdAt: autosave.lastSavedAt
                      ? new Date(autosave.lastSavedAt).toISOString()
                      : techCard?.updatedAt,
                    authorLabel: techCard?.updatedBy,
                  }}
                  canRestore={!saving && !converting && restoringSnapshotId === null}
                  // O-60 / D-59: the chip never saves. Opening it over `invalid` is the «show me»: what the
                  // quiet check found goes onto its fields (M-02), and the popover's first line is the walk
                  // to the first of them.
                  firstError={formErrorRows[0]}
                  onRevealError={revealError}
                  onOpenDetails={publishQuietIssues}
                  onConfirmSwitch={() => openConvert()}
                  onOpenConflict={openConflict}
                  onRestore={restoreVersion}
                />
              </>
            ) : null}
            {isEditMode && numId && (
              <>
                <Button asChild variant='secondary' size='sm'>
                  <Link to={`/tech-cards/${numId}/print`}>pdf</Link>
                </Button>
                {/* Гейт — ПРАВО ЗАПИСИ, тот же `canWrite(SECTION.techCards)`, что у соседних
                    пишущих действий шапки, а не право чтения карточки: архив уносит приватные
                    выкройки и паспорта материалов за пределы панели одним файлом, и сервер
                    классифицировал вызов как wr(tech_cards). Читатель карточки его не увидит. */}
                {canWrite(SECTION.techCards) && (
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    title='export tech card archive'
                    aria-label='export archive'
                    loading={exportingArchive}
                    done={exported.on && 'exported'}
                    onClick={handleExportArchive}
                  >
                    zip
                  </Button>
                )}
              </>
            )}
            {canWrite(SECTION.techCards) && isEditMode && frozen && (
              <Button
                type='button'
                variant='main'
                size='lg'
                className='uppercase'
                loading={saving}
                onClick={() => void submitWithApproval(DRAFT)}
              >
                back to draft
              </Button>
            )}
            {/* The guided path has no `add`: the card is created by its four fields, or by the
                footer's `next · moodboard ›` (A5) — never two doors for one create. */}
            {canWrite(SECTION.techCards) && !isEditMode && !guidedCreate && (
              <Button
                type='button'
                variant='main'
                size='sm'
                className='min-h-8! uppercase'
                // `converting` as well as `saving`: the guided convert drives its re-save WITHOUT
                // form.handleSubmit, so isSubmitting stays false for the whole archive→flip
                // sequence and this button would otherwise stay live through it.
                {...newCardAddBusyProps(saving || converting)}
                onClick={() => void save()}
              >
                add
              </Button>
            )}
          </div>
        </div>

        {isEditMode && numId && !frozen ? (
          <StageProgress
            techCardId={numId}
            stage={stage}
            readiness={readiness}
            readinessPending={readinessPending}
            readinessError={readinessError}
            canEdit={canWrite(SECTION.techCards)}
            isAux={isAux}
            // An auxiliary run needs somewhere to BOOK its output, and there are two ways to have
            // one: the single output material, or at least one live colour variant (each colour
            // owns its own bucket). Only a card with neither cannot be planned.
            planRunDisabled={isAux && !outputMaterialId && activeVariantCount(outputVariants) === 0}
            planRunDisabledReason='add colour'
            next={nextStep}
            onNext={goNext}
            canRelease={canRelease}
            releasing={saving || converting}
            // Enabled even when blocked: pressing it explains WHY, which is the one moment the
            // reasons are actually wanted.
            onRelease={() => {
              if (canRelease) return void submitWithApproval(RELEASED);
              if (releaseBlockers.length > 0 || markedOperationCount === 0)
                return setBlockersOpen(true);
              navTo('assembly-order', {
                opi: String(firstMarkedOperation((operationsW ?? []) as CardOperation[])),
              });
            }}
            approvalState={techCard?.techCard?.approvalState}
            onBackToDraft={() => void submitWithApproval(DRAFT)}
            formErrors={formErrorRows}
            onRevealError={revealError}
            onAddSample={() => navTo('samples', { sample: 'new' })}
            onGoFittings={(unresolvedOnly) =>
              navTo('history', unresolvedOnly ? { fits: 'unresolved' } : undefined)
            }
          />
        ) : null}
      </div>

      {/* ОТКУДА ЭТА КАРТОЧКА ВЗЯЛАСЬ. Стоит В ШАПКЕ и ВНЕ `fieldset disabled={frozen}`: отчёт
          импорта читают и на замороженной, выпущенной карте — заморозка гасит редактирование, а
          не право узнать, что при импорте потерялось. Карточка без импорта не рисует ничего. */}
      {isEditMode && numId ? <TechCardImportBanner techCardId={numId} /> : null}

      {/* Ф3: «в каких проектах библиотеки упомянута эта вещь». Стоит В ШАПКЕ, а не во вкладке и
          не внутри `fieldset disabled={frozen}`: вопрос «каким .zprj это сшито» задают на любой
          вкладке, и чаще всего — как раз про ЗАМОРОЖЕННУЮ, выпущенную карточку, у которой
          fieldset погасил бы и переход в файлы. Пусто — блока нет вовсе. */}
      {isEditMode && numId ? <StyleProjects techCardId={numId} /> : null}

      {/* Why release is greyed out, on demand. Reuses the SAME blocker list the header
          chips render — one source, two views — and is the only one of the two with room
          for each row's `detail`, the server's factual reason it failed. */}
      <ReleaseBlockersModal
        blockers={releaseBlockers}
        open={blockersOpen}
        onOpenChange={setBlockersOpen}
        onGoToTab={(tab) => setActiveTab(tab as TabId)}
      />

      {/* A version conflict is not a banner — it is a decision, and continuing to edit a
          card someone else has moved only compounds the problem. Stop the page. */}
      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={conflict}
        onOpenChange={setConflict}
        title='this card moved on without you'
        width='sm'
        cancelLabel='keep mine & overwrite'
        confirmLabel='reload theirs'
        onCancel={keepMineAndOverwrite}
        onConfirm={() => window.location.reload()}
      >
        <Row label='your version' value={`v${base.current.version} · edited here`} />
        <Row label='on the server' value='newer' />
      </ConfirmationModal>

      {/* NF-07 guided convert. Intercepts the flip BEFORE the request — the 412 it would otherwise
          come back as names the obstacle but offers no way past it. closeOnConfirm=false: the
          handler closes this itself, after the archive loop has either finished or reported.
          D-59: it opens at the gesture (the purpose field), with colourways to retire or without —
          confirming is the one place a switch to auxiliary is decided — and dismissing it (✕, Esc)
          puts the purpose back. O-60 r4: dismissing works while it waits for a write
          already on the wire too; only the archive loop and the write after it hold it shut. */}
      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={!!convert}
        onOpenChange={(open) => {
          if (!open && !converting) dismissConvert();
        }}
        title='switch to auxiliary?'
        width='sm'
        confirmLabel={
          converting
            ? convertArchives
              ? 'archiving…'
              : 'switching…'
            : convertWaiting
              ? 'waiting for the save…'
              : convertArchives
                ? 'archive & switch'
                : 'switch'
        }
        // ✕ / Esc keep the card sellable (onOpenChange puts the purpose back): no second door.
        hideCancel
        confirmDisabled={converting || convertWaiting}
        closeOnConfirm={false}
        onConfirm={confirmConvert}
      >
        {convertRefusal && (
          <Text size='micro' variant='error' component='p' className='mb-2' data-convert-refusal=''>
            {convertRefusal}
          </Text>
        )}
        {/* The consequences as rows: what the card makes, what happens to its colourways, whether
            it comes back. Runs, sold colourways and assembly usage pin the purpose too — the
            server refuses those on its own and names what it found (convertRefusal above). */}
        <Row label='produces' value='a material, not products' />
        <Row
          label='live colourways'
          value={
            convertArchives ? (
              <span title={(convert?.colorways ?? []).map((c) => colorwayLabel(c)).join(', ')}>
                {convert?.colorways.length ?? 0} → archive
              </span>
            ) : (
              'none'
            )
          }
        />
        <Row label='undo' value='one-way once switched' />
        {/* 0252: the colours survive the flip even though the colourways do not — as warehouse
            buckets rather than sellable articles. Offered here because this is the one moment the
            card's colour range is still on screen. */}
        {seedableCodes.length > 0 && (
          <label className='mt-2 flex items-start gap-1.5'>
            <CheckboxCommon
              checked={seedColours}
              disabled={converting}
              onChange={(nextChecked) => setSeedColours(nextChecked)}
            />
            <Text size='micro' variant='label' component='span'>
              keep colours as colour variants · {seedableCodes.join(', ')}
            </Text>
          </label>
        )}
      </ConfirmationModal>

      {/* Half a convert is a fact the operator has to act on — which colourways are archived, and
          that the card did NOT flip. Stays until dismissed. */}
      {convertReport && (
        <CalloutBox tone='error' className='mt-2.5 flex flex-wrap items-center gap-2'>
          <Text size='micro'>{convertReport}</Text>
          <div className='ml-auto'>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => setConvertReport(null)}
            >
              dismiss
            </Button>
          </div>
        </CalloutBox>
      )}

      {/* A partial save is not a toast: some of it landed, some of it did not, and the operator has
          to decide what to do about the half that failed. It stays until the next save attempt. */}
      {stagingError && (
        <CalloutBox tone='error' className='mt-2.5 flex flex-wrap items-center gap-2'>
          <Text size='micro'>{stagingError}</Text>
          <div className='ml-auto'>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => setStagingError(null)}
            >
              dismiss
            </Button>
          </div>
        </CalloutBox>
      )}

      {/* A save refused on the form itself (no autosave line on this card). */}
      {formError && (
        <CalloutBox tone='error' className='mt-2.5'>
          <Text size='micro' role='alert'>
            <b>not saved</b> · {formError}
          </Text>
        </CalloutBox>
      )}

      {/* Расхождение версий — не ошибка поля: ни один контрол не краснеет, зато сказано, ЧТО
          сервер не узнал и что карточка не сохранена. Стоит рядом с «сохранено 2 из 4» — оба
          про то, чем кончилась запись. */}
      {versionSkew && (
        <VersionSkewBanner skew={versionSkew} onDismiss={() => setVersionSkew(null)} />
      )}

      {/* Сохранение прошло, а факты не вернулись. Единственная сеть под двумя окнами, где
          гейтвей ещё глотает молча: прод до ручного деплоя и откат DO на старый бинарь. */}
      {presenceLoss && (
        <PresenceLossBanner audit={presenceLoss} onDismiss={() => setPresenceLoss(null)} />
      )}

      {/* THE SAVE THAT DID NOT PASS (O-64, D-63): one line where the drafts' banner stood, and only
          while a write has not passed — invalid, failed, refused, conflicted. Saving, unsaved and
          saved are the chip's to say, in the header; this is no second chip. */}
      {autosaveEnabled && (
        <SaveFailureLine
          status={autosave.status}
          errorsCount={autosave.errorsCount}
          message={autosave.message}
          cause={autosave.cause}
          refusal={autosave.refusal}
          firstError={formErrorRows[0]}
          onRevealError={revealError}
          onOpenConflict={openConflict}
          onRetry={() => void autosave.saveNow('retry')}
        />
      )}

      {/* No «released and frozen» callout: the header already says `released · frozen` beside
          its `back to draft` button (TABS-LITE: no repeated statuses). */}

      {/* LEFT SIDEBAR RAIL + content. All 14 sections are visible at once on a laptop
          instead of scrolling sideways; the checkbox column doubles as the completion
          signal, so the old separate progress bar is gone. Below lg the rail becomes a
          horizontal scroll strip — the sidebar is a desktop affordance and the
          fitting-room phone use is real. */}
      <div className='grid gap-gutter lg:grid-cols-[9rem_minmax(0,1fr)]'>
        {/* `min-w-0` IS WHAT LETS THE STRIP BELOW `lg` ACTUALLY SCROLL. The rail is a grid item,
            and a grid item's automatic minimum size is its MIN-CONTENT, not zero — so without this
            the track was forced to the full width of all 14 section entries laid end to end (942px
            measured), the inner `overflow-x-auto` never got to scroll, and the whole PAGE moved
            sideways instead (92px at a 860px window, D-4). The horizontal strip promised in the
            comment above only exists once the item is allowed to be narrower than its contents. */}
        <aside
          ref={railRef}
          aria-label='Tech card sections'
          className='min-w-0 self-start lg:sticky lg:top-(--shell-offset) lg:max-h-[calc(100dvh-var(--shell-offset)-1rem)] lg:overflow-y-auto'
        >
          <div className='ui-command-strip relative flex gap-1 overflow-x-auto lg:block lg:overflow-visible'>
            {TAB_GROUPS.map((group, gi) => {
              const groupTabs = group.tabs
                .map((id) => TABS.find((t) => t.id === id)!)
                .filter((t) => isTabVisible(t.id));
              if (groupTabs.length === 0) return null;
              return (
                <div key={gi} className='flex shrink-0 items-center gap-1 lg:block'>
                  {group.band && (
                    <div className='hidden lg:block'>
                      <GroupLabel flush={gi === 0}>{group.band}</GroupLabel>
                    </div>
                  )}
                  {groupTabs.map((tab) => {
                    const active = activeTab === tab.id;
                    const errorCount = errorCountByTab.get(tab.id) ?? 0;
                    // The tab holding the next step: an empty ink box with `›`, the label in ink. It
                    // wins over ✓ — a tab with content can still hold the one thing left to do.
                    const isNext = nextStep?.tab === tab.id;
                    const filled = !isNext && isFilled(tab.id);
                    return (
                      <Button
                        variant='surface'
                        key={tab.id}
                        onClick={() => {
                          if (tab.id === 'assembly-order' && markedOperationCount > 0) {
                            const first = firstMarkedOperation(
                              (operationsW ?? []) as CardOperation[],
                            );
                            navTo(tab.id, { opi: String(first) });
                            return;
                          }
                          setActiveTab(tab.id);
                        }}
                        aria-current={active ? 'page' : undefined}
                        data-next-tab={isNext ? '' : undefined}
                        title={isNext ? `next: ${nextStep?.label}` : undefined}
                        className={`flex min-h-8 shrink-0 items-center gap-1 border-b-2 px-2 py-1 text-left text-control lg:w-full whitespace-nowrap uppercase transition-colors lg:border-b-0 lg:px-0 ${
                          active
                            ? 'border-textColor font-bold text-textColor'
                            : isNext
                              ? 'border-transparent text-textColor'
                              : 'border-transparent text-labelColor hover:text-textColor focus-visible:text-textColor focus-visible:underline'
                        }`}
                      >
                        <span
                          aria-hidden
                          className={`hidden size-3.5 shrink-0 items-center justify-center border border-textColor text-nano leading-none lg:inline-flex ${
                            filled ? 'bg-textColor text-bgColor' : ''
                          }`}
                        >
                          {filled ? '✓' : isNext ? '›' : ''}
                        </span>
                        {isNext && <span className='sr-only'>(next step)</span>}
                        <span className='min-w-0 flex-1 truncate'>{tab.label}</span>
                        {tab.id === 'assembly-order' && markedOperationCount > 0 && (
                          <span className='shrink-0 font-bold text-error'>
                            ! {markedOperationCount}
                          </span>
                        )}
                        {tab.id === 'issues' && openIssues > 0 && (
                          <Pill tone='mut'>{openIssues}</Pill>
                        )}
                        {errorCount > 0 && (
                          <Pill
                            tone='warn'
                            title={`${errorCount} field${errorCount > 1 ? 's' : ''} blocking save`}
                          >
                            {errorCount}
                          </Pill>
                        )}
                      </Button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </aside>

        {/* An implicit submit (Enter in a field, a stray untyped button) goes through the same door as
            every other save — on a saved card that is the autosave's queue, never a second write
            beside a running autosave cycle. */}
        <form
          className='min-w-0 pb-24'
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {/* `→ next:` over the active tab. Tabs whose first block this file draws carry it in that
              block's header instead (sizes, patterns, costing); the rest open with a child's own
              block, so the door stands on the ground just above it. */}
          {tabNext && !TAB_NEXT_IN_HEADER.has(activeTab) && (
            <div className='mb-2 flex justify-end'>{tabNext}</div>
          )}
          <fieldset disabled={frozen} className='m-0 min-w-0 border-0 p-0'>
            {/* ШАПКА СТУДИИ — `topRowHtml` прототипа (`proto.html:3172`).
                Прототип не даёт карточной шапке вкладки вовсе: identification, classification,
                responsible roles, базовая модель и связанные продукты стоят ПЕРВЫМ блочным рядом
                СТУДИИ. С Ф1 это буквально так: блоки собраны в `cardDetails` (выше, перед
                `return`) и уезжают СЛОТОМ в `StudioTab`, который рисует их нулевым шагом рельса —
                над мудбордом и в каждой из своих трёх веток возврата. Здесь, вне условия вкладки,
                остаётся только то, что обязано быть смонтированным ВСЕГДА — `StyleFactsField`. */}
            {/* U-2 · CARE SYMBOLS И CARE GUIDE УБРАНЫ ИЗ ПОЛОСЫ — прямое указание владельца.
              Убран ТОЛЬКО экран: care хранится один раз, на care-ярлыке, и редактируется на
              вкладке LABELS — это буквально то же поле, поэтому способность не потеряна.
              ПАНЕЛЬ ПРИ ЭТОМ ОСТАЁТСЯ СМОНТИРОВАННОЙ, и это условие корректности, а не
              осторожность: `StyleFactsField` — единственный писатель
              brand / collection / season / targetGender / fit. Их редактируют выше, в шапке, а
              `UpdateTechCard` их намеренно не пишет (R4/§14.7, «ни один факт не пишется двумя
              путями»). Сняв её с монтажа, мы получили бы «saved» и молчаливый откат значения
              после перезагрузки. `hideFitCare` возвращает null ПОСЛЕ всех хуков
              (style-facts-field.tsx:473) — невидимая панель пишет ровно то же, что видимая. */}
            <StyleFactsField
              // A7: on a NEW card the id arrives after CreateTechCard answers, and the facts it
              // staged are committed against it before the page navigates away.
              styleId={numId ?? createdId}
              canEdit={canWrite(SECTION.techCards) && !frozen}
              careEntries={techCard?.careEntries}
              hideFitCare
            />

            {/* U-9 · ВТОРОГО РЕДАКТОРА `concept` ЗДЕСЬ БОЛЬШЕ НЕТ. Тут стоял второй блок
              «concept & construction description» со своим `TextareaField name='concept'`, и он
              был смонтирован ВСЕГДА — этот `SectionStack` прячется атрибутом `hidden`, то есть
              display:none, а не размонтированием. Над одним полем формы жили два редактора: этот
              и `design/concept-section.tsx`, открывавшийся в студии (сам этот файл потом снесён по
              V-16, а поле переехало в записку доски); тот же дубль был и у
              `DetailsEditor` (два экземпляра со своими локальными наборами показанных аспектов).
              Вместе с блоком ушёл подблок `notes` («internal · not sent to the factory · outside
              the DESIGN signature») — прямое указание владельца.
              ПОЛЕ `notes` ИЗ СХЕМЫ НЕ УДАЛЕНО: уже написанные заметки продолжают круговой рейс
              GET → defaultValues → full-replace UPSERT и сохранением не стираются.
              `DetailsEditor` не потерялся — он стоит блоком «construction» ниже в этой же
              шапке (V-17), и экземпляр по-прежнему ровно один.
              U-8 (блок «TECH PACK · DESCRIPTION SHEET») в этом файле не рождался и не вернулся —
              его носителем был `design/concept-section.tsx`, УДАЛЁННЫЙ С ДИСКА вместе с самим
              блоком; описание живёт теперь одной запиской доски (`design/mood-board.tsx`). */}

            {/* K-8 · «помести карточку CONSTRUCTION под мудборд».
                Круг 9 переставляет её ещё раз, и это ТРЕТЬЕ её место: сначала она стояла
                последним органом студии, ниже пяти экранов генерации; по V-17 поднялась в конец
                шапки, вплотную НАД мудбордом; теперь владелец просит её ПОД мудбордом. Смежность
                та же, сторона другая — и решает это тот, кто ходит по экрану каждый день.
                ЭКЗЕМПЛЯР ПО-ПРЕЖНЕМУ ОДИН. Он уезжает пропом в студию, и здесь его больше нет:
                два всегда-смонтированных DetailsEditor расходились локальными наборами
                показанных аспектов — это дефект U-9, и он вернулся бы в тот же день.
                `Section`-обёртка уехала вместе с ним: DetailsEditor рисует голый div и без блока
                стоял бы прямо на сером грунте, просвечивая землёй сквозь рамки аспектов. */}

            {/* STUDIO — полоса DESIGN, где на стиль смотрят.

                МОНТИРУЕТСЯ УСЛОВНО, и это по-прежнему весь довод о безопасности. `callouts` — один
                массив на форму, и `useFieldArray` над ним в дереве студии ровно один
                (`design/mood-callouts.tsx`). Редактор геометрии держит свой; в RHF 7.62 два
                экземпляра над одним именем не синхронизируются мутаторами, и второй молча теряет
                строки первого. Поэтому редактор открывается модалкой над ARTIFACTS, где
                `useFieldArray` над `callouts` нет вовсе, а сами вкладки монтируются по активной:
                «никогда не два писателя» верно по построению, а не по дисциплине. `hidden` не
                размонтирует и такой гарантии не даёт.

                Размонтирование ничего не стоит: форма не ставит `shouldUnregister`, и уход со
                вкладки сохраняет её значения. */}
            {/* V-17: `constructionAspects` больше не передаётся — аспекты поднялись в шапку,
                последним блоком над мудбордом (см. блок construction выше). Проп в StudioTab
                опционален и без значения не рисует ничего; сам слот может снять владелец
                studio-tab.tsx. */}
            {activeTab === 'studio' && (
              <StudioTab
                techCardId={numId}
                disabled={frozen}
                labelMedia={techCard?.resolvedLabelMedia}
                cardDetails={cardDetails}
                quizOpen={createQuizOpen}
                constructionAspects={
                  <DetailsEditor
                    techCard={techCard}
                    canEdit={canWrite(SECTION.techCards) && !frozen}
                    isAux={isAux}
                  />
                }
                /* THE GUIDE (onboarding S4): the server's flag once the card exists, the address's
                   promise (`?guided=1`) before it does. */
                guided={techCard?.guided ?? guidedCreate}
                /* No create door while the quiz is open: `onCreate` unset on a new card means no
                   step footer at all (studio-tab), and the quiz's own `create` is the door. */
                onCreate={
                  guidedCreate && !createQuizOpen ? () => createGuided('mood', true) : undefined
                }
                onExitGuide={
                  numId
                    ? () =>
                        exitGuide.mutate(undefined, {
                          onError: (e) =>
                            notify({
                              sev: 'error',
                              subject: cardSubject(),
                              text: 'guide not closed',
                              detail: techCardErrorMessage(e, 'could not leave the guide'),
                            }),
                        })
                    : undefined
                }
                /* ОДИН ПИСАТЕЛЬ АДРЕСА НА ВСЮ СТРАНИЦУ. Студия держала СВОЮ копию этой записи
                   (`?tab=` + чистка `sample`/`fits` + `replace`) — не по выбору, а потому что
                   волне, писавшей блоки CONSTRUCTION, было запрещено трогать этот файл. Читатель
                   у копии и оригинала один и тот же (`activeTab` берётся из `?tab=`), поэтому
                   двум писателям оставалось только разойтись. Довод целиком — у пропа в
                   `studio-tab.tsx`. */
                navTo={(t, extra) => navTo(t as TabId, extra)}
              />
            )}

            {/* ARTIFACTS — лист, на котором собрана композиция. Тот же условный монтаж и по той же
                причине: он правит те же `callouts`.

                ЗДЕСЬ СТОЯЛ `DesignSaveHostProvider` — на обеих вкладках. Он существовал ради ОДНОЙ
                вещи: минт версии листа писал ДОКУМЕНТ в той же транзакции, и потому обязан был
                «осадить» форму через здешний `withServerAssignedValues` — замыкание над этой формой
                и её очередью, которое нельзя импортировать. Без него минт отказывал словами, а не
                минтил неосаженное: пустой `signedDigest` в состоянии формы ЗНАЧИТ «одобрить
                сейчас», и неосаженный минт молча переодобрил бы все подписи следующим сохранением.

                Минт снесён целиком, вместе с бэкендом, — а с ним и единственный читатель хоста.
                Провайдер снят, а не оставлен «на будущее»: контекст без потребителя — это приглашение
                следующему органу начать писать документ мимо обычного сохранения, то есть ровно та
                вторая дверь, от которой хост и стерёг. Обычное сохранение карточки как ходило через
                `withServerAssignedValues`, так и ходит. */}
            {/* КАРТОЧКА И ИСТОРИЯ ОТКАТА ИДУТ ВНИЗ ОТСЮДА, потому что редактор указаний
                открывается модалкой над этой вкладкой, а история отката — ОДНА НА ФОРМУ.
                Своя история у редактора означала бы, что откат в модалке возвращает снимок,
                снятый до правок доски настроения, и они исчезают молча. */}
            {activeTab === 'artifacts' && (
              <ArtifactsTab
                techCardId={numId}
                disabled={frozen}
                techCard={techCard}
                calloutHistory={calloutHistory}
              />
            )}

            {/* SIZES (size range + size chart measurements). Moved off PATTERNS; a hidden panel like
                every other SectionStack, so both fields stay mounted and registered on any tab. */}
            <SectionStack hidden={activeTab !== 'sizes'}>
              <Section title='size range' action={tabNext}>
                {/* The colourways AS READ: their recipes grade per-size consumption, and that is
                    what makes removing a size destructive beyond this form. */}
                {/* Здесь стоял «size run (order qty)» — типовой калькуляционный тираж карты.
                    Он удалён вместе с size_quantities: себестоимость стиля считается по норме
                    БАЗОВОГО размера, а реальный тираж живёт на прогоне (production_run), у
                    которого своя сетка колорвей × размер. Выдуманный микс размеров не влиял ни
                    на одну цифру и только притворялся планом — не возвращать его сюда. */}
                <SizeIdsField colorways={techCard?.colorways} />
              </Section>
              {/* A second view of the STUDIO header's base fields (owner, 15.10: «duplicate and keep
                  in both places»). Same form fields through Controller, so both read and write one
                  value; ERROR_TAB keeps pointing at studio, where the fields were first. */}
              <Section title='sample'>
                <BaseModelFields />
              </Section>
              <Section
                title='size chart'
                action={<span ref={setSizeChartHeaderEl} className='flex items-center gap-1.5' />}
              >
                <SizeChartField
                  styleId={numId}
                  techCard={techCard}
                  active={activeTab === 'sizes'}
                  canEdit={canWrite(SECTION.techCards) && !frozen}
                  headerEl={sizeChartHeaderEl}
                  onFilledChange={setSizeChartFilled}
                />
              </Section>
            </SectionStack>

            {/* PATTERNS (DXF выкройки по материалам + markers); the size range is on SIZES */}
            <SectionStack hidden={activeTab !== 'patterns'}>
              <Section
                title='patterns'
                action={
                  <>
                    {tabNext}
                    <span ref={setPatternsHeaderEl} className='flex items-center gap-1.5' />
                  </>
                }
              >
                <PatternsField
                  techCardId={numId || createdId || undefined}
                  saveSessionId={saveSessionId}
                  headerEl={patternsHeaderEl}
                  // Разбор DXF стартует сам, но только на ОТКРЫТОЙ вкладке: этот SectionStack
                  // смонтирован всегда и прячется через `hidden`, так что без явного ответа
                  // карточка качала бы все выкройки всякому, кто зашёл править BOM.
                  active={activeTab === 'patterns'}
                  canEdit={canWrite(SECTION.techCards) && !frozen}
                  // БЕЗ `&& !frozen`, и это не описка: индекс размеров описывает ФАЙЛЫ, а не
                  // редактируемое содержимое карточки, и нужен он именно на замороженной — с неё
                  // запускают прогоны, её и судит гейт готовности.
                  canPublishIndex={canWrite(SECTION.techCards)}
                  savedSizeIds={techCard?.techCard?.sizeIds ?? undefined}
                />
              </Section>
              <Section title='markers'>
                <MarkersSection
                  techCard={techCard}
                  techCardId={numId || 0}
                  canEdit={canWrite(SECTION.techCards) && !frozen}
                />
              </Section>
            </SectionStack>

            {/* BOM — слоты × колорвеи (вид SIDES). Состава стиля в шапке нет: колорвеи законно берут
                разные артикулы, и состав стоит в шапке столбца каждого колорвея. */}
            <div hidden={activeTab !== 'bom'}>
              <Section
                title='bom'
                action={<span ref={setBomHeaderEl} className='flex items-center gap-1.5' />}
              >
                {/* The colourways as READ: their recipes are the one reference to a BOM article
                    this form cannot clear itself (the delete checks them first), and the matrix
                    columns. Раскладки — тоже как READ: «норма не снята с раскладки» в шапке. */}
                <BomField
                  highlightComposition={bomHighlight}
                  colorways={techCard?.colorways}
                  markers={techCard?.markers}
                  headerEl={bomHeaderEl}
                  techCardId={numId || 0}
                  canEdit={canWrite(SECTION.techCards) && !frozen}
                />
              </Section>
            </div>

            {/* COLORWAYS — per colourway, which article each piece is cut from, in what colour and
                at what consumption. The pieces THEMSELVES are on the patterns tab: a piece belongs
                to the pattern, not to a colour, and every colourway cuts the same ones. What is
                genuinely per-colourway is this map, and the recipe editor's placement picker offers
                exactly the pieces defined there. */}
            {/* CONDITIONAL, not merely hidden: SectionStack's `hidden` is a display:none attribute
                and every child stays MOUNTED. Left as a hidden-only branch for an aux card this
                would keep ColorwayRecipes alive fetching the whole material catalogue for a card
                that can never have a colourway. */}
            <SectionStack hidden={activeTab !== 'colorways' || isAux}>
              {!isAux &&
                (isEditMode && numId ? (
                  <>
                    <div>
                      <ColorwayRecipes
                        techCard={techCard}
                        techCardId={numId}
                        canEdit={canWrite(SECTION.techCards) && !frozen}
                      />
                    </div>
                    {/* LAB DIP — under the matrix, one row per live colourway. Its drafts are
                        staged into the card's one save; no material catalogue here. */}
                    <div>
                      <LabDipTab
                        techCard={techCard}
                        techCardId={numId}
                        canEdit={canWrite(SECTION.techCards) && !frozen}
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <Text variant='inactive' size='small'>
                      save the card first
                    </Text>
                  </div>
                ))}
            </SectionStack>

            {/* ASSEMBLY TABLE — the only production mount of the CAD/Assembly Order owner. */}
            <SectionStack
              hidden={activeTab !== 'assembly-table' && activeTab !== 'assembly-order'}
              className={activeTab === 'assembly-table' ? commands.workbench : undefined}
            >
              {/* No PiecesTab branch here any more. It used to be mounted for an AUXILIARY card,
                  whose colourways tab (the pieces' old home) does not exist — two conditional mounts
                  of one field array, which is exactly the shape that made a piece created from the
                  DXF dialog land in the copy nobody was looking at. Cut pieces are on PATTERNS now,
                  a tab every card has, so the whole special case is gone. */}
              {/* `active` — не украшение: вкладки этой формы СМОНТИРОВАНЫ ВСЕ СРАЗУ и лишь
                  спрятаны, а разбор выкроек на вкладке заказывается автоматически. Без флага
                  каждое открытие любой тех-карты качало бы её DXF — включая правку одного поля в
                  шапке. */}
              <AssemblyTableTab
                techCard={techCard}
                active={activeTab === 'assembly-table' || activeTab === 'assembly-order'}
                view={
                  activeTab === 'assembly-table'
                    ? 'workbench'
                    : activeTab === 'assembly-order'
                      ? 'assembly-order'
                      : 'hidden'
                }
                // Прокладка до хрома фулскрина: его кнопка save обязана быть той же самой, что в
                // шапке карточки, — второй путь сохранения разошёлся бы с первым. У карточки, которая
                // сохраняет себя сама, кнопки нет и там (O-60, D-59): без прокладки хром её не рисует.
                // Остаётся она только новой карточке, которую можно писать, — там это создание, как
                // `add` в шапке. Не `!autosaveEnabled`: автосейв выключен и у существующей карточки без
                // права записи, и живая кнопка там писала бы в отказ (O-60 r4, P2-2).
                onSave={!isEditMode && canWrite(SECTION.techCards) ? () => void save() : undefined}
                // `converting` наравне с `isSubmitting`: управляемый перевод в aux гоняет свою
                // пере-запись МИМО handleSubmit, и без него кнопка фулскрина оставалась бы живой
                // всё время, пока летит переворот. `saving` несёт и цикл автосейва.
                saving={saving || converting}
                // Якоря находок аудита («op:460», «piece:SL_INS_L») ведут по карточке. Прокладка
                // та же, что у ленты жизненного цикла: имя вкладки приходит строкой, а `TabId`,
                // свёрнутые псевдонимы и видимость вкладок остаются знанием этой страницы.
                onGoTab={(t, extra) => navTo(t as TabId, extra)}
              />
            </SectionStack>

            {/* LABELS & PACKAGING — three full-width blocks, stacked with a large gap (D-13):
                composition label → labels → packaging. The assembly bill and the packaging recipe
                stay below, unchanged (D-07). */}
            <SectionStack hidden={activeTab !== 'labels'}>
              <BuiltRibbonsProvider>
                <div className='flex flex-col gap-gutter' data-labels-tab=''>
                  <CompositionLabelBlock
                    techCard={techCard}
                    techCardId={isEditMode && numId ? numId : undefined}
                    canEdit={canWrite(SECTION.techCards) && !frozen}
                  />
                  <LabelsBlock
                    techCard={techCard}
                    canEdit={canWrite(SECTION.techCards) && !frozen}
                  />
                  <PackagingBlock
                    techCardId={isEditMode && numId ? numId : undefined}
                    colorwayRefs={techCard?.colorways}
                    resolvedMedia={techCard?.resolvedLabelMedia}
                    canEdit={canWrite(SECTION.techCards) && !frozen}
                  />
                </div>
              </BuiltRibbonsProvider>
              {/* Assembly bill is per-style, managed via its own RPC — it
                needs a saved card id. For a brand-new card, prompt to Save (which lands back here)
                instead of silently hiding it, so the user is never left wondering. */}
              {isEditMode && numId ? (
                <>
                  <Section title='attached labels & tags'>
                    <AssemblyField
                      styleId={numId}
                      sizeIds={(sizeIdsW as number[] | undefined) ?? []}
                      canEdit={canWrite(SECTION.techCards) && !frozen}
                    />
                  </Section>
                </>
              ) : (
                <Section title='labels & packaging'>
                  <PreSavePrompt
                    canWrite={canWrite(SECTION.techCards)}
                    saving={saving}
                    onSave={() => void save()}
                  />
                </Section>
              )}
            </SectionStack>

            {/* COSTING — вынесена ЗА этот fieldset, см. блок под его закрывающим тегом. */}

            {/* ISSUES */}
            <div hidden={activeTab !== 'issues'}>
              <div>
                <IssuesField />
              </div>
            </div>

            {/* SIGN-OFF */}
            <div hidden={activeTab !== 'signoff'}>
              <div>
                <SignoffsField />
              </div>
            </div>

            {/* HISTORY */}
            <SectionStack hidden={activeTab !== 'history'}>
              <div>
                {isEditMode && numId ? (
                  <TechCardFittings techCardId={numId} />
                ) : (
                  <Text variant='inactive' size='small'>
                    save the card first
                  </Text>
                )}
              </div>
              <div>
                <RevisionsField revisions={techCard?.revisions} />
              </div>
              <div>
                {isEditMode && numId ? (
                  // `create release` moved INTO ReleasesField's own header via the `gate`
                  // prop, so the button sits with the list it appends to and shares one
                  // blockers modal with the page header instead of a second `title` tooltip.
                  <ReleasesField
                    techCardId={numId}
                    // `active` — не украшение: вкладки этой формы СМОНТИРОВАНЫ ВСЕ СРАЗУ и лишь
                    // спрятаны, а архив релиза теперь рисует снимки шагов. Без флага открытие
                    // любой карточки грузило бы десятки полноразмерных фотографий из вкладки,
                    // которую никто не открывал.
                    active={activeTab === 'history'}
                    gate={
                      canWrite(SECTION.techCards) && !frozen
                        ? {
                            blockers: releaseBlockers,
                            onRelease: () => submitWithApproval(RELEASED),
                            onGoToTab: (tab: string) => setActiveTab(tab as TabId),
                            saving,
                          }
                        : undefined
                    }
                  />
                ) : null}
              </div>
            </SectionStack>
          </fieldset>

          {/* COSTING — mounted only with costing:read (field-shaped).
            OUTSIDE the frozen fieldset, by the same argument that moved SAMPLES and PRODUCTION out,
            and it took a shipped feature to notice: `<fieldset disabled>` kills every native control
            beneath it, and the costing tab had grown one that a RELEASED card must keep — the
            переключатель «стиль / партия» and the состав партии beside it. A released card is
            EXACTLY when batches are planned, so freezing the batch affordance froze the feature on
            the only cards that need it. A nested fieldset cannot undo it either (HTML disables every
            descendant of a disabled fieldset except its first legend), so the block has to live out
            here — and what the freeze really governs, the card's own costing articles, is now gated
            explicitly: CostingField wraps its own inputs, and the two sections below take a fieldset
            of their own.

            Three sections, three KINDS OF MONEY. They used to be titled `costing` /
            `cost estimate (per colourway — plan vs actual)` / `R&D development cost`, which named
            the feature and not the figure — so nothing on screen said that «plan 48.60» in the
            second block is the same number as «unit cost 48.60» in the first, or that R&D is in
            neither. The short `question` clause says which money each block holds (TABS-LITE: ≤ 6 words). */}
          {canReadCosting && (
            <SectionStack hidden={activeTab !== 'costing'}>
              <Section
                title='planned unit cost'
                action={
                  <>
                    {tabNext ??
                      (!hasCost && isAux && (
                        <HeaderNext label='link BOM items' onClick={() => navTo('bom')} />
                      ))}
                    <span ref={setCostingHeaderEl} className='flex items-center gap-1.5' />
                  </>
                }
              >
                <CostingField techCard={techCard} frozen={frozen} headerEl={costingHeaderEl} />
              </Section>
              {/* Эти две секции — СОДЕРЖИМОЕ КАРТОЧКИ (статьи разработки, расчёт по колорвею), и
                заморозку релиза они несут по-прежнему; свой fieldset заменяет им внешний, из-под
                которого выехал весь блок. */}
              <fieldset disabled={frozen} className='m-0 min-w-0 border-0 p-0'>
                {/* Hidden until a cost exists: without one every cell is `…`. */}
                {!isAux && isEditMode && numId && hasCost && (
                  <Section title='estimate by colourway' question='plan vs actual'>
                    {/* `active` gates the per-colourway fan-out. Every tab of this form is MOUNTED
                      at once and merely CSS-hidden, so without this the matrix would fire one
                      GetStyleCostEstimate per colourway on every tech-card open, on every tab. */}
                    <CostEstimateField
                      techCardId={numId}
                      techCard={techCard}
                      active={activeTab === 'costing'}
                    />
                  </Section>
                )}
                {/* R&D / development spend — folded in from its own tab: a section OF costing, not a
                  separate rail entry. Placed after the unit-cost blocks because it is amortised
                  style dev cost, deliberately NOT part of the product COGS. Edit-mode only (its own
                  RPC needs a saved card id). */}
                <Section title='R&D' question='not in the unit cost'>
                  {isEditMode && numId ? (
                    <DevExpensesField techCardId={numId} />
                  ) : (
                    <Text variant='inactive' size='small'>
                      save the card first
                    </Text>
                  )}
                </Section>
              </fieldset>
            </SectionStack>
          )}

          {/* SAMPLES — edit-mode only (needs a saved card id). OUTSIDE the frozen fieldset: a
            released card must still allow reading — paging the material ledger, opening/closing
            sample rows — so editing is gated explicitly instead of by the disabled fieldset
            (which killed every native button, read paths included). */}
          {isEditMode && numId ? (
            <div hidden={activeTab !== 'samples'}>
              <div>
                <SamplesTab
                  techCardId={numId}
                  techCard={techCard}
                  canEdit={canWrite(SECTION.techCards) && !frozen}
                  canReadCosting={canReadCosting}
                />
              </div>
            </div>
          ) : null}

          {/* PRODUCTION — outside the frozen fieldset for the same reason samples is: a RELEASED
            card is exactly when batches get planned, and the disabled fieldset would kill the
            create-run link along with every other native control. The one field here that the
            server's freeze really does govern (the drop date) is gated explicitly instead. */}
          {isEditMode && numId ? (
            <div hidden={activeTab !== 'production'}>
              <ProductionTab
                techCardId={numId}
                techCard={techCard}
                canEdit={canWrite(SECTION.techCards)}
                canReadCosting={canReadCosting}
                frozen={frozen}
              />
            </div>
          ) : null}
        </form>
      </div>

      {/* Outside the form and its frozen fieldset. The badge and ?tasks=1 open the same list. */}
      {isEditMode && numId ? (
        <TechCardTasksPanel key={numId} techCardId={numId} styleNumber={styleNumber} />
      ) : null}

      {/* ЗДЕСЬ СТОЯЛА ЗАКРЕПЛЁННАЯ ПОЛОСА COST (`MoneyPanel`, вертикальный флажок у правого края на
          каждой вкладке). Владелец, 2026-09-26 (O-51): «убери флажок COST который сейчас есть на
          каждом экране он не нужен». Деньги остались там, где их считают, — на вкладке костинга. */}
    </FormWithAutosave>
  );
}
