import { adminService } from 'api/api';
import { usePaperBrand } from 'lib/workspace/paper-brand-context';
import {
  common_AdminColorwayRef,
  common_AuxMadeBy,
  common_Colorway,
  common_SkuSeason,
  common_TechCardRoleAssignment,
} from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { useProductsByIds } from 'components/managers/fittings/components/useResolvers';
import {
  useMaterialPrices,
  useMaterials,
} from 'components/managers/materials/components/useMaterials';
import {
  techCardAuxSubtypeFormOptions,
  techCardGenderOptions,
  techCardPurposeFormOptions,
} from 'constants/filter';
import { SECTION } from 'constants/routes';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { cn } from 'lib/utility';
import { useId, useMemo, useRef, useState } from 'react';
import { useController, useFormContext, useWatch } from 'react-hook-form';
import { AiEnhance } from 'components/managers/tech-card/ai-enhance/ai-enhance';
import {
  Button,
  GroupLabel,
  Input,
  Media,
  Placeholder,
  Section,
  HeaderCount,
  Select,
  Textarea,
  Text,
  Tile,
  Tiles,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  InputField,
  SelectField,
} from 'ui';
import { fieldErrorSummary } from 'utils/field-errors';
import { decimalToInput } from 'utils/decimal';

import {
  AUX_MADE_BY_SUPPLIER,
  auxKind,
  latestSupplierPrice,
  madeByForKind,
  type AuxKind,
} from '../aux-card';
import { CollectionField } from '../collection-field';
import { BaseModelFields, CategoryBrowser } from '../header-meta-fields';
import { RolesField } from '../roles-field';
import type { TechCardFormData } from '../schema';
import { SeasonField } from '../season-field';
import { parseSeasonToSku } from '../season-util';
import {
  AGE_GROUP_UNSET,
  ageGroupLabel,
  ageGroupOptions,
  isAgeGroupSet,
} from '../tech-card-options';
import { useRoleAssignments } from '../useRoles';
import { EmptyState, GROUP_GAP, GROUP_SEAM } from './core';
import { CreateQuiz } from './create-quiz';
import { cardFactsContext } from './core/card-facts';
import { categoryChain, fitChoicesFor, fitLabel } from './fit-vocabulary';
import { LockBar } from './render/generate-row';
import { FitCell, useStyleLockWords } from './style-cells';

const detailsClass = cn(
  'min-w-0',
  GROUP_SEAM,
  '[@media(pointer:coarse)]:[&_:is(button,input:not([type=checkbox],[type=radio]),select)]:min-h-11',
  '[@media(pointer:coarse)]:[&_button]:min-w-11',
);

/**
 * ═══ STEP 0 · CARD DETAILS — ONE BLOCK, SIX GROUPS (`design-band-flow/_step-card.js` + NOTE) ═════
 *
 * The header of the card as the prototype draws it: ONE `Section` titled «card details · who and
 * what this card is», a `N of 12 fields` counter in its rule, and inside it the groups as
 * `GroupLabel` rules — IDENTIFICATION, CLASSIFICATION, BASE MODEL & SAMPLE SIZE, the two-column
 * row RESPONSIBLE ROLES | LINKED PRODUCTS, and NOTE under it (onboarding П5). Not four separate blocks: the owner saw
 * those and said «не как в референсе». A block never contains a block (DESIGN.md), so the groups
 * are rules, not borders.
 *
 * ONE SIX-TRACK GRID FOR EVERY FIELD ROW. 3+3 and 2+2+2 both fill six tracks without a remainder,
 * so every group shares one left edge, one right edge and one row height — no lone half-width field
 * beside a hole. Below `sm` the grid is one column and reads top to bottom in the same order.
 *
 * THE LOGIC IS THE PRODUCT'S. Every field is the same RHF field it was (`name`, `styleNumber`,
 * `collection`, `season`, `brand`, `categoryId`, `fit`, `ageGroup`, `purpose`, `targetGender`,
 * `baseModelId`, `baseSampleSizeId`, `notes`); the organs that already existed are reused by import
 * (season picker, collection select, category cascade, base model pair). Roles keep writing through
 * their own RPCs the instant they change, outside the card's draft. `StyleFactsField` — the one
 * writer of brand / collection / season / targetGender / fit / age group — is NOT here: it stays
 * mounted unconditionally in `index.tsx`, because this screen is mounted only while step 0 is open.
 *
 * WAVE 2026-09-25 (tmp/plans/techcard-ux-0925, zone CL-C) added four things and nothing else:
 *   · FIT moved here from GENERAL INFORMATION (T02, D-03) — CLASSIFICATION, right after the
 *     category it depends on; the list narrows to the garment family (`fit-vocabulary.ts`).
 *     Since 26.09 (O-29) the cell itself lives in `style-cells.tsx`: GENERAL INFORMATION mounts
 *     THE SAME cell inline behind its `✎` — one editor, two surfaces, never a copy;
 *   · AGE GROUP (T01, D-01') beside fit — a style fact, written by the same staged UpdateStyle;
 *   · the collection picker's `+ new collection…` (T06, D-06) — the one door, inside the list;
 *   · NOTE (T07, D-05) — the card's existing `notes` field, which had lost its editor.
 *
 * WHAT THE PROTOTYPE HAS AND THE WIRE DOES NOT — named, not faked:
 *   · a `#PRD-…` product id under a colourway (the product prints the colourway id).
 *
 * THE ONBOARDING WAVE (2026-10-07) took the `locked · pick a season` bar off SUGGEST: without a
 * season SUGGEST opens the season picker itself and suggests with the season it commits (П1).
 */

