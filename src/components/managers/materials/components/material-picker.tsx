import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { common_Material, googletype_Decimal } from 'api/proto-http/admin';
import { techCardBomSectionOptions } from 'constants/filter';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { cn } from 'lib/utility';
import { Fragment, useMemo, useRef, useState } from 'react';
import {
  Arrow,
  Button,
  FIELD_FRAME,
  FIELD_HEIGHT,
  GenericPopover,
  useListboxNavigation,
  ConfirmationModal,
  EmptyCell,
  Input,
  Media,
  AddDoor,
  Placeholder,
  Select,
  SideRail,
  SideRailLayout,
  Text,
  Tile,
  Tiles,
  Toolbar,
  Tooltip,
  TooltipProvider,
} from 'ui';
import { decimalToInput } from 'utils/decimal';
import {
  TrimPictogram,
  trimPictogramKind,
} from 'components/managers/tech-card/components/design/pattern/trim-pictograms';
import { materialCompositionText, materialSpec } from './material-code';
import {
  AppliedFilters,
  DEFAULT_MATERIAL_FILTERS,
  MaterialFilterPanel,
  MaterialFilterSheet,
  activeFilterCount,
  applyMaterialFilters,
  normalizeMaterialSort,
  sectionCounts,
  suppliers,
  type MaterialFilterState,
} from './material-filters';
import { MaterialThumb, materialImageUrl } from './material-thumb';
import { useMaterials } from './useMaterials';

const sectionLabel = (v?: string): string =>
  techCardBomSectionOptions.find((o) => o.value === v)?.label ?? '';

// The one-word section name. The dictionary labels carry operator-facing parentheticals
// ("hardware (пуговицы / молнии / кнопки)") that don't belong in a dialog title or on a chip.
const sectionShortLabel = (v?: string): string =>
  v ? v.replace('TECH_CARD_BOM_SECTION_', '').toLowerCase() : '';

// Material.id is int64 → grpc-gateway sends it as a STRING even though the generated type says
// `number`, so a raw `m.id === value` comparison never matches a numeric form value. Everything in
// here compares through this instead (same rule as the tech-card form's `wireInt`).
const numId = (v: unknown): number => Number(v) || 0;

// The picked material's one-line identity: "CODE · Name" (code dropped when absent).
const materialLabel = (m: common_Material): string =>
  `${m.code ? `${m.code} · ` : ''}${m.name ?? 'unnamed'}`;

/**
 * Складские факты одного материала — все из ОДНОЙ строки ledger'а и потому неразделимые.
 *
 * Остаток и средняя меряны в одной единице и относятся к одной оценке, поэтому они едут вместе, а
 * не тремя независимыми картами: подписать среднюю чужой единицей или чужой валютой — ровно та
 * ошибка, которую `bom-price.ts` запрещает для цены строки («каждая ступень отдаёт свою тройку»).
 */
export type MaterialStockFacts = {
  /** Остаток в единице материала. */
  onHand: string;
  /**
   * Скользящая средняя себестоимость единицы — ВСЕГДА в базовой валюте: склад усредняет закупки,
   * сделанные в разных валютах, приводя каждую к базовой по курсу на момент приёмки. Это НЕ
   * котировка: во что обойдётся следующая закупка, говорит `latestPrice` артикула, а это — во что
   * обошлось то, что уже лежит. Костинг-гейтед, как и latest_price: у аккаунта без costing:read
   * значения просто нет, и тогда строка пустая — ни нулей, ни прочерков вместо цифры.
   */
  avgUnitCostBase: string;
  /** Валюта средней. Пустая ровно тогда, когда пуста сама средняя: подписывать нечего. */
  baseCurrency: string;
  /** Единица материала — общая и для остатка, и для средней. */
  unit: string;
};

