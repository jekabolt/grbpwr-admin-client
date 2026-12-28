import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { common_TechCardListItem } from 'api/proto-http/admin';
import { collectCardRecords } from 'components/managers/tech-cards/components/card-records';
import { techCardKeys } from 'components/managers/tech-cards/components/useTechCardQuery';
import { cn } from 'lib/utility';
import { type ChangeEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Button,
  CalloutBox,
  Chip,
  ChipRow,
  ConfirmationModal,
  Input,
  Media,
  Pill,
  Placeholder,
  Text,
  Tile,
  Tiles,
} from 'ui';
import { decimalToInput } from 'utils/decimal';

// Shared building blocks for the LABELS & PKG tab (assembly-field + packaging-recipe-field): the
// auxiliary-card catalog query + labels, a url-based square thumbnail, the aux card -> output
// material stock read, and the aux-card picker DIALOG. Kept here (not in assembly-field) so both
// fields import from one place without a cycle.

// The common "ships in a fabric dust bag (пыльник)" auxiliary sub-type — the dust-bag affordance
// pre-filters the picker to this.
export const DUST_BAG_SUBTYPE = 'TECH_CARD_AUX_SUBTYPE_DUST_BAG';

// Strip the enum prefix for a compact human label (e.g. TECH_CARD_AUX_SUBTYPE_DUST_BAG -> "dust bag").
export function auxSubtypeLabel(subtype?: string): string {
  if (!subtype || subtype === 'TECH_CARD_AUX_SUBTYPE_UNKNOWN') return '';
  return subtype.replace('TECH_CARD_AUX_SUBTYPE_', '').replace(/_/g, ' ').toLowerCase();
}