/**
 * The META fields the header counter reads — the prototype's `metaFill()`, plus FIT (moved here)
 * and AGE GROUP (wave 2026-09-25): twelve. FIT counts only where the field is DRAWN — an auxiliary
 * card and an accessory / shoe / bag / object have no fit, and «11 of 12» on a card that cannot
 * reach 12 would be a gap nobody can close. So the total is the fields on screen, not a constant.
 */
const META_FIELDS = [
  'name',
  'styleNumber',
  'collection',
  'season',
  'brand',
  'categoryId',
  'fit',
  'ageGroup',
  'purpose',
  'targetGender',
  'baseModelId',
  'baseSampleSizeId',
] as const;
type MetaField = (typeof META_FIELDS)[number];

const UNSET_GENDER = 'GENDER_ENUM_UNKNOWN';

/** Filled = non-blank string / positive id / an enum that is not its «unset» sentinel. */
function isFilled(key: MetaField, v: unknown): boolean {
  if (key === 'categoryId' || key === 'baseModelId' || key === 'baseSampleSizeId') {
    return typeof v === 'number' && v > 0;
  }
  if (key === 'targetGender') return !!v && v !== UNSET_GENDER;
  if (key === 'ageGroup') return isAgeGroupSet(v as string | undefined);
  if (key === 'purpose') return typeof v === 'string' && !/UNKNOWN|UNSET/.test(v);
  return typeof v === 'string' && !!v.trim();
}

/**
 * Six tracks, 16px between columns, 10px between rows — the prototype's `.cardgrid`.
 *
 * `[&_label]:min-h-[19px]` is the prototype's «rowline:first-child{min-height:19px}» — ОДНА высота
 * строки подписи на весь блок, чтобы два поля одного ряда начинались на одной линии независимо от
 * того, что стоит в подписи (у части полей это не голый текст, а подпись с органом справа). Правило
 * висит на сетке, а не на каждом поле, потому что половина полей рисует подпись внутри примитива
 * (`FormLabel`), которым этот файл не владеет.
 */
const GRID =
  'grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-6 [&_label]:flex [&_label]:min-h-[19px] [&_label]:items-center';
const W3 = 'min-w-0 sm:col-span-3';
const W2 = 'min-w-0 sm:col-span-2';

const GENERATED = 'STYLE_NUMBER_SOURCE_GENERATED';
const MANUAL = 'STYLE_NUMBER_SOURCE_MANUAL';

/**
 * SUGGEST — asks the server for the next free `{SEASON}-{SEQ}` of a season and writes it as
 * GENERATED. Held by `CardDetails`, not by the cell: the season it suggests for is either the one
 * on the card or the one the season picker has JUST committed (`onPicked`), which the cell's
 * `useWatch` would not see until the next render.
 */
function useStyleNumberSuggest() {
  const { setValue, clearErrors } = useFormContext<TechCardFormData>();
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState('');

  const suggest = async (sku: common_SkuSeason) => {
    setSuggesting(true);
    setSuggestError('');
    try {
      const res = await adminService.SuggestStyleNumber({ skuSeason: sku });
      const proposed = res.styleNumber?.trim();
      if (proposed) {
        setValue('styleNumber', proposed, { shouldDirty: true, shouldValidate: true });
        setValue('styleNumberSource', GENERATED, { shouldDirty: true });
        clearErrors('styleNumber');
      } else {
        setSuggestError('server returned no suggestion');
      }
    } catch (e) {
      setSuggestError(fieldErrorSummary(e, 'could not suggest a style number'));
    } finally {
      setSuggesting(false);
    }
  };

  return { suggest, suggesting, suggestError };
}

/**
 * STYLE NUMBER — the field and SUGGEST to its right.
 *
 * `{SEASON}-{SEQ}` and nothing else; the server names the next free number (SuggestStyleNumber)
 * and guards uniqueness. Typing flips the source to MANUAL — the ONE place the number becomes
 * «by hand» — and SUGGEST writes GENERATED past that path.
 *
 * ПРОВЕНАНС НЕ ПОКАЗЫВАЕТСЯ (владелец, r3 п.1: «STYLE NUMBER * в рамке (SUGGESTED) не надо
 * показывать»). `styleNumberSource` живёт дальше — он идёт на провод и решает, чем считать
 * номер, — но пилюли `suggested` / `by hand` на подписи больше нет: человек и так знает, набрал
 * он номер сам или нажал SUGGEST секунду назад, а пилюля добавляла второй орган в ряд подписи.
 *
 * SUGGEST БЕЗ СЕЗОНА НЕ ЗАПЕРТ (онбординг, П1). Владелец: «не должно быть LOCKED pick a season to
 * enable suggest — при нажатии suggest сразу открывается модалка сезона и после этого срабатывает
 * саджест». Без сезона кнопка открывает пикер сезона (`onNeedSeason`), и номер предлагается для
 * сезона, который пикер записал. Заперта она только там, где сезон этому аккаунту не поставить
 * (products:write на сохранённой карте) — и тогда под ней сказано, какой нужен грант.
 */
