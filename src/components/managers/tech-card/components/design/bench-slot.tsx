import type {
  DesignBenchSlotRef,
  GetDesignBandResponse,
  common_DesignBenchSlot,
  common_DesignEditLayer,
  common_DesignPicture,
  common_MediaFull,
} from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { useEffect, useRef, useState } from 'react';

import { VectorModal } from './modals';
import { AskModal, PlaceOrDrawCell, Reason } from './core';
import { TILE_CORNER, TILE_QUIET, Button, Close, Input, Pill, placeholderClass, Text } from 'ui';
import { useDrafted } from './drafted-contract';
import { batchCaption, pictureHandle } from './handles';
import { mixedInputNote, provenanceLabel, readProvenance, slotProvenance } from './provenance';
import type { MediaViewerItem } from 'components/shared/media-viewer/media-viewer';
import { PictureTile } from './picture-tile';
import { successorStands } from './generation/edit-chain';
import { useEditChainDoors } from './generation/edit-chain-doors';
import { rowOfPicture } from './generation/picture-slot';
import { WorkbenchEditor } from './generation/propagating-editor';
import { selectPickablePictures } from './visibility';
import { forgetRemoval, rememberRemoval, useRemovals, type Removal } from './removal-undo';
import { useDesignBand, useDesignWrites } from './use-design-band';

/**
 * ONE BENCH SLOT — and the vocabulary of «what a slot is», which the three other organs of the
 * bench read from here rather than spelling a second time.
 *
 * A SLOT THAT WAS NEVER TOUCHED DOES NOT EXIST ON THE SERVER. `GetDesignBand` returns only the
 * rows that have been written; the four silhouette sides are born lazily by the first
 * `SetDesignBenchSlot`. So `slot` below is honestly nullable and `slotRev` is honestly 0 for an
 * untouched side — the CAS token a lazy first placement is required to send. Rendering four rows
 * that pretend to exist would make the first write carry a rev the server never minted.
 *
 * ADDRESSING. A silhouette side is addressed BY ITS VIEW KEY forever — before birth and after —
 * because `DesignBenchSlotRef.view_key` names the four sides for their whole life. A detail is
 * addressed by its minted `slot_id` from the moment it exists, and `view_key = detail` means
 * exactly one thing: MINT A NEW ONE (name required, expected_slot_rev 0). Never by name: renaming
 * a detail must not move its plate, and two details a human called the same thing are still two
 * slots.
 */

/**
 * THE VOCABULARY MOVED OUT, and it moved because it had been written three times.
 *
 * Three files declared the sides for themselves — this one, `split-modal.tsx` and the mint dialog,
 * which has since been removed with the sheet's versions. The keys agreed, so nothing failed a type
 * check, but the labels did not: the same side read `side L` here and `SIDE L` on the mint. That
 * third speller is gone now, and its copy went down with it rather than being rehomed — a
 * duplicate of a vocabulary is exactly what `./views` exists to end. `./views` is the only
 * spelling, and these re-exports exist so that the call sites inside this module keep reading the
 * way they did.
 */
export { SHEET_MIN_VIEWS, ACTIVE_VIEWS, isActiveView, viewLabel, type ActiveView } from './views';
import {
  ACTIVE_VIEWS,
  LEGACY_VIEWS,
  isActiveView,
  isLegacyView,
  normaliseViewKey,
  viewLabel,
  type ActiveView,
} from './views';
import {
  COLORWAY_NONE,
  benchKindOf,
  benchRowMatches,
  pictureRepresentation,
  refColorwayFor,
  colorwayOf,
} from './bench-kinds';

/** Total over the vocabulary: an unknown key prints itself rather than becoming a wrong side. */
export type BenchRead = {
  /** All four active sides, in a fixed order, present-or-not. */
  sides: { view: ActiveView; slot: common_DesignBenchSlot | null }[];
  /** Every detail slot, oldest first — the order they were minted in, which is stable. */
  details: common_DesignBenchSlot[];
  /**
   * FILLED rows of a retired three-quarter view (D-18', Codex B-08), in `LEGACY_VIEWS` order. They
   * are drawn only to be taken off (✕ in the bench's «legacy views» row); an EMPTY legacy row is not
   * here at all — there is nothing on it to take off, and a drawn empty slot would invite filling a
   * view the admin no longer offers.
   */
  legacy: common_DesignBenchSlot[];
};

/**
 * ONE BENCH's rows split into the three shapes the screen draws.
 *
 * A row whose `view_key` is neither an active side NOR a retired three-quarter IS a detail — that is
 * the only classification the wire supports, and it deliberately does not test for the literal
 * `detail`: `view_key=detail` is the MINT verb, and a stored detail row is addressed by id from then
 * on.
 *
 * ⚠ «NOT ACTIVE» IS NOT «DETAIL» (Codex M-11, wave 2026-09-25). When the three-quarters left
 * `ACTIVE_VIEWS`, the old `else details.push(row)` would have filed every stored three-quarter
 * plate as a DETAIL: a nameless «detail» chip in VIEWS, a `remove slot` door that deletes a side row,
 * a plate the sheet cites by a name it never had. So the retired views are asked about BY NAME
 * (`isLegacyView`) before anything is allowed to fall through, and they land in `legacy`.
 *
 * ⚠ `kind` IS A FILTER, NOT DECORATION, AND ITS ABSENCE WAS A MEASURED DEFECT (L-5). This function
 * used to key the map by view alone; the moment a card held BOTH a flat front and a render front
 * (migration 0349, two rows per view), the LAST row of `band.bench` won — the server orders by
 * kind, so the render row overwrote the flat one. The studio bench then displayed the RENDER slot
 * under FRONT (rev 4, no picture) while every write from it addressed the FLAT bench, and the owner
 * got «slot is at rev 11, 4 was echoed» on an ordinary upload. Nothing showed it while nothing
 * wrote render slots; the 3D input writes them now. Same latent defect, same wording, as the one
 * `benchSides` (`render/model.ts`) fixed for the generative screens — the rule now has one
 * spelling, `benchKindOf` in `./bench-kinds`.
 *
 * The default is `flat` because that is what the contract fixes for an empty kind — every caller
 * written before the second axis existed keeps reading the bench it meant. Callers still spell it.
 *
 * ⚠ AND `colorwayId` IS THE THIRD AXIS, ADDED FOR THE SAME REASON AND WITH THE SAME EVIDENCE. The
 * render bench is now PER COLOURWAY (L-2), so a card with two coloured multiviews carries
 * `render/front@ROSSO` AND `render/front@OLIVE` — two rows, one view key, ONE map entry under the
 * old body, last row wins. That is L-5 exactly, one axis later, and this time both colliding rows
 * are plates of the same kind: nothing on screen would look wrong, the CAS token echoed back would
 * simply belong to the other colourway. The match is not spelled here — it is `benchRowMatches` in
 * `./bench-kinds`, the one place the three axes are compared, and the flat bench is exempted there
 * (L-4: one markup per card) rather than by a condition written out again in this file.
 */
export function readBench(
  band: GetDesignBandResponse,
  kind: string = 'flat',
  colorwayId: number = COLORWAY_NONE,
): BenchRead {
  const rows = band.bench ?? [];
  const byView = new Map<string, common_DesignBenchSlot>();
  const details: common_DesignBenchSlot[] = [];
  const legacy: common_DesignBenchSlot[] = [];
  for (const row of rows) {
    if (!benchRowMatches(row, kind, colorwayId)) continue;
    const key = normaliseViewKey(row.viewKey);
    if (isActiveView(key)) byView.set(key, row);
    else if (isLegacyView(key)) {
      if ((row.pictureId ?? 0) > 0) legacy.push(row);
    } else details.push(row);
  }
  details.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const legacyRank = (row: common_DesignBenchSlot) =>
    (LEGACY_VIEWS as readonly string[]).indexOf(normaliseViewKey(row.viewKey));
  legacy.sort((a, b) => legacyRank(a) - legacyRank(b) || (a.id ?? 0) - (b.id ?? 0));
  return {
    sides: ACTIVE_VIEWS.map((view) => ({ view, slot: byView.get(view) ?? null })),
    details,
    legacy,
  };
}

/**
 * A name collision between two details is LEGAL, and the display adds a `(2)` suffix rather than
 * the store mutating the name. Renaming one must not renumber the other, and the sheet cites a
 * detail by the name it was minted with.
 */
export function displayDetailName(
  details: readonly common_DesignBenchSlot[],
  slot: common_DesignBenchSlot,
): string {
  const name = (slot.detailName ?? '').trim() || 'detail';
  const same = details.filter((d) => ((d.detailName ?? '').trim() || 'detail') === name);
  if (same.length < 2) return name;
  return `${name} (${same.indexOf(slot) + 1})`;
}

/** A stable string identity for a slot ref — the key of the optimistic map and of pick targets.
 *  The bench kind is part of the identity: `front` names TWO slots since the second axis, and a
 *  key without the kind would hand a flat side's optimistic paint to the render side of the same
 *  name (or the reverse). */
export function slotRefKey(ref: DesignBenchSlotRef): string {
  if (ref.slotId) return `id:${ref.slotId}`;
  /* И КОЛОРВЕЙ ТОЖЕ ЧАСТЬ ЛИЧНОСТИ (L-2): `render/front` называет теперь по слоту НА КАЖДЫЙ
     колорвей карточки, и ключ без него отдал бы оптимистичную закраску стороны ROSSO стороне
     OLIVE того же имени. У флэта он всегда 0 — там оси нет (L-4), — поэтому старые ключи
     флэтового верстака не двигаются ни на байт. */
  return `view:${benchKindOf(ref)}:${refColorwayFor(ref.kind, colorwayOf(ref))}:${normaliseViewKey(ref.viewKey)}`;
}

