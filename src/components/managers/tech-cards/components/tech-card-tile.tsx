import { common_SkuSeason, common_TechCardListItem } from 'api/proto-http/admin';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyCell, Pill, Placeholder, Text, Tile } from 'ui';
import { AuxBadge } from './aux-badge';
import { TechCardHoverInfo } from './tech-card-hover-info';
import { approvalStateLabel, formatTechCardDate, stageLabel } from './utils';

// The one tech-card card. Shared by the list grid (6.1) and the pipeline swimlanes (6.2) so a
// style looks identical wherever you meet it. You recognise a garment by looking at it, so the
// sketch leads and the numbers ride underneath — and a card with NO media still renders, as the
// striped Placeholder rather than a blank cell.

const AUX_SUBTYPE_LABEL: Record<string, string> = {
  TECH_CARD_AUX_SUBTYPE_BRAND_LABEL: 'brand label',
  TECH_CARD_AUX_SUBTYPE_CARE_LABEL: 'care label',
  TECH_CARD_AUX_SUBTYPE_SIZE_LABEL: 'size label',
  TECH_CARD_AUX_SUBTYPE_HANGTAG: 'hangtag',
  TECH_CARD_AUX_SUBTYPE_STICKER: 'sticker',
  TECH_CARD_AUX_SUBTYPE_DUST_BAG: 'dust bag',
  TECH_CARD_AUX_SUBTYPE_GARMENT_CASE: 'garment case',
  TECH_CARD_AUX_SUBTYPE_TOTE_BAG: 'tote bag',
  TECH_CARD_AUX_SUBTYPE_BOX: 'box',
  TECH_CARD_AUX_SUBTYPE_INSERT: 'insert',
  TECH_CARD_AUX_SUBTYPE_HANGER: 'hanger',
  TECH_CARD_AUX_SUBTYPE_OTHER: 'other',
};

export function auxSubtypeLabel(subtype?: string): string {
  return (subtype && AUX_SUBTYPE_LABEL[subtype]) || '';
}

/** `FW 2026` for a SkuSeason, empty when the card has no season set. */
export function seasonLabel(season?: common_SkuSeason): string {
  if (!season?.code || season.code === 'SEASON_ENUM_UNKNOWN') return '';
  const code = season.code.replace('SEASON_ENUM_', '');
  return season.year ? `${code} ${season.year}` : code;
}

/** URL form of a season filter: `FW-2026`. */
export function seasonParam(season: common_SkuSeason): string {
  return `${(season.code ?? '').replace('SEASON_ENUM_', '')}-${season.year ?? 0}`;
}

// Approval maps onto the pill semantics: released/approved = done (green), in review = mid-flight
// and needs a human (blue). Draft and obsolete are the neutral default and do not earn a second
// pill — the stage pill already says where the card is.
function approvalTone(state?: string): 'ok' | 'attention' | undefined {
  switch (state) {
    case 'TECH_CARD_APPROVAL_STATE_RELEASED':
    case 'TECH_CARD_APPROVAL_STATE_APPROVED':
      return 'ok';
    case 'TECH_CARD_APPROVAL_STATE_IN_REVIEW':
      return 'attention';
    default:
      return undefined;
  }
}

/** The same short stage names used by the board. Keep the full label in the picker. */
export function compactStageLabel(stage?: string) {
  switch (stage) {
    case 'TECH_CARD_STAGE_SMS':
      return 'sms';
    case 'TECH_CARD_STAGE_PP':
      return 'pp';
    case 'TECH_CARD_STAGE_FIT':
      return 'fit';
    case 'TECH_CARD_STAGE_PROD':
      return 'prod';
    default:
      return stageLabel(stage);
  }
}