// Складские факты по id материала: остаток для "in stock"-фильтра и подписи свотча, средняя — для
// строки BOM. Lazy (`enabled`), потому что комбобокс-вариант стоит почти на каждом экране и тянуть
// ради него весь ledger нельзя. Ключ и аргументы дословно повторяют `useMaterialStock({})` из
// useWarehouse, чтобы обе стороны делили ОДНУ запись кеша react-query, а не ходили дважды.
export function useMaterialStockFacts(enabled = true) {
  const { dictionary } = useDictionary();
  const { data } = useQuery({
    queryKey: ['warehouse', 'stock', {}],
    queryFn: () =>
      adminService.ListMaterialStock({
        section: '',
        q: '',
        withStockOnly: false,
        belowMinOnly: false,
      }),
    enabled,
  });
  // Валюта берётся со СТРОКИ склада — сервер оценивал именно в ней; словарь только страхует пустое
  // поле, чтобы средняя никогда не оказалась напечатанной без подписи.
  const fallbackBase = dictionary?.baseCurrency || 'EUR';
  return useMemo(() => {
    const map = new Map<number, MaterialStockFacts>();
    (data?.rows ?? []).forEach((r) => {
      const id = numId(r.material?.id);
      if (!id) return;
      // Ноль читается как «значения нет»: так выглядит и костинг-гейт, и склад, принятый по нулевой
      // цене, а «≈ 0 EUR / m» рядом с живой котировкой — цифра, которой нельзя верить.
      const avgRaw = decimalToInput(r.avgUnitCostBase).trim();
      const avg = Number(avgRaw) > 0 ? avgRaw : '';
      map.set(id, {
        onHand: decimalToInput(r.onHand),
        avgUnitCostBase: avg,
        baseCurrency: avg ? r.baseCurrency?.trim() || fallbackBase : '',
        unit: r.material?.unit?.trim() ?? '',
      });
    });
    return map;
  }, [data, fallbackBase]);
}

// "8.00 EUR / m" — the catalog price as one readable fact. latest_price is costing-gated, so this is
// simply absent (not zero) for an account without costing:read.
export function materialPriceLabel(m?: common_Material): string {
  const price = m?.latestPrice?.price?.value?.trim();
  if (!price) return '';
  const currency = m?.latestPrice?.currency?.trim();
  const unit = m?.unit?.trim();
  return `${price}${currency ? ` ${currency}` : ''}${unit ? ` / ${unit}` : ''}`;
}