/** The live row a ref addresses, or null when the slot has never been written. */
export function findSlot(
  band: GetDesignBandResponse,
  ref: DesignBenchSlotRef,
): common_DesignBenchSlot | null {
  const rows = band.bench ?? [];
  // A stored silhouette row carries BOTH an id and a view key; callers address it by the VIEW, so
  // matching on the id alone would miss every side and re-mint it with rev 0 on the next write.
  if (ref.slotId) return rows.find((row) => row.id === ref.slotId) ?? null;
  const view = normaliseViewKey(ref.viewKey);
  if (!view || view === 'detail') return null;
  // BOTH halves of the ref's address, view AND kind (L-5): `front` alone names two rows now, and
  // matching the wrong one made the optimistic overlay in `bench.tsx` compare its CAS token
  // against the other bench's revision.
  // ВСЕ ТРИ ПОЛОВИНЫ АДРЕСА — вид, верстак И колорвей (L-2). `front` называет теперь по строке на
  // каждый колорвей рендер-верстака, и матч по паре вернул бы первую попавшуюся: оптимистичная
  // накладка `bench.tsx` сравнивала бы свой CAS-токен с ревизией ЧУЖОГО ЦВЕТА. Сравнение — одно,
  // в `benchRowMatches`; второго разбора колорвея слота в дереве быть не должно.
  const kind = benchKindOf(ref);
  const colorwayId = colorwayOf(ref);
  return (
    rows.find(
      (row) => benchRowMatches(row, kind, colorwayId) && normaliseViewKey(row.viewKey) === view,
    ) ?? null
  );
}

/**
 * WHICH BENCH a ref actually addresses. For a view ref the answer is on the ref itself (empty =
 * flat, by the contract); for a minted id the ROW is the authority — the contract says `kind` is
 * IGNORED beside a slot_id, so reading the ref's word there would trust exactly the field the
 * server does not.
 */
export function refBenchKind(band: GetDesignBandResponse, ref: DesignBenchSlotRef): string {
  if (ref.slotId) return benchKindOf(findSlot(band, ref));
  return benchKindOf(ref);
}

/**
 * Every picture on the card that MAY be clicked into a FLAT slot — the name has always said so,
 * and since L-1 the body finally agrees with it.
 *
 * Three exclusions, all from the contract rather than from taste: a hidden picture must not be
 * reachable from any picker (`selectPickablePictures`, which has no reveal hatch on purpose); a
 * COMPOSITE has no single view — it must be split first, so it is not a candidate at all; and a
 * picture whose kind addresses ANOTHER bench (or none) is not a flat and would be refused
 * `wrong_kind` — or worse, accepted, which is how fabric renders ended up on the flat sheet.
 *
 * (Here stood «deliberately NOT filtered by kind: the generative machine is cut in this wave…».
 * The rationale outlived its cause: the machine ships, both benches are live, and the kinds this
 * filter reads are on production cards. The stale argument was defending the L-1 defect.)
 */
export function pickableFlats(band: GetDesignBandResponse): common_DesignPicture[] {
  const all: common_DesignPicture[] = [];
  for (const run of band.runs ?? []) all.push(...(run.pictures ?? []));
  for (const batch of band.batches ?? []) all.push(...(batch.pictures ?? []));
  /* РОД СПРАШИВАЕТСЯ У ТОГО ЖЕ КЛАССИФИКАТОРА, ЧТО И ВЕЗДЕ (G-1). `pictureBenchKind` отвечал на
     ЭТОТ вопрос верно, но своим чтением — по объявленному роду картинки, — и оставался пятым
     местом, где живёт правило. Свёртка замерена по всем нынешним родам и ничего не двигает:
     перекрасы и плитки отсеивались собственным родом и раньше. Разница появляется ровно в одном
     случае — кадр НЕИЗВЕСТНОГО ЭТОЙ СБОРКЕ рода прогона: он больше не считается флэтом. Так и
     задумано: догадка «флэт» для рода, о котором сборка не слышала, — это дефект L-1 под новым
     именем, а `pictureBenchKind` остаётся при своём вопросе (КАКОЙ ВЕРСТАК берёт плиту) и при
     своих читателях. */
  // An undone edit (T28 v2) stands in no slot — the server refuses it (`undone_picture`).
  return selectPickablePictures(all).filter(
    (p) =>
      !p.undoneAt &&
      !successorStands(p, all) &&
      (p.compositeViews ?? []).length === 0 &&
      pictureRepresentation(band, p) === 'flat',
  );
}

/**
 * WHY THE PICKER IS EMPTY, in words. Г12: a live door onto a band with nothing in it sends the
 * human to click on pictures that are not there, and the only way out is an Esc they have to know
 * about. The door says WHICH of the three reasons it is instead.
 */
export function pickEmptyReason(band: GetDesignBandResponse): string | null {
  const all: common_DesignPicture[] = [];
  for (const run of band.runs ?? []) all.push(...(run.pictures ?? []));
  for (const batch of band.batches ?? []) all.push(...(batch.pictures ?? []));
  if (pickableFlats(band).length > 0) return null;
  if (all.length === 0) return 'nothing to pick yet — add files first';
  const composites = all.filter((p) => (p.compositeViews ?? []).length > 0).length;
  if (composites === all.length) {
    return `nothing to pick yet — all ${all.length} pictures are composites; split one first`;
  }
  return `nothing to pick yet — every picture on this card is hidden, a composite, or not a flat`;
}

/** The current revision of an edit layer drawn over this exact media, if there is one. */
export function liveLayerRev(
  layers: readonly common_DesignEditLayer[] | undefined,
  mediaId?: number | null,
): number | undefined {
  if (!mediaId) return undefined;
  const layer = (layers ?? []).find((l) => l.baseMediaId === mediaId);
  return typeof layer?.rev === 'number' ? layer.rev : undefined;
}

/** The address of the file to draw. Thumbnail first — a bench frame is 200px wide, not 2000. */
export function pictureUrl(picture?: common_DesignPicture | null): string {
  const media = picture?.media?.media;
  return media?.thumbnail?.mediaUrl || media?.fullSize?.mediaUrl || '';
}

/**
 * The footer line of a filled slot: WHERE THE PLATE IS FROM, in the band's own address vocabulary.
 * Provenance label first (`uploaded`, `AI · run 5`, `provenance unknown`), then the handle
 * (`upload 3 · b`), then the batch's own stamp — author, weight, count — when the plate came by
 * hand. БЕЗ ВРЕМЕНИ ЗАГРУЗКИ (S-15, владелец: «оно не несет особо смысла»): часы остаются на
 * самой полке пачек (`batchCaption` не трогается — у него другие читатели), здесь сегмент-время
 * вырезается из готовой подписи.
 */
export function slotFootnote(
  band: GetDesignBandResponse,
  picture: common_DesignPicture,
  shelfOrdinals: Map<number, number>,
): string {
  const provenance = readProvenance(picture);
  const parts = [provenanceLabel(provenance)];
  const ordinal = picture.batchId ? shelfOrdinals.get(picture.batchId) : undefined;
  // НОМЕР ПРОГОНА ПЕЧАТАЛСЯ ДВАЖДЫ. `provenanceLabel` уже сказал «AI · run 5», а `pictureHandle`
  // возвращает «run 5 · a» — вместе выходило `AI · run 5 · run 5 · a`, и это видно на верстаке.
  // Тот же приём, что строкой ниже для `batchCaption`: второй раз одно и то же не говорится.
  const handle = pictureHandle(picture, { shelfOrdinal: ordinal });
  parts.push(provenance.runId === null ? handle : handle.replace(/^run \d+(\s·\s)?/, ''));
  const batch = (band.batches ?? []).find((b) => b.id === picture.batchId);
  if (batch) {
    // `batchCaption` opens with the word «uploaded», which `provenanceLabel` has already said —
    // and carries the clock (`14:41`), which this footnote deliberately does not (S-15). The clock
    // segment is recognised by its own shape, `HH:MM`, — the same spelling `clockStamp` mints —
    // so a future segment that merely CONTAINS digits is not eaten by mistake.
    const caption = batchCaption(batch)
      .split(' · ')
      .filter((segment) => segment !== 'uploaded' && !/^\d{2}:\d{2}$/.test(segment))
      .join(' · ');
    if (caption) parts.push(caption);
  }
  return parts.filter(Boolean).join(' · ');
}

/**
 * A control that is drawn and deliberately dead, WITH ITS REASON ATTACHED.
 *
 * The wave's own rule: what was cut is `data-inert` with a reason, never absence. A missing door
 * teaches the human that the flow does not exist; a dead one with a reason teaches that it is not
 * here YET, which is the true statement.
 *
 * ⚠ ОДНА ПОГАШЕННАЯ ДВЕРЬ НА ВСЮ СТУДИЮ — ЭТА (O-57 r4, ревью Codex r3). Круг r3 завёл рядом
 * вторую, `RefusedDoor`: фокусируемую (`aria-disabled`) и с причиной, напечатанной у каждой двери.
 * На полке из десятков рендеров это стало десятками остановок Tab, каждая с абзацем одной и той же
 * причины. Она снята; правило теперь одно: дверь — настоящая `disabled`-кнопка вне порядка Tab,
 * причина — в `title`, а если хозяин печатает её ОДИН РАЗ на весь ряд (записка с `role='note'`,
 * сама в порядке Tab), дверь ссылается на неё `describedBy`.
 */
export function InertDoor({
  label,
  reason,
  size = 'xs',
  variant = 'secondary',
  className,
  reasonVisible = false,
  describedBy,
}: {
  label: React.ReactNode;
  reason: string;
  /**
   * ⚠ РАЗМЕР ОТКАЗА — ЭТО РАЗМЕР ДВЕРИ, КОТОРУЮ ОН СОБОЙ ЗАМЕНЯЕТ, И ЭТО НЕ УКРАШЕНИЕ (F-1).
   *
   * Дверь была прибита к `xs` навсегда, а живая кнопка на её месте — `sm`. Значит на КАЖДОМ
   * экране, где ворота закрыты, орган стоял меньше себя самого и ПОДПРЫГИВАЛ, как только ворота
   * открывались: на PATTERN — MAKE A PATTERN ворота закрыты, пока не введено имя, поэтому там
   * человек почти всегда видел маленькую дверь, а на флэт-генерации — большую живую кнопку.
   * Ровно это владелец и назвал: «сделай кноку генерейт такого же размера как на флет генерации».
   *
   * Умолчание `xs` оставлено намеренно: остальные шестнадцать дверей на умолчании этого band'а стоят рядом
   * с `xs`-кнопками, и менять их размер значило бы чинить одну строку и сломать тридцать шесть.
   */
  size?: 'xs' | 'sm';
  /**
   * `underline` — the dead twin of a header action (item 32: a door in a block's header is an
   * underlined word, never a framed button). It ignores `size`: header words are all `xs`.
   */
  variant?: 'secondary' | 'underline';
  className?: string;
  /**
   * Print the reason UNDER the door as well as in `title`. Off by default — the sixteen existing
   * doors stand in rows where a second line would push their neighbours; a screen that has the
   * room opts in. `title` stays either way, so a hover still reads it.
   */
  reasonVisible?: boolean;
  /**
   * Id записки, где хозяин печатает причину ОДИН раз на много дверей (O-57 r4; с O-63 — над
   * плитками последней генерации и над строками истории FABRIC RENDER). Едет в
   * `aria-describedby` кнопки: читалка называет причину у самой двери, клавиатура находит её у
   * записки, а на каждой плитке абзаца нет.
   */
  describedBy?: string;
}) {
  return (
    <span
      data-inert={reason}
      title={reason}
      className={cn(
        reasonVisible ? 'inline-flex flex-col items-start gap-0.5' : 'inline-flex',
        className,
      )}
    >
      {variant === 'underline' ? (
        <Button
          variant='underline'
          size='xs'
          className='text-labelColor hover:text-textColor'
          disabled
          aria-describedby={describedBy}
        >
          {label}
        </Button>
      ) : (
        <Button variant='secondary' size={size} disabled aria-describedby={describedBy}>
          {label}
        </Button>
      )}
      {reasonVisible && <Reason>{reason}</Reason>}
    </span>
  );
}

