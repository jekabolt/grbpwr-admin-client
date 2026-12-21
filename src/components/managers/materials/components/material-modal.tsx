import {
  common_CompositionEntry,
  common_Material,
  common_MaterialClass,
  common_MaterialLabelType,
  common_MaterialPurpose,
  common_MediaFull,
  common_TechCardBomSection,
  googletype_Decimal,
} from 'api/proto-http/admin';
import { UsedValueField } from 'components/managers/tech-card/components/used-value-field';
import { MATERIAL_COLOUR } from 'components/managers/tech-card/components/used-values';
import { MediaPreviewWithSelector } from 'components/managers/media/components/media-preview-with-selector';
import { techCardBomSectionOptions } from 'constants/filter';
import { useDictionary } from 'lib/providers/dictionary-provider';
import {
  FailNote,
  isRefusal,
  notifyFailure,
} from 'components/managers/production-runs/components/feedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Combobox,
  ConfirmationModal,
  GroupLabel,
  Pill,
  Select,
  Text,
  EmptyCell,
  Close,
} from 'ui';
import {
  decimalToInput,
  inputToDecimal,
  normalizeDecimalInput,
  parseDecimalNumber,
  sanitizeDecimal,
} from 'utils/decimal';
import { fieldErrorSummary } from 'utils/field-errors';
import { CompositionWizard, type CompRow } from './composition-wizard';
import { CuttingCoefficientSuggestion } from './cutting-coefficient-suggestion';
import { composeArticle, type ArticleInput } from './material-code';
import { suppliers as materialSuppliers } from './material-filters';
import { mediaThumbUrl } from './material-thumb';
import { materialPurposeOptions, resolveMaterialPurpose } from './purpose-options';
import { useMaterials, useSaveMaterial } from './useMaterials';

// ───── ВРЕМЕННЫЙ МОСТ Ф4.8 — СНЯТЬ ПОСЛЕ ПЕРЕСБОРКИ ЗЕРКАЛА ПРОТО ─────────────────────────────
// fabric_thickness_mm уже есть в proto бэкенда (common/techcard.proto: Material #33) и уже ходит по
// проводу, но сабмодуль зеркала ещё не пересобран, поэтому генерированный common_Material про поле
// не знает. Это пересечение — ЕДИНСТВЕННОЕ место в файле, где расхождение спрятано. После
// `make proto` УДАЛИТЬ тип и три приведения к нему (draftFromMaterial, submit) — имя
// (fabricThicknessMm) и тип (googletype_Decimal) совпадают с генератором дословно.

// ПРИСУТСТВИЕ, А НЕ ЗНАЧЕНИЕ — три состояния записи, общие для коэффициента раскроя (Ф5а.2) и
// толщины полотна (Ф4.8):
//
//   не трогали          → undefined  → поля на проводе НЕТ, сервер оставляет хранимое как есть
//   очистили            → { }        → явное снятие значения, сервер пишет NULL
//   ввели число         → { value }  → поставить
//
// Сравнение идёт СО СНИМКОМ С СЕРВЕРА, а не с флагом «форма грязная»: набрать значение и стереть
// его обратно — это не правка, и слать за это очистку значило бы соврать о намерении оператора.
// Разница между «не прислали» и «прислали пусто» здесь не косметическая: без неё каждое сохранение
// артикула из вкладки со старым бандлом СТИРАЛО БЫ замер толщины, и стирало бы бесследно — у
// каталога нет ни подписанного дайджеста, ни журнала правок.
const CLEAR_MATERIAL_DECIMAL: googletype_Decimal = { value: undefined };
const presenceDecimal = (
  current: string,
  stored?: googletype_Decimal,
): googletype_Decimal | undefined => {
  const now = normalizeDecimalInput(current);
  if (now === decimalToInput(stored)) return undefined;
  return inputToDecimal(now) ?? CLEAR_MATERIAL_DECIMAL;
};

// Same box metrics as <Input> — every control in the admin is a 1px box at 3px/7px, 22px min.
const cell =
  'block min-h-[22px] w-full appearance-none border border-borderColor bg-bgColor px-[7px] py-[3px] text-textBaseSize focus:border-textColor focus:outline-none';

// CTI typing (S15/PLM-rework Q5): material_class selects which typed attribute set below applies.
// MATERIAL_CLASS_UNKNOWN is not offered as a choice — legacy rows are resolved to FABRIC or OTHER
// on load (see resolveMaterialClass) and every save writes one of these five.
export const materialClassOptions: Array<{ value: common_MaterialClass; label: string }> = [
  { value: 'MATERIAL_CLASS_FABRIC', label: 'fabric' },
  { value: 'MATERIAL_CLASS_HARDWARE', label: 'hardware' },
  { value: 'MATERIAL_CLASS_THREAD', label: 'thread' },
  { value: 'MATERIAL_CLASS_PACKAGING', label: 'packaging' },
  { value: 'MATERIAL_CLASS_OTHER', label: 'other' },
];

export const materialLabelTypeOptions: Array<{ value: common_MaterialLabelType; label: string }> = [
  { value: 'MATERIAL_LABEL_TYPE_BRAND', label: 'brand' },
  { value: 'MATERIAL_LABEL_TYPE_SIZE', label: 'size' },
  { value: 'MATERIAL_LABEL_TYPE_FLAG', label: 'flag' },
  { value: 'MATERIAL_LABEL_TYPE_PATCH', label: 'patch' },
  { value: 'MATERIAL_LABEL_TYPE_TAPE', label: 'neck tape' },
  { value: 'MATERIAL_LABEL_TYPE_LOOP', label: 'hanger loop' },
  { value: 'MATERIAL_LABEL_TYPE_HANGTAG', label: 'hangtag' },
  { value: 'MATERIAL_LABEL_TYPE_BARCODE', label: 'barcode' },
  { value: 'MATERIAL_LABEL_TYPE_COMPOSITION', label: 'composition' },
];

const fabricDirectionOptions: Array<{ value: string; label: string }> = [
  { value: '', label: '— unset —' },
  { value: 'lengthwise', label: 'lengthwise' },
  { value: 'crosswise', label: 'crosswise' },
  { value: 'any', label: 'any' },
];

// section -> default material_class on CREATE (defaultSection comes from e.g. the packaging aux
// output picker). Sections with no natural class (trim/label) fall back to OTHER.
export const classForSection = (section: common_TechCardBomSection): common_MaterialClass => {
  switch (section) {
    case 'TECH_CARD_BOM_SECTION_PACKAGING':
      return 'MATERIAL_CLASS_PACKAGING';
    case 'TECH_CARD_BOM_SECTION_HARDWARE':
      return 'MATERIAL_CLASS_HARDWARE';
    case 'TECH_CARD_BOM_SECTION_THREAD':
      return 'MATERIAL_CLASS_THREAD';
    case 'TECH_CARD_BOM_SECTION_FABRIC':
    case 'TECH_CARD_BOM_SECTION_LINING':
    case 'TECH_CARD_BOM_SECTION_INTERLINING':
    case 'TECH_CARD_BOM_SECTION_INSULATION':
      return 'MATERIAL_CLASS_FABRIC';
    default:
      return 'MATERIAL_CLASS_OTHER';
  }
};