function StyleNumberCell({
  isIdea,
  seasonLocked,
  suggesting,
  suggestError,
  onSuggest,
  onNeedSeason,
}: {
  isIdea: boolean;
  seasonLocked: boolean;
  suggesting: boolean;
  suggestError: string;
  onSuggest: (sku: common_SkuSeason) => void;
  onNeedSeason: () => void;
}) {
  const { control, setValue, clearErrors } = useFormContext<TechCardFormData>();
  const season = useWatch({ control, name: 'season' }) as string | undefined;
  const source = useWatch({ control, name: 'styleNumberSource' }) as string | undefined;

  const sku = parseSeasonToSku(season);
  const noSeasonLocked = !sku && seasonLocked;

  return (
    <FormField
      control={control}
      name='styleNumber'
      render={({ field }) => {
        const value = (field.value as string | undefined) ?? '';
        return (
          <FormItem data-card-style-number=''>
            <FormLabel>{isIdea ? 'style number' : 'style number *'}</FormLabel>
            <div className='flex items-start gap-1.5'>
              <div className='min-w-0 flex-1'>
                <FormControl>
                  <Input
                    {...field}
                    value={value}
                    placeholder={isIdea ? 'optional — set before PROTO' : 'SS26-000'}
                    aria-label='style number'
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      field.onChange(e);
                      if (source !== MANUAL)
                        setValue('styleNumberSource', MANUAL, { shouldDirty: true });
                      clearErrors('styleNumber');
                    }}
                  />
                </FormControl>
              </div>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                className='shrink-0 whitespace-nowrap'
                loading={suggesting}
                disabled={suggesting || noSeasonLocked}
                aria-label='suggest the next free style number'
                onClick={() => (sku ? onSuggest(sku) : onNeedSeason())}
              >
                suggest
              </Button>
            </div>
            {/* Spelled as every lock on this screen: the word LOCKED, then the reason. No door —
                the season cell beside it is locked on the same grant. */}
            {noSeasonLocked && (
              <LockBar>
                <Text
                  size='micro'
                  variant='uppercase'
                  tracking='label'
                  component='span'
                  className='font-bold'
                >
                  locked
                </Text>
                <Text
                  size='micro'
                  variant='label'
                  component='span'
                  className='min-w-0 flex-1 normal-case'
                >
                  no season — setting one needs products:write
                </Text>
              </LockBar>
            )}
            {suggestError && (
              <Text size='micro' className='text-error'>
                {suggestError}
              </Text>
            )}
            {isIdea && (
              <Text variant='inactive' size='micro'>
                optional while this is an idea — a real style number is required before the card can
                advance to PROTO
              </Text>
            )}
            {/* server field-tagged errors (BadRequest.FieldViolation on style_number) land here */}
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

/**
 * AGE GROUP (T01, D-01') — the style's target age group, a style fact beside target gender. Bound
 * to the form field `ageGroup`; written, like FIT, only by the staged `UpdateStyle` in
 * `StyleFactsField` (mask path `ageGroup`), never by the card's own save.
 *
 * · «— unset —» is offered only where it is TRUE: on a card being created and on a card whose
 *   stored age group is not set. Once a style has one, the server refuses UNKNOWN under the mask,
 *   so an «unset» picked there would fall out of the save without a word — the item is left out
 *   rather than drawn as a lie. A value that is unset right now is always drawn.
 * · A new card proposes adult (`techCardDefaultData`); an existing card shows what it holds.
 * · Locked exactly like FIT, by the same `locked` (`factLocked`): UpdateStyle is `products:write`,
 *   and nothing is staged on a card the page does not save. A NEW card made by such an account
 *   shows «— unset —», not a locked «adult»: the proposal is written only for products:write
 *   (StyleFactsField), so the card would be created without it and reopen unset (Codex m2). The
 *   field itself is left alone — nothing is dirtied on an account that cannot act.
 */
function AgeGroupCell({ creating, locked }: { creating: boolean; locked: boolean }) {
  const { control } = useFormContext<TechCardFormData>();
  const lockWords = useStyleLockWords();
  const why = locked ? lockWords : null;
  return (
    <FormField
      control={control}
      name='ageGroup'
      render={({ field }) => {
        const value =
          creating && locked
            ? AGE_GROUP_UNSET
            : (field.value as string | undefined) || AGE_GROUP_UNSET;
        const loaded = (control._defaultValues as Partial<TechCardFormData>).ageGroup;
        const offerUnset = creating || !isAgeGroupSet(loaded) || !isAgeGroupSet(value);
        const items = [
          ...(offerUnset ? [{ value: AGE_GROUP_UNSET as string, label: '— unset —' }] : []),
          ...ageGroupOptions,
        ];
        return (
          <FormItem data-card-age={locked ? 'locked' : 'open'} title={why ?? undefined}>
            <FormLabel>age group</FormLabel>
            <Select
              name='ageGroup'
              placeholder='age group'
              items={items}
              value={value}
              disabled={locked}
              className={locked ? 'bg-pageBg text-labelColor' : undefined}
              onValueChange={(v: string) => field.onChange(v)}
              onBlur={field.onBlur}
            />
            {why && (
              <Text size='micro' variant='label'>
                {why}
              </Text>
            )}
          </FormItem>
        );
      }}
    />
  );
}

/**
 * THE WORDS UNDER A STYLE FACT THIS ACCOUNT CANNOT WRITE (Codex M-05, R3): UpdateStyle — the one
 * writer of a saved card's style facts — is `products:write`. FIT and AGE GROUP say so under their
 * controls; collection, season, brand and target gender say the same, on the same grant. Each
 * control is disabled by its OWN prop: a disabled `<fieldset>` does not stop a Radix select, which
 * opens on pointerdown (the one exception is SEASON, see its cell).
 */
function StyleLockNote({ locked }: { locked: boolean }) {
  if (!locked) return null;
  return (
    <Text size='micro' variant='label'>
      needs products:write
    </Text>
  );
}

function KindField() {
  const { control, setValue } = useFormContext<TechCardFormData>();
  const madeBy = useWatch({ control, name: 'auxMadeBy' }) as common_AuxMadeBy | undefined;
  return (
    <FormField
      control={control}
      name='purpose'
      render={({ field }) => {
        const value = auxKind(field.value, madeBy);
        return (
          <FormItem>
            <FormLabel>kind</FormLabel>
            <Select
              name='kind'
              items={[
                { value: 'product', label: 'product' },
                { value: 'own', label: 'own item' },
                { value: 'bought', label: 'bought item' },
              ]}
              value={value}
              onBlur={field.onBlur}
              onValueChange={(value: string) => {
                const next = value as AuxKind;
                setValue('auxMadeBy', madeByForKind(next), { shouldDirty: true });
                field.onChange(
                  next === 'product' ? 'TECH_CARD_PURPOSE_SELLABLE' : 'TECH_CARD_PURPOSE_AUXILIARY',
                );
              }}
            />
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

function ReadOnlyField({ label, value }: { label: string; value?: string }) {
  return (
    <FormItem>
      <FormLabel>{label}</FormLabel>
      <Input value={value || '—'} readOnly />
    </FormItem>
  );
}

const NOTE_MAX = 2000;

/**
 * NOTE (T07, D-05) — the card's own `notes` field, persisted by the regular card save
 * (`TechCardInsert.notes`, mapped in `schema.ts`). The field and its round trip always existed; its
 * editor did not since U-9. One textarea and the one quiet `ai ✦` in its corner (`AiEnhance`), fed
 * the facts the model needs to keep a note on-topic: category path, fit, the first lines of the
 * moodboard description.
 */
function NoteField({ context, canEdit }: { context: string; canEdit: boolean }) {
  const { control, setValue } = useFormContext<TechCardFormData>();
  const { field } = useController({ control, name: 'notes' });
  const value = (field.value as string | undefined) ?? '';
  const id = useId();
  return (
    <div className='relative min-w-0' data-field='notes'>
      <Textarea
        ref={field.ref}
        id={id}
        name='notes'
        aria-label='note'
        value={value}
        rows={3}
        maxLength={NOTE_MAX}
        placeholder='anything the team should know about this style'
        className='pb-7'
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => field.onChange(e.target.value)}
        onBlur={field.onBlur}
      />
      <AiEnhance
        field='note'
        value={value}
        maxRunes={NOTE_MAX}
        context={context}
        disabled={!canEdit}
        onApply={(text) => setValue('notes', text.slice(0, NOTE_MAX), { shouldDirty: true })}
      />
    </div>
  );
}

/** `techCard.colorways` → the ids the tiles are drawn for (unset ids are not a colourway). */
function colorwayIds(colorways: common_AdminColorwayRef[]): number[] {
  return colorways.map((c) => c.colorwayId).filter((id): id is number => id != null && id > 0);
}

function productName(product?: common_Colorway): string {
  return product?.display?.translations?.[0]?.name ?? '';
}

/** The same thumbnail path every product tile in this admin reads — one path, one failure shape. */
function productThumb(product?: common_Colorway): string {
  return product?.display?.thumbnail?.media?.thumbnail?.mediaUrl ?? '';
}

const ARCHIVED = 'COLORWAY_LIFECYCLE_STATUS_ARCHIVED';

const PRODUCT_NOTE =
  'every colourway of this style is a product · this list is read-only. Add, remove or archive colourways from the colourways tab.';

/**
 * LINKED PRODUCTS — large READ-ONLY tiles: a colourway is a product, and it is not made here.
 *
 * `Tiles min={148}` is the prototype's `auto-fill/minmax(148px)`; the frame is the 3/4 product
 * portrait. Colour is NOT painted (the name is the colour); archived is shown twice with one
 * meaning — a corner label and a dimmed tile — because it explains why that colourway is no good
 * for ON MODEL. There is no action on a tile: adding, removing and archiving live on the
 * colourways tab, which the door in the group rule opens.
 *
 * ⚠ ЭТОТ ОРГАН НЕ РИСУЕТ НИ ОДНОЙ ДВЕРИ, И ЭТО ПРАВИЛО, А НЕ ПРОПУСК (r3b, M-2). Пустое состояние
 * держало ВТОРУЮ кнопку `go to colourways ›` — ту же самую, что стоит в линейке группы сорока
 * пикселями выше. Две одинаковые двери на одном экране читаются как две РАЗНЫЕ («может, эта ведёт
 * куда-то ещё?»), и человек тратит взгляд на различение того, что не различается. Дверь одна, и
 * она в линейке — там, где стоит и счётчик колорвеев, то есть рядом с предметом; строка под ней
 * только называет пустоту. Поэтому `onGoColourways` сюда БОЛЬШЕ НЕ ПЕРЕДАЁТСЯ: проп, оставленный
 * «на всякий случай», вернул бы кнопку первым же правщиком пустого состояния.
 */
function LinkedProducts({
  techCardId,
  colorways,
}: {
  techCardId?: number;
  colorways: common_AdminColorwayRef[];
}) {
  const ids = colorwayIds(colorways);
  const productMap = useProductsByIds(ids);

  /* A card that does not exist yet has no colourways either: the same quiet line as an empty one
     (review M4). «save this tech card first» was struck by the owner beside RESPONSIBLE ROLES, and the
     roles' own line («once the card exists») already says it for the whole row — a second caption
     here would say it twice. */
  if (!techCardId || ids.length === 0) {
    /* Тихий текст без двери — дверь одна и она в линейке группы (см. шапку органа). */
    return <EmptyState>no colourways yet</EmptyState>;
  }
  return (
    <div className='min-w-0'>
      <Text size='micro' variant='label' className='mb-2'>
        {PRODUCT_NOTE}
      </Text>
      <Tiles min={148} className='cw-grid'>
        {colorways.map((c) => {
          const id = c.colorwayId ?? 0;
          if (!(id > 0)) return null;
          const product = productMap.get(id);
          const name = productName(product) || `#${id}`;
          const url = productThumb(product);
          const archived = c.status === ARCHIVED;
          return (
            /* The wrapper is the grid item (`Tiles` puts `min-w-0` on its children) and carries
               the dim: the tile inside stretches `h-full`. */
            <div
              key={id}
              data-linked-product={id}
              data-archived={archived ? '' : undefined}
              className={cn(archived && 'opacity-45 focus-within:opacity-100 hover:opacity-100')}
            >
              <Tile
                title={`${name} · #${id}${archived ? ' · archived' : ''}`}
                name={name}
                /* The id line is dropped while the product has not resolved: `name` is then
                   already `#id`, and a second `#id` under it reads as a broken tile. */
                sub={product ? `#${id}` : undefined}
                media={
                  <div className='relative'>
                    {url ? (
                      <Media
                        src={url}
                        alt={name}
                        pixelPreview={product?.display?.thumbnail?.media?.pixelPreview}
                        blurhash={product?.display?.thumbnail?.media?.blurhash}
                        aspectRatio='3/4'
                        fit='cover'
                      />
                    ) : (
                      <Placeholder aspect='3/4' />
                    )}
                    {archived && (
                      <div className='pointer-events-none absolute left-1 top-1 z-20'>
                        <span className='inline-block bg-textColor px-1.5 py-0.5'>
                          <Text
                            size='nano'
                            variant='uppercase'
                            tracking='label'
                            component='span'
                            className='!text-bgColor'
                          >
                            archived
                          </Text>
                        </span>
                      </div>
                    )}
                  </div>
                }
              />
            </div>
          );
        })}
      </Tiles>
    </div>
  );
}

export function CardDetails({
  techCardId,
  isIdea,
  isAux,
  canEdit,
  outputMaterialId,
  makesMaterialId,
  roleAssignments,
  colorways,
  seasonPickHint,
  onGoColourways,
  quizOpen = false,
  onQuizDone,
  onAuxColour,
}: {
  /** The SAVED card's id — undefined on a card that does not exist yet. */
  techCardId?: number;
  isIdea: boolean;
  isAux: boolean;
  /**
   * `canWrite(techCards) && !frozen` — gates the role writes, which bypass the form, and the fit
   * and age group cells (`factLocked`): StyleFactsField stages nothing without it.
   */
  canEdit: boolean;
  /** The form's `outputMaterialId`, for the «saving as sellable clears it» warning. */
  outputMaterialId: number;
  /** Material represented by the first live MAKES row. */
  makesMaterialId: number;
  /** The card read's own `roleAssignments` — seeds the roles cache so mount costs no RPC. */
  roleAssignments?: common_TechCardRoleAssignment[];
  colorways?: common_AdminColorwayRef[];
  /** The consequence of changing the season, spoken on `pick` (undefined on a new card). */
  seasonPickHint?: string;
  /** The one door out of LINKED PRODUCTS: the colourways tab (`navTo`, owned by index.tsx). */
  onGoColourways: () => void;
  /** CREATE NEW (`?guided=1`) on a card not created yet: the chip quiz instead of the fields. */
  quizOpen?: boolean;
  onQuizDone?: () => void;
  /** Colour picked by the aux create quiz; the page creates its first MAKES row after card mint. */
  onAuxColour?: (code: string) => void;
}) {
  const brandPlaceholder = usePaperBrand().placeholder || undefined;
  const { control } = useFormContext<TechCardFormData>();
  const { dictionary } = useDictionary();
  const { canWrite, canReadCosting } = usePermissions();
  // SUGGEST without a season opens the season picker and suggests with the season it commits (П1).
  // The picker's open state lives here so SUGGEST can open it; `pendingSuggest` remembers who did,
  // so a season picked through the field's own `pick` writes the season and nothing more.
  const { suggest, suggesting, suggestError } = useStyleNumberSuggest();
  const [seasonOpen, setSeasonOpen] = useState(false);
  const pendingSuggest = useRef(false);
  const meta = useWatch({ control, name: [...META_FIELDS] }) as unknown[];
  const auxSubtype = (useWatch({ control, name: 'auxSubtype' }) as string | undefined) ?? '';
  const auxMadeBy = useWatch({ control, name: 'auxMadeBy' }) as common_AuxMadeBy | undefined;
  const bought = isAux && auxMadeBy === AUX_MADE_BY_SUPPLIER;
  const { data: materialsData } = useMaterials('', true, bought && makesMaterialId > 0);
  const makesMaterial = (materialsData?.materials ?? []).find(
    (material) => (material.id ?? 0) === makesMaterialId,
  );
  const { data: priceData } = useMaterialPrices(
    makesMaterialId,
    bought && canReadCosting && makesMaterialId > 0,
  );
  const supplierPrice = latestSupplierPrice(priceData?.prices ?? []);
  const priceValue = supplierPrice?.price?.value
    ? `${decimalToInput(supplierPrice.price)} ${supplierPrice.currency || ''}`.trim()
    : undefined;
  const categoryId = (useWatch({ control, name: 'categoryId' }) as number | undefined) ?? 0;
  const concept = (useWatch({ control, name: 'concept' }) as string | undefined) ?? '';
  const fit = (useWatch({ control, name: 'fit' }) as string | undefined) ?? '';
  const ageGroup = useWatch({ control, name: 'ageGroup' }) as string | undefined;

  // FIT follows the garment: the family of the card's TOP category decides the list, and «no fit
  // here» (accessories, shoes, bags, objects — and every auxiliary card, which makes packaging)
  // hides the field without touching the stored value. `fitChoicesFor` is the SAME answer
  // StyleFactsField reads to keep a hidden fit out of its mask.
  const categories = dictionary?.categories;
  const fitChoices = useMemo(
    () => fitChoicesFor(categories, categoryId, isAux),
    [categories, categoryId, isAux],
  );
  const fitShown = fitChoices !== null;
  // UpdateStyle — the one writer of a saved card's style facts — is `products:write` on the server
  // (Codex M-05, R3; rbac.go:163): every style-fact cell locks on it.
  const styleLocked = !canWrite(SECTION.products);
  // FIT AND AGE GROUP ARE ALSO DEAD WHERE NOTHING WOULD WRITE THEM (26.09, O-29 follow-up).
  // `StyleFactsField` stages no style fact while `canEdit` is false — index.tsx hands both the same
  // `canWrite(techCards) && !frozen` — and the page's disabled fieldset does not stop a Radix
  // select, which opens on pointerdown: a fit picked on a released card was a dirty value no save
  // could write. The words under the cells name only a missing grant (`useStyleLockWords`).
  const factLocked = styleLocked || !canEdit;
  // …except brand, collection, season and gender on a card being CREATED: CreateTechCard seeds
  // those four from the card's own insert (AddTechCard — `skuSeason` included, schema.ts), so
  // there they are the create's to write (Codex M1).
  const seededLocked = styleLocked && !!techCardId;
  // Fit and age group reach the style through UpdateStyle ALONE, so a new card made by such an
  // account gets neither: the cells, the counter and the ai context read them as unset (m2) —
  // never as a locked value that will not be written. The cells' own lock, so the three agree.
  const unwritten = !techCardId && factLocked;
  const ageShown = unwritten ? AGE_GROUP_UNSET : ageGroup;
  const shownMeta = (key: MetaField, v: unknown) => {
    if (!unwritten) return v;
    if (key === 'ageGroup') return AGE_GROUP_UNSET;
    return key === 'fit' ? '' : v;
  };
  const counted = META_FIELDS.filter((key) => key !== 'fit' || fitShown);
  const filled = META_FIELDS.reduce(
    (n, key, i) => n + (counted.includes(key) && isFilled(key, shownMeta(key, meta[i])) ? 1 : 0),
    0,
  );

  // CLASSIFICATION stays on the six-track grid without a hole (the rule at the top of this file —
  // no lone half-width field beside a gap): four cells are 3+3 / 3+3, five are 2+2+2 / 3+3. Which
  // cells exist is decided here once; each cell reads its width off its place in this list.
  const classCells = [
    'category',
    ...(fitShown ? ['fit'] : []),
    'age',
    'purpose',
    'gender',
    ...(isAux ? ['aux'] : []),
  ];
  const wc = (cell: string) => (classCells.length === 4 || classCells.indexOf(cell) >= 3 ? W3 : W2);

  const categoryPath = categoryChain(categories, categoryId)
    .map((c) => c.name || `#${c.id}`)
    .join(' › ');
  const noteContext = cardFactsContext({
    categoryPath,
    fit: fitShown && !unwritten ? fitLabel(fit) : '',
    ageGroup: ageGroupLabel(ageShown),
    concept,
  });

  // ONE read feeds the counter in the group rule AND the rows: react-query serves both from the
  // cache the card read seeded, so the count cannot disagree with the chips beneath it.
  const { data: rolesData } = useRoleAssignments(techCardId, roleAssignments);
  const assignments = rolesData?.assignments ?? [];
  const ways = colorways ?? [];

  // CREATE NEW (`?guided=1`, the list's door) opens as the chip quiz (TABS-LITE item 11): the card
  // is answered, not filled in. Every other new card, and a saved one, gets the fields straight away;
  // the quiz folds into them on `create` or `show fields`.
  // The open/closed state lives in index.tsx, which also hides the studio's step footer meanwhile.
  if (!techCardId && quizOpen) {
    return (
      <Section
        title='new card'
        question='— what are we making'
        action={
          <Button
            type='button'
            variant='underline'
            size='xs'
            className='whitespace-nowrap text-labelColor hover:text-textColor'
            onClick={() => onQuizDone?.()}
          >
            show fields
          </Button>
        }
        id='card-details'
        className={detailsClass}
      >
        <CreateQuiz
          isAux={isAux}
          fitLocked={factLocked}
          onDone={() => onQuizDone?.()}
          onAuxColour={onAuxColour}
        />
      </Section>
    );
  }

  if (isAux) {
    return (
      <Section title='card details' id='card-details' className={detailsClass}>
        <div className={GRID}>
          <div className={W3}>
            <InputField name='name' label='name *' placeholder='item name' />
          </div>
          <div className={W3}>
            <StyleNumberCell
              isIdea={isIdea}
              seasonLocked={seededLocked}
              suggesting={suggesting}
              suggestError={suggestError}
              onSuggest={suggest}
              onNeedSeason={() => {
                pendingSuggest.current = true;
                setSeasonOpen(true);
              }}
            />
          </div>
          {bought ? (
            <>
              <div className={W3}>
                <ReadOnlyField label='supplier' value={makesMaterial?.supplier} />
              </div>
              <div className={W3}>
                <ReadOnlyField label='price / pc' value={priceValue} />
              </div>
            </>
          ) : (
            <>
              <div className={W3}>
                <InputField
                  name='brand'
                  label='brand'
                  labelOutside
                  placeholder={brandPlaceholder}
                  disabled={seededLocked}
                />
                <StyleLockNote locked={seededLocked} />
              </div>
              <div className={W3}>
                <fieldset disabled={seededLocked} className='m-0 min-w-0 border-0 p-0'>
                  <SeasonField
                    key={seededLocked ? 'locked' : 'open'}
                    pickHint={seasonPickHint}
                    open={seasonOpen && !seededLocked}
                    onOpenChange={(open) => {
                      setSeasonOpen(open);
                      if (!open) pendingSuggest.current = false;
                    }}
                    onPicked={(sku) => {
                      if (!pendingSuggest.current) return;
                      pendingSuggest.current = false;
                      void suggest(sku);
                    }}
                  />
                </fieldset>
                <StyleLockNote locked={seededLocked} />
              </div>
            </>
          )}
          <div className={W3}>
            <KindField />
          </div>
          <div className={W3}>
            <SelectField name='auxSubtype' label='type' items={techCardAuxSubtypeFormOptions} />
          </div>
        </div>
      </Section>
    );
  }

  return (
    <Section
      title='card details'
      question='— who and what this card is'
      action={<HeaderCount n={filled} noun='field' total={counted.length} />}
      id='card-details'
      className={detailsClass}
    >
      {/* ── IDENTIFICATION — 3+3, then 2+2+2 ─────────────────────────────────────────────── */}
      <div className='min-w-0' data-card-group='identification'>
        <GroupLabel flush className={GROUP_GAP}>
          identification
        </GroupLabel>
        <div className={GRID}>
          <div className={W3}>
            <InputField name='name' label='name *' placeholder='what this style is called' />
          </div>
          <div className={W3}>
            <StyleNumberCell
              isIdea={isIdea}
              seasonLocked={seededLocked}
              suggesting={suggesting}
              suggestError={suggestError}
              onSuggest={suggest}
              onNeedSeason={() => {
                pendingSuggest.current = true;
                setSeasonOpen(true);
              }}
            />
          </div>
          <div
            className={W2}
            data-card-cell='collection'
            data-style-lock={seededLocked ? 'locked' : 'open'}
            title={seededLocked ? 'needs products:write' : undefined}
          >
            <CollectionField locked={seededLocked} />
            <StyleLockNote locked={seededLocked} />
          </div>
          <div
            className={W2}
            data-card-cell='season'
            data-style-lock={seededLocked ? 'locked' : 'open'}
            title={seededLocked ? 'needs products:write' : undefined}
          >
            {/* SeasonField has no lock of its own, and needs none here: its writers are the
                `pick` button's click, its inline season chips and SUGGEST without a season (which
                is disabled on the same lock), and a disabled fieldset kills click and focus on the
                buttons inside it. The lock still REMOUNTS the field (`key`) and folds the chips
                (`open` is ANDed with it): chips open when the lock lands close and write nothing. */}
            <fieldset disabled={seededLocked} className='m-0 min-w-0 border-0 p-0'>
              <SeasonField
                key={seededLocked ? 'locked' : 'open'}
                pickHint={seasonPickHint}
                open={seasonOpen && !seededLocked}
                onOpenChange={(o) => {
                  setSeasonOpen(o);
                  if (!o) pendingSuggest.current = false;
                }}
                onPicked={(sku) => {
                  if (!pendingSuggest.current) return;
                  pendingSuggest.current = false;
                  void suggest(sku);
                }}
              />
            </fieldset>
            <StyleLockNote locked={seededLocked} />
          </div>
          {/* brand sits inline with the rest of the card's identity: pre-filled with GRBPWR
              (techCardDefaultData) and almost never changed, but hidden it looked absent rather
              than defaulted. */}
          <div
            className={W2}
            data-card-cell='brand'
            data-style-lock={seededLocked ? 'locked' : 'open'}
            title={seededLocked ? 'needs products:write' : undefined}
          >
            <InputField
              name='brand'
              label='brand'
              labelOutside
              placeholder={brandPlaceholder}
              disabled={seededLocked}
            />
            <StyleLockNote locked={seededLocked} />
          </div>
        </div>
      </div>

      {/* ── CLASSIFICATION — 2+2+2 / 3+3 with FIT (or the aux type), else 3+3 / 3+3 ─────────── */}
      <div className='min-w-0' data-card-group='classification'>
        <GroupLabel flush className={GROUP_GAP}>
          classification
        </GroupLabel>
        <div className={GRID}>
          {/* The category cascade — three columns in one popover over a single stored leaf.
              Its trigger stretches to the whole cell like the selects beside it. */}
          <div className={wc('category')}>
            <CategoryBrowser />
          </div>
          {/* FIT right after the category it depends on (T02) — the shared cell (`style-cells.tsx`). */}
          {fitChoices && (
            <div className={wc('fit')} data-card-cell='fit'>
              <FitCell choices={fitChoices} creating={!techCardId} locked={factLocked} />
            </div>
          )}
          {/* AGE GROUP beside fit — the style's other «who is it for» fact (T01). */}
          <div className={wc('age')} data-card-cell='age'>
            <AgeGroupCell creating={!techCardId} locked={factLocked} />
          </div>
          <div className={wc('purpose')}>
            <SelectField name='purpose' label='purpose' items={techCardPurposeFormOptions} />
            {/* Purpose is mutually exclusive with the output material and the save is a full
                replace — flag the destruction BEFORE it happens. The server's other refusals (live
                colourways, registered colour variants) name themselves; no lock strip stands here,
                on the owner's word. */}
            {!isAux && outputMaterialId > 0 && (
              <Text variant='errorLabel' size='micro'>
                ! saving as sellable clears the output material
              </Text>
            )}
          </div>
          <div
            className={wc('gender')}
            data-card-cell='gender'
            data-style-lock={seededLocked ? 'locked' : 'open'}
            title={seededLocked ? 'needs products:write' : undefined}
          >
            <SelectField
              name='targetGender'
              label='target gender'
              items={techCardGenderOptions}
              disabled={seededLocked}
              className={seededLocked ? 'bg-pageBg text-labelColor' : undefined}
            />
            <StyleLockNote locked={seededLocked} />
          </div>
          {/* WS7: what KIND of auxiliary item this card makes — auxiliary-only, the dto rejects it
              on a sellable card and the save mapper clears it on a purpose flip. A product field
              the prototype has no cell for; it takes the cell after the gender (an aux card has no
              FIT, so the group is 2+2+2 / 3+3 again). */}
          {isAux && (
            <div className={wc('aux')}>
              <SelectField
                name='auxSubtype'
                label='auxiliary type'
                items={techCardAuxSubtypeFormOptions}
              />
              {auxSubtype === 'TECH_CARD_AUX_SUBTYPE_UNKNOWN' && (
                <Text size='micro' variant='label'>
                  unclassified — the assembly bill and the labels/packaging pickers file this card
                  under «unknown» until a type is set
                </Text>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── BASE MODEL & SAMPLE SIZE — 3+3 ───────────────────────────────────────────────── */}
      <div className='min-w-0' data-card-group='base'>
        <GroupLabel flush className={GROUP_GAP}>
          base model &amp; sample size
        </GroupLabel>
        <div className='[&_label]:flex [&_label]:min-h-[19px] [&_label]:items-center'>
          <BaseModelFields />
        </div>
      </div>

      {/* ── RESPONSIBLE ROLES | LINKED PRODUCTS — the prototype's `.brow.even` ───────────────
          Two columns from `lg` up, stacked below. `items-stretch` is load-bearing: the four role
          rows share the LEFT column's height equally, and that column is stretched to the height of
          the tiles on the right — so the rows space out to the tiles, and never squeeze. */}
      <div className='flex min-w-0 flex-col gap-gutter lg:flex-row lg:items-stretch'>
        <div
          className={cn('flex min-w-0 flex-col', isAux ? 'flex-1' : 'lg:w-[420px] lg:shrink-0')}
          data-card-group='roles'
        >
          {/* БЕЗ СЧЁТЧИКА. Владелец (r3 п.2): «RESPONSIBLE ROLES „2 OF 4 ROLES“ не нужно, и так
              видно». Четыре ряда стоят прямо под линейкой, каждый со своими чипами или пилюлей
              `none` — счётчик пересказывал то, что читается с одного взгляда. */}
          <GroupLabel flush className={GROUP_GAP}>
            responsible roles
          </GroupLabel>
          <RolesField techCardId={techCardId} canEdit={canEdit} assignments={assignments} />
        </div>
        {/* An auxiliary card links no products (it produces a material, not a colourway), so the
            column is not drawn and the roles take the width. */}
        {!isAux && (
          <div className='flex min-w-0 flex-1 flex-col' data-card-group='products'>
            <GroupLabel
              flush
              className={GROUP_GAP}
              action={
                /* two organs on one line: the count, then the one door out — `Button` is a block,
                   so without the row the door would drop under the pill */
                <div className='flex flex-wrap items-center gap-1.5'>
                  <HeaderCount n={colorwayIds(ways).length} noun='colourway' />
                  {techCardId ? (
                    <Button
                      type='button'
                      variant='underline'
                      size='xs'
                      className='text-labelColor hover:text-textColor whitespace-nowrap'
                      onClick={onGoColourways}
                    >
                      go to colourways ›
                    </Button>
                  ) : null}
                </div>
              }
            >
              linked products
            </GroupLabel>
            <LinkedProducts techCardId={techCardId} colorways={ways} />
          </div>
        )}
      </div>

      {/* ── NOTE — the card's free text, full width, under the people and the products (owner,
          onboarding П5: «NOTE должна идти под RESPONSIBLE ROLES») ─────────────────────────── */}
      <div className='min-w-0' data-card-group='note'>
        <GroupLabel flush className={GROUP_GAP}>
          note
        </GroupLabel>
        <NoteField context={noteContext} canEdit={canEdit} />
      </div>
    </Section>
  );
}