/**
 * ЦИКЛ ПОЧИНКИ СНЯТ РЕШЕНИЕМ ВЛАДЕЛЬЦА (S-15: «FIX функциональность выпиливаем полностью»).
 *
 * Что именно ушло: дверь `fix ▸`, галки-шортлист (S-14 — они были ЕЁ органом, R-20), полосы
 * «fix is running / fix is in», сравнение и «put it in». Что осталось ЖИВЫМ, и это не остаток:
 * поля провода `fix_targets` / `fix_slot_ids` ЖИВЫ В КОНТРАКТЕ и читаются историей у уже
 * замороженных строк, а `fix-markup.tsx` и `generation/fix-context.tsx` стоят на диске ради
 * импортов формы генерации.
 *
 * ⚠ ДОВОД «ИМИ СУЖАЕТ СЕБЯ ВЕКТОРНЫЙ ПРОГОН» УМЕР ВМЕСТЕ СО СВОЕЙ ПРИЧИНОЙ (H-1, круг 14):
 * платный `kind='vector'` снят с клиента целиком, и с круга 14 КАЖДЫЙ клиентский писатель шлёт
 * оба поля пустыми. Читателем осталась только история (`run-state.ts`) — см.
 * `history-fingerprint.ts` про то, как замороженные fix-прогоны читаются дальше.
 */

export type BenchSlotProps = {
  band: GetDesignBandResponse;
  /** Нужен векторному редактору: слой пишется на карточку, а не на слот. */
  techCardId: number;
  /** The wire address of this slot — a view key for a side, a minted id for a detail. */
  slotRef: DesignBenchSlotRef;
  /** The stored row, or null for a side that has never been touched. */
  slot: common_DesignBenchSlot | null;
  /** Human name — FRONT, or the detail's DISPLAYED name (which may carry a `(2)` suffix). */
  label: string;
  /** What stands there right now, optimistic value included. */
  picture: common_DesignPicture | null;
  /** The CAS token the next write must echo. 0 = the slot does not exist yet. */
  slotRev: number;
  detail?: boolean;
  /** In the sheet minimum — an empty one is red and the mint is unreachable. */
  required?: boolean;
  /**
   * ПОЧЕМУ ЭТА СТОРОНА ОБЯЗАТЕЛЬНА — СЛОВАМИ ТОГО ЭКРАНА, КОТОРЫЙ ОТКАЗЫВАЕТ.
   *
   * Плита стоит теперь на ДВУХ верстаках, и требование у них разное по существу: у флэтов его
   * предъявляет ЛИСТ (`SHEET_MIN_VIEWS`, перед и спина), у рендер-слотов — ПРОВАЙДЕР 3D, которому
   * без фронта нечего строить (`no_front_render`, отказ до денег). Одна зашитая фраза «the sheet
   * needs it» на рендер-слоте была бы неправдой про орган, который ничего не печатает.
   */
  requiredNote?: string;
  /**
   * ═══ ВЕКТОРНЫЙ РЕДАКТОР — ОРГАН ФЛЭТА, А НЕ ВСЯКОЙ ПЛИТЫ (J-25) ═══════════════════════════════
   *
   * `false` снимает угол `edit ▸` и не монтирует `VectorModal` вовсе. Умолчание `true` — флэтовый
   * верстак не передаёт ничего и работает как работал.
   *
   * ПОЧЕМУ РЕНДЕР-СЛОТУ ЭТОТ УГОЛ НЕ ДАЁТСЯ. Редактор пишет СЛОЙ ШТРИХОВ над плитой
   * (`design_edit_layer`) и живёт понятием «плоская правка чертежа»: его кисть, трассировка и
   * «save as picture» рассчитаны на линию по белому. Над цветной фотографией ткани он не отказ
   * даёт, а молча делает не то, — и это ровно тот вид двери, которую владелец просил не рисовать.
   * Правка рендера — предмет отдельного круга (J-13), и её место в просмотрщике, а не здесь.
   */
  editable?: boolean;
  /** A write for this slot is in flight or its refetch has not landed. */
  saving?: boolean;
  /** Pick mode is armed FOR THIS SLOT. Armed only by the tile picker since J-15. */
  picking?: boolean;
  /** Writers frozen — by prop, never by `<fieldset disabled>`, which mutes clicks and nothing else. */
  disabled?: boolean;
  shelfOrdinals: Map<number, number>;
  onPlaceMedia: (media: common_MediaFull) => void;
  onCancelPick: () => void;
  onUnmark: () => void;
  /**
   * Кадр этой плиты для ОБЩЕГО просмотрщика студии (`PictureGalleryProvider`). Раньше здесь стоял
   * `onOpenViewer?: () => void` и открывал просмотрщик ВЕРСТАКА — свой, со своим рядом, поэтому
   * листание упиралось в край верстака. Теперь плитка регистрируется в один ряд на всю полосу, и
   * «дальше» уводит в референсы и историю, как и просил владелец (круг 4, пункт 8).
   */
  galleryItem?: MediaViewerItem;
  /* ⚠ ПРОПА `onSplit` У ПЛИТЫ БОЛЬШЕ НЕТ (F-18). Он вёл к углу «разрезать на виды», а плита,
     стоящая в слоте, заведомо одновидовая: композит сервер в слот не пускает вовсе
     (`store/design/bench.go` → `composite_plate`). Дверь обещала рез тому, у кого резать нечего.
     Единственные два вызывающих (`bench.tsx`) сняты тем же движением; оставленный проп был бы
     API, которого никто не вызывает, и приглашением вернуть орган обратно. Вырезать деталь из
     плиты по-прежнему можно — это `onCrop`, другая дверь с другим исходом. */
  /** T49 · a picture was taken off this slot in this session: put it back (empty slot only). */
  undo?: { onClick: () => void; pending?: boolean };
  /** Details only. */
  onRename?: (name: string) => void;
  /** Details only. A filled slot is emptied first: the server deletes only an empty one. */
  onDelete?: () => Promise<unknown> | void;
  /**
   * Бледная пиктограмма изделия в ПУСТОМ кадре (techcard-ux-0925, D-22) — только у сторон, и у
   * каждой стороны СВОЯ: перед, спинка, левый и правый профиль (D-36). Деталь не сторона изделия,
   * и силуэт ей ничего не подсказывает. Готовый узел (`PictogramBackdrop` со `view` этого слота).
   */
  backdrop?: React.ReactNode;
  /**
   * Details only (82-INPUT-REDESIGN §5, owner 9): the views were drawn again after this detail —
   * `stale` with `keep` (stored on the server) · `discard` (the slot empties; the picture stays in
   * the history and the detail returns to the run row's `target ▾`). `onKeep` absent = no door.
   */
  stale?: { onKeep?: () => void; onDiscard: () => void } | null;
};

/**
 * ═══ ОДНА ЯЧЕЙКА ПОЛОСЫ FLAT SLOTS — форма макета (`slotCell`, `_core.js`), данные продукта ═══
 *
 * Плита стоит в ГОРИЗОНТАЛЬНОЙ ПОЛОСЕ из четырёх ячеек по 138px (`.pstrip` макета; до 2026-09-25
 * их было шесть — 3/4 сняты, D-18), и у ячейки два лица:
 *   · ЗАПОЛНЕННАЯ — сплошная чернильная рамка, кадр 1:1 без своей рамки, ПОДВАЛ (`.cap`) с именем
 *     стороны и звёздочкой обязательной; никакой полосы происхождения — она уехала в `title`
 *     подвала (`slotFootnote`), потому что макет её не рисует, а стереть факт нельзя;
 *   · ПУСТАЯ — ТА ЖЕ КОРОБКА (R2 п.24): пунктирная рамка, кадр 1:1, ТОТ ЖЕ подвал с именем
 *     стороны; внутри кадра — две половины, «from media» и «draw» (R2 п.16). Состояние
 *     показывается, а не рассказывается абзацем под полосой.
 *
 * ⚠ ЗАПОЛНИТЬ СЛОТ — ЭТО БИБЛИОТЕКА, ⌘V, БРОСОК ИЛИ РИСУНОК, а не «первый свободный флэт из пула»,
 * как в прототипе (`f:fill` там — названное упрощение, см. `steps/flat.md`). На проводе слот берёт
 * `picture_id` или `media_id` конкретной картинки; картинку полосы в слот кладёт пикер «— slot —»
 * под плиткой истории (`slot-picker.tsx`). Первые три жеста держит ОДИН орган — `MediaSlot`
 * админки; четвёртый — векторный редактор на чистой плате, и он пишет в ЭТОТ ЖЕ слот.
 *
 * ⚠ КЛИК ПО СТОЯЩЕЙ ПЛИТЕ НЕ СНИМАЕТ ЕЁ. Макет делает всю плиту кнопкой `f:take`; у продукта
 * поверхность плитки — закон углов `PictureTile` (владелец: «сделай везде одинаково … компонентом»):
 * поверхность открывает просмотрщик, снимает угол `✕`, правит угол `edit`. Снятие — запись с CAS
 * на сервер, и вешать её на голую поверхность, по которой промахиваются, значило бы платить
 * записью за каждый неточный клик. Строка под полосой называет ✕.
 */