// The movements filter uses a searchable field. The BOM opens the swatch dialog directly.
export function MaterialPicker({
  value,
  onChange,
  section = '',
  disabled,
  placeholder = 'link a material',
  includeArchived = false,
  variant = 'combo',
  onCreate,
  initialSection,
}: {
  value: number;
  onChange: (materialId: number, material?: common_Material) => void;
  section?: string; // UI enum constant to pre-narrow the catalog (e.g. packaging for aux output)
  disabled?: boolean;
  placeholder?: string;
  // Filter contexts (e.g. the movements ledger) set this so a URL pointing at an archived
  // material still shows as the active selection instead of a blank placeholder.
  includeArchived?: boolean;
  variant?: 'combo' | 'grid';
  // grid only: renders the "+ create" tile. The dialog closes first so the create modal is never
  // stacked on top of it; the caller's own onCreated then auto-selects the new material.
  onCreate?: (query?: string) => void;
  // grid only: preselects this section's chip over the whole catalog (see MaterialPickerDialog).
  initialSection?: string;
}) {
  const isGrid = variant === 'grid';
  const { data, isLoading } = useMaterials(isGrid ? '' : section, isGrid ? true : includeArchived);
  const materials = useMemo(() => data?.materials ?? [], [data]);
  const isCurrent = useMemo(() => {
    const target = numId(value);
    return (m: common_Material) => target > 0 && numId(m.id) === target;
  }, [value]);
  const selected = useMemo(() => materials.find(isCurrent), [materials, isCurrent]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // The field keeps the selection until the user picks a match or explicitly clears it.
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return materials;
    return materials.filter(
      (m) =>
        (m.name ?? '').toLowerCase().includes(needle) ||
        (m.code ?? '').toLowerCase().includes(needle) ||
        (m.supplierRef ?? '').toLowerCase().includes(needle),
    );
  }, [materials, q]);

  const navigation = useListboxNavigation(q, open ? filtered.length : 0);
  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQ('');
      navigation.search('');
      if (isGrid) requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };
  const choose = (m?: common_Material) => {
    // numId, not the raw m.id: Material.id is int64, so grpc-gateway sends it as a STRING while the
    // generated type says `number`. This file has coerced on every INTERNAL comparison since it was
    // written (see numId's own comment) — but handed the raw value OUT, so every caller received
    // "42" typed as 42. Callers that re-wrapped in wireInt were fine; the rest silently broke on a
    // === against a number, a Set/Map keyed by id, or a z.number() that rejected the string and
    // blocked the save. Coerce at the boundary so no caller has to know.
    onChange(numId(m?.id), m);
    toggle(false);
  };

  const trigger = (
    <Button
      variant='surface'
      type='button'
      ref={triggerRef}
      disabled={disabled}
      onClick={isGrid ? () => toggle(true) : undefined}
      onKeyDown={(e) => {
        if (!open && e.key === 'ArrowDown') {
          e.preventDefault();
          toggle(true);
        }
      }}
      aria-haspopup={isGrid ? 'dialog' : 'listbox'}
      aria-expanded={open}
      className={cn(FIELD_FRAME, FIELD_HEIGHT, 'ui-menu-row flex items-center gap-2 text-left')}
    >
      {selected && <MaterialThumb material={selected} size='sm' className='size-4.5' />}
      <span className={cn('min-w-0 flex-1 truncate', !selected && 'text-labelColor uppercase')}>
        {selected ? materialLabel(selected) : isLoading ? 'loading…' : placeholder}
      </span>
      <span aria-hidden className={cn('shrink-0', !open && 'rotate-180')}>
        <Arrow />
      </span>
    </Button>
  );

  return (
    <div className='flex min-w-0 flex-col gap-1'>
      {isGrid ? (
        trigger
      ) : (
        <GenericPopover
          noTail
          open={open}
          onOpenChange={toggle}
          triggerProps={{ asChild: true }}
          openElement={trigger}
          contentProps={{
            sideOffset: 4,
            onPointerMove: navigation.onPointerMove,
            onOpenAutoFocus: (e) => {
              e.preventDefault();
              searchRef.current?.focus({ preventScroll: true });
              if (selected) navigation.setActive(materials.indexOf(selected));
            },
          }}
          className='w-[max(17.5rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:p-0'
        >
          <div className='flex max-h-[var(--popover-body-max)] flex-col'>
            <Input
              ref={searchRef}
              value={q}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setQ(e.target.value);
                navigation.search(e.target.value);
              }}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.nativeEvent.isComposing) return;
                if (
                  e.key === 'ArrowDown' ||
                  e.key === 'ArrowUp' ||
                  e.key === 'Home' ||
                  e.key === 'End'
                ) {
                  e.preventDefault();
                  navigation.move(e.key);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const match = filtered[navigation.active];
                  if (match) choose(match);
                }
              }}
              inputMode='search'
              placeholder='search by name or code'
              aria-label='search materials'
              role='combobox'
              aria-expanded={open}
              {...navigation.inputProps}
              className='shrink-0 border-0 border-b'
            />
            <div
              className='min-h-0 overflow-y-auto overscroll-contain'
              ref={navigation.viewportRef}
            >
              {numId(value) > 0 && (
                <Button
                  variant='surface'
                  type='button'
                  aria-label='clear material selection'
                  onClick={() => choose(undefined)}
                  className={cn(
                    FIELD_HEIGHT,
                    'ui-menu-row w-full border-b border-hairline px-2 text-left text-micro uppercase',
                  )}
                >
                  clear selection
                </Button>
              )}
              {filtered.length === 0 && (
                <Text variant='label' size='micro' className='px-2 py-stack' role='status'>
                  {q.trim() ? 'no matches' : isLoading ? 'loading…' : 'no materials'}
                </Text>
              )}
              <div role='listbox' aria-label='materials' {...navigation.listProps}>
                {filtered.map((m, idx) => {
                  const current = isCurrent(m);
                  const spec = materialSpec(m);
                  const meta = [m.code, sectionLabel(m.section), m.archived ? 'archived' : '']
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <Button
                      variant='surface'
                      key={m.id}
                      type='button'
                      {...navigation.optionProps(idx)}
                      role='option'
                      aria-selected={current}
                      onClick={() => choose(m)}
                      className={cn(
                        'flex w-full items-center gap-2 border-b border-hairline px-2 py-1 text-left',
                        idx === navigation.active &&
                          'bg-pageBg outline outline-1 -outline-offset-1 outline-textColor',
                        current && 'bg-textColor text-bgColor [&_*]:text-bgColor',
                      )}
                    >
                      <MaterialThumb material={m} size='sm' className='h-6 w-6' />
                      <span className='min-w-0 flex-1'>
                        <Text className='truncate'>{m.name || 'unnamed'}</Text>
                        {spec ? (
                          <Text variant='label' size='micro' className='truncate'>
                            {spec}
                          </Text>
                        ) : null}
                        <Text variant='label' size='micro' className='truncate'>
                          {meta || <EmptyCell />}
                        </Text>
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
        </GenericPopover>
      )}

      {!isLoading && materials.length === 0 ? (
        <Text variant='label' size='micro'>
          no materials in catalog
        </Text>
      ) : null}

      {isGrid && open ? (
        <MaterialGridDialog
          materials={materials}
          loading={isLoading}
          value={value}
          section={section}
          initialSection={initialSection}
          includeArchived={includeArchived}
          clearable
          onPick={choose}
          onClose={() => toggle(false)}
          onCreate={
            onCreate
              ? (query) => {
                  setOpen(false);
                  onCreate(query);
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

// The same swatch dialog on its own, opened by the CALLER's own button instead of by a trigger
// field. The BOM's "add BOM article" opens this: an article is chosen from the catalog first and
// the line is created already linked, rather than appending a blank line the operator then has to
// find the link control inside.
export function MaterialPickerDialog({
  open,
  section = '',
  initialSection = '',
  value = 0,
  includeArchived = false,
  clearable = true,
  title,
  confirmLabel,
  onPick,
  onClose,
  onCreate,
  preferredIds,
  excludedIds,
}: {
  open: boolean;
  // HARD scope: the catalog query itself is narrowed to this section and no section chips render.
  section?: string;
  // SOFT scope: the whole catalog loads and this section's chip starts selected, so the operator
  // can widen to "all" or hop to a neighbouring section without reopening. Ignored when `section`
  // is set.
  initialSection?: string;
  value?: number;
  includeArchived?: boolean;
  // Offers "unlink" (onPick(undefined)) while `value` is set. Callers that unlink elsewhere pass
  // false so the dialog does not grow a second door with the same meaning.
  clearable?: boolean;
  title?: string;
  // No footer any more (a tile click picks); this verb now names the tile action for screen readers.
  confirmLabel?: string;
  onPick: (material?: common_Material) => void;
  onClose: () => void;
  // Receives the current search text so a create flow can prefill the name from it.
  onCreate?: (query?: string) => void;
  // Suggested articles, best first: sorted to the front of the grid and marked `suggested`.
  preferredIds?: readonly number[];
  // Articles that cannot be picked in this context (for example, a conversion into itself).
  excludedIds?: readonly number[];
}) {
  // Only fetched while open — the caller mounts this permanently next to its button.
  const { data, isLoading } = useMaterials('', true, open);
  if (!open) return null;
  return (
    <MaterialGridDialog
      materials={(data?.materials ?? []).filter(
        (material) => !excludedIds?.includes(numId(material.id)),
      )}
      loading={isLoading}
      value={value}
      section={section}
      initialSection={initialSection}
      includeArchived={includeArchived}
      clearable={clearable}
      title={title}
      confirmLabel={confirmLabel}
      onPick={onPick}
      onClose={onClose}
      onCreate={onCreate}
      preferredIds={preferredIds}
    />
  );
}

// ─── tile facts ────────────────────────────────────────────────────────────────────────────────

// A decimal as a short clean number, treating undefined / 0 as absent ("0 g/m²" never shows).
const dec = (d?: googletype_Decimal): string => {
  const s = decimalToInput(d).trim();
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n === 0) return '';
  return String(Math.round(n * 100) / 100);
};

const qty = (s?: string): string => {
  const n = Number(s);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : s ?? '';
};

const isFabricLike = (m: common_Material): boolean =>
  !['MATERIAL_CLASS_THREAD', 'MATERIAL_CLASS_HARDWARE', 'MATERIAL_CLASS_PACKAGING'].includes(
    m.materialClass ?? '',
  );

const fabricGsm = (m: common_Material) => dec(m.fabricAttrs?.weightGsm) || dec(m.fabricWeightGsm);
const fabricWidth = (m: common_Material) => dec(m.fabricAttrs?.widthCm) || dec(m.fabricWidth);

// The one line an operator chooses by, per class: a cloth by weight and width, a thread by tex, a
// fitting by size and finish, packaging by size. Composition and stock sit on their own lines.
function keyFacts(m: common_Material): string {
  const parts: string[] = [];
  switch (m.materialClass) {
    case 'MATERIAL_CLASS_THREAD': {
      const tex = m.threadAttrs?.ticketTex?.trim();
      if (tex) parts.push(`tex ${tex}`);
      break;
    }
    case 'MATERIAL_CLASS_HARDWARE': {
      const size = m.hardwareAttrs?.dimensions?.trim();
      const dia = dec(m.hardwareAttrs?.diameterMm);
      if (size) parts.push(size);
      else if (dia) parts.push(`Ø${dia} mm`);
      if (m.hardwareAttrs?.finish?.trim()) parts.push(m.hardwareAttrs.finish.trim());
      break;
    }
    case 'MATERIAL_CLASS_PACKAGING': {
      const size = m.packagingAttrs?.dimensions?.trim();
      const gsm = dec(m.packagingAttrs?.gsm);
      if (size) parts.push(size);
      if (gsm) parts.push(`${gsm} g/m²`);
      break;
    }
    default: {
      const gsm = fabricGsm(m);
      const width = fabricWidth(m);
      if (gsm) parts.push(`${gsm} g/m²`);
      if (width) parts.push(`${width} cm`);
    }
  }
  if (!parts.length && m.spec?.trim()) parts.push(m.spec.trim());
  return parts.join(' · ');
}

const CSS_KEYWORDS = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'currentcolor',
  'transparent',
]);

// The article's own colour as a paintable CSS value, when its free-text colour IS one ("black",
// "navy", "#1a1a1a", "1a1a1a"). Anything else ("чёрный меланж", a pantone code) is not guessed at:
// it is printed as text on the strip instead.
export function materialSwatchColour(m: common_Material): string {
  const c = m.color?.trim() ?? '';
  if (!c || CSS_KEYWORDS.has(c.toLowerCase())) return '';
  const v = /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : c;
  return typeof CSS !== 'undefined' && CSS.supports('color', v) ? v : '';
}

// ─── dialog ────────────────────────────────────────────────────────────────────────────────────

// The catalog as a dense swatch grid. ONE CLICK on an article picks it: the tile is the action, so
// there is no staged selection and no footer (✕ closes). A mis-click is undone the same way it was
// made, by opening the picker again, which is cheaper than a second click on every correct pick.
//
// Keyboard: the search owns focus on open; ↓ steps into the grid, arrows move between tiles, Enter
// picks, ↑ from the top row returns to the search, and any printable key goes back to the search.
// Enter in the search picks the first hit, so "code + Enter" is the fastest path.
function MaterialGridDialog({
  materials,
  loading,
  value,
  section,
  initialSection,
  includeArchived,
  clearable,
  title,
  confirmLabel,
  onPick,
  onClose,
  onCreate,
  preferredIds,
}: {
  materials: common_Material[];
  loading?: boolean;
  value: number;
  section: string;
  initialSection?: string;
  includeArchived?: boolean;
  clearable?: boolean;
  title?: string;
  confirmLabel?: string;
  onPick: (m?: common_Material) => void;
  onClose: () => void;
  onCreate?: (query?: string) => void;
  preferredIds?: readonly number[];
}) {
  const [q, setQ] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterState, setFilterState] = useState<MaterialFilterState>({
    ...DEFAULT_MATERIAL_FILTERS,
    section: section || initialSection || '',
    archived: !!includeArchived,
  });
  const stockFacts = useMaterialStockFacts();
  const current = numId(value);

  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const preferredRank = (id: number): number => {
    const i = preferredIds?.indexOf(id) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };

  const onHand = (m: common_Material): number | undefined => {
    if (!stockFacts.size) return undefined;
    const n = Number(stockFacts.get(numId(m.id))?.onHand);
    return Number.isFinite(n) ? n : 0;
  };

  const filtered = useMemo(() => {
    const rows = applyMaterialFilters(materials, filterState, { q, stockById: stockFacts });
    // Suggestions remain at the front without changing the shared order of the other results.
    return rows.sort((a, b) => {
      const pa = preferredRank(numId(a.id));
      const pb = preferredRank(numId(b.id));
      if (pa !== pb) return pa - pb;
      return 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materials, q, filterState, stockFacts, preferredIds]);
  const counts = useMemo(
    () => sectionCounts(materials, filterState, { q, stockById: stockFacts }),
    [materials, filterState, q, stockFacts],
  );
  const supplierNames = useMemo(() => suppliers(materials), [materials]);

  const pick = (m: common_Material) => onPick(m);
  const create = onCreate ? () => onCreate(q.trim() || undefined) : undefined;

  const tileButtons = (): HTMLElement[] =>
    Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[data-mp-tile] > button') ?? []);

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      tileButtons()[0]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[0]) pick(filtered[0]);
      else create?.();
    }
  };

  const onGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Typing anywhere in the grid continues the search: focus moves before the key lands, so the
    // character is typed into the field rather than lost.
    if (e.key.length === 1 || e.key === 'Backspace') {
      searchRef.current?.focus();
      return;
    }
    const buttons = tileButtons();
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (idx < 0 || !gridRef.current) return;
    const cols =
      getComputedStyle(gridRef.current.querySelector('.mp-grid') ?? gridRef.current)
        .gridTemplateColumns.split(' ')
        .filter(Boolean).length || 1;
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: cols,
      ArrowUp: -cols,
    };
    let next: number | undefined;
    if (e.key in step) next = idx + step[e.key];
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    if (next === undefined) return;
    e.preventDefault();
    if (next < 0) searchRef.current?.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  };

  const verb = confirmLabel ?? 'link';
  const query = q.trim();

  return (
    <ConfirmationModal
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      onConfirm={() => undefined}
      hideActions
      width='lg'
      title={`${title ?? 'link a material'}${section ? ` · ${sectionShortLabel(section)}` : ''}`}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        searchRef.current?.focus();
      }}
    >
      <TooltipProvider delayDuration={450} skipDelayDuration={150}>
        <SideRailLayout
          className='min-h-[50vh]'
          rail={
            <SideRail width={180} className='hidden lg:block'>
              <MaterialFilterPanel
                state={filterState}
                onChange={setFilterState}
                counts={counts}
                suppliers={supplierNames}
              />
            </SideRail>
          }
        >
          <div className='flex flex-col gap-stack'>
            <Toolbar className='flex-nowrap'>
              <Input
                ref={searchRef}
                name='material-grid-q'
                value={q}
                autoComplete='off'
                inputMode='search'
                placeholder='search'
                aria-label='search materials'
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQ(e.target.value)}
                onKeyDown={onSearchKeyDown}
                className='min-w-0 flex-1'
              />
              <div className='hidden w-32 shrink-0 lg:block'>
                <Select
                  name='material-grid-sort'
                  value={filterState.sort}
                  placeholder='sort'
                  items={[
                    { value: 'name', label: 'name a–z' },
                    { value: 'code', label: 'code a–z' },
                    { value: 'stock', label: 'stock low' },
                  ]}
                  onValueChange={(sort) =>
                    setFilterState((currentState) => ({
                      ...currentState,
                      sort: normalizeMaterialSort(sort),
                    }))
                  }
                  fullWidth
                />
              </div>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className='shrink-0 normal-case lg:hidden'
                onClick={() => setFilterOpen(true)}
              >
                filter{activeFilterCount(filterState) ? ` ${activeFilterCount(filterState)}` : ''}
              </Button>
              {clearable && current > 0 ? (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  className='shrink-0 normal-case'
                  onClick={() => onPick(undefined)}
                >
                  unlink
                </Button>
              ) : null}
            </Toolbar>

            <div className='lg:hidden'>
              <AppliedFilters
                state={filterState}
                onChange={setFilterState}
                resultCount={filtered.length}
              />
            </div>

            {loading ? (
              <Placeholder label='loading' className='h-20' />
            ) : (
              <div ref={gridRef} onKeyDown={onGridKeyDown} className='flex flex-col gap-2'>
                {filtered.length === 0 ? (
                  <Placeholder label={query ? 'no matches' : 'no articles'} className='h-16' />
                ) : null}
                {filtered.length > 0 || create ? (
                  <Tiles min={132} className='mp-grid'>
                    {filtered.map((m, i) => (
                      <ArticleTile
                        key={numId(m.id)}
                        m={m}
                        verb={verb}
                        selected={numId(m.id) === current}
                        armed={i === 0 && !!query}
                        stock={onHand(m)}
                        facts={stockFacts.get(numId(m.id))}
                        suggested={preferredRank(numId(m.id)) !== Number.MAX_SAFE_INTEGER}
                        onPick={() => pick(m)}
                      />
                    ))}
                    {create ? (
                      <div data-mp-tile>
                        <AddDoor shape='tile' onClick={create} className='h-full min-h-29.5 w-full'>
                          create
                        </AddDoor>
                      </div>
                    ) : null}
                  </Tiles>
                ) : null}
              </div>
            )}
          </div>
        </SideRailLayout>
        <MaterialFilterSheet
          open={filterOpen}
          onOpenChange={setFilterOpen}
          state={filterState}
          onChange={setFilterState}
          counts={counts}
          suppliers={supplierNames}
          resultCount={filtered.length}
          onReset={() => setFilterState(DEFAULT_MATERIAL_FILTERS)}
        />
      </TooltipProvider>
    </ConfirmationModal>
  );
}