// Auxiliary cards only (WS7): the components an assembly line can point at / whose output a
// packaging-recipe row can resolve, mirroring the output-material picker's purpose filter on the
// tech-card header. One shared query/cache key so the two fields (same tab) never double-fetch.
export function useAuxTechCards() {
  return useQuery({
    // Keyed UNDER techCardKeys.lists() rather than off on its own string: this list carries the
    // output material and (0252) the colour-variant count/on-hand that the tiles below render, so
    // it goes stale on every tech-card write. Standing outside the factory meant no invalidation
    // reached it — a card that had just registered its first colour kept showing the red "no output
    // material" pill until the cache expired on its own.
    queryKey: [...techCardKeys.lists(), 'auxCards'],
    queryFn: async ({ signal }) => {
      const techCards = await collectCardRecords(async (offset) => {
        signal.throwIfAborted();
        const { techCards: rows, total } = await adminService.ListTechCards({
          purpose: 'auxiliary',
          // aux-карты берутся все, коллекцией не сужаются
          collection: undefined,
          limit: 200,
          offset,
          orderFactor: 'ORDER_FACTOR_DESC',
          stage: 'TECH_CARD_STAGE_UNKNOWN',
          gender: 'GENDER_ENUM_UNKNOWN',
          brand: '',
          name: '',
          productId: 0,
          skuSeason: undefined,
          categoryIds: undefined,
        });
        return { rows, total };
      });
      return { techCards, total: techCards.length };
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function auxCardLabel(c: common_TechCardListItem): string {
  const subtype = auxSubtypeLabel(c.auxSubtype);
  return `${c.styleNumber ? `${c.styleNumber} · ` : ''}${c.name || `#${c.id}`}${
    subtype ? ` · ${subtype}` : ''
  }`;
}

// Server-resolved gallery thumbnail (previewUrl); empty when the card carries no media.
export const auxCardThumbUrl = (c?: common_TechCardListItem): string | undefined =>
  c?.previewUrl || undefined;

// What the picker can say about one aux card's stock before you pick it. There is no loading state:
// the figures ride in on the list row itself.
//   none     — the card has no output material set (so it can never be resolved into a row)
//   unknown  — it HAS an output material, but the server reported no on-hand for it
//              (output_material_on_hand absent) — a missing figure, not a missing material
//   value    — a real on-hand figure (a decimal string, "0" included)
//   variants — the card produces per COLOUR (0252): there is no single bucket to name, so the row
//              reports how many colours it makes and what the warehouse holds across them. `onHand`
//              is absent when the server reported no total (same distinction as `unknown`).
export type AuxStock =
  | { state: 'none' }
  | { state: 'unknown'; materialId: number; materialName: string }
  | { state: 'value'; materialId: number; materialName: string; onHand: string }
  | { state: 'variants'; count: number; onHand?: string };

// Read straight off the list row: ListTechCards now resolves the auxiliary output material and its
// warehouse balance server-side, which replaced a capped N+1 (one GetTechCard per card plus a
// shared warehouse read) that could only ever cover the first 40 cards.
export function auxOutputStock(card: common_TechCardListItem): AuxStock {
  // Checked FIRST: a card in per-colour mode may still carry a legacy output_material_id (the bucket
  // it produced into before a colour adopted it), and reporting that one material's balance would
  // understate a card that now fills three buckets. `outputVariantCount` counts ACTIVE variants
  // only — a card whose colours are all retired falls through to the single-output answer below,
  // which is again the whole truth for it.
  const variantCount = Number(card.outputVariantCount) || 0;
  if (variantCount > 0) {
    const total = decimalToInput(card.outputVariantsOnHand);
    return total
      ? { state: 'variants', count: variantCount, onHand: total }
      : { state: 'variants', count: variantCount };
  }
  const materialId = Number(card.outputMaterialId) || 0;
  if (!materialId) return { state: 'none' };
  const materialName = card.outputMaterialName ?? '';
  const onHand = decimalToInput(card.outputMaterialOnHand);
  return onHand
    ? { state: 'value', materialId, materialName, onHand }
    : { state: 'unknown', materialId, materialName };
}

// A url-based square thumbnail — the twin of MaterialThumb (which takes a common_Material) for
// entities that only expose a plain image URL (aux cards). With no image it IS a Placeholder (the
// striped "slot" surface), so an aux card without a photo reads as an empty slot rather than a
// broken <img> or a suspicious white box.
export function Thumb({
  url,
  alt,
  className,
  placeholder = '—',
}: {
  url?: string;
  alt: string;
  className?: string;
  placeholder?: ReactNode;
}) {
  if (!url)
    return <Placeholder label={placeholder} className={cn('shrink-0 text-center', className)} />;
  return (
    <div className={cn('shrink-0 overflow-hidden border border-borderColor bg-bgColor', className)}>
      <Media src={url} alt={alt} aspectRatio='1/1' fit='cover' />
    </div>
  );
}

// A raw (non-RHF) control wearing the reference's field grammar: a 10px uppercase label above a
// boxed control. GAP: everything in `ui/form/fields/*` is bound to react-hook-form, and there is no
// unbound field primitive in `src/ui` — but the assembly bill and the packaging recipe hold their
// own local state (each has its own RPC, outside the card's form), so they cannot use those.
export function Field({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <Text size='micro' variant='label' tracking='label' component='span' className='uppercase'>
        {label}
      </Text>
      {children}
    </div>
  );
}

export type StockPickerOption = {
  key: string;
  name: string;
  tab: string;
  media?: ReactNode;
  sub?: ReactNode;
  status?: ReactNode;
  disabled?: boolean;
};

// Keep long category lists on their own horizontal rail. The modal body owns vertical scroll.
function PickerFilters({
  name,
  query,
  onQuery,
  options,
  active,
  onSelect,
}: {
  name: string;
  query: string;
  onQuery: (query: string) => void;
  options: readonly { value: string; label: string }[];
  active: string;
  onSelect: (value: string) => void;
}) {
  const hint = name === 'stock-search' ? 'search' : 'search style № / name';
  return (
    <div className='flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center'>
      <Input
        name={name}
        value={query}
        inputMode='search'
        placeholder={hint}
        aria-label={hint}
        className='w-full min-w-0 sm:w-48 sm:shrink-0'
        onChange={(event: ChangeEvent<HTMLInputElement>) => onQuery(event.target.value)}
      />
      <ChipRow scroll className='sm:flex-1'>
        {[{ value: 'all', label: 'all' }, ...options].map(({ value, label }) => (
          <Chip
            key={value}
            nonForm
            selected={active === value}
            pressed={active === value}
            onClick={() => onSelect(value)}
          >
            {label}
          </Chip>
        ))}
      </ChipRow>
    </div>
  );
}

function CatalogError({ onRetry }: { onRetry: () => void }) {
  return (
    <CalloutBox tone='error'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Text size='micro' component='span'>
          could not load all items
        </Text>
        <Button type='button' variant='secondary' size='sm' onClick={onRetry}>
          retry
        </Button>
      </div>
    </CalloutBox>
  );
}

/** Shared searchable tile picker for label and packaging stock. */
export function StockPickerModal({
  open,
  onOpenChange,
  title,
  options,
  tabs,
  selectedKeys = [],
  multiple = false,
  loading,
  onRetry,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  options: readonly StockPickerOption[];
  tabs: readonly { value: string; label: string }[];
  selectedKeys?: readonly string[];
  multiple?: boolean;
  loading?: boolean;
  onRetry?: () => void;
  onConfirm: (keys: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const selectedKey = selectedKeys.join('\u0000');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setTab('all');
    setPending(new Set(selectedKeys));
    // selectedKey is the stable value of selectedKeys for one opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedKey]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options.filter(
      (option) =>
        (tab === 'all' || option.tab === tab) &&
        (!needle || option.name.toLowerCase().includes(needle)),
    );
  }, [options, query, tab]);

  const toggle = (key: string) =>
    setPending((current) => {
      const next = new Set(multiple ? current : []);
      if (current.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <ConfirmationModal
      contentData={{ 'data-tech-card-dialog': '' }}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={() => undefined}
      title={title}
      width='lg'
      hideActions
      footerActions={
        <>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='h-7'
            onClick={() => onOpenChange(false)}
          >
            cancel
          </Button>
          <Button
            type='button'
            variant='main'
            size='sm'
            className='h-7'
            onClick={() => onConfirm([...pending])}
          >
            done
          </Button>
        </>
      }
    >
      <div className='flex flex-col gap-stack'>
        <PickerFilters
          name='stock-search'
          query={query}
          onQuery={setQuery}
          options={tabs}
          active={tab}
          onSelect={setTab}
        />
        {onRetry && <CatalogError onRetry={onRetry} />}
        {loading && !options.length ? (
          <Text size='micro' variant='label'>
            loading…
          </Text>
        ) : filtered.length ? (
          <Tiles min={128}>
            {filtered.map((option) => (
              <Tile
                key={option.key}
                media={option.media}
                name={option.name}
                sub={option.sub}
                selected={pending.has(option.key)}
                pressed={option.disabled ? undefined : pending.has(option.key)}
                onClick={option.disabled ? undefined : () => toggle(option.key)}
                className={option.disabled ? 'opacity-50' : undefined}
                title={option.name}
              >
                {option.status}
              </Tile>
            ))}
          </Tiles>
        ) : !onRetry ? (
          <Placeholder className='h-16' label='no items' />
        ) : null}
      </div>
    </ConfirmationModal>
  );
}

// The stock line under a tile: the whole point of promoting the picker to a dialog is that you see
// what you are about to commit to BEFORE you commit. Zero (and "no output material at all") are
// blocking facts, so they read red; everything else is quiet grey.
function StockLine({ stock, busy }: { stock: AuxStock; busy?: boolean }) {
  if (busy)
    return (
      <Text size='micro' variant='label'>
        resolving…
      </Text>
    );
  if (stock.state === 'none') return <Pill tone='warn'>no output material</Pill>;
  // Per-colour cards report the range and the total, never a single bucket — "3 colours · 820 on
  // hand". Quiet grey: several colours is a normal shape for an aux card, not a problem, and a zero
  // total is not blocking the way an empty single bucket is (some colours may simply be new).
  if (stock.state === 'variants')
    return (
      <Text size='micro' variant='label'>
        {stock.count} {stock.count === 1 ? 'colour' : 'colours'} ·{' '}
        {stock.onHand ? `${stock.onHand} on hand` : 'no stock figure'}
      </Text>
    );
  // The material name only ever rides as a tooltip: a 140px tile has no room for it, and the
  // number is what the decision turns on.
  if (stock.state === 'unknown')
    return (
      <Text size='micro' variant='label' title={stock.materialName || undefined}>
        no stock figure
      </Text>
    );
  return Number(stock.onHand) === 0 ? (
    <Pill tone='warn' title={stock.materialName || undefined}>
      0 on hand
    </Pill>
  ) : (
    <Text size='micro' variant='label' title={stock.materialName || undefined}>
      {stock.onHand} on hand
    </Text>
  );
}

// Expressive aux-card picker (#43/#70) as a DIALOG: search, sub-type chips, a grid of square cards
// big enough to recognise, each carrying its output material's warehouse balance. Two-step by
// design — click a tile to select, "use this" to commit — so the stock figure is readable before
// the pick lands on a row. Shared by the assembly component pick, the packaging-recipe "from an aux
// card's output" pick and the dust-bag action (initialSubtype).
export function AuxCardPickerModal({
  open,
  onOpenChange,
  onPick,
  initialSubtype,
  busyId,
  selectedId,
  title = 'pick an auxiliary item',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (card: common_TechCardListItem) => void;
  initialSubtype?: string;
  /** The card whose output material is being resolved right now (keeps the `resolving…` state). */
  busyId?: number | null;
  /** The card the calling row already holds, pre-selected on open. */
  selectedId?: number;
  title?: string;
  /** @deprecated Not rendered: the picker has no prose line. Kept so callers still compile. */
  hint?: ReactNode;
}) {
  const { data, isLoading, isError, refetch } = useAuxTechCards();
  const cards = useMemo(() => data?.techCards ?? [], [data]);
  const [q, setQ] = useState('');
  const [subtype, setSubtype] = useState<string>(initialSubtype ?? 'all');
  const [pending, setPending] = useState<number>(selectedId ?? 0);

  // Re-arm on every opening: the filter starts at the caller's sub-type and the selection at
  // whatever the calling row already holds, never at the previous opening's leftovers.
  useEffect(() => {
    if (!open) return;
    setQ('');
    setSubtype(initialSubtype ?? 'all');
    setPending(selectedId ?? 0);
  }, [open, initialSubtype, selectedId]);

  const subtypes = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards)
      if (c.auxSubtype && c.auxSubtype !== 'TECH_CARD_AUX_SUBTYPE_UNKNOWN') set.add(c.auxSubtype);
    // Keep the requested initial sub-type reachable even if no card currently carries it.
    if (initialSubtype && initialSubtype !== 'all') set.add(initialSubtype);
    return Array.from(set);
  }, [cards, initialSubtype]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return cards.filter((c) => {
      if (subtype !== 'all' && c.auxSubtype !== subtype) return false;
      if (!needle) return true;
      return (
        (c.styleNumber ?? '').toLowerCase().includes(needle) ||
        (c.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [cards, q, subtype]);

  const busy = busyId != null;

  const confirm = () => {
    const card = cards.find((c) => Number(c.id) === pending);
    if (card) onPick(card);
  };

  return (
    <ConfirmationModal
      contentData={{ 'data-tech-card-dialog': '' }}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={confirm}
      title={title}
      confirmLabel={busy ? 'resolving…' : 'use item'}
      hideCancel
      confirmDisabled={!pending || busy}
      width='lg'
      // The caller closes the dialog once its own resolve/patch succeeded — auto-closing here would
      // dismiss it while the aux card -> output material lookup is still in flight.
      closeOnConfirm={false}
    >
      <div className='flex flex-col gap-2'>
        <PickerFilters
          name='aux-card-search'
          query={q}
          onQuery={setQ}
          options={subtypes.map((value) => ({ value, label: auxSubtypeLabel(value) }))}
          active={subtype}
          onSelect={setSubtype}
        />

        {isError ? (
          <CatalogError onRetry={() => void refetch()} />
        ) : isLoading ? (
          <Text size='micro' variant='label'>
            loading…
          </Text>
        ) : filtered.length === 0 ? (
          <Placeholder className='h-16' label='no items yet' />
        ) : (
          <Tiles min={128}>
            {filtered.map((c) => {
              const id = Number(c.id) || 0;
              return (
                <Tile
                  key={id}
                  selected={pending === id}
                  onClick={() => setPending(id)}
                  media={
                    <Thumb
                      url={auxCardThumbUrl(c)}
                      alt={c.name || 'aux card'}
                      className='aspect-square w-full'
                      placeholder='no image'
                    />
                  }
                  name={c.name || `#${id}`}
                  sub={[c.styleNumber, auxSubtypeLabel(c.auxSubtype)].filter(Boolean).join(' · ')}
                >
                  <StockLine stock={auxOutputStock(c)} busy={busyId === id} />
                </Tile>
              );
            })}
          </Tiles>
        )}
      </div>
    </ConfirmationModal>
  );
}

// The MULTI-select twin of AuxCardPickerModal: same look (search + sub-type chips + a grid of square
// tiles), but a tile TOGGLES membership in a selection instead of committing on click, so several
// aux cards land on the assembly bill in one pass. There is no per-card stock "resolving" step —
// the output material resolves on save — so the confirm commits every selected card at once.
export function AuxCardMultiPickerModal({
  open,
  onOpenChange,
  onPick,
  alreadyAddedIds = [],
  title = 'pick auxiliary items',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits every selected card at once. */
  onPick: (cards: common_TechCardListItem[]) => void;
  /** Cards already on the bill — still shown, but marked and not selectable (no re-adding). */
  alreadyAddedIds?: number[];
  title?: string;
  /** @deprecated Not rendered: the picker has no prose line. Kept so callers still compile. */
  hint?: ReactNode;
}) {
  const { data, isLoading, isError, refetch } = useAuxTechCards();
  const cards = useMemo(() => data?.techCards ?? [], [data]);
  const [q, setQ] = useState('');
  const [subtype, setSubtype] = useState<string>('all');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const added = useMemo(() => new Set(alreadyAddedIds), [alreadyAddedIds]);

  // Re-arm on every opening: no selection, no search, all sub-types — never the last run's leftovers.
  useEffect(() => {
    if (!open) return;
    setQ('');
    setSubtype('all');
    setSelected(new Set());
  }, [open]);

  const subtypes = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards)
      if (c.auxSubtype && c.auxSubtype !== 'TECH_CARD_AUX_SUBTYPE_UNKNOWN') set.add(c.auxSubtype);
    return Array.from(set);
  }, [cards]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return cards.filter((c) => {
      if (subtype !== 'all' && c.auxSubtype !== subtype) return false;
      if (!needle) return true;
      return (
        (c.styleNumber ?? '').toLowerCase().includes(needle) ||
        (c.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [cards, q, subtype]);

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = () => {
    if (selected.size === 0) return;
    onPick(cards.filter((c) => selected.has(Number(c.id) || 0)));
  };

  return (
    <ConfirmationModal
      contentData={{ 'data-tech-card-dialog': '' }}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={confirm}
      title={title}
      confirmLabel={selected.size ? `add ${selected.size} items` : 'add items'}
      hideCancel
      confirmDisabled={selected.size === 0}
      width='lg'
    >
      <div className='flex flex-col gap-2'>
        <PickerFilters
          name='aux-card-multi-search'
          query={q}
          onQuery={setQ}
          options={subtypes.map((value) => ({ value, label: auxSubtypeLabel(value) }))}
          active={subtype}
          onSelect={setSubtype}
        />

        {isError ? (
          <CatalogError onRetry={() => void refetch()} />
        ) : isLoading ? (
          <Text size='micro' variant='label'>
            loading…
          </Text>
        ) : filtered.length === 0 ? (
          <Placeholder className='h-16' label='no items yet' />
        ) : (
          <Tiles min={128}>
            {filtered.map((c) => {
              const id = Number(c.id) || 0;
              const isAdded = added.has(id);
              const isSelected = selected.has(id);
              return (
                <Tile
                  key={id}
                  selected={isSelected}
                  // Состояние объявляется ровно у тех плиток, которые переключаются: `toggle` —
                  // честный add/remove по множеству, так что здесь плитка и ставит, и снимает
                  // выбор. У уже добавленной карточки `onClick` нет, она рисуется <div>, и
                  // `aria-pressed` на ней был бы обещанием органа, которого там нет.
                  pressed={isAdded ? undefined : isSelected}
                  // An already-added card is a plain (non-toggling) tile — clicking it must not queue
                  // a duplicate the bill would only drop again.
                  onClick={isAdded ? undefined : () => toggle(id)}
                  media={
                    <Thumb
                      url={auxCardThumbUrl(c)}
                      alt={c.name || 'aux card'}
                      className='aspect-square w-full'
                      placeholder='no image'
                    />
                  }
                  name={c.name || `#${id}`}
                  sub={[c.styleNumber, auxSubtypeLabel(c.auxSubtype)].filter(Boolean).join(' · ')}
                >
                  {isAdded ? (
                    <Pill tone='mut'>on bill</Pill>
                  ) : isSelected ? (
                    <Pill tone='ok'>selected</Pill>
                  ) : null}
                </Tile>
              );
            })}
          </Tiles>
        )}
      </div>
    </ConfirmationModal>
  );
}