/**
 * ═══ ПУСТАЯ ЯЧЕЙКА — ТА ЖЕ КОРОБКА, ЧТО ЗАПОЛНЕННАЯ (R2 п.24) ═══════════════════════════════════
 *
 * Владелец, дословно: «в FLAT SLOTS плейсхолдеры больше самих блоков тамбнейлов — сделай
 * одинакового размера». Раньше пустая ячейка была ОДНОЙ кнопкой ростом `minHeight: 138`, а
 * заполненная — рамкой с кадром 1:1 и подвалом под ним. Две разные разметки одной ячейки
 * расходились на высоту подвала, и лента стояла ступеньками.
 *
 * ТЕПЕРЬ РАЗМЕР НЕ «СОГЛАСОВАН», А ВЫВЕДЕН ИЗ ОДНОЙ РАЗМЕТКИ: рамка 1px, внутри неё кадр
 * `aspect-ratio: 1/1` (его ширина — ширина ячейки МИНУС рамка, ровно как у `PictureTile` в
 * заполненной ветке) и ОДИН И ТОТ ЖЕ подвал `SlotCap`. Совпадение проверяется измерением на
 * стенде, а не глазом: у обеих ветвей общий подвал и общая арифметика кадра.
 *
 * ═══ ДВЕ ПОЛОВИНЫ ОДНОЙ ПЛИТКИ (R2 п.16) ═══════════════════════════════════════════════════════
 *
 * Верх — слот медиа (клик в библиотеку, ⌘V, бросок файла, фотоглиф — всё внутри `MediaSlot`);
 * низ — «draw» в векторный редактор на чистой плате. Две двери В ОДНУ КОМНАТУ: обе кладут
 * картинку В ЭТОТ слот, и потому стоят на одной коробке, а не рядом с ней кнопками.
 *
 * ЛИНИЯ МЕЖДУ НИМИ ОДНА. Своей рамки у половин нет — рамку несёт коробка; иначе посередине встала
 * бы двойная линия из двух стыкующихся рамок (та же беда, которую в `8d29fd83` лечили заездом на
 * пиксель). Деление — строками грида, ИНЛАЙНОМ: стенд читает CSS готовой сборки, в котором
 * произвольного класса деления нет, а геометрия деления не должна зависеть от сканера классов.
 */
/**
 * ═══ ГЕОМЕТРИЯ ЯЧЕЙКИ — ОДНО НАПИСАНИЕ НА ВСЮ СТУДИЮ ═══════════════════════════════════════════
 *
 * Коробка ячейки FLAT SLOTS складывается из трёх слагаемых, и НИ ОДНО из них не число «на глаз»:
 * ширина ленты (`BENCH_CELL_PX`), кадр в этой ширине (`BENCH_FRAME_ASPECT`) и подвал `SlotCap`.
 * Замерено на стенде: 138 × 162 = 1px рамки + кадр 136 × 136 + подвал 24 + 1px рамки.
 *
 * ЭКСПОРТИРУЕТСЯ, ПОТОМУ ЧТО ЯЧЕЙКА ЕСТЬ НЕ ТОЛЬКО ЗДЕСЬ. Владелец (r2 п.25) велел ячейке
 * SOURCE PICTURE на шаге PATTERN быть «того же размера, что ячейки FLAT SLOTS»; повторить там
 * «138» и «1/1» руками значило бы завести вторую коробку, которая разъедется с этой молча — а
 * «одинакового размера» и есть ровно то утверждение, которое он проверяет глазами.
 * Ширина едет ИНЛАЙНОМ (`BENCH_CELL_STYLE`), а не классом: стенд читает CSS собранного бандла, в
 * котором произвольного класса, которого не было в дереве на момент сборки, не существует вовсе.
 */
export const BENCH_CELL_PX = 138;
export const BENCH_CELL_STYLE: React.CSSProperties = {
  width: BENCH_CELL_PX,
  flex: `0 0 ${BENCH_CELL_PX}px`,
};
export const BENCH_FRAME_ASPECT = '1/1';

/**
 * T31 + T61 · THE FLAT SLOTS CELL — 20% wider than the shared box (166px). FLAT SLOTS owns it, and
 * MATERIALS (owner T61: «блоки по аналогии с FLAT SLOTS») stands every cell in exactly this box, so
 * the two steps cannot drift apart: one number, read by both.
 */
export const FLAT_CELL_PX = Math.round(BENCH_CELL_PX * 1.2);
export const FLAT_CELL_STYLE: React.CSSProperties = {
  width: FLAT_CELL_PX,
  flex: `0 0 ${FLAT_CELL_PX}px`,
};

/*
 * ПУСТОГО КАДРА СВОЕЙ РУКОЙ ЭТОТ ФАЙЛ БОЛЬШЕ НЕ РИСУЕТ ВОВСЕ. Полосатая поверхность, квадрат с
 * нулевым минимумом (без него содержательная высота кнопки перебивала `aspect-ratio` — замерено,
 * 366 против 162), деление надвое и перо живут в `./core` (`core/two-half-slot.tsx`): тот же орган
 * стоит в INPUT — REFERENCES и во флэт-сторонах рендера, и второе его начертание разъехалось бы с
 * первым молча — так уже разъехалась кожа в волне r2. Последним своим кадром здесь была ячейка
 * минта детали: она рисовала предложение во всю ширину квадрата вместо двери и потому расходилась
 * с соседями по ленте на четыре замера сразу (разбор — в шапке `NewDetailCell`).
 */

/**
 * ПОДВАЛ ЯЧЕЙКИ — имя стороны и звёздочка обязательной. ОДИН на обе ветви (заполненную и пустую):
 * именно он держит обещание «одна коробка», и вторая его копия сломала бы её молча.
 *
 * ЭКСПОРТИРУЕТСЯ ПО ТОМУ ЖЕ ДОВОДУ, ЧТО И `BENCH_CELL_STYLE` выше: подвал — ТРЕТЬЕ слагаемое
 * высоты 162, и ячейка SOURCE PICTURE (r2 п.25) без него была бы квадратом, который владелец
 * отменил. Второй подвал «такой же на вид» разошёлся бы с этим на пиксель подписи.
 */
export function SlotCap({
  label,
  required,
  requiredNote,
  title,
  trailing,
  strong,
  quiet,
  wrap,
  chosen,
  rename,
}: {
  label: string;
  /**
   * T75 · THE NAME IS EDITED WHERE IT IS PRINTED (owner 07.10: «2 раза дублируется название детали
   * в карточке и в текстбоксе снизу — оставим только то что в карточке и эдит по клику»). A click on
   * the name turns it into a field of the same line height; Enter / blur saves, Esc cancels, an
   * empty field keeps the old name. `value` is the raw stored name (the printed `label` may carry a
   * disambiguating suffix).
   */
  rename?: { value: string; onCommit: (next: string) => void };
  required?: boolean;
  requiredNote?: string;
  title?: string;
  trailing?: React.ReactNode;
  /** Bold name: the selected cell of a selectable row (MATERIALS). */
  strong?: boolean;
  /** Grey name that goes ink on the hover of an enclosing `group` (selectable rows). */
  quiet?: boolean;
  /** The whole name on up to two lines instead of one truncated line (MATERIALS). */
  wrap?: boolean;
  /**
   * T61 · THE CHOSEN CELL of a selectable row (MATERIALS: what GENERATE will make). The cap goes
   * inverted — the app's own selected grammar (`Text variant='selected'`, the chosen chip) — so the
   * choice reads from across the screen, not only from a 2px frame.
   */
  chosen?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-baseline gap-1 border-t px-1.5 py-1',
        chosen
          ? 'border-textColor bg-textColor text-bgColor [&_button]:text-bgColor [&_button:hover]:text-bgColor'
          : 'border-hairline',
      )}
      title={title || undefined}
      data-bench-cap={label}
    >
      {rename ? (
        <CapName label={label} rename={rename} />
      ) : (
        <Text
          size='micro'
          variant={chosen ? 'selected' : 'uppercase'}
          tracking='label'
          component='span'
          className={cn(
            wrap ? 'line-clamp-2 min-w-0 flex-1 break-words' : 'min-w-0 truncate',
            strong && 'font-bold',
            quiet && !strong && !chosen && 'text-labelColor group-hover:text-textColor',
          )}
        >
          {label}
        </Text>
      )}
      {required && (
        <Text size='micro' component='span' className='text-error' title={requiredNote}>
          *
        </Text>
      )}
      {trailing}
    </div>
  );
}

/**
 * T75 · THE CAP'S NAME, RENAMEABLE IN PLACE. At rest it is the printed name with a text cursor and
 * an underline on hover (`title='rename'`); a click swaps it for a bare input in the same type and
 * line, so the cap does not grow. Only the name is the target: the cap's `undo` and pills beside it
 * stay their own buttons.
 */
export function CapName({
  label,
  rename,
  muted = false,
}: {
  label: string;
  rename: { value: string; onCommit: (next: string) => void };
  /** M15: a name the model gave (`made_by_model`) is grey until a person renames it. */
  muted?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rename.value);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Esc and Enter both end the edit; the blur that follows must not commit a second time.
  const done = useRef(false);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing) {
      if (refocus.current) buttonRef.current?.focus();
      refocus.current = false;
      return;
    }
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const close = (commit: boolean, focusBack = false) => {
    if (done.current) return;
    done.current = true;
    refocus.current = focusBack;
    const next = draft.trim();
    if (commit && next && next !== rename.value) rename.onCommit(next);
    setEditing(false);
  };

  if (editing)
    return (
      <input
        ref={inputRef}
        data-detail-rename=''
        aria-label={`rename ${label}`}
        value={draft}
        maxLength={120}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => close(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            close(true, true);
          } else if (e.key === 'Escape') {
            // The studio listens for Esc (pick mode, viewers): this one belongs to the field.
            e.preventDefault();
            e.stopPropagation();
            close(false, true);
          }
        }}
        className='m-0 h-[1lh] min-w-0 flex-1 border-0 bg-transparent p-0 text-micro uppercase tracking-label text-textColor underline decoration-textColor underline-offset-2 outline-none'
      />
    );

  return (
    <button
      ref={buttonRef}
      type='button'
      data-detail-name={label}
      title='rename'
      aria-label={`rename detail ${label}`}
      onClick={() => {
        done.current = false;
        setDraft(rename.value);
        setEditing(true);
      }}
      className={cn(
        'min-w-0 cursor-text truncate text-left text-micro uppercase tracking-label decoration-labelColor underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none',
        muted ? 'text-labelColor' : 'text-textColor',
      )}
    >
      {label}
    </button>
  );
}

/**
 * T49 · THE QUIET `undo` OF A REMOVAL (owner item 49): one underlined word on an empty slot whose
 * picture was taken off in this session. The write is the menu's own (`SetDesignBenchSlot` with
 * the remembered picture, at the slot's current revision) — see `useRemovalUndo`.
 */