export function TechCardTile({
  card,
  compact,
  action,
  className,
}: {
  card: common_TechCardListItem;
  /** Swimlane size: square thumb, name only — the lane header already carries the stage. */
  compact?: boolean;
  /** Overlaid control (the delete ✕). Rendered OUTSIDE the tile button, never nested in it. */
  action?: React.ReactNode;
  className?: string;
}) {
  const navigate = useNavigate();
  const id = card.id ?? 0;
  // A swimlane tile is 110px wide — the style number alone, as in the reference. The list tile
  // gets the full identity, truncated by the primitive.
  const title = compact
    ? card.styleNumber || card.name || '—'
    : [card.styleNumber, card.name].filter(Boolean).join(' ') || '—';
  const tone = approvalTone(card.approvalState);
  const season = seasonLabel(card.skuSeason);
  // Only an auxiliary card carries a subtype (UNKNOWN/unset → empty), so no purpose check.
  const subtype = auxSubtypeLabel(card.auxSubtype);
  const updated = formatTechCardDate(card.updatedAt);
  // The list row carries category ids only — no names — so the name is resolved off the dictionary
  // the provider already loaded at startup (no request, no prop, so the swimlane tile is untouched).
  // DEEPEST level that is actually set (type → sub → top): half the catalogue is classified only
  // down to the top category, and reading `subCategoryId` literally would print nothing on cards
  // that are in fact categorised. `categoryId` is the LAST fallback rather than a fourth level: it
  // is the leaf the card actually stores, and on a row whose top/sub/type projections are all
  // empty it is the only id left that names anything.
  const { dictionary } = useDictionary();
  const categoryName = useMemo(() => {
    const catId = card.typeId || card.subCategoryId || card.topCategoryId || card.categoryId || 0;
    if (!catId) return '';
    return (dictionary?.categories ?? []).find((c) => c.id === catId)?.name ?? '';
  }, [
    dictionary?.categories,
    card.typeId,
    card.subCategoryId,
    card.topCategoryId,
    card.categoryId,
  ]);
  // A long category can use its own line without hiding the date or season.
  const classification = subtype || categoryName;
  const dates = [season, updated === '—' ? '' : updated].filter(Boolean).join(' · ');
  const meta = [classification, dates].filter(Boolean).join('\n');

  // Ховер-сводка (ткань + колорвеи) только у плитки списка. Задержка — чтобы курсор, проезжающий
  // через грид, не дёргал карточку за карточкой; раз дочитанная, она остаётся в кеше.
  const [hovered, setHovered] = useState(false);
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onEnter = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch') return;
    setHovered(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setArmed(true), 200);
  };
  const onLeave = () => {
    setHovered(false);
    clearTimeout(timer.current);
  };

  // previewUrl is resolved server-side on the list item (moodboard image for an idea, PREVIEW
  // sketch otherwise) — no per-card request. Empty for a card with no media at all.
  const media = card.previewUrl ? (
    <img
      src={card.previewUrl}
      alt=''
      loading='lazy'
      // object-CONTAIN, не cover: превью тех-карты — это эскиз или мудборд, и обрезанный
      // эскиз врёт о вещи. Кадр фиксированной пропорции остаётся (он держит ряды сетки ровными,
      // а координат по нему никто не берёт), поля letterbox заливаются фоном плитки.
      className={`w-full border border-borderColor bg-bgColor object-contain ${
        compact ? 'aspect-square' : 'aspect-[3/4]'
      }`}
    />
  ) : (
    <Placeholder aspect={compact ? 'square' : '3/4'} label='sketch' />
  );

  return (
    <div
      className={`relative ${className ?? ''}`}
      onPointerEnter={compact ? undefined : onEnter}
      onPointerLeave={compact ? undefined : onLeave}
    >
      <Tile
        media={
          compact ? (
            media
          ) : (
            <div className='relative'>
              {media}
              {armed && <TechCardHoverInfo id={id} enabled={armed} visible={hovered} />}
            </div>
          )
        }
        name={
          <span className='block whitespace-normal normal-case'>
            <span className='inline-block max-w-full truncate align-top'>
              {card.styleNumber || card.name || <EmptyCell />}
            </span>
            {!compact && card.styleNumber && card.name && (
              <>
                {' '}
                <span className='inline-block max-w-full truncate align-top font-normal'>
                  {card.name}
                </span>
              </>
            )}
          </span>
        }
        // Long codes and names wrap as separate units. Keep the full identity on hover.
        title={typeof title === 'string' ? title : undefined}
        onClick={() => navigate(`/tech-cards/${id}`)}
        className='h-full w-full'
      >
        {/* `setup` (onboarding Q2): a CREATE NEW card nobody has taken past its first fields — no
            board picture, no description. Leads the row; removed by hand like any other card. */}
        {compact ? (
          <div className='mt-1 flex flex-wrap items-center gap-1'>
            {card.setup && <Pill tone='mut'>setup</Pill>}
            <AuxBadge purpose={card.purpose} />
          </div>
        ) : (
          <>
            <div className='mt-1 flex flex-wrap items-center gap-1'>
              {card.setup && <Pill tone='mut'>setup</Pill>}
              <Pill tone='mut' title={stageLabel(card.stage)}>
                {compactStageLabel(card.stage)}
              </Pill>
              {tone && <Pill tone={tone}>{approvalStateLabel(card.approvalState)}</Pill>}
              <AuxBadge purpose={card.purpose} />
            </div>
            {meta && (
              <Text size='nano' variant='label' className='mt-auto truncate pt-1' title={meta}>
                {classification && <span className='block truncate'>{classification}</span>}
                {dates && <span className='block whitespace-normal'>{dates}</span>}
              </Text>
            )}
          </>
        )}
      </Tile>
      {action && <div className='absolute top-1 right-1'>{action}</div>}
    </div>
  );
}