export const unitForSection = (section: common_TechCardBomSection): string =>
  [
    'TECH_CARD_BOM_SECTION_FABRIC',
    'TECH_CARD_BOM_SECTION_LINING',
    'TECH_CARD_BOM_SECTION_INTERLINING',
    'TECH_CARD_BOM_SECTION_INSULATION',
  ].includes(section)
    ? 'm'
    : 'pcs';

// Inverse of classForSection for the three classes that map 1:1 to a BOM section: the section is
// derived from the class instead of being asked for a second time (killing the class-vs-section
// contradiction). FABRIC and OTHER are intentionally absent — FABRIC fans out to
// fabric/lining/interlining/insulation and OTHER to trim/label — so those two keep an explicit
// section select. Both class AND section stay persisted regardless (see submit + draftFromMaterial).
const SECTION_FOR_CLASS: Partial<Record<common_MaterialClass, common_TechCardBomSection>> = {
  MATERIAL_CLASS_HARDWARE: 'TECH_CARD_BOM_SECTION_HARDWARE',
  MATERIAL_CLASS_THREAD: 'TECH_CARD_BOM_SECTION_THREAD',
  MATERIAL_CLASS_PACKAGING: 'TECH_CARD_BOM_SECTION_PACKAGING',
};
// A 1:1 section (control hidden, value auto-derived) for hardware/thread/packaging; undefined for
// FABRIC/OTHER, whose section stays operator-chosen via the still-visible select.
export const derivedSection = (cls: common_MaterialClass): common_TechCardBomSection | undefined =>
  SECTION_FOR_CLASS[cls];

// Legacy rows predate CTI typing and carry MATERIAL_CLASS_UNKNOWN (or no typed attrs at all).
// Infer FABRIC when the old flat fields carry data (the pre-migration catalog was fabric-only),
// else OTHER — so the class select never opens on the unofferable UNKNOWN value.
export const resolveMaterialClass = (m: common_Material): common_MaterialClass => {
  if (m.materialClass && m.materialClass !== 'MATERIAL_CLASS_UNKNOWN') return m.materialClass;
  const legacyHasData = !!(m.fabricWidth?.value || m.fabricWeightGsm?.value || m.composition);
  return legacyHasData ? 'MATERIAL_CLASS_FABRIC' : 'MATERIAL_CLASS_OTHER';
};

export const materialClassForEdit = (
  material: common_Material | undefined,
  section: common_TechCardBomSection,
  sectionChanged: boolean,
): common_MaterialClass =>
  material && !sectionChanged ? resolveMaterialClass(material) : classForSection(section);

type FabricDraft = {
  widthCm: string;
  selvedgeCm: string;
  weightGsm: string;
  fabricDirection: string;
  shrinkagePct: string;
  rollLengthM: string;
};
type HardwareDraft = {
  diameterMm: string;
  dimensions: string;
  finish: string;
  baseMaterial: string;
  weightG: string;
  /** Holes of a button article (2 | 4, 0 = not set); kept as loaded so a save never clears it. */
  buttonHoles: number;
};
type ThreadDraft = {
  ticketTex: string;
  lengthPerConeM: string;
  needleReco: string;
};
type PackagingDraft = {
  substrate: string;
  dimensions: string;
  gsm: string;
  printMethod: string;
};
// #37: CompRow (a dictionary fibre code + a percent string) is owned by the composition wizard, which
// is now the single editor of a material's fibre blend; the modal only holds/persists the rows.
// #39: one typed other-attribute (replaces the raw-JSON textarea) — a name/value pair serialized to
// the material's other_attrs JSON object on save.
type KV = { key: string; value: string };

type Draft = {
  name: string;
  section: common_TechCardBomSection;
  labelType: common_MaterialLabelType;
  supplier: string;
  supplierRef: string;
  unit: string;
  materialClass: common_MaterialClass;
  fabric: FabricDraft;
  hardware: HardwareDraft;
  thread: ThreadDraft;
  packaging: PackagingDraft;
  // #37: structured fibre composition rows (persisted as composition_entries).
  compositionEntries: CompRow[];
  // Raw-JSON escape hatch, only sent when materialClass = OTHER. `kv` is the typed key/value editor
  // (#39); `raw` preserves legacy / non-object JSON that can't be shown as rows without data loss.
  otherAttrsRows: KV[];
  otherAttrsRaw: string;
  otherAttrsMode: 'kv' | 'raw';
  // РАСКРОЙ — две базовые (не CTI) колонки самого артикула, обе NULLable и обе с трёхсостояньевой
  // записью: коэффициент раскроя (Ф5а.2, 0270) и толщина полотна в один слой (Ф4.8, 0283). Здесь они
  // живут строками, как и всё остальное в этой форме; в присутствие/отсутствие их превращает
  // presenceDecimal на сабмите.
  cuttingCoefficient: string;
  fabricThicknessMm: string;
  // Warehouse-catalog fields (new-flow NF-02).
  code: string;
  color: string;
  pantone: string;
  minStock: string;
  notes: string;
};

const emptyFabric: FabricDraft = {
  widthCm: '',
  selvedgeCm: '',
  weightGsm: '',
  fabricDirection: '',
  shrinkagePct: '',
  rollLengthM: '',
};
const emptyHardware: HardwareDraft = {
  diameterMm: '',
  dimensions: '',
  finish: '',
  baseMaterial: '',
  weightG: '',
  buttonHoles: 0,
};
const emptyThread: ThreadDraft = { ticketTex: '', lengthPerConeM: '', needleReco: '' };
const emptyPackaging: PackagingDraft = { substrate: '', dimensions: '', gsm: '', printMethod: '' };

const empty: Draft = {
  name: '',
  section: 'TECH_CARD_BOM_SECTION_FABRIC',
  labelType: 'MATERIAL_LABEL_TYPE_UNKNOWN',
  supplier: '',
  supplierRef: '',
  unit: '',
  materialClass: 'MATERIAL_CLASS_FABRIC',
  fabric: emptyFabric,
  hardware: emptyHardware,
  thread: emptyThread,
  packaging: emptyPackaging,
  compositionEntries: [],
  otherAttrsRows: [],
  otherAttrsRaw: '',
  otherAttrsMode: 'kv',
  cuttingCoefficient: '',
  fabricThicknessMm: '',
  code: '',
  color: '',
  pantone: '',
  minStock: '',
  notes: '',
};

// A material_class other_attrs value is a JSON object on the wire. Parse it into typed rows when it
// is one; keep it as raw text otherwise so an odd/legacy value is never silently dropped on save.
function tryParseObject(raw?: string): Record<string, unknown> | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
function parseOtherAttrs(
  raw?: string,
): Pick<Draft, 'otherAttrsRows' | 'otherAttrsRaw' | 'otherAttrsMode'> {
  const s = (raw ?? '').trim();
  if (!s) return { otherAttrsRows: [], otherAttrsRaw: '', otherAttrsMode: 'kv' };
  const obj = tryParseObject(s);
  if (obj) {
    return {
      otherAttrsMode: 'kv',
      otherAttrsRaw: s,
      otherAttrsRows: Object.entries(obj).map(([key, value]) => ({
        key,
        value: typeof value === 'string' ? value : JSON.stringify(value),
      })),
    };
  }
  return { otherAttrsRows: [], otherAttrsRaw: s, otherAttrsMode: 'raw' };
}