export function UndoRemoval({
  label,
  pending,
  onClick,
  className,
}: {
  label: string;
  pending?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type='button'
      data-undo-removal={label}
      aria-label={`undo — put the removed picture back into ${label}`}
      title='undo — put the removed picture back'
      disabled={pending}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'cursor-pointer bg-bgColor text-nano uppercase tracking-label text-labelColor underline hover:text-textColor disabled:cursor-wait focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor',
        className,
      )}
    >
      {pending ? 'undo…' : 'undo'}
    </button>
  );
}

/**
 * T49 · REMEMBER A REMOVAL, AND PUT IT BACK. `remember` is called by the ✕ writers on success;
 * `undoFor(ref)` answers the slot's undo (or null), and its click re-places the same picture with
 * `SetDesignBenchSlot` at `currentRev`. Success or refusal, the undo is spent: a refusal (the slot
 * was filled meanwhile, the picture was deleted…) is said by the write seam's snackbar.
 */
export function useRemovalUndo(techCardId: number) {
  const writes = useDesignWrites(techCardId);
  const { band } = useDesignBand(techCardId);
  const removalAt = useRemovals();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const remember = (
    ref: DesignBenchSlotRef,
    kind: Removal['kind'],
    side: string,
    pictureId: number,
  ) =>
    rememberRemoval({
      card: techCardId,
      key: slotRefKey(ref),
      kind,
      ref,
      side,
      colorwayId: ref.colorwayId ?? 0,
      pictureId,
    });
  const undoFor = (ref: DesignBenchSlotRef, currentRev: number) => {
    const key = slotRefKey(ref);
    const removal = removalAt(techCardId, key);
    if (!removal) return undefined;
    /* The picture already stands in another slot per the band (marked from the workbench, moved
       by an edit-chain undo): putting it back here is refused `picture_already_in_slot`. */
    if ((band.bench ?? []).some((row) => (row.pictureId ?? 0) === removal.pictureId)) {
      return undefined;
    }
    return {
      pending: pendingKey === key,
      onClick: () => {
        if (pendingKey) return;
        setPendingKey(key);
        writes.setBenchSlot.mutate(
          { slot: removal.ref, pictureId: removal.pictureId, expectedSlotRev: currentRev },
          {
            onSettled: () => {
              forgetRemoval(techCardId, key);
              setPendingKey(null);
            },
          },
        );
      },
    };
  };
  return { remember, undoFor };
}

/**
 * ПУСТАЯ ЯЧЕЙКА — коробка, две двери, подвал. Макетный `slotCell` в пустом состоянии.
 *
 * ⚠ САМА ПЛИТКА БОЛЬШЕ НЕ НАЧЕРЧЕНА ЗДЕСЬ. До r3 этот файл рисовал две половины СВОЕЙ разметкой,
 * а `references-section.tsx` и `render/side-row.tsx` — своими; три написания одной плитки в волне
 * r2 уже разъехались на пиксель. Теперь коробка, деление надвое, перо и слово состояния приходят
 * из `core/two-half-slot.tsx`, а этот файл заявляет ТОЛЬКО то, чем ячейка верстака отличается:
 * квадрат по своей ширине (`BENCH_FRAME_ASPECT`), подвал с именем стороны и лицо верхней половины
 * `from media` — имя стороны уже напечатано в подвале, и `+ front` повторял бы его вплотную.
 */
function EmptyCell({
  label,
  required,
  requiredNote,
  purpose,
  disabled,
  picking,
  proposed,
  backdrop,
  mediaLabel = 'from media',
  onPlaceMedia,
  onDraw,
  undo,
  rename,
  corner,
}: {
  label: string;
  required?: boolean;
  requiredNote?: string;
  purpose: string;
  /** T75 · details: the cap's name renames in place. */
  rename?: { value: string; onCommit: (next: string) => void };
  /** T75 · details: the frame's top-right ✕ that deletes the detail itself. */
  corner?: React.ReactNode;
  /** T49 · the quiet `undo` of the last removal from this slot, on the cap's right. */
  undo?: React.ReactNode;
  disabled?: boolean;
  picking?: boolean;
  /**
   * ═══ ДЕТАЛЬ, КОТОРУЮ ПРЕДЛОЖИЛ ЧЕРНОВИК, И ЧЕЛОВЕК ЕЁ ЕЩЁ НЕ ТРОГАЛ (T14, D-09/D-07') ═══════
   *
   * Владелец: «генерация в MOODBOARD … создавала пустые DETAILS с подписями … они также должны быть
   * синими с обводкой до принятия пользователем». Синий в этой админке — «в полёте, нужен человек»
   * (тот же тон, что у пометки «drafted» и баннера «draft was found»), поэтому рамка ячейки —
   * `warning`, а в подвале — пилюля `proposed` словом: цвет состояние в одиночку не несёт.
   *
   * ⚠ РАМКА — СОБСТВЕННАЯ ГРАНИЦА КОРОБКИ, А НЕ `ring-1`. Кольцо рисуется СНАРУЖИ коробки, а лента
   * деталей — `overflow-x-auto` без полей сверху и слева: верхняя и левая черта кольца срезались бы
   * краем ленты, и первая ячейка стояла бы в синей скобке без двух сторон. Своя граница коробки
   * (сплошная, `border-warning`) — та же синяя обводка, и её нечем срезать.
   */
  proposed?: boolean;
  /** Бледная пиктограмма изделия на полосах кадра (D-22) — у сторон. */
  backdrop?: React.ReactNode;
  /**
   * Лицо ВЕРХНЕЙ половины. Умолчание `from media` — правило подвала: у стороны имя уже напечатано
   * под кадром, и `+ front` повторял бы его в двух сантиметрах. У ЯЧЕЙКИ МИНТА имени в подвале
   * ещё нет вовсе, поэтому она и просит здесь другое слово (`+ detail`) — это единственное, чем
   * её дверь отличается от двери стороны, и потому это проп, а не вторая ячейка.
   */
  mediaLabel?: string;
  onPlaceMedia: (media: common_MediaFull) => void;
  /** Есть — у ячейки вторая половина «draw». Нет — кадр целиком под слот медиа. */
  onDraw?: () => void;
}) {
  return (
    <PlaceOrDrawCell
      data-bench-empty={label}
      /* Обе половины подписаны одинаково на всех четырёх ячейках («from media» / «draw»), и на слух
         они неразличимы. Имя стороны даёт группа — оно же напечатано в подвале. */
      role='group'
      ariaLabel={`${label} — empty slot`}
      label={label}
      mediaLabel={mediaLabel}
      showGestures
      aspect={BENCH_FRAME_ASPECT}
      purpose={purpose}
      onSelect={onPlaceMedia}
      onDraw={disabled ? undefined : onDraw}
      drawAriaLabel={`draw ${label}`}
      /* ВЫПУЩЕННАЯ КАРТОЧКА: дверей нет, а коробка и подвал остаются — иначе лента вставала бы
         ступеньками ровно там, где карточку уже нельзя править. */
      instead={
        disabled ? (
          <Text
            size='micro'
            variant='label'
            tracking='label'
            component='span'
            className={placeholderClass({ part: 'plate' })}
          >
            empty
          </Text>
        ) : undefined
      }
      backdrop={backdrop}
      corner={disabled ? undefined : corner}
      className={cn(picking && 'border-textColor', proposed && 'border-solid border-warning')}
      cap={
        <SlotCap
          label={label}
          rename={disabled ? undefined : rename}
          required={required}
          requiredNote={requiredNote}
          trailing={
            proposed || undo ? (
              <span className='ml-auto flex items-baseline gap-1'>
                {proposed ? (
                  <Pill
                    tone='attention'
                    data-proposed-pill=''
                    className='leading-none'
                    title='the construction draft proposed this detail'
                  >
                    proposed
                  </Pill>
                ) : null}
                {undo}
              </span>
            ) : undefined
          }
        />
      }
    />
  );
}

/**
 * T75 · WHAT POINTS AT A DETAIL SLOT — runs that asked for its output (`params.detail_slot_ids`) and
 * references labelled with it (`detail_slot_id`). Null when nothing does: then the detail is only a
 * name, and the ✕ deletes it without a question.
 */