function ArticleTile({
  m,
  verb,
  selected,
  armed,
  stock,
  facts,
  suggested,
  onPick,
}: {
  m: common_Material;
  verb: string;
  selected: boolean;
  // The first hit while searching: Enter in the field picks this one, so it is drawn as such.
  armed: boolean;
  stock?: number;
  facts?: MaterialStockFacts;
  suggested?: boolean;
  onPick: () => void;
}) {
  const url = materialImageUrl(m);
  const colour = materialSwatchColour(m);
  const name = m.name || 'unnamed';
  const line = keyFacts(m);
  const composition = materialCompositionText(m);
  const unit = m.unit?.trim() ?? '';
  // Квадрат, как плитка матрицы колорвеев: фото, иначе цвет артикула, иначе бледная пиктограмма
  // секции. Серой плашки с названием секции больше нет.
  const strip = url ? (
    <Media
      src={url}
      alt=''
      pixelPreview={m.image?.media?.pixelPreview}
      blurhash={m.image?.media?.blurhash}
      aspectRatio='auto'
      fit='cover'
    />
  ) : colour ? (
    <span aria-hidden className='block h-full w-full' style={{ background: colour }} />
  ) : (
    <span aria-hidden className='flex h-full w-full items-center justify-center text-textColor'>
      <TrimPictogram
        kind={trimPictogramKind({
          family: isFabricLike(m) ? 'fabric' : 'hardware',
          kind: m.materialClass ?? '',
          section: m.section ?? '',
          name: m.name ?? '',
        })}
        className='size-1/2 opacity-20'
      />
    </span>
  );

  return (
    <Tooltip
      side='right'
      align='start'
      className='w-65 p-0'
      trigger={
        <div data-mp-tile>
          <Tile
            selected={selected}
            onClick={onPick}
            className={cn('gap-0.5', armed && !selected && 'border-textColor')}
          >
            <span className='sr-only'>{verb} </span>
            <span className='block aspect-square w-full overflow-hidden border border-hairline'>
              {strip}
            </span>
            {suggested ? (
              <Text component='span' size='micro' variant='label' className='mt-1 block uppercase'>
                suggested
              </Text>
            ) : null}
            <Text
              component='span'
              size='micro'
              className='mt-1 line-clamp-2 min-h-[2lh] break-words font-bold uppercase'
            >
              {name}
            </Text>
            <Text component='span' size='micro' className='block truncate tabular-nums'>
              {line || '\u00a0'}
            </Text>
            {composition ? (
              <Text component='span' size='nano' variant='label' className='block truncate'>
                {composition}
              </Text>
            ) : null}
            {stock !== undefined ? (
              <Text
                component='span'
                size='nano'
                variant={stock > 0 ? 'label' : 'inactive'}
                className='mt-auto self-end tabular-nums'
              >
                {qty(String(stock))}
                {unit ? ` ${unit}` : ''}
              </Text>
            ) : null}
          </Tile>
        </div>
      }
    >
      <MaterialHoverCard m={m} url={url} colour={colour} stock={stock} facts={facts} />
    </Tooltip>
  );
}