const draftFromMaterial = (material: common_Material): Draft => ({
  name: material.name ?? '',
  section: material.section ?? 'TECH_CARD_BOM_SECTION_FABRIC',
  labelType: material.labelType ?? 'MATERIAL_LABEL_TYPE_UNKNOWN',
  supplier: material.supplier ?? '',
  supplierRef: material.supplierRef ?? '',
  unit: material.unit ?? '',
  materialClass: resolveMaterialClass(material),
  fabric: material.fabricAttrs
    ? {
        widthCm: material.fabricAttrs.widthCm?.value ?? '',
        selvedgeCm: material.fabricAttrs.selvedgeCm?.value ?? '',
        weightGsm: material.fabricAttrs.weightGsm?.value ?? '',
        fabricDirection: material.fabricAttrs.fabricDirection ?? '',
        shrinkagePct: material.fabricAttrs.shrinkagePct?.value ?? '',
        rollLengthM: material.fabricAttrs.rollLengthM?.value ?? '',
      }
    : {
        ...emptyFabric,
        // No typed attrs yet — surface the legacy flat fields so a pre-migration material opens
        // with its data visible instead of blank.
        widthCm: material.fabricWidth?.value ?? '',
        weightGsm: material.fabricWeightGsm?.value ?? '',
      },
  hardware: material.hardwareAttrs
    ? {
        diameterMm: material.hardwareAttrs.diameterMm?.value ?? '',
        dimensions: material.hardwareAttrs.dimensions ?? '',
        finish: material.hardwareAttrs.finish ?? '',
        baseMaterial: material.hardwareAttrs.baseMaterial ?? '',
        weightG: material.hardwareAttrs.weightG?.value ?? '',
        buttonHoles: material.hardwareAttrs.buttonHoles ?? 0,
      }
    : emptyHardware,
  thread: material.threadAttrs
    ? {
        ticketTex: material.threadAttrs.ticketTex ?? '',
        lengthPerConeM: material.threadAttrs.lengthPerConeM?.value ?? '',
        needleReco: material.threadAttrs.needleReco ?? '',
      }
    : emptyThread,
  packaging: material.packagingAttrs
    ? {
        substrate: material.packagingAttrs.substrate ?? '',
        dimensions: material.packagingAttrs.dimensions ?? '',
        gsm: material.packagingAttrs.gsm?.value ?? '',
        printMethod: material.packagingAttrs.printMethod ?? '',
      }
    : emptyPackaging,
  compositionEntries: (material.compositionEntries ?? []).map((e) => ({
    fiberCode: e.fiberCode ?? '',
    percent: decimalToInput(e.percent),
  })),
  ...parseOtherAttrs(material.otherAttrs),
  // РАСКРОЙ. decimalToInput, а не `?? ''` через число: незаданное значение читается как '', а
  // сохранённый «0» читался бы как '0' — и эти два состояния обязаны остаться различимыми, потому
  // что именно на них построена вся трёхсостояньевая запись ниже.
  cuttingCoefficient: decimalToInput(material.cuttingCoefficient),
  fabricThicknessMm: decimalToInput(material.fabricThicknessMm),
  code: material.code ?? '',
  color: material.color ?? '',
  pantone: material.pantone ?? '',
  minStock: material.minStock?.value ?? '',
  notes: material.notes ?? '',
});

// The unique-code guard and the optimistic lock (S25) are enforced server-side; surface their
// rejections in plain words instead of the raw status text.
export const saveErrorMessage = (e: unknown): string => {
  const err = e as { status?: number; message?: string } | undefined;
  const status = err?.status;
  const message = (err?.message ?? '').toLowerCase();
  // ABORTED (stale expected_lock_version) -> 409, with a message that names the mismatch.
  if (status === 409 && /lock|version|conflict|changed|stale|aborted/.test(message)) {
    return 'This material was changed by someone else — reload and re-apply your edits.';
  }
  if (status === 400 || status === 409) {
    return fieldErrorSummary(e, '') || 'Material code already in use — pick a unique code';
  }
  return fieldErrorSummary(e, 'Failed to save material');
};

// The flat 16-field dialog (#51) is split into labelled identity / attributes / composition /
// warehouse groups so the form reads as steps, not one wall of inputs. `GroupLabel` is the shared
// primitive for exactly this — a sub-group divider one step below a section rule.
const grid = 'grid grid-cols-1 gap-2 sm:grid-cols-2';