export function detailHistory(band: GetDesignBandResponse, slotId: number): string | null {
  const runs = (band.runs ?? []).filter((r) =>
    (r.params?.detailSlotIds ?? []).includes(slotId),
  ).length;
  const refs = (band.references ?? []).filter((r) => (r.detailSlotId ?? 0) === slotId).length;
  const parts = [
    runs ? `${runs} run${runs === 1 ? '' : 's'}` : '',
    refs ? `${refs} reference${refs === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : null;
}

export function BenchSlot(props: BenchSlotProps) {
  const [vectorOpen, setVectorOpen] = useState(false);
  const {
    band,
    techCardId,
    slotRef,
    slot,
    label,
    picture,
    slotRev,
    detail,
    required,
    requiredNote = 'the sheet needs it',
    editable = true,
    saving,
    picking,
    disabled,
    shelfOrdinals,
    onPlaceMedia,
    onCancelPick,
    onUnmark,
    galleryItem,
    onRename,
    onDelete,
    backdrop,
    undo,
    stale: staleDoor,
  } = props;

  const provenance = picture ? slotProvenance({ picture }) : null;
  const url = pictureUrl(picture);

  /**
   * «PROPOSED» — ПУСТОЙ слот детали, заведённый черновиком и ещё не принятый (T14). Принятие —
   * ЛЮБОЕ касание самого слота: положить картинку, открыть перо, переименовать, снести (D-09:
   * «отклонить = существующая дверь удаления»). Заполненный слот пометку не рисует: картинка в нём
   * уже ответ человека или прогона.
   */
  const drafted = useDrafted();
  const slotId = slot?.id ?? 0;
  const proposed = !!detail && slotId > 0 && !(url && picture) && drafted.slotProposed(slotId);
  const accept = () => {
    if (slotId > 0 && drafted.slotProposed(slotId)) drafted.acceptSlot(slotId);
  };

  /**
   * A DRAWING SITS OVER THIS PLATE — and the sentence it deserves depends on where the plate came
   * from. Both branches read the same fact (there is an edit layer whose base is this media, at a
   * revision the plate does not contain) and they are mutually exclusive by construction:
   *
   *   the plate IS a flattening (`layerRev > 0`) and the layer has moved past it → it has gone
   *     STALE: the picture is an older rasterisation of a drawing that has since changed.
   *   the plate was never flattened (`layerRev === 0`) → nothing is stale; the marks are data, not
   *     ink. A run, the fabric render, the printed sheet and a minted version read the PICTURE —
   *     for them the marks do not exist until `edit → save as picture` runs them through the
   *     canvas.
   */
  const layerRev = liveLayerRev(band.layers, picture?.media?.id);
  const layerOverPlate = provenance && typeof layerRev === 'number';

  const stale =
    layerOverPlate && provenance.layerRev > 0 && layerRev! > provenance.layerRev
      ? 'the edit layer has moved on — this picture is an older flattening'
      : null;

  const unflattened =
    layerOverPlate && provenance.layerRev === 0
      ? 'edit marks sit on a layer over this plate — a run reads the plate alone until «save as picture» presses them in'
      : null;

  /* T75 · «from mixed input» is no longer printed under the cell (owner 07.10: «не нужный текст
     вообще убрать»); the fact rides in the cap's hover title with the rest of the provenance. */
  const mixedNote = provenance ? mixedInputNote(provenance) : null;
  const footnote = picture
    ? [slotFootnote(band, picture, shelfOrdinals), mixedNote].filter(Boolean).join(' · ')
    : '';

  /* T75 · THE NAME LIVES IN THE CAP ONLY — click to rename, no second field under the cell. */
  const rename =
    detail && onRename && !disabled
      ? {
          value: (slot?.detailName ?? '').trim(),
          onCommit: (next: string) => {
            accept();
            onRename(next);
          },
        }
      : undefined;

  /* T75 · DELETING THE DETAIL MOVED INTO THE CELL: the empty cell's top-right ✕ deletes the slot
     itself. There is no write that re-creates an EMPTY detail slot (a mint needs a picture), so an
     `undo` cannot be offered; the question is asked only when something points at the detail —
     runs that asked for it or references labelled with it. Otherwise the ✕ deletes at once. */
  const [askDelete, setAskDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const history = detail && slotId > 0 ? detailHistory(band, slotId) : null;
  const runDelete = () => {
    if (!onDelete || deleting) return;
    setAskDelete(false);
    setDeleting(true);
    removeThenSettle(onDelete, accept)
      .catch(() => {
        // The refusal is said by the mutation's seam; the slot stays.
      })
      .finally(() => setDeleting(false));
  };
  const deleteCorner =
    detail && onDelete && !disabled && !proposed ? (
      deleting ? (
        <Button
          type='button'
          data-detail-delete={label}
          aria-label={`deleting detail ${label}`}
          aria-busy
          disabled
          className={cn('z-20 py-0.5 leading-none', TILE_CORNER, 'opacity-100')}
        >
          …
        </Button>
      ) : (
        <Close
          size='sm'
          data-detail-delete={label}
          aria-label={`delete detail ${label}`}
          title={`delete detail «${label}»`}
          disabled={saving}
          onClick={(e: React.MouseEvent) => {
            e.stopPropagation();
            if (history) setAskDelete(true);
            else runDelete();
          }}
          className={cn('z-20', TILE_QUIET)}
        />
      )
    ) : undefined;

  /* THE EDIT PROPAGATES, AND WALKS BACK (04.10, owner item 28, T28): the editor over a filled slot
     overwrites its picture (the server moves this slot onto the edit, and the bench above draws the
     edit in the original's place), and `undo` / `redo` step the chain in one server write that
     moves this slot too (`edit-chain.ts`). The editor reads the overwrite's limits off the row the
     picture is filed in. */
  const chainRow = picture ? rowOfPicture(band, picture) : [];
  const chainDoors = useEditChainDoors({
    techCardId,
    picture,
    handle: label,
    disabled: !!disabled || !editable || saving,
  });

  return (
    // `group` is load-bearing: the quiet organs of the plate (the corner buttons of `PictureTile`)
    // reveal on hover of the whole cell, not of the frame alone.
    <div className='group flex h-full min-w-0 flex-col gap-1' data-bench-slot={label}>
      {url && picture ? (
        /* ═══ ЗАПОЛНЕННАЯ — рамка на ЯЧЕЙКЕ, кадр без своей (`border-0`), подвал под кадром ═══ */
        <div
          className={cn(
            'flex min-w-0 flex-col overflow-hidden border',
            picking ? 'border-2 border-textColor' : 'border-textColor',
          )}
        >
          {/* Углы — закон примитива (`PictureTile`): ✕ очищает слот, edit открывает векторный
              редактор, zoom — общий просмотрщик студии. `contain`, не `cover`: плита — ЧЕРТЁЖ, и
              кроп съедает контур изделия, ради которого лист и печатают. Угла `split` у плиты
              нет (F-18): композит в слот не встаёт вовсе, сервер отвечает `composite_plate`. */}
          <PictureTile
            url={url}
            alt={label}
            aspect='1/1'
            fit='contain'
            className='border-0'
            gallery={galleryItem}
            onRemove={
              !disabled
                ? {
                    onClick: onUnmark,
                    ariaLabel: `unmark ${label}`,
                    title: 'unmark — take this plate off the slot; it stays in the history',
                    disabled: saving,
                  }
                : undefined
            }
            onEdit={
              !disabled && editable
                ? {
                    onClick: () => setVectorOpen(true),
                    ariaLabel: `edit ${label} — draw over the plate`,
                  }
                : undefined
            }
            onUndo={chainDoors.onUndo}
            onRedo={chainDoors.onRedo}
          />
          {/* ПОДВАЛ — имя стороны и звёздочка; происхождение плиты (`AI · run 5 · a`) уехало в
              `title`: макет его не печатает, а факт остаётся в одном наведении. Тот же орган, что
              у пустой ветки, — этим и держится «одна коробка». */}
          <SlotCap
            label={label}
            rename={rename}
            required={required}
            requiredNote={requiredNote}
            title={footnote}
            trailing={
              saving ? (
                <Text size='nano' variant='label' component='span' className='ml-auto uppercase'>
                  saving…
                </Text>
              ) : null
            }
          />
        </div>
      ) : (
        <EmptyCell
          label={label}
          required={required}
          requiredNote={requiredNote}
          purpose={`design bench · ${label}`}
          disabled={disabled}
          picking={picking}
          proposed={proposed}
          backdrop={backdrop}
          rename={rename}
          corner={deleteCorner}
          undo={
            undo && !disabled ? (
              <UndoRemoval label={label} pending={undo.pending} onClick={undo.onClick} />
            ) : undefined
          }
          onPlaceMedia={(media) => {
            accept();
            onPlaceMedia(media);
          }}
          /* НИЖНЯЯ ПОЛОВИНА ПИШЕТ В ЭТОТ ЖЕ СЛОТ: редактор получает `slotRef` и `slotRev` ячейки,
             то есть `kind:'flat'`, `colorwayId: 0`, адрес одним членом oneof и живой CAS-токен.
             Там, где редактора нет по существу (`editable={false}` — рендер-слоты), нет и
             половины: дверь, которая молча делает не то, хуже отсутствующей. */
          onDraw={
            !disabled && editable
              ? () => {
                  accept();
                  setVectorOpen(true);
                }
              : undefined
          }
        />
      )}

      {/* ⚠ ВЕТКА `picking` ОСТАВЛЕНА, НО ВЗВЕСТИ ЕЁ БОЛЬШЕ НЕЧЕМ (J-15): `pick.start` звали ровно три
          двери, все три сняты. Пикер плитки режим НЕ взводит — он пишет в слот напрямую. Ветка
          сохранена вместе с самим `PickModeProvider` (он же владеет Esc) как названный след. */}
      {!disabled && picking && (
        <div>
          <button
            type='button'
            onClick={onCancelPick}
            className='cursor-pointer underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor'
          >
            <Text size='nano' variant='label' component='span'>
              choosing — click a picture in the band · cancel
            </Text>
          </button>
        </div>
      )}

      {/* ДВЕРЬ СЛОТА ДЕТАЛИ — видна всегда, тихая, под именем (moodboard-flats-1003, T05 + T10).
          Предложенный пустой слот отвечает здесь же `keep` / `dismiss`; принятый — `remove` в два
          шага. Другой глагол, чем ✕ плиты: крестик очищает слот, эта дверь сносит сам слот. */}
      {detail && staleDoor && url && picture && (
        <StaleDetailDoor label={label} disabled={disabled || saving} door={staleDoor} />
      )}
      {/* T75 · only the PROPOSED detail keeps a line under the cell (`keep` / `dismiss`); an accepted
          one is deleted by the ✕ in its empty frame, and its name is renamed in the cap. */}
      {!disabled && detail && onDelete && proposed && (
        <DetailSlotDoor
          label={label}
          proposed={proposed}
          filled={!!(url && picture)}
          busy={saving}
          onKeep={accept}
          onRemove={() => removeThenSettle(onDelete, accept)}
        />
      )}

      {/* Векторный редактор монтируется у плиты, дверь — угол `edit` справа снизу. `editable`
          снимает и дверь, и МОНТАЖ: модалка держит своё состояние холста и подписки на клавиши.
          ⚠ У ПУСТОГО СЛОТА ОН ТОЖЕ ЖИВЁТ, но только пока открыт: `base={null}` — заявленный режим
          «рисунок с нуля» (слой с `base_media_id = 0`), а `slot` тот же, поэтому сплющенная
          картинка встаёт РОВНО В ЭТУ ячейку. Держать его смонтированным под закрытой дверью
          значило бы отбирать оконные клавиши у страницы. */}
      {!disabled && editable && picture && (picture.id ?? 0) > 0 && vectorOpen ? (
        <WorkbenchEditor
          band={band}
          techCardId={techCardId}
          picture={picture}
          siblings={chainRow}
          slot={{ ref: slotRef, label, slotRev }}
          slotLabel={label}
          slotOf={() => label}
          disabled={disabled}
          onOpenChange={setVectorOpen}
        />
      ) : (
        !disabled &&
        editable &&
        (picture || vectorOpen) && (
          <VectorModal
            open={vectorOpen}
            onOpenChange={setVectorOpen}
            techCardId={techCardId}
            band={band}
            base={picture ?? null}
            slot={{ ref: slotRef, label, slotRev }}
            disabled={disabled}
          />
        )
      )}

      {history && (
        <AskModal
          open={askDelete}
          title='delete detail'
          sentence={
            <>
              «{label}» is named by {history}. Deleting the detail unhooks them from it.
            </>
          }
          verb='delete detail'
          onDo={runDelete}
          onClose={() => setAskDelete(false)}
        />
      )}

      {/* Оговорки — только когда они есть: в покое под ячейкой ничего не стоит (макет). */}
      {stale && (
        <Text size='nano' component='span' className='text-warning'>
          {stale}
        </Text>
      )}
      {unflattened && (
        <Text size='nano' variant='label' component='span'>
          {unflattened}
        </Text>
      )}
    </div>
  );
}

/**
 * ═══ ЯЧЕЙКА СНЯТОГО ВИДА — ПЛИТА 3/4, У КОТОРОЙ ОСТАЛАСЬ ОДНА ДВЕРЬ (D-18', Codex B-08) ═══════
 *
 * Владелец снял 3/4 «вообще везде», а на карточках беты и прода такие плиты уже стоят. Спрятать их
 * значило бы оставить на верстаке то, что уходит в прогоны и на лист, без единого способа это
 * увидеть и снять; вернуть им полную ячейку — снова предложить вид, которого больше нет. Поэтому
 * здесь ровно одна дверь — `✕` (unmark), — и просмотр по клику: смотреть можно, чинить нельзя.
 *
 * ЧЕГО ЗДЕСЬ НЕТ НАМЕРЕННО: пера (`edit`), двух половин пустой ячейки, чипа в VIEWS, GENERATE.
 * Снятая плита уходит из ряда целиком — пустой слот 3/4 не рисуется (`readBench` его и не отдаёт),
 * поэтому пустой ветки у ячейки нет: вызывающий не монтирует её без картинки.
 *
 * Та же коробка, что у стороны (рамка, кадр 1:1, подвал `SlotCap`), только кадр приглушён (`dim`):
 * снятый вид читается как «уже не в работе» и глазами, и словом «(legacy)» в подписи — цвет
 * состояние в одиночку не несёт.
 */
export function LegacySlotCell({
  label,
  picture,
  footnote,
  saving,
  disabled,
  onUnmark,
  galleryItem,
}: {
  label: string;
  picture: common_DesignPicture;
  /** Происхождение плиты — в `title` подвала, как у стороны. */
  footnote?: string;
  saving?: boolean;
  disabled?: boolean;
  onUnmark: () => void;
  galleryItem?: MediaViewerItem;
}) {
  return (
    <div
      className='group flex h-full min-w-0 flex-col gap-1'
      data-bench-slot={label}
      data-bench-legacy={label}
    >
      <div className='flex min-w-0 flex-col overflow-hidden border border-borderColor'>
        <PictureTile
          url={pictureUrl(picture)}
          alt={label}
          aspect={BENCH_FRAME_ASPECT}
          fit='contain'
          className='border-0'
          dim
          gallery={galleryItem}
          onRemove={
            !disabled
              ? {
                  onClick: onUnmark,
                  ariaLabel: `unmark ${label}`,
                  title:
                    'unmark — take this plate off the retired 3/4 slot; it stays in the history',
                  disabled: saving,
                }
              : undefined
          }
        />
        <SlotCap
          label={label}
          title={footnote}
          trailing={
            saving ? (
              <Text size='nano' variant='label' component='span' className='ml-auto uppercase'>
                saving…
              </Text>
            ) : null
          }
        />
      </div>
    </div>
  );
}

/** Тихая текстовая кнопка двери: тот же микро-капс и тот же фокус, что у соседних органов. */
const DOOR_QUIET =
  'cursor-pointer whitespace-nowrap text-micro uppercase leading-none tracking-label text-labelColor transition-colors hover:text-textColor disabled:cursor-default disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor motion-reduce:transition-none';

/** Взведённый сброс гаснет сам: забытое «remove?» не должно ждать случайного щелчка. */
const DOOR_ARM_MS = 4000;

/**
 * СНАЧАЛА СНОС, ПОТОМ ЖУРНАЛ (03.10, gate FX5). Запись черновика о предложенном слоте закрывается
 * (`drafted.acceptSlot`) только после того, как сервер снёс слот: отказ сноса оставляет слот
 * предложенным, и дверь снова говорит `keep` / `dismiss`, а не `remove` принятого слота.
 */
export function removeThenSettle(
  remove: () => Promise<unknown> | void,
  settle: () => void,
): Promise<unknown> {
  return Promise.resolve()
    .then(remove)
    .then((result) => {
      settle();
      return result;
    });
}

/**
 * ═══ ДВЕРЬ СЛОТА ДЕТАЛИ (moodboard-flats-1003, T05 + T10) ═══════════════════════════════════════
 *
 * Владелец: «в FLAT SLOTS proposed DETAILS нельзя законфирмить никак» и «не понятно как удалять
 * детейл, кнопка REMOVE SLOT появляется только на ховер». Одна строка под именем, видна ВСЕГДА:
 *
 *   предложенный пустой слот → `keep` (принять запись журнала, `drafted.acceptSlot`) · `dismiss`
 *     (снести пустой слот сразу: его заводил черновик, и терять в нём нечего, кроме имени);
 *   принятый слот → `remove`, ВТОРЫМ шагом `remove? yes · no`. Взвод гаснет по Esc, по щелчку
 *     мимо строки и сам через `DOOR_ARM_MS`; фокус при взводе встаёт на `no`, чтобы двойной
 *     Enter не сносил слот.
 *
 * ⚠ СЕРВЕР СНОСИТ ТОЛЬКО ПУСТОЙ СЛОТ (`slot_filled`). До волны кнопка на заполненном слоте
 * упиралась в отказ. Теперь вопрос называет картинку (`remove + picture?`), а `onRemove`
 * вызывающего сначала снимает плиту со слота (она остаётся в истории), потом сносит слот.
 *
 * Отказ записи говорит шов мутации; дверь лишь возвращается в покой.
 */
export function DetailSlotDoor({
  label,
  proposed,
  filled,
  busy,
  onKeep,
  onRemove,
}: {
  label: string;
  proposed: boolean;
  filled: boolean;
  busy?: boolean;
  onKeep: () => void;
  onRemove: () => Promise<unknown> | void;
}) {
  const [phase, setPhase] = useState<'rest' | 'armed' | 'removing'>('rest');
  const rowRef = useRef<HTMLDivElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (phase === 'armed') {
      noRef.current?.focus();
      const t = window.setTimeout(() => setPhase('rest'), DOOR_ARM_MS);
      // Щелчок мимо строки гасит взвод. Не `onBlur`: Safari не фокусирует кнопку по щелчку, и
      // уход фокуса с `no` снял бы `yes` раньше, чем щелчок до него дойдёт.
      const away = (e: PointerEvent) => {
        if (!rowRef.current?.contains(e.target as Node)) setPhase('rest');
      };
      document.addEventListener('pointerdown', away, true);
      return () => {
        window.clearTimeout(t);
        document.removeEventListener('pointerdown', away, true);
      };
    }
    if (phase === 'rest' && refocus.current) {
      refocus.current = false;
      removeRef.current?.focus();
    }
    return undefined;
  }, [phase]);

  const disarm = (focusBack: boolean) => {
    refocus.current = focusBack;
    setPhase('rest');
  };

  const run = () => {
    setPhase('removing');
    Promise.resolve()
      .then(onRemove)
      .catch(() => {
        // Отказ уже сказан мутацией; слот на месте — дверь снова в покое.
        setPhase('rest');
      });
  };

  return (
    <div
      ref={rowRef}
      data-detail-door={phase === 'rest' ? (proposed ? 'proposed' : 'rest') : phase}
      className='flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1.5'
      onKeyDown={(e) => {
        if (phase === 'armed' && e.key === 'Escape') {
          e.stopPropagation();
          disarm(true);
        }
      }}
    >
      {phase === 'removing' ? (
        <Text size='micro' variant='label' component='span' className='uppercase leading-none'>
          removing…
        </Text>
      ) : phase === 'armed' ? (
        <>
          <Text
            size='micro'
            variant='label'
            component='span'
            className='uppercase leading-none tracking-label'
          >
            {filled ? 'remove + picture?' : 'remove?'}
          </Text>
          <span className='inline-flex items-center gap-2'>
            <button
              type='button'
              data-detail-door-confirm=''
              aria-label={`remove ${label}`}
              title={filled ? 'the picture leaves the slot and stays in the history' : undefined}
              className={cn(DOOR_QUIET, 'text-error hover:text-error hover:underline')}
              onClick={run}
            >
              yes
            </button>
            <button
              ref={noRef}
              type='button'
              data-detail-door-cancel=''
              aria-label={`keep ${label}`}
              className={DOOR_QUIET}
              onClick={() => disarm(true)}
            >
              no
            </button>
          </span>
        </>
      ) : proposed ? (
        <>
          <button
            type='button'
            data-detail-door-keep=''
            aria-label={`keep proposed detail ${label}`}
            className='inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap border border-warning px-[7px] py-px text-micro uppercase leading-none tracking-pill text-warning transition-colors hover:bg-warning hover:text-bgColor focus-visible:bg-warning focus-visible:text-bgColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-textColor motion-reduce:transition-none'
            onClick={onKeep}
          >
            keep
          </button>
          <button
            type='button'
            data-detail-door-dismiss=''
            aria-label={`dismiss proposed detail ${label}`}
            disabled={busy}
            className={DOOR_QUIET}
            onClick={run}
          >
            dismiss
          </button>
        </>
      ) : (
        <button
          ref={removeRef}
          type='button'
          data-detail-door-remove=''
          aria-label={`remove detail slot ${label}`}
          disabled={busy}
          className={DOOR_QUIET}
          onClick={() => setPhase('armed')}
        >
          remove
        </button>
      )}
    </div>
  );
}

/**
 * ═══ STALE · KEEP · DISCARD (82-INPUT-REDESIGN §5) ═══════════════════════════════════════════════
 * One line above the detail door: the blue `stale` pill (mid-flight, needs a human) and two quiet
 * words. A read-only card shows the pill alone.
 */
export function StaleDetailDoor({
  label,
  disabled,
  door,
}: {
  label: string;
  disabled?: boolean;
  door: { onKeep?: () => void; onDiscard: () => void };
}) {
  return (
    <div data-detail-stale='' className='flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1.5'>
      <span title='the views were drawn again after this detail'>
        <Pill tone='attention'>stale</Pill>
      </span>
      {!disabled && door.onKeep && (
        <button
          type='button'
          data-detail-stale-keep=''
          aria-label={`keep stale detail ${label}`}
          title='it still agrees with the views — keep it'
          className={DOOR_QUIET}
          onClick={door.onKeep}
        >
          keep
        </button>
      )}
      {!disabled && (
        <button
          type='button'
          data-detail-stale-discard=''
          aria-label={`discard stale detail ${label}`}
          title='empty the slot — the picture stays in the history, the detail can be drawn again'
          className={DOOR_QUIET}
          onClick={door.onDiscard}
        >
          discard
        </button>
      )}
    </div>
  );
}

/** Адрес картинки библиотеки — теми же двумя ступенями, что `pictureUrl` берёт у плиты. */
function mediaUrl(media: common_MediaFull): string {
  const m = media.media;
  return m?.thumbnail?.mediaUrl || m?.fullSize?.mediaUrl || '';
}

/** ЧТО УЖЕ ВЫБРАНО, НО ЕЩЁ НЕ НАЗВАНО — ровно два происхождения, и оба ведут в один минт. */
type HeldPicture =
  /** Файл библиотеки: минтит `RegisterDesignUpload` — он заводит пачку И ставит плиту одной транзакцией. */
  | { from: 'media'; media: common_MediaFull; url: string }
  /** Рисунок: `flattenLayer` УЖЕ положил его в полосу картинкой, минту остаётся адрес. */
  | { from: 'picture'; pictureId: number; url: string };

/**
 * ═══ ЯЧЕЙКА, КОТОРАЯ ЗАВОДИТ ДЕТАЛЬ — ТА ЖЕ ПЛИТКА, ЧТО У СТОРОНЫ ══════════════════════════════
 *
 * Владелец, вживую по бете: «в FLAT SLOTS → DETAILS криво отображается текст в плейсхолдере, и в
 * этом плейсхолдере должна быть возможность нарисовать тоже». Обе жалобы — об одном: эта ячейка
 * была НЕ ТЕМ ОРГАНОМ, что её соседи, и расходилась с ними по четырём замерам сразу.
 *
 * ЧТО БЫЛО КРИВЫМ, ЧИСЛАМИ (1280, ячейка 138):
 *   · ПРЕДЛОЖЕНИЕ ВМЕСТО ГЛАГОЛА. В кадре стояла строка «name it, then fill it» — 112.1px внутри
 *     120px доступной ширины, то есть 93% и упор в обе стены. У соседей в том же кадре стоят
 *     `from media` (66.6px) и `draw` (31px). Одна лишняя буква — и «IT» уезжает на вторую строку.
 *   · НЕ БЫЛО ЗНАКА. У каждой половины соседа пара «пиктограмма + глагол»; здесь был голый текст,
 *     поэтому его строка садилась в ОПТИЧЕСКИЙ ЦЕНТР квадрата 136 (+62), а у соседей текст стоит
 *     на +40 своей половины — две ленты рядом не совпадали ни одной базовой линией.
 *   · ПОДВАЛ ГОВОРИЛ ГЛАГОЛОМ. У всех ячеек в подвале ИМЯ (`FRONT *`, `SIDE LEFT`); здесь —
 *     `+ DETAIL`, то есть действие в органе подписи, а «+» — не на двери.
 *   · РЯД СТОЯЛ НА 30px НИЖЕ. Коробка 192 против 162 у каждой ячейки ленты сторон: под кадром
 *     всегда висело поле имени — орган СНАРУЖИ рамки, который к тому же делал DETAILS самым
 *     высоким рядом блока без единой причины, видимой глазом.
 *   · РИСОВАТЬ БЫЛО НЕЧЕМ ни в одном из двух состояний (замерено: `pen:false` и до имени, и после).
 *
 * ТЕПЕРЬ ЭТО `PlaceOrDrawCell` — тот же орган, что у пустой стороны и у входа референсов: та же
 * коробка, тот же квадрат 1:1, те же две половины встык, та же типография и та же пара «знак +
 * глагол». Отличается ОДНО слово — верхняя половина говорит `+ detail` вместо `from media`,
 * потому что имени в подвале ещё нет и повторять там нечего.
 *
 * ═══ ЯЧЕЙКА → ИМЯ → МИНТ, И ПОЛЕ СПРАШИВАЕТСЯ В МОМЕНТ ПОЛОЖЕНИЯ ══════════════════════════════
 *
 * Имя обязательно: лист цитирует деталь ПО ИМЕНИ, и безымянный минт сервер отвергает
 * (`FailedPrecondition:detail_name_required`). Прежняя ячейка выводила из этого «сначала имя» и
 * платила за это мёртвым кадром: пока поле пустое, в плитке стояла не дверь, а надпись, отсылающая
 * к полю под ней. Теперь порядок обратный и честный — ОБЕ ДВЕРИ ЖИВЫ ВСЕГДА, а поле появляется
 * ровно тогда, когда картинка уже выбрана и минту не хватает единственного слова.
 *
 * ⚠ И ПОЭТОМУ ЖЕ ПОЛЕ НЕ СТОИТ ПОСТОЯННО. Одно поле, один путь: не назвав, его нельзя проскочить,
 * а не выбрав картинку — незачем показывать. Выбранное держится здесь и НЕ уходит на сервер до
 * имени; `✕` на кадре роняет держание обратно в две двери.
 */
export function NewDetailCell({
  techCardId,
  band,
  onPlaceMedia,
  onPlacePicture,
}: {
  techCardId: number;
  band: GetDesignBandResponse;
  /** Файл библиотеки + имя: одна транзакция заводит пачку, слот и плиту. */
  onPlaceMedia: (media: common_MediaFull, name: string) => void;
  /** Уже существующая картинка полосы + имя: минт адресует её `picture_id`. */
  onPlacePicture: (pictureId: number, name: string) => void;
}) {
  const [held, setHeld] = useState<HeldPicture | null>(null);
  const [drawOpen, setDrawOpen] = useState(false);
  const [name, setName] = useState('');
  const [bad, setBad] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /* Каретка едет туда, где ответ, в тот же кадр, в котором человек только что выбрал картинку. */
  useEffect(() => {
    if (held) inputRef.current?.focus();
  }, [held]);

  const drop = () => {
    setHeld(null);
    setName('');
    setBad(false);
  };

  const commit = () => {
    const named = name.trim();
    if (!named) {
      setBad(true);
      inputRef.current?.focus();
      return;
    }
    if (!held) return;
    if (held.from === 'media') onPlaceMedia(held.media, named);
    else onPlacePicture(held.pictureId, named);
    drop();
  };

  return (
    /* ⚠ `group` ЗДЕСЬ НЕ НУЖЕН, И ЭТО ЗАМЕРЕНО, А НЕ ПРИНЯТО НА ВЕРУ. Углы `PictureTile` тихие
       (`TILE_QUIET`: `opacity-0` + `group-hover`), и напрашивается вывод, что хозяин обязан быть
       `.group`, как у `BenchSlot`. Но `.group` у плитки СВОЙ СОБСТВЕННЫЙ (`picture-tile.tsx:802`),
       и `✕` проявляется наведением на сам кадр — проверено под эмулированным `hover: hover`, со
       снятием класса у обёртки: непрозрачность не менялась. У `BenchSlot` класс несёт не углы, а
       СОСЕДА углов — дверь «remove slot» под кадром; такого соседа здесь нет. */
    <div className='flex h-full min-w-0 flex-col gap-1' data-bench-slot='new detail'>
      {held ? (
        /* ═══ ВЫБРАНО, НЕ НАЗВАНО — ТА ЖЕ КОРОБКА, что у заполненной ячейки, но пунктиром: плита
           ещё не подана. Подвал говорит, ЧЕГО не хватает, и звёздочка у него та же красная, что
           у обязательной стороны. */
        <div
          data-detail-naming=''
          className={cn(
            'flex min-w-0 flex-col overflow-hidden border border-dashed',
            bad ? 'border-error' : 'border-textColor',
          )}
        >
          <PictureTile
            url={held.url}
            alt='the picture waiting for a detail name'
            aspect={BENCH_FRAME_ASPECT}
            fit='contain'
            className='border-0'
            onRemove={{
              onClick: drop,
              ariaLabel: 'drop this picture',
              title: 'drop it — nothing has been filed yet',
            }}
          />
          <SlotCap label='name it' required requiredNote='the sheet cites a detail by its name' />
        </div>
      ) : (
        <EmptyCell
          label='new detail'
          /* «+» НА ДВЕРИ, А НЕ В ПОДВАЛЕ: подпись под кадром — орган имени, и глагол в ней читался
             как имя слота. Имени у этой ячейки пока нет, поэтому дверь и называет свой предмет. */
          mediaLabel='+ detail'
          purpose='design bench · a new detail'
          onPlaceMedia={(media) => setHeld({ from: 'media', media, url: mediaUrl(media) })}
          onDraw={() => setDrawOpen(true)}
        />
      )}

      {/* ПОЛЕ — ОДНО, И ТОЛЬКО ПОКА ЕГО СПРАШИВАЮТ. Enter кладёт, Esc роняет: обе клавиши стоят
          здесь, потому что каретка уже в поле и рука с него не уходит. */}
      {held && (
        <>
          <Input
            ref={inputRef}
            value={name}
            placeholder='name this detail'
            aria-invalid={bad || undefined}
            aria-label='new detail name'
            /* Отказ и обе клавиши — В ОПИСАНИИ ПОЛЯ, а не только рядом с ним: строка под полем
               единственная, кто называет Esc, и незрячий человек иначе не узнает о ней вовсе. */
            aria-describedby='design-new-detail-hint'
            autoComplete='off'
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setName(e.target.value);
              if (e.target.value.trim()) setBad(false);
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                drop();
              }
            }}
          />
          <Text
            id='design-new-detail-hint'
            size='nano'
            component='span'
            className={bad ? 'text-error' : 'text-labelColor'}
          >
            {bad
              ? 'name it — the server refuses a nameless detail'
              : 'enter files it · esc drops it'}
          </Text>
        </>
      )}

      {/* НИЖНЯЯ ПОЛОВИНА ОТКРЫВАЕТ ТОТ ЖЕ РЕДАКТОР, ЧТО У СТОРОНЫ, но БЕЗ слота: слота ещё нет, и
          его адрес — не «пусто», а следующий вопрос. `base={null}` — заявленный чистый холст;
          сплющенная картинка приезжает в `onFlattened` и ждёт здесь своего имени. */}
      {drawOpen && (
        <VectorModal
          open={drawOpen}
          onOpenChange={setDrawOpen}
          techCardId={techCardId}
          band={band}
          base={null}
          slot={null}
          onFlattened={(picture) => {
            const id = picture.id ?? 0;
            if (id > 0) setHeld({ from: 'picture', pictureId: id, url: pictureUrl(picture) });
          }}
        />
      )}
    </div>
  );
}