// The full article on hover / keyboard focus: everything the tile had to leave out. Exported: the
// colourways matrix shows the same card on a filled material tile.
export function MaterialHoverCard({
  m,
  url,
  colour,
  stock,
  facts,
}: {
  m: common_Material;
  url?: string;
  colour: string;
  stock?: number;
  facts?: MaterialStockFacts;
}) {
  const unit = m.unit?.trim() ?? '';
  const supplier = [m.supplier?.trim(), m.supplierRef?.trim()].filter(Boolean).join(' · ');
  const direction = m.fabricAttrs?.fabricDirection?.trim();
  const rows: Array<[string, string]> = [
    ['code', m.code?.trim() ?? ''],
    ['section', sectionLabel(m.section)],
    ['supplier', supplier],
    ['composition', materialCompositionText(m)],
    ['weight', fabricGsm(m) ? `${fabricGsm(m)} g/m²` : ''],
    ['width', fabricWidth(m) ? `${fabricWidth(m)} cm` : ''],
    ['direction', direction ?? ''],
    ['details', isFabricLike(m) ? '' : keyFacts(m)],
    ['spec', m.spec?.trim() ?? ''],
    ['colour', [m.color?.trim(), m.pantone?.trim()].filter(Boolean).join(' · ')],
    ['price', materialPriceLabel(m)],
    ['stock', stock !== undefined ? `${qty(String(stock))}${unit ? ` ${unit}` : ''}` : ''],
    [
      'avg cost',
      facts?.avgUnitCostBase
        ? `${facts.avgUnitCostBase} ${facts.baseCurrency}${unit ? ` / ${unit}` : ''}`
        : '',
    ],
    ['lead time', m.leadTimeDays ? `${m.leadTimeDays} d` : ''],
  ];
  return (
    <div className='flex flex-col'>
      {url ? (
        <div className='h-35 w-full overflow-hidden border-b border-borderColor'>
          <Media
            src={url}
            alt={m.name || 'material'}
            pixelPreview={m.image?.media?.pixelPreview}
            blurhash={m.image?.media?.blurhash}
            aspectRatio='auto'
            fit='cover'
          />
        </div>
      ) : colour ? (
        <span
          aria-hidden
          className='block h-16 w-full border-b border-borderColor'
          style={{ background: colour }}
        />
      ) : null}
      <div className='flex flex-col gap-1 p-2'>
        <Text component='span' size='micro' className='font-bold uppercase'>
          {m.name || 'unnamed'}
          {m.archived ? ' · archived' : ''}
        </Text>
        <dl className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5'>
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <Fragment key={k}>
                <dt>
                  <Text component='span' size='micro' variant='label'>
                    {k}
                  </Text>
                </dt>
                <dd className='min-w-0'>
                  <Text component='span' size='micro' className='break-words tabular-nums'>
                    {v}
                  </Text>
                </dd>
              </Fragment>
            ))}
        </dl>
      </div>
    </div>
  );
}