export function MaterialModal({
  open,
  onOpenChange,
  material,
  defaultSection,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  material?: common_Material;
  // Pre-select the section (and derive the default class) when creating a fresh material (e.g.
  // packaging from the aux output picker).
  defaultSection?: common_TechCardBomSection;
  // Fired after a successful CREATE with the new id + the submitted material (id filled in), so a
  // caller (e.g. the inline BOM-picker) can immediately select the material it just made (Q9a).
  onCreated?: (id: number, material: common_Material) => void;
}) {
  // A failed check or the server's refusal: one line at the foot of the dialog.
  const [fail, setFail] = useState<{ text: string; name?: boolean } | null>(null);
  const { dictionary } = useDictionary();
  const save = useSaveMaterial();
  const { data: knownMaterials } = useMaterials('', true, open);
  const supplierNames = useMemo(
    () => materialSuppliers(knownMaterials?.materials ?? []),
    [knownMaterials],
  );
  const [d, setD] = useState<Draft>(empty);
  const unitTouched = useRef(false);
  const sectionTouched = useRef(false);
  // #68: the warehouse code is backend-generated; it opens locked (auto) and the operator opts into
  // a manual override rather than being asked to invent the value the system should assign.
  const [codeOverride, setCodeOverride] = useState(false);
  // #51: warehouse block is progressive-disclosure — collapsed on the common "just log a material"
  // create path, auto-expanded when editing a material that already carries warehouse data.
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  // Sourcing (supplier ref + purpose) is collapsed out of the identity block — both are edge fields
  // rarely touched on the common create path. Auto-expanded when editing a material that carries a
  // supplier ref or a non-default purpose, so a set value is never hidden. Both stay persisted.
  const [sourcingOpen, setSourcingOpen] = useState(false);
  // Fabric's secondary specs (direction / shrinkage / roll length) sit behind a disclosure so width
  // and gsm read as the primary fabric fields; auto-expanded when any of them already has a value.
  const [fabricAdvancedOpen, setFabricAdvancedOpen] = useState(false);
  // #37: the fibre blend is edited in a guided wizard (composition-wizard.tsx) launched from the
  // composition section below, not inline — so it works for any class and never dead-ends on an
  // empty fibres dictionary.
  const [compOpen, setCompOpen] = useState(false);
  // #40: sample vs production vs both — persisted via common_Material.purpose.
  const [purpose, setPurpose] = useState<common_MaterialPurpose>('MATERIAL_PURPOSE_BOTH');
  // #39: catalog image. image_id is the write-side reference; image is kept alongside it purely
  // for an immediate preview after picking (no round-trip needed to see the new thumbnail).
  const [imageId, setImageId] = useState(0);
  const [image, setImage] = useState<common_MediaFull | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setFail(null);
    const next = material
      ? (() => {
          const draft = draftFromMaterial(material);
          return {
            ...draft,
            unit: draft.unit || unitForSection(draft.section),
            materialClass: materialClassForEdit(material, draft.section, false),
          };
        })()
      : (() => {
          const section = defaultSection ?? empty.section;
          return {
            ...empty,
            section,
            unit: unitForSection(section),
            materialClass: classForSection(section),
          };
        })();
    const resolvedPurpose = resolveMaterialPurpose(material?.purpose);
    unitTouched.current = !!material?.unit?.trim();
    sectionTouched.current = false;
    setD(next);
    setCodeOverride(false);
    setPurpose(resolvedPurpose);
    setImageId(material?.imageId ?? 0);
    setImage(material?.image);
    setWarehouseOpen(!!(next.code || next.color || next.pantone || next.minStock || next.notes));
    setSourcingOpen(!!next.supplierRef || resolvedPurpose !== 'MATERIAL_PURPOSE_BOTH');
    setFabricAdvancedOpen(
      !!(next.fabric.fabricDirection || next.fabric.shrinkagePct || next.fabric.rollLengthM),
    );
  }, [material, open, defaultSection]);

  const handleSetImage = (media: common_MediaFull[]) => {
    const m = media[0];
    if (!m) return;
    setImageId(m.id ?? 0);
    setImage(m);
  };
  const clearImage = () => {
    setImageId(0);
    setImage(undefined);
  };

  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));
  const changeSection = (section: common_TechCardBomSection) => {
    sectionTouched.current = true;
    setD((previous) => ({
      ...previous,
      section,
      materialClass: materialClassForEdit(material, section, sectionTouched.current),
      unit: unitTouched.current ? previous.unit : unitForSection(section),
    }));
  };
  const setFabric = (patch: Partial<FabricDraft>) =>
    setD((prev) => ({ ...prev, fabric: { ...prev.fabric, ...patch } }));
  const setHardware = (patch: Partial<HardwareDraft>) =>
    setD((prev) => ({ ...prev, hardware: { ...prev.hardware, ...patch } }));
  const setThread = (patch: Partial<ThreadDraft>) =>
    setD((prev) => ({ ...prev, thread: { ...prev.thread, ...patch } }));
  const setPackaging = (patch: Partial<PackagingDraft>) =>
    setD((prev) => ({ ...prev, packaging: { ...prev.packaging, ...patch } }));

  // ---- composition (#37) --------------------------------------------------------------------
  // The rows themselves are edited in the CompositionWizard; the modal keeps the derived validity so
  // it can flag an off-100 blend inline and block save, and resolve fibre names for the summary.
  const fibers = useMemo(() => (dictionary?.fibers ?? []).filter((f) => f.code), [dictionary]);
  const legacyComposition = material?.composition?.trim() ?? '';
  const fiberName = (code: string) => fibers.find((f) => f.code === code)?.name || code;

  const compFilled = d.compositionEntries.filter((r) => r.fiberCode || r.percent.trim());
  const compTotal = compFilled.reduce((s, r) => {
    const n = parseDecimalNumber(r.percent);
    return s + (Number.isFinite(n) ? n : 0);
  }, 0);
  const compCodes = compFilled.map((r) => r.fiberCode);
  const compComplete = compFilled.every((r) => r.fiberCode && parseDecimalNumber(r.percent) > 0);
  const compUnique = new Set(compCodes).size === compCodes.length;
  // Valid = empty (unset, allowed) OR every row complete, no duplicate fibre, sums to 100.
  const compValid =
    compFilled.length === 0 || (compComplete && compUnique && Math.abs(compTotal - 100) < 0.01);

  // ---- other attributes (#39) ---------------------------------------------------------------
  const setKvRow = (i: number, patch: Partial<KV>) =>
    setD((prev) => ({
      ...prev,
      otherAttrsRows: prev.otherAttrsRows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)),
    }));
  const addKvRow = () =>
    setD((prev) => ({ ...prev, otherAttrsRows: [...prev.otherAttrsRows, { key: '', value: '' }] }));
  const removeKvRow = (i: number) =>
    setD((prev) => ({
      ...prev,
      otherAttrsRows: prev.otherAttrsRows.filter((_, idx) => idx !== i),
    }));
  // #39 simplification: the editable raw-JSON hatch is gone. `raw` mode now only survives as a
  // read-only view for a legacy non-object value that the key/value rows can't represent, so
  // buildOtherAttrs still round-trips it unchanged (see the render + build below).
  const buildOtherAttrs = (): string => {
    if (d.materialClass !== 'MATERIAL_CLASS_OTHER') return '';
    if (d.otherAttrsMode === 'raw') return d.otherAttrsRaw.trim();
    const obj: Record<string, string> = {};
    d.otherAttrsRows.filter((r) => r.key.trim()).forEach((r) => (obj[r.key.trim()] = r.value));
    return Object.keys(obj).length ? JSON.stringify(obj) : '';
  };

  // #68: on CREATE, auto means "leave blank so the backend generates"; on EDIT, auto keeps the
  // existing code. Overriding unlocks the input for a manual value.
  const toggleCodeOverride = () =>
    setCodeOverride((prev) => {
      const next = !prev;
      if (!next) set({ code: material?.id ? material.code ?? '' : '' });
      return next;
    });

  const effectiveSection = d.section;
  const isLabelSection = effectiveSection === 'TECH_CARD_BOM_SECTION_LABEL';

  const submit = () => {
    setFail(null);
    if (!d.name.trim()) {
      setFail({ text: 'name is required', name: true });
      return;
    }
    if (compFilled.length > 0) {
      if (!compComplete) {
        setFail({ text: 'every fibre needs a name and a percent greater than 0' });
        return;
      }
      if (!compUnique) {
        setFail({ text: 'a fibre is listed twice — merge the rows' });
        return;
      }
      if (Math.abs(compTotal - 100) > 0.01) {
        setFail({ text: `composition must sum to 100% (now ${Number(compTotal.toFixed(2))}%)` });
        return;
      }
    }
    if (d.materialClass === 'MATERIAL_CLASS_OTHER' && d.otherAttrsMode === 'kv') {
      if (d.otherAttrsRows.some((r) => !r.key.trim() && r.value.trim())) {
        setFail({ text: 'every attribute needs a name' });
        return;
      }
      const keys = d.otherAttrsRows.filter((r) => r.key.trim()).map((r) => r.key.trim());
      if (new Set(keys).size !== keys.length) {
        setFail({ text: 'an attribute name is repeated' });
        return;
      }
    }
    const compositionEntries: common_CompositionEntry[] = compFilled.map((r) => ({
      fiberCode: r.fiberCode,
      name: undefined,
      percent: inputToDecimal(r.percent),
      source: undefined,
    }));
    const payload: common_Material = {
      id: material?.id ?? 0,
      name: d.name.trim(),
      // section stays persisted — derived from the class for the 1:1 classes (its select is hidden,
      // so a stale/legacy mis-set section is never written back), else the operator-chosen section.
      section: effectiveSection,
      // The server keeps a stored type when this is UNKNOWN and clears it on a move out of the section.
      labelType: isLabelSection ? d.labelType : 'MATERIAL_LABEL_TYPE_UNKNOWN',
      supplier: d.supplier.trim(),
      supplierRef: d.supplierRef.trim(),
      // Supplier-catalog linkage + lead time (Phase 9) are contract fields without an editor yet —
      // echo the stored values so an ordinary save never wipes them.
      supplierId: material?.supplierId ?? 0,
      leadTimeDays: material?.leadTimeDays ?? 0,
      // Legacy free-text `composition` is superseded by the structured entries below — echo it back
      // unedited so this modal never wipes an old material's legacy text; the entries are authoritative.
      composition: material?.composition ?? '',
      spec: material?.spec ?? '',
      unit: d.unit.trim(),
      // Ф5а.3: НОРМАЛИЗАЦИЯ `unit` по закрытому словарю, READ-ONLY — сервер её вычисляет и на
      // записи игнорирует, хранится по-прежнему свободный текст выше.
      unitCode: undefined,
      // КОЭФФИЦИЕНТ РАСКРОЯ (Ф5а.2) и ТОЛЩИНА ПОЛОТНА (Ф4.8) — обе через presenceDecimal, потому
      // что обе трёхсостояньевые. Нетронутое поле уходит undefined, то есть ОТСУТСТВУЕТ на проводе
      // (JSON.stringify его выбрасывает), и сервер оставляет хранимое как есть. Прислать сюда эхо
      // сохранённого значения было бы ХУЖЕ, чем ничего: это уже второе состояние, «поставить ровно
      // то же», и оно перестало бы отличаться от намеренной правки.
      cuttingCoefficient: presenceDecimal(d.cuttingCoefficient, material?.cuttingCoefficient),
      fabricWidth: undefined,
      fabricWeightGsm: undefined,
      archived: material?.archived ?? false,
      latestPrice: undefined,
      // Catalog image (#39): image_id is the write-side reference; `image` itself is read-only
      // (server-resolved from image_id, like latest_price is resolved from AddMaterialPrice) —
      // never sent back.
      imageId,
      image: undefined,
      materialClass: d.materialClass,
      fabricAttrs:
        d.materialClass === 'MATERIAL_CLASS_FABRIC'
          ? {
              widthCm: inputToDecimal(d.fabric.widthCm),
              // Кромка (selvedge): unusable strip per edge; the nesting width prefill subtracts 2×.
              selvedgeCm: inputToDecimal(d.fabric.selvedgeCm),
              weightGsm: inputToDecimal(d.fabric.weightGsm),
              fabricDirection: d.fabric.fabricDirection,
              shrinkagePct: inputToDecimal(d.fabric.shrinkagePct),
              rollLengthM: inputToDecimal(d.fabric.rollLengthM),
            }
          : undefined,
      hardwareAttrs:
        d.materialClass === 'MATERIAL_CLASS_HARDWARE'
          ? {
              diameterMm: inputToDecimal(d.hardware.diameterMm),
              dimensions: d.hardware.dimensions.trim(),
              finish: d.hardware.finish.trim(),
              baseMaterial: d.hardware.baseMaterial.trim(),
              weightG: inputToDecimal(d.hardware.weightG),
              buttonHoles: d.hardware.buttonHoles,
            }
          : undefined,
      threadAttrs:
        d.materialClass === 'MATERIAL_CLASS_THREAD'
          ? {
              ticketTex: d.thread.ticketTex.trim(),
              lengthPerConeM: inputToDecimal(d.thread.lengthPerConeM),
              needleReco: d.thread.needleReco.trim(),
            }
          : undefined,
      packagingAttrs:
        d.materialClass === 'MATERIAL_CLASS_PACKAGING'
          ? {
              substrate: d.packaging.substrate.trim(),
              dimensions: d.packaging.dimensions.trim(),
              gsm: inputToDecimal(d.packaging.gsm),
              printMethod: d.packaging.printMethod.trim(),
            }
          : undefined,
      otherAttrs: buildOtherAttrs(),
      lockVersion: material?.lockVersion ?? 0,
      // Warehouse-catalog fields (new-flow NF-02).
      code: d.code.trim(),
      color: d.color.trim(),
      pantone: d.pantone.trim(),
      minStock: inputToDecimal(d.minStock),
      notes: d.notes.trim(),
      // #37: structured fibre composition — resolves the missing-field type error and feeds label
      // generation. Only fiber_code + percent are read on write (name resolved server-side).
      compositionEntries,
      // #40: sample vs production vs both, from the segmented control below.
      purpose,
      sourceMaterialId: undefined,
      sourceMaterialName: undefined,
      // Ф4.8 — толщина полотна в ОДИН слой. Артикул без толщины обязан остаться без неё: ноль
      // означал бы стопку 0 см, то есть «влезает всегда», — вердикт, собранный из отсутствующих
      // данных. Поэтому здесь ровно presenceDecimal и никаких `?? 0`.
      fabricThicknessMm: presenceDecimal(d.fabricThicknessMm, material?.fabricThicknessMm),
    };
    save.mutate(payload, {
      onSuccess: (data) => {
        // The dialog closing onto the updated catalog is the receipt.
        // CreateMaterial returns the new id; hand it (+ the submitted material) to the caller so it
        // can auto-select the just-created material without a round-trip to /materials.
        if (!material?.id) {
          const newId = (data as { id?: number } | undefined)?.id ?? 0;
          onCreated?.(newId, { ...payload, id: newId });
        }
        onOpenChange(false);
      },
      onError: (e) =>
        isRefusal(e)
          ? setFail({ text: saveErrorMessage(e) })
          : notifyFailure(
              (d.name.trim() || 'MATERIAL').toUpperCase(),
              'not saved',
              e,
              saveErrorMessage(e),
              material?.id ? submit : undefined,
            ),
    });
  };

  // ---- article preview (matModal v2 / matArticle v3) ----------------------------------------
  // A CLIENT-SIDE preview composed from the draft's own attributes (supplier-prefixed, matArticle
  // v3). Every field that shapes it lives in the left pane, so the code assembles live as the
  // operator types — the authoritative article is still backend-minted on save (see composeArticle).
  const articleInput: ArticleInput = {
    materialClass: d.materialClass,
    fibreCodes: d.compositionEntries.map((r) => r.fiberCode).filter(Boolean),
    gsm: d.fabric.weightGsm || d.packaging.gsm,
    widthCm: d.fabric.widthCm,
    diameterMm: d.hardware.diameterMm,
    finish: d.hardware.finish,
    baseMaterial: d.hardware.baseMaterial,
    colour: d.color,
    supplier: d.supplier,
  };
  const articlePreview = composeArticle(articleInput, true);
  // "reads as" — the same draft values in plain words (class · fibre/type · gsm|Ø · width · colour),
  // empty parts dropped, so the code above never reads as a mystery string.
  const classLabel = materialClassOptions.find((o) => o.value === d.materialClass)?.label ?? '';
  const dominantFibre = articleInput.fibreCodes?.[0];
  const readsAsParts: string[] = [classLabel];
  if (d.materialClass === 'MATERIAL_CLASS_FABRIC' || d.materialClass === 'MATERIAL_CLASS_THREAD') {
    if (dominantFibre) readsAsParts.push(fiberName(dominantFibre));
  } else if (d.materialClass === 'MATERIAL_CLASS_HARDWARE' && d.hardware.baseMaterial.trim()) {
    readsAsParts.push(d.hardware.baseMaterial.trim());
  } else if (d.materialClass === 'MATERIAL_CLASS_PACKAGING' && d.packaging.substrate.trim()) {
    readsAsParts.push(d.packaging.substrate.trim());
  }
  if (d.materialClass === 'MATERIAL_CLASS_FABRIC' && d.fabric.weightGsm.trim()) {
    readsAsParts.push(`${d.fabric.weightGsm.trim()} g/m²`);
  } else if (d.materialClass === 'MATERIAL_CLASS_PACKAGING' && d.packaging.gsm.trim()) {
    readsAsParts.push(`${d.packaging.gsm.trim()} g/m²`);
  } else if (d.materialClass === 'MATERIAL_CLASS_HARDWARE' && d.hardware.diameterMm.trim()) {
    readsAsParts.push(`Ø${d.hardware.diameterMm.trim()}`);
  }
  if (d.materialClass === 'MATERIAL_CLASS_FABRIC' && d.fabric.widthCm.trim()) {
    readsAsParts.push(`${d.fabric.widthCm.trim()} cm`);
  }
  if (d.materialClass === 'MATERIAL_CLASS_HARDWARE' && d.hardware.finish.trim()) {
    readsAsParts.push(d.hardware.finish.trim());
  }
  if (d.color.trim()) readsAsParts.push(d.color.trim());
  const readsAs = readsAsParts.filter(Boolean).join(' · ');

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={submit}
      // Close only in onSuccess — auto-close would wipe the draft on a validation error or a
      // duplicate-code / lock-conflict rejection.
      closeOnConfirm={false}
      title={material ? 'edit material' : 'new material'}
      confirmLabel={save.isPending ? 'saving…' : 'save'}
      // Block save while composition is present but doesn't sum to 100 (#37) — flagged inline too.
      confirmDisabled={save.isPending || !compValid}
      // Wider so the two-pane layout (inputs · live article preview) fits at lg.
      width='lg'
    >
      {/* matModal v2 — two panes at lg (inputs · live article preview), one column below lg. */}
      <div className='flex w-full flex-col gap-3 lg:grid lg:grid-cols-[1fr_240px] lg:gap-3'>
        {/* ---- LEFT PANE — every input group kept as-is (identity, sourcing, attributes-by-
            class, composition, warehouse); disclosures, validation + submit payload unchanged.
            Only the image + the article/code affordance move to the preview pane on the right. */}
        <div className='flex min-w-0 flex-col gap-2'>
          {/* ---- IDENTITY -------------------------------------------------------------------- */}
          <GroupLabel>identity</GroupLabel>
          <div className={grid}>
            <label className='flex flex-col gap-1'>
              <Text variant='label' size='micro' tracking='label' className='uppercase'>
                name *
              </Text>
              <input
                className={cell}
                value={d.name}
                aria-invalid={fail?.name || undefined}
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label className='flex flex-col gap-1'>
              <Text variant='label' size='micro' tracking='label' className='uppercase'>
                section
              </Text>
              <Select
                name='material-section'
                value={d.section}
                placeholder='section'
                items={techCardBomSectionOptions}
                onValueChange={(section) => changeSection(section as common_TechCardBomSection)}
                fullWidth
              />
            </label>
            <div className='flex flex-col gap-1'>
              <Text variant='label' size='micro' tracking='label' className='uppercase'>
                supplier
              </Text>
              <Combobox
                name='material-supplier'
                valueLabel={d.supplier}
                placeholder='supplier'
                searchPlaceholder='supplier'
                filter={(query) => {
                  const needle = query.trim().toLocaleLowerCase();
                  const choices = supplierNames.filter((supplier) =>
                    supplier.toLocaleLowerCase().includes(needle),
                  );
                  const typed = query.trim();
                  if (
                    typed &&
                    !choices.some(
                      (supplier) => supplier.toLocaleLowerCase() === typed.toLocaleLowerCase(),
                    )
                  ) {
                    choices.unshift(typed);
                  }
                  return [
                    {
                      key: 'supplier',
                      label: 'supplier',
                      options: choices.map((supplier) => ({ value: supplier, label: supplier })),
                    },
                  ];
                }}
                onSelect={(supplier) => set({ supplier })}
              />
            </div>
            <label className='flex flex-col gap-1'>
              <Text variant='label' size='micro' tracking='label' className='uppercase'>
                unit
              </Text>
              <input
                className={cell}
                placeholder='m / pcs / kg'
                value={d.unit}
                onChange={(e) => {
                  unitTouched.current = true;
                  set({ unit: e.target.value });
                }}
              />
            </label>
            {isLabelSection && (
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  type
                </Text>
                <Select
                  name='material-label-type'
                  size='sm'
                  fullWidth
                  value={d.labelType}
                  items={[
                    ...(d.labelType === 'MATERIAL_LABEL_TYPE_UNKNOWN'
                      ? [{ value: 'MATERIAL_LABEL_TYPE_UNKNOWN', label: 'pick type' }]
                      : []),
                    ...materialLabelTypeOptions,
                  ]}
                  onValueChange={(v) => set({ labelType: v as common_MaterialLabelType })}
                />
              </label>
            )}
          </div>

          {/* ---- SOURCING (collapsible) — edge fields lifted out of the identity block -------- */}
          <GroupLabel
            action={
              <Button
                type='button'
                size='xs'
                variant='underline'
                onClick={() => setSourcingOpen((v) => !v)}
              >
                {sourcingOpen ? 'hide' : 'show'}
              </Button>
            }
          >
            sourcing
          </GroupLabel>
          {sourcingOpen && (
            <div className={grid}>
              <label className='sm:col-span-2 flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  supplier ref
                </Text>
                <input
                  className={cell}
                  value={d.supplierRef}
                  onChange={(e) => set({ supplierRef: e.target.value })}
                />
              </label>
              {/* #40: sample vs production vs both — persisted on common_Material.purpose (defaults to
                BOTH; a legacy/unset value round-trips as BOTH via resolveMaterialPurpose). */}
              <div className='sm:col-span-2 flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  purpose
                </Text>
                <div className='flex gap-2'>
                  {materialPurposeOptions.map((o) => (
                    <Button
                      key={o.value}
                      type='button'
                      variant={purpose === o.value ? 'main' : 'secondary'}
                      size='sm'
                      onClick={() => setPurpose(o.value)}
                    >
                      {o.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ---- ATTRIBUTES ------------------------------------------------------------------ */}
          <GroupLabel>attributes</GroupLabel>
          {d.materialClass === 'MATERIAL_CLASS_FABRIC' && (
            <div className='flex flex-col gap-2'>
              <div className={grid}>
                <label className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    width (cm)
                  </Text>
                  <input
                    className={cell}
                    inputMode='decimal'
                    value={d.fabric.widthCm}
                    onChange={(e) => setFabric({ widthCm: sanitizeDecimal(e.target.value) })}
                  />
                </label>
                <label className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    selvedge (cm per edge)
                  </Text>
                  <input
                    className={cell}
                    inputMode='decimal'
                    value={d.fabric.selvedgeCm}
                    onChange={(e) => setFabric({ selvedgeCm: sanitizeDecimal(e.target.value) })}
                  />
                </label>
                <label className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    weight (gsm)
                  </Text>
                  <input
                    className={cell}
                    inputMode='decimal'
                    value={d.fabric.weightGsm}
                    onChange={(e) => setFabric({ weightGsm: sanitizeDecimal(e.target.value) })}
                  />
                </label>
              </div>
              {/* direction / shrinkage / roll length behind a disclosure so width + gsm stay the
                primary fabric fields; all three still persist on fabricAttrs regardless of state. */}
              <Button
                type='button'
                size='xs'
                variant='underline'
                className='w-fit'
                onClick={() => setFabricAdvancedOpen((v) => !v)}
              >
                {fabricAdvancedOpen ? 'hide advanced specs' : 'advanced fabric specs'}
              </Button>
              {fabricAdvancedOpen && (
                <div className={grid}>
                  <label className='flex flex-col gap-1'>
                    <Text variant='label' size='micro' tracking='label' className='uppercase'>
                      fabric direction
                    </Text>
                    <select
                      className={cell}
                      value={d.fabric.fabricDirection}
                      onChange={(e) => setFabric({ fabricDirection: e.target.value })}
                    >
                      {fabricDirectionOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className='flex flex-col gap-1'>
                    <Text variant='label' size='micro' tracking='label' className='uppercase'>
                      shrinkage (%)
                    </Text>
                    <input
                      className={cell}
                      inputMode='decimal'
                      value={d.fabric.shrinkagePct}
                      onChange={(e) => setFabric({ shrinkagePct: sanitizeDecimal(e.target.value) })}
                    />
                  </label>
                  <label className='flex flex-col gap-1'>
                    <Text variant='label' size='micro' tracking='label' className='uppercase'>
                      roll length (m)
                    </Text>
                    <input
                      className={cell}
                      inputMode='decimal'
                      value={d.fabric.rollLengthM}
                      onChange={(e) => setFabric({ rollLengthM: sanitizeDecimal(e.target.value) })}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {d.materialClass === 'MATERIAL_CLASS_HARDWARE' && (
            <div className={grid}>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  diameter (mm)
                </Text>
                <input
                  className={cell}
                  inputMode='decimal'
                  value={d.hardware.diameterMm}
                  onChange={(e) => setHardware({ diameterMm: sanitizeDecimal(e.target.value) })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  dimensions
                </Text>
                <input
                  className={cell}
                  value={d.hardware.dimensions}
                  onChange={(e) => setHardware({ dimensions: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  finish
                </Text>
                <input
                  className={cell}
                  value={d.hardware.finish}
                  onChange={(e) => setHardware({ finish: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  base material
                </Text>
                <input
                  className={cell}
                  value={d.hardware.baseMaterial}
                  onChange={(e) => setHardware({ baseMaterial: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  weight (g)
                </Text>
                <input
                  className={cell}
                  inputMode='decimal'
                  value={d.hardware.weightG}
                  onChange={(e) => setHardware({ weightG: sanitizeDecimal(e.target.value) })}
                />
              </label>
            </div>
          )}

          {d.materialClass === 'MATERIAL_CLASS_THREAD' && (
            <div className={grid}>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  ticket / tex
                </Text>
                <input
                  className={cell}
                  value={d.thread.ticketTex}
                  onChange={(e) => setThread({ ticketTex: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  length per cone (m)
                </Text>
                <input
                  className={cell}
                  inputMode='decimal'
                  value={d.thread.lengthPerConeM}
                  onChange={(e) => setThread({ lengthPerConeM: sanitizeDecimal(e.target.value) })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  needle reco
                </Text>
                <input
                  className={cell}
                  value={d.thread.needleReco}
                  onChange={(e) => setThread({ needleReco: e.target.value })}
                />
              </label>
            </div>
          )}

          {d.materialClass === 'MATERIAL_CLASS_PACKAGING' && (
            <div className={grid}>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  substrate
                </Text>
                <input
                  className={cell}
                  value={d.packaging.substrate}
                  onChange={(e) => setPackaging({ substrate: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  dimensions
                </Text>
                <input
                  className={cell}
                  value={d.packaging.dimensions}
                  onChange={(e) => setPackaging({ dimensions: e.target.value })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  gsm
                </Text>
                <input
                  className={cell}
                  inputMode='decimal'
                  value={d.packaging.gsm}
                  onChange={(e) => setPackaging({ gsm: sanitizeDecimal(e.target.value) })}
                />
              </label>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  print method
                </Text>
                <input
                  className={cell}
                  value={d.packaging.printMethod}
                  onChange={(e) => setPackaging({ printMethod: e.target.value })}
                />
              </label>
            </div>
          )}

          {/* #39: MATERIAL_CLASS_OTHER — typed key/value rows. The editable raw-JSON hatch is gone; a
            legacy non-object value the rows can't represent is shown read-only (never dropped). */}
          {d.materialClass === 'MATERIAL_CLASS_OTHER' && (
            <div className='flex flex-col gap-2'>
              {d.otherAttrsMode === 'kv' ? (
                <>
                  {d.otherAttrsRows.length === 0 ? (
                    <Text variant='inactive' size='small'>
                      e.g. finish → matte · gsm → 180 · country → IT
                    </Text>
                  ) : (
                    d.otherAttrsRows.map((r, i) => (
                      <div key={i} className='flex items-center gap-2'>
                        <input
                          className={`${cell} min-w-0 flex-1`}
                          placeholder='name'
                          value={r.key}
                          onChange={(e) => setKvRow(i, { key: e.target.value })}
                        />
                        <input
                          className={`${cell} min-w-0 flex-1`}
                          placeholder='value'
                          value={r.value}
                          onChange={(e) => setKvRow(i, { value: e.target.value })}
                        />
                        <Close
                          size='sm'
                          aria-label='remove attribute'
                          onClick={() => removeKvRow(i)}
                        />
                      </div>
                    ))
                  )}
                  <div>
                    <Button type='button' variant='secondary' size='sm' onClick={addKvRow}>
                      + field
                    </Button>
                  </div>
                </>
              ) : (
                // Legacy non-object JSON — can't be split into name/value rows, so it's shown read-only
                // and round-trips unchanged on save (buildOtherAttrs returns otherAttrsRaw for raw mode).
                <div className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    legacy value — read-only
                  </Text>
                  <div className='overflow-x-auto whitespace-pre-wrap break-words border border-borderColor bg-pageBg px-[7px] py-[3px] text-micro text-labelColor'>
                    {d.otherAttrsRaw}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---- РАСКРОЙ (Ф5а.2 + Ф4.8) ------------------------------------------------------
            Две базовые колонки самого артикула, а не CTI-атрибуты, — поэтому отдельная группа, а не
            строки внутри «attributes». Показываются только для ткани: коэффициент раскроя и высота
            стопки — это про полотно, на фурнитуре они не значат ничего.

            ПУСТО ЗДЕСЬ ЗНАЧИТ «НЕ ЗАДАНО», И ЭТО НЕ НОЛЬ. Незаданная толщина не даёт «0 см,
            влезает» — она снимает проверку высоты стопки целиком, и на экране настила будет
            сказано, что мерить. Ноль в этих полях невозможен по построению: пустая строка уходит
            снятием значения, а введённый 0 сервер отклоняет с подсказкой, что очистить надо поле. */}
          {d.materialClass === 'MATERIAL_CLASS_FABRIC' && (
            <>
              <GroupLabel>cutting</GroupLabel>
              <div className={grid}>
                <label className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    cutting coefficient
                  </Text>
                  <input
                    className={cell}
                    inputMode='decimal'
                    placeholder='not set'
                    value={d.cuttingCoefficient}
                    onChange={(e) =>
                      set({ cuttingCoefficient: sanitizeDecimal(e.target.value, 4) })
                    }
                  />
                  <Text variant='label' size='micro'>
                    A MULTIPLIER, not a percent: 1.03 = +3%. One visible lever instead of eight
                    losses nobody can measure separately — shrinkage, working around flaws,
                    splicing, shade bands. Rules of thumb: woven ~1.03, knit ~1.06, check/stripe
                    1.10–1.20. Empty = not set, and then the requirement is not multiplied by
                    anything.
                  </Text>
                </label>
                <label className='flex flex-col gap-1'>
                  <Text variant='label' size='micro' tracking='label' className='uppercase'>
                    fabric thickness, mm
                  </Text>
                  <input
                    className={cell}
                    inputMode='decimal'
                    placeholder='not measured'
                    value={d.fabricThicknessMm}
                    onChange={(e) => set({ fabricThicknessMm: sanitizeDecimal(e.target.value, 3) })}
                  />
                  <Text variant='label' size='micro'>
                    A SINGLE PLY, millimetres. Stack height is computed from it and the ply count,
                    and checked against the workshop limit. Rules of thumb: chiffon 0.1–0.2, poplin
                    ~0.3, heavy coating 1.5–2.5. Empty = not measured, and then stack height is not
                    checked at all — measure it and the check starts working.
                  </Text>
                </label>
              </div>
              {/* Ф5б.3 — КАЛИБРОВКА КОЭФФИЦИЕНТА ПО ФАКТУ. Поле выше заводят «на глазок»; панель
                показывает, что говорят замеры цеха на настилах этого артикула, и кладёт готовый
                множитель в поле ПО НАЖАТИЮ. Ничего не сохраняет: сохранение — это save карточки,
                и нажимает его человек, уже увидев число в инпуте. */}
              <CuttingCoefficientSuggestion
                materialId={material?.id ?? 0}
                isFabric={d.materialClass === 'MATERIAL_CLASS_FABRIC'}
                onApply={(v) => set({ cuttingCoefficient: sanitizeDecimal(v, 4) })}
              />
            </>
          )}

          {/* ---- COMPOSITION (#37) — guided wizard ------------------------------------------- */}
          <GroupLabel
            action={
              compFilled.length > 0 ? (
                <Pill tone={compValid ? 'ok' : 'warn'}>{Number(compTotal.toFixed(2))}%</Pill>
              ) : undefined
            }
          >
            composition
          </GroupLabel>
          <div className='flex flex-col gap-2'>
            {legacyComposition && (
              <Text variant='inactive' size='small'>
                legacy text: “{legacyComposition}” — re-enter as structured fibres in the wizard
              </Text>
            )}
            {compFilled.length > 0 ? (
              <div className='flex flex-wrap gap-1'>
                {compFilled.map((r, i) => (
                  <Pill key={i} tone='ink'>
                    {fiberName(r.fiberCode)} {r.percent.trim() ? `${r.percent}%` : <EmptyCell />}
                  </Pill>
                ))}
              </div>
            ) : (
              <Text variant='inactive' size='small'>
                {d.materialClass === 'MATERIAL_CLASS_FABRIC'
                  ? 'no fibre blend yet — recommended for fabrics'
                  : 'no fibre blend yet (optional)'}
              </Text>
            )}
            {compFilled.length > 0 && !compValid && (
              <Text variant='error' size='small'>
                composition must sum to 100% — open the wizard to fix
              </Text>
            )}
            <div>
              <Button type='button' variant='secondary' size='sm' onClick={() => setCompOpen(true)}>
                {compFilled.length > 0 ? 'edit composition' : '＋ add composition'}
              </Button>
            </div>
          </div>

          <CompositionWizard
            open={compOpen}
            onOpenChange={setCompOpen}
            initialEntries={d.compositionEntries}
            onSave={(entries) => set({ compositionEntries: entries })}
          />

          {/* ---- WAREHOUSE (collapsible, #51) ------------------------------------------------ */}
          <GroupLabel
            action={
              <Button
                type='button'
                size='xs'
                variant='underline'
                onClick={() => setWarehouseOpen((v) => !v)}
              >
                {warehouseOpen ? 'hide' : 'show'}
              </Button>
            }
          >
            warehouse
          </GroupLabel>
          {warehouseOpen && (
            <div className={grid}>
              {/* #68: the material `code` (the article) is edited in the preview pane on the right —
                backend-generated by default, "customize" there reveals a manual override. */}
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  min stock ({d.unit.trim() || 'unit'})
                </Text>
                <input
                  className={cell}
                  inputMode='decimal'
                  placeholder='low-stock alert'
                  value={d.minStock}
                  onChange={(e) => set({ minStock: sanitizeDecimal(e.target.value) })}
                />
              </label>
              <div className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  color
                </Text>
                <UsedValueField
                  group={MATERIAL_COLOUR}
                  name='material-color'
                  value={d.color}
                  onChange={(color) => set({ color })}
                  placeholder='color'
                />
              </div>
              <label className='flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  pantone
                </Text>
                <input
                  className={cell}
                  value={d.pantone}
                  onChange={(e) => set({ pantone: e.target.value })}
                />
              </label>
              <label className='sm:col-span-2 flex flex-col gap-1'>
                <Text variant='label' size='micro' tracking='label' className='uppercase'>
                  notes
                </Text>
                <input
                  className={cell}
                  value={d.notes}
                  onChange={(e) => set({ notes: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
        {/* end LEFT pane */}

        {/* ---- RIGHT PANE — live article preview (matModal v2) ------------------------------
            The generated article is the centrepiece: it assembles live from the draft's own
            attributes (composeArticle, supplier-prefixed per matArticle v3) and the "reads as"
            line restates them in plain words. The authoritative code is backend-minted on save —
            this is a preview; "customize" reveals the manual override (#68). */}
        <div className='flex flex-col gap-3 border border-borderColor bg-bgColor p-3 lg:sticky lg:top-0'>
          <div className='flex flex-col gap-1'>
            <Text variant='label' size='micro' tracking='label' className='uppercase'>
              article · preview
            </Text>
            <div className='break-all font-mono text-lg leading-tight tabular-nums'>
              {articlePreview}
            </div>
            <div>
              <Button type='button' size='xs' variant='underline' onClick={toggleCodeOverride}>
                {codeOverride ? 'use auto' : 'customize'}
              </Button>
            </div>
            {codeOverride && (
              <input
                className={cell}
                placeholder='unique among active'
                value={d.code}
                onChange={(e) => set({ code: e.target.value })}
              />
            )}
            <Text variant='inactive' size='micro'>
              assigned on save
            </Text>
          </div>

          <div className='flex flex-col gap-1'>
            <Text variant='label' size='micro' tracking='label' className='uppercase'>
              reads as
            </Text>
            <Text variant='label' size='small'>
              {readsAs}
            </Text>
          </div>

          {/* #39: catalog image — image_id is the write-side ref; MediaSelector handles upload +
              crop (reused as-is). Lives here so the pane shows the material as it will look. */}
          <div className='flex flex-col gap-1'>
            <Text variant='label' size='micro' tracking='label' className='uppercase'>
              image
            </Text>
            <MediaPreviewWithSelector
              mediaUrl={mediaThumbUrl(image)}
              pixelPreview={image?.media?.pixelPreview}
              blurhash={image?.media?.blurhash}
              aspectRatio={['1:1', 'Custom']}
              allowMultiple={false}
              showVideos={false}
              heightClass='h-24'
              label='add image'
              purpose='material image'
              alt={d.name || 'material image'}
              onSaveMedia={handleSetImage}
              onClear={imageId ? clearImage : undefined}
            />
          </div>
        </div>
      </div>
      <FailNote verb='not saved' text={fail?.text ?? null} className='mt-3' />
    </ConfirmationModal>
  );
}
