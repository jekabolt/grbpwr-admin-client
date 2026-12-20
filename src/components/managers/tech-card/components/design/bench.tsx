import type {
  DesignBenchSlotRef,
  GetDesignBandResponse,
  common_DesignPicture,
  common_MediaFull,
} from 'api/proto-http/admin';
import { notify } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GroupLabel,
  PLACEHOLDER_SURFACE,
  placeholderClass,
  Section,
  HeaderCount,
  Text,
  Button,
} from 'ui';
import { mediaFullToViewerItem } from 'components/shared/media-viewer/media-viewer';
import {
  FLAT_CELL_PX,
  FLAT_CELL_STYLE,
  BenchSlot,
  LegacySlotCell,
  NewDetailCell,
  SHEET_MIN_VIEWS,
  displayDetailName,
  findSlot,
  pickableFlats,
  readBench,
  slotFootnote,
  slotRefKey,
  useRemovalUndo,
  viewLabel,
} from './bench-slot';
import { COLORWAY_NONE, type BenchKind } from './bench-kinds';
import { PictogramBackdrop, useCardGarmentFamily } from './garment-pictograms';
import { holdFlatInput, readFlatInput, rowsWritable } from './flat-input';
import { LockBar } from './render/generate-row';
import { shelfBatchOrdinals } from './handles';
import { MixWarn } from './mixwarn';
import { type PickTarget, usePickMode } from './pick-mode';
import { newClientRequestId, useDesignWrites } from './use-design-band';
import { staleShown } from './stale-details';
import { useKeepStale } from './stale-details-hook';
import { uploadItem } from './upload-item';
import { uploadPlacement } from './bench-mint';
import { normaliseViewKey } from './views';

/**
 * THE BENCH — the four sides and the named details, and the one place on the card where a human says
 * «THIS picture is the front». Plates of the two retired three-quarter views (D-18) are shown in a
 * row of their own, only to be taken off.
 *
 * IT IS THE ASKING SIDE OF PICK MODE, AND ONLY THAT. The bench arms a pick (`start`) and registers
 * what to do with the answer (`setHandler`); the band of pictures is what becomes clickable and
 * calls `resolve`. Neither could own the state — the bench would have to reach into the band to
 * highlight it, the band would have to know which slot asked — which is exactly why it lives above
 * both in `pick-mode.tsx` and why these two signatures are not ours to change.
 *
 * EVERY WRITE GOES THROUGH `useDesignWrites`. Not tidiness: the organs of this band are built by
 * separate hands in parallel, and a second call site for the same write is where two hands disagree
 * about what to invalidate afterwards. The seam already turns a 409 into «someone changed this
 * first» plus a refetch — this file must not spell that a second time, and does not.
 *
 * OPTIMISM, AND ITS ROLLBACK. A placement paints immediately, because the alternative is a slot
 * that stares back for a round trip after the human has already decided. What it does NOT do is
 * retry: a stale `expected_slot_rev` means somebody else put a picture in that slot a second ago,
 * their state wins, and ours is thrown away on purpose. So the optimistic paint is dropped the
 * moment the write errors, and otherwise held only until the band's own read agrees — never
 * indefinitely, which is how an optimistic value becomes a second source of truth.
 *
 * THE SHEET BAR AND THE MIXED-PROVENANCE WARNING ARE ROWS OF THIS BLOCK, not blocks of their own.
 * The prototype calls `sheetbarHtml()` and `mixwarnHtml()` from inside `slotsHtml()`'s header
 * (`proto.html:3584`), and the difference is not decoration: mounted as siblings in the studio's
 * `SectionStack` they became three white slabs in a row with 24px of ground between them, i.e.
 * three statements of equal weight, when two of them are statements ABOUT the third. Both organs
 * are still their own files and read the band themselves — only the mounting moved.
 *
 * ЦИКЛА ПОЧИНКИ ЗДЕСЬ БОЛЬШЕ НЕТ (S-14/S-15): дверь `fix ▸`, галки-шортлист и полосы состояния
 * сняты решением владельца вместе с `fix-flow.tsx`. Поля провода `fix_targets`/`fix_slot_ids`
 * живут дальше в контракте и в ЗАМОРОЖЕННОЙ ИСТОРИИ — их не трогать. Второй читатель (векторный
 * прогон, сужавший себя до своей плиты) снят с клиента в H-1, круг 14, и с тех пор все писатели
 * шлют оба поля пустыми; см. шапку `bench-slot.tsx`.
 */

/**
 * WHICH BENCH THIS FILE ADDRESSES, SAID ONCE AND OUT LOUD.
 *
 * `DesignBenchSlotRef` grew a `kind` (flat | render | threed) when the band gained a second and a
 * third bench: a render FRONT and a flat FRONT are two different slots and BOTH are addressed by the
 * view key `front`. The wire reads an empty kind as `flat`, so this file would still work spelling
 * nothing — and that is exactly the failure worth avoiding, because the day a render bench is built
 * from a copy of this component the silence would put its plates on the flat sheet. FLAT SLOTS says
 * flat — on every ref it writes AND on every read it makes: `readBench` filters by kind since L-5,
 * because a card with a render bench carries TWO rows per view and the kind-blind read handed this
 * screen the RENDER front (rev 4, empty) to display and to echo against a flat write.
 */
const FLAT_BENCH: BenchKind = 'flat';

/**
 * ЯЧЕЙКА ЛЕНТЫ — 138px (`.pstrip-i` макета). `flex: 0 0` — ячейка не сжимается, лента
 * прокручивается внутри блока. Число и стиль ПЕРЕЕХАЛИ в `bench-slot.tsx` (`BENCH_CELL_STYLE`),
 * где живут два других слагаемых коробки — кадр и подвал: с r2 п.25 той же коробкой стоит ячейка
 * SOURCE PICTURE на шаге PATTERN, и «138» в двух файлах разъехалось бы молча. Разбор — там же.
 *
 * T31 (04.10, owner item 31: «FLAT SLOTS блок сделай немного крупнее»): THIS strip's cells are 20%
 * wider than the shared box — 166px, frame and cap kept, so every cell of the block (sides,
 * details, the mint cell, the legacy row) grows together and keeps its proportions. The box itself
 * (`BENCH_CELL_PX`) stays for the other steps that borrow it.
 */
const CELL_PX = FLAT_CELL_PX;
const CELL_STYLE = FLAT_CELL_STYLE;

/**
 * ═══ И КОЛОРВЕЯ У ЭТОГО ВЕРСТАКА НЕТ — L-4, И ЭТО ГРАНИЦА, А НЕ ПРОБЕЛ ════════════════════════
 *
 * Владелец записал её ОТДЕЛЬНЫМ пунктом, чтобы её не «доделали» заодно с рендером: «флэты — одна
 * разметка». Чертёж изделия у всех колорвеев один, и вторая его копия означала бы N разметок
 * одного рисунка, расходящихся молча. Сервер согласен и отвечает жёстче нас: флэтовый реф с
 * положительным колорвеем ОТВЕРГАЕТСЯ (`colorway_forbidden`), а не тихо обнуляется, — то есть
 * подстановка сюда выбранного цвета сломала бы этот экран в первый же день оси.
 *
 * `COLORWAY_NONE` СТОИТ ЯВНО, А НЕ ОПУЩЕН, по тому же доводу, по которому здесь явно стоит
 * `kind`: «пустое читается как ноль» — правило провода, а не наше утверждение, и день, когда
 * умолчание изменится, не должен быть днём, когда эти рефы начнут означать другое.
 */
/**
 * ═══ РЕФ НЕСЁТ РОВНО ОДИН АДРЕС — СТОРОЖ, А НЕ ПРИДИРКА (F-11b) ═══════════════════════════════
 *
 * `DesignBenchSlotRef.slot` — это proto3 **oneof** `view_key | slot_id`, и в protojson член ставит
 * САМО ПРИСУТСТВИЕ ключа, а не его значение. Отсюда обе аварии этой семьи, и обе тихие:
 *
 *  · ОБА ЧЛЕНА СРАЗУ. `{viewKey:'front', slotId:0}` ставит oneof дважды, сервер роняет ВЕСЬ body
 *    («oneof … is already set») и не пишет НИ ОДНОЙ стороны — то самое «0 of 3 sides were
 *    written», где двойка вместо нуля казалась бы куда более вероятным исходом. Починено в
 *    `bdf21ee2` (`render/apply-split.tsx`, `render/outputs.tsx`, `render/fabric-render-slots.tsx`).
 *  · НИ ОДНОГО ЧЛЕНА. `detailRef(undefined)` собирал `{slotId: undefined}`, а `JSON.stringify`
 *    выбрасывает `undefined` целиком — уезжал реф, не называющий НИЧЕГО. Это второй конец той же
 *    ошибки, и он оставался живым до этого круга.
 *
 * ⚠ `?? 0` СЮДА НЕ СТАВИТСЯ, И ЭТО ПРЯМОЙ УРОК ПЕРВОГО СЛУЧАЯ: ноль — не «пусто», а ЗАДАННЫЙ
 * адрес, которым и был сломан соседний экран. Молчаливая подстановка нуля превратила бы «мы не
 * знаем адреса» в «адрес слот номер ноль» — то есть худшую из двух аварий вместо лучшей.
 *
 * СТОРОЖ ВСЕГДА ВКЛЮЧЁН, а не под `DEV`, и довод тот же, что у `assertKnownStrokeKeys`
 * (`modals/vector-expand.ts`): в этом репозитории ТИПЫ НЕ ГЕЙТЯТ ДЕПЛОЙ — Vercel собирает голым
 * `vite build`, CI нет, `tsc` запускается руками. Типовой сторож — записка тому, кто помнит;
 * рантаймный — единственный, кто остановит молчаливую запись у того, кто не помнит. Бросок здесь
 * дешёв: рефы собираются в рендере ячейки, поэтому падает ОДНА карточка с именем ошибки, а не
 * запрос, ушедший в сервер с бессмысленным адресом.
 */
class BenchRefError extends Error {
  constructor(ref: DesignBenchSlotRef) {
    const byView = ((ref.viewKey ?? '').trim().length > 0 && 'view_key') || '';
    const byId = (ref.slotId !== undefined && 'slot_id') || '';
    super(
      byView && byId
        ? `a bench slot ref names BOTH ${byView} and ${byId}; they are one oneof, ` +
            'and the server refuses the whole write'
        : 'a bench slot ref names NEITHER view_key nor slot_id — it addresses no row at all',
    );
    this.name = 'BenchRefError';
  }
}

/** РОВНО ОДИН ЧЛЕН `oneof`. Через неё проходит КАЖДЫЙ реф, собранный этим файлом. */
function oneAddress(ref: DesignBenchSlotRef): DesignBenchSlotRef {
  const byView = (ref.viewKey ?? '').trim().length > 0;
  // ПРИСУТСТВИЕ, а не истинность: `slotId: 0` для провода — заданное поле (см. шапку выше).
  const byId = ref.slotId !== undefined;
  if (byView === byId) throw new BenchRefError(ref);
  return ref;
}

const sideRef = (view: string): DesignBenchSlotRef =>
  oneAddress({
    viewKey: view,
    kind: FLAT_BENCH,
    colorwayId: COLORWAY_NONE,
  });

/** An existing slot by its minted id. `kind` is ignored here by the contract — an id names its own
 *  bench, and a kind disagreeing with it would be a contradiction nobody could adjudicate. The
 *  colourway travels for the same reason and with the same outcome: the SLOT'S OWN colourway wins
 *  beside a `slot_id`, and 0 is «not stated», which is what lets it. A detail slot is a flat-bench
 *  row anyway — details are the flat bench's alone.
 *
 *  ⚠ `slotId` ОБЯЗАТЕЛЕН ПО ТИПУ, и это первая из двух половин починки: раньше он был
 *  `slotId?: number`, вызывающий передавал возможно-`undefined` `slot.id`, а TS не видел в этом
 *  ничего. Вторая половина — `oneAddress` ниже и отказ на неположительный id: тип не отличает
 *  «настоящий адрес» от нуля, а провод отличает. */
const detailRef = (slotId: number): DesignBenchSlotRef => {
  if (!Number.isFinite(slotId) || slotId <= 0)
    throw new BenchRefError({ slotId: undefined, kind: undefined, colorwayId: COLORWAY_NONE });
  return oneAddress({
    slotId,
    kind: undefined,
    colorwayId: COLORWAY_NONE,
  });
};

/** `view_key = detail` is the MINT VERB, not an address: it names no row and requires a name. */
const mintDetailRef = (): DesignBenchSlotRef =>
  oneAddress({
    viewKey: 'detail',
    kind: FLAT_BENCH,
    colorwayId: COLORWAY_NONE,
  });

type Optimistic = {
  ref: DesignBenchSlotRef;
  /** The CAS token this write carried. The band's rev moving off it means a fresh read landed. */
  sentRev: number;
  /** What we painted, or null when the result is a picture the server has not minted yet. */
  pictureId: number | null;
  picture: common_DesignPicture | null;
};

export function Bench({
  techCardId,
  band,
  disabled,
}: {
  techCardId: number;
  band: GetDesignBandResponse;
  disabled?: boolean;
}): JSX.Element {
  const writes = useDesignWrites(techCardId);
  const pick = usePickMode();

  const [optimistic, setOptimistic] = useState<Record<string, Optimistic>>({});
  /** A detail being minted has no slot to key on yet — it is born by this very write. */
  const [mintingDetail, setMintingDetail] = useState(false);

  const bench = useMemo(() => readBench(band, FLAT_BENCH), [band]);
  /** 82 §5: a detail drawn before the views it should agree with — `keep` is stored on the server. */
  const keepStale = useKeepStale(techCardId);
  const candidates = useMemo(() => pickableFlats(band), [band]);
  /** Семейство силуэта по категории карточки (D-22): пиктограмма на полосах пустой стороны. */
  const family = useCardGarmentFamily();
  const shelfOrdinals = useMemo(() => shelfBatchOrdinals(band.batches ?? []), [band.batches]);

  /**
   * СПЛИТ ПЛИТЫ → ВХОД (R-17, владелец: «тоже самое должно работать в FLAT SLOTS»). ТОТ ЖЕ хук,
   * что у блока референсов, — второй механизм разъехался бы с первым в значении роли. Дверь для
   * плит — `openForPicture`: плита УЖЕ картинка полосы, шаг регистрации референса здесь пропущен.
   * Роли кадрам ставит СЕРВЕР в транзакции разреза (см. шапку `split-to-input.tsx`); отсюда кропы
   * получают только строки входа, а помеченными приезжают со следующим чтением полосы.
   */
  /* ⚠ ХУКА РАЗРЕЗА ЗДЕСЬ БОЛЬШЕ НЕТ, И ЭТО ПРОДОЛЖЕНИЕ F-18, А НЕ УБОРКА. Обе двери, которые его
     открывали, сняты выше: композит в слот верстака не встаёт (сервер отвечает `composite_plate`),
     значит резать здесь заведомо нечего. Оставленная модалка была бы органом, который ни один
     жест этого экрана не открывает, — а такой орган читается как поломка ровно в тот день, когда
     кто-нибудь заметит, что она не появляется. Разрез живёт там, где есть что резать: на листах
     с объявленными видами — дверь `split ▸` на плитке рендера (`render/render-tile.tsx`) и на
     полке 3D (`render/outputs.tsx`) — и на референсах. */

  /**
   * THE OPTIMISTIC PAINT IS RELEASED BY THE SERVER'S OWN ANSWER, not by a timer and not by the
   * mutation settling. `onSettled` fires as soon as the RPC resolves — before the invalidated read
   * has landed — so releasing there flashes the slot back to its old picture for a frame. Two
   * honest releases: the band now shows what we asked for, or the slot's rev has moved off the one
   * we wrote against, which means a fresh read arrived and disagreed.
   */
  useEffect(() => {
    setOptimistic((prev) => {
      const keys = Object.keys(prev);
      if (!keys.length) return prev;
      let changed = false;
      const next = { ...prev };
      for (const key of keys) {
        const entry = prev[key];
        const live = findSlot(band, entry.ref);
        const liveRev = live?.slotRev ?? 0;
        const livePicture = live?.pictureId ?? 0;
        if (
          liveRev !== entry.sentRev ||
          (entry.pictureId !== null && livePicture === entry.pictureId)
        ) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [band]);

  const dropOptimistic = useCallback((key: string) => {
    setOptimistic((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  /** Place a picture that already exists in the band. */
  const placePicture = useCallback(
    (ref: DesignBenchSlotRef, expectedSlotRev: number, pictureId: number) => {
      const key = slotRefKey(ref);
      const picture = candidates.find((p) => p.id === pictureId) ?? null;
      setOptimistic((prev) => ({
        ...prev,
        [key]: { ref, sentRev: expectedSlotRev, pictureId, picture },
      }));
      writes.setBenchSlot.mutate(
        { slot: ref, pictureId, expectedSlotRev },
        { onError: () => dropOptimistic(key) },
      );
    },
    [candidates, writes.setBenchSlot, dropOptimistic],
  );

  /**
   * THE DOOR П-Ж / Э6: an existing file of this card straight into a slot.
   *
   * Every live card in production enters this band with a filled `technical_media`, callouts, and
   * an EMPTY bench. The mechanism of the bridge existed — the bench takes a `picture_id` and
   * `RegisterDesignUpload` takes a `media_id` — but the door did not, so minting v1 on any of those
   * cards meant RE-UPLOADING files that are already in the library. That breaks «the manual path is
   * equal in rights» for exactly all of production, which is why this is not a convenience.
   *
   * One RPC does both halves in one transaction: the media is filed into the band as a batch AND
   * placed into the slot, so a card can never end up with a plate in a slot that hangs under no row.
   * The `ghost_view` we send is the slot the human just chose — a guess the human is confirming in
   * the same gesture, which is precisely what the field is for.
   */
  const placeMedia = useCallback(
    (
      media: common_MediaFull,
      ref: DesignBenchSlotRef,
      expectedSlotRev: number,
      newDetailName?: string,
    ) => {
      const mediaId = media.id ?? 0;
      if (!mediaId) return;
      const key = slotRefKey(ref);
      const ghostView = (ref.viewKey ?? '').trim().toLowerCase() || 'detail';
      const placement = uploadPlacement(ref, expectedSlotRev, newDetailName);
      const minting = placement.newDetailName !== undefined;
      if (minting) setMintingDetail(true);
      else {
        setOptimistic((prev) => ({
          ...prev,
          [key]: { ref, sentRev: expectedSlotRev, pictureId: null, picture: null },
        }));
      }
      writes.registerUpload.mutate(
        {
          // Minted once per human intent and NOT inside the mutation: a retry that carried a fresh
          // id would make the server honestly file a second batch.
          clientRequestId: newClientRequestId(),
          // КОЛОРВЕЯ У ФЛЭТА НЕТ ПО СУЩЕСТВУ (L-4), и на элементе загрузки это ровно тот же
          // отказ, что на рефе: `colorway_forbidden`. Ноль здесь — не «ещё не проставлен».
          items: [
            uploadItem({
              mediaId,
              ghostView: ref.slotId ? 'detail' : ghostView,
              kind: FLAT_BENCH,
              colorwayId: COLORWAY_NONE,
            }),
          ],
          // ONE TRANSACTION, A NEW DETAIL INCLUDED (`bench-mint.ts`, HX6): the target is the new
          // detail and the typed name rides on the same call.
          target: placement.target,
          expectedSlotRev: placement.expectedSlotRev,
          newDetailName: placement.newDetailName,
        },
        {
          onSettled: () => {
            if (minting) setMintingDetail(false);
            else dropOptimistic(key);
          },
        },
      );
    },
    [writes.registerUpload, dropOptimistic],
  );

  /**
   * МИНТ ДЕТАЛИ ИЗ УЖЕ СУЩЕСТВУЮЩЕЙ КАРТИНКИ — вторая дверь ячейки минта («draw»), и она отличается
   * от первой ровно происхождением плиты. Файл библиотеки идёт через `placeMedia`, потому что его
   * ещё надо ЗАВЕСТИ в полосу; нарисованное уже картинка полосы (`FlattenDesignEditLayer` положил
   * её туда до того, как редактор закрылся), и заводить его второй раз означало бы вторую пачку с
   * тем же изображением.
   *
   * ФОРМА ЗАПИСИ — ТА ЖЕ, ЧТО У ОТВЕТА РЕЖИМА ВЫБОРА ВЫШЕ, и не случайно: минт детали пишется
   * ОДНИМ способом на весь экран. `view_key = 'detail'` — это ГЛАГОЛ, а не адрес: он не называет
   * ни одной строки, требует имя рядом с собой и `expected_slot_rev = 0`, потому что строки,
   * против которой можно было бы сверить ревизию, ещё не существует.
   */
  const mintDetailFromPicture = useCallback(
    (pictureId: number, newDetailName: string) => {
      if (!Number.isFinite(pictureId) || pictureId <= 0) return;
      setMintingDetail(true);
      writes.setBenchSlot.mutate(
        { slot: mintDetailRef(), pictureId, expectedSlotRev: 0, newDetailName },
        { onSettled: () => setMintingDetail(false) },
      );
    },
    [writes.setBenchSlot],
  );

  /* T49 · a picture taken off a slot keeps an `undo` until the page reloads (`removal-undo.ts`). */
  const removals = useRemovalUndo(techCardId);
  const rememberRef = useRef(removals.remember);
  rememberRef.current = removals.remember;

  const unmark = useCallback(
    (ref: DesignBenchSlotRef, expectedSlotRev: number, pictureId = 0, side = '') => {
      const key = slotRefKey(ref);
      setOptimistic((prev) => ({
        ...prev,
        // `picture_id = 0` is UNMARK — empty the slot without deleting it. A different act from
        // deleting a detail slot, and it has to stay different.
        [key]: { ref, sentRev: expectedSlotRev, pictureId: 0, picture: null },
      }));
      writes.setBenchSlot.mutate(
        { slot: ref, pictureId: 0, expectedSlotRev },
        {
          onError: () => dropOptimistic(key),
          onSuccess: () => {
            if (pictureId > 0) rememberRef.current(ref, 'flat', side, pictureId);
          },
        },
      );
    },
    [writes.setBenchSlot, dropOptimistic],
  );

  /**
   * PICK MODE'S ANSWER LANDS HERE — and the handler is registered ONCE, with a stable identity.
   *
   * The provider rebuilds its context value whenever the handler changes (its `resolve` closes over
   * it), so `setHandler` gets a new identity on every registration. Putting it in the effect's deps
   * would then be a loop: register → value changes → effect re-runs → cleanup nulls the handler →
   * value changes → register → … The identity below never changes and the effect runs on mount
   * only; the freshness that a re-registration would have bought is bought by a ref instead.
   */
  const answerRef = useRef<(pictureId: number, target: PickTarget) => void>(() => {});
  answerRef.current = (pictureId: number, target: PickTarget) => {
    const ref = target.slot;
    const minting = (ref.viewKey ?? '').trim().toLowerCase() === 'detail' && !ref.slotId;
    if (minting) {
      // A detail is minted by the placement itself, and the name it is minted with is the one the
      // human typed — which the target carries as its label, because a nameless mint is refused.
      setMintingDetail(true);
      writes.setBenchSlot.mutate(
        { slot: ref, pictureId, expectedSlotRev: 0, newDetailName: target.label },
        { onSettled: () => setMintingDetail(false) },
      );
      return;
    }
    placePicture(ref, target.expectedSlotRev, pictureId);
  };
  const stableAnswer = useRef((pictureId: number, target: PickTarget) =>
    answerRef.current(pictureId, target),
  ).current;

  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    pickRef.current.setHandler(stableAnswer);
    return () => pickRef.current.setHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** What stands in a slot right now — the optimistic value where there is one. */
  const shownPicture = (
    ref: DesignBenchSlotRef,
    stored: common_DesignPicture | null | undefined,
  ): common_DesignPicture | null => {
    const entry = optimistic[slotRefKey(ref)];
    if (!entry) return stored ?? null;
    if (entry.pictureId === 0) return null;
    // `pictureId === null` is a RegisterDesignUpload in flight: the picture it will mint does not
    // exist yet, so the honest paint is the one already standing there, not an empty frame.
    return entry.picture ?? stored ?? null;
  };

  const isSaving = (ref: DesignBenchSlotRef) => !!optimistic[slotRefKey(ref)];

  /** Which slot the current pick is armed for — this bench's own affordance, not the band's. */
  const pickingKey = pick.target ? slotRefKey(pick.target.slot) : null;

  const filledSides = bench.sides.filter(
    ({ view, slot }) => !!shownPicture(sideRef(view), slot?.picture),
  ).length;
  const emptySides = bench.sides.length - filledSides;

  /**
   * Плиты снятых 3/4, КОТОРЫЕ ЕЩЁ СТОЯТ — с оптимистичным снятием: `shownPicture` отдаёт `null`
   * сразу после ✕, и ячейка уходит из ряда, не дожидаясь перечтения полосы. Адрес — ВИДОМ, как у
   * всякой стороны (`sideRef`): строка стороны адресуется ключом вида всю жизнь, и снятый вид —
   * не деталь, чтобы звать его по id (Codex M-11).
   */
  const legacyShown = bench.legacy.flatMap((slot) => {
    const ref = sideRef(normaliseViewKey(slot.viewKey));
    const picture = shownPicture(ref, slot.picture);
    return picture ? [{ slot, ref, rev: slot.slotRev ?? 0, picture }] : [];
  });

  /**
   * СВОБОДНЫЕ ФЛЭТЫ — картинки полосы рода `flat`, не композиты, не стоящие ни в одном слоте
   * (`fPool` макета). Пул пуст при пустых сторонах → полоса LOCKED под лентой с дверью к прогону:
   * человек видит не «здесь пусто», а «всё, что вернулось, уже стоит — сгенерируй ещё».
   */
  const standing = useMemo(() => {
    const ids = new Set<number>();
    for (const row of band.bench ?? []) if ((row.pictureId ?? 0) > 0) ids.add(row.pictureId ?? 0);
    return ids;
  }, [band.bench]);
  const pool = useMemo(
    () => candidates.filter((p) => !standing.has(p.id ?? 0)),
    [candidates, standing],
  );

  /**
   * ДВЕРЬ «THE FLAT RUN ›» — прокрутка и фокус на GENERATE (`hist:togen` макета), без перерисовки.
   * Ряд запуска стоит в INPUT — REFERENCES на этом же шаге и помечен `data-flat-generate`
   * (`flat-run-row.tsx`); кнопка внутри — первая `<button>` ряда.
   */
  const gotoRun = () => {
    const row = document.querySelector<HTMLElement>('[data-flat-generate]');
    const door = row?.querySelector<HTMLButtonElement>('button');
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    door?.focus({ preventScroll: true });
  };

  /* РЯД ПРОСМОТРЩИКА БОЛЬШЕ НЕ СОБИРАЕТСЯ ЗДЕСЬ. Каждая плитка регистрируется в общий
     `PictureGalleryProvider` студии (смонтирован в `studio-tab.tsx`), а порядок ряда берётся из
     порядка в документе — листается ровно то, что человек видит. */

  return (
    <Section
      id='design-bench'
      title='flat slots'
      question='— what the tech pack reads'
      action={
        <>
          {mintingDetail && (
            <Text size='micro' variant='label' component='span' className='uppercase'>
              adding a detail…
            </Text>
          )}
          <HeaderCount n={filledSides} noun='side' total={bench.sides.length} />
        </>
      }
    >
      {/* Строка о композиции целиком, до того как речь пойдёт об отдельном слоте: чем нельзя
          поручиться за смесь происхождений. Рисуется только когда смесь есть. */}
      <MixWarn band={band} />

      {/* ═══ ЛЕНТА ЧЕТЫРЁХ СТОРОН — `.pstrip` макета: горизонтальный ряд ячеек по 138px, прокрутка
          внутри ленты, страница вбок не едет. `items-stretch` — пустые ячейки не короче
          заполненных (у заполненной под кадром подвал). */}
      <div data-flat-strip='' className='flex items-stretch gap-2 overflow-x-auto pb-1'>
        {bench.sides.map(({ view, slot }) => {
          const ref: DesignBenchSlotRef = sideRef(view);
          const rev = slot?.slotRev ?? 0;
          const picture = shownPicture(ref, slot?.picture);
          const key = slotRefKey(ref);
          return (
            <div key={view} className='min-w-0' style={CELL_STYLE}>
              <BenchSlot
                band={band}
                techCardId={techCardId}
                slotRef={ref}
                slot={slot}
                label={viewLabel(view)}
                picture={picture}
                slotRev={rev}
                required={SHEET_MIN_VIEWS.includes(view)}
                saving={isSaving(ref)}
                picking={pickingKey === key}
                disabled={disabled}
                shelfOrdinals={shelfOrdinals}
                /* ПИКТОГРАММА ИЗДЕЛИЯ (D-22): «штаны фронт, штаны бэк», еле видно, во всю высоту
                   кадра. Семейство есть у каждой категории, включая сумки, обувь, объекты и каждый
                   вид аксессуара (D-36/D-51); без рисунка остаётся только карточка без категории. */
                backdrop={family ? <PictogramBackdrop family={family} view={view} /> : undefined}
                onPlaceMedia={(media) => placeMedia(media, ref, rev)}
                onCancelPick={pick.cancel}
                onUnmark={() => unmark(ref, rev, picture?.id ?? 0, viewLabel(view))}
                undo={picture ? undefined : removals.undoFor(ref, rev)}
                galleryItem={
                  picture?.media
                    ? mediaFullToViewerItem(picture.media as common_MediaFull)
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>

      {/* Пустые стороны есть, а свободных флэтов нет: всё, что вернулось, уже стоит. Дверь ведёт
          к ряду GENERATE этого же шага. */}
      {!disabled && emptySides > 0 && pool.length === 0 && (
        <LockBar reason='every flat that came back is already standing here'>
          <Button variant='secondary' size='xs' onClick={gotoRun}>
            the flat run ›
          </Button>
        </LockBar>
      )}

      {/* ═══ ДЕТАЛИ — продуктовая ось, которой у макета нет: именованные слоты (воротник, карман),
          которые лист цитирует по имени и которые заводит роль `detail` референса. Та же лента,
          те же ячейки; линейка группы — единственная в блоке, потому что это вторая ось, а не
          вторая половина той же. */}
      {/* Item 43: no explanatory line beside the label. */}
      <GroupLabel>details</GroupLabel>

      <div data-flat-details='' className='flex items-stretch gap-2 overflow-x-auto pb-1'>
        {bench.details.map((slot, index) => {
          /* СТРОКА БЕЗ ИДЕНТИФИКАТОРА ГОВОРИТ ЭТО ВСЛУХ, А НЕ ПРОПАДАЕТ (F-11b): `readBench` не
             фильтрует по `id`, и деталь без него — законно возможная форма ответа. Не `null`:
             пропавшая деталь — это потеря без следа. Ключ по индексу законен ровно здесь. */
          const slotId = slot.id ?? 0;
          if (slotId <= 0)
            return (
              <div
                key={`detail-without-id-${index}`}
                className={cn(
                  placeholderClass({ dashed: true, tone: 'error' }),
                  'px-2 text-center',
                )}
                style={{ ...PLACEHOLDER_SURFACE, ...CELL_STYLE, minHeight: CELL_PX }}
                title='the server sent this detail row without a slot id, so nothing on it can be addressed — reload the card, and report it if it comes back'
              >
                <Text
                  size='micro'
                  variant='errorLabel'
                  component='span'
                  className={placeholderClass({ part: 'plate' })}
                >
                  ! detail without an id
                </Text>
              </div>
            );
          const ref: DesignBenchSlotRef = detailRef(slotId);
          const rev = slot.slotRev ?? 0;
          const name = displayDetailName(bench.details, slot);
          const picture = shownPicture(ref, slot.picture);
          const key = slotRefKey(ref);
          return (
            <div key={slot.id} className='min-w-0' style={CELL_STYLE}>
              <BenchSlot
                band={band}
                techCardId={techCardId}
                slotRef={ref}
                slot={slot}
                label={name}
                picture={picture}
                slotRev={rev}
                detail
                saving={isSaving(ref)}
                picking={pickingKey === key}
                disabled={disabled}
                shelfOrdinals={shelfOrdinals}
                onPlaceMedia={(media) => placeMedia(media, ref, rev)}
                onCancelPick={pick.cancel}
                onUnmark={() => unmark(ref, rev, picture?.id ?? 0, name)}
                undo={picture ? undefined : removals.undoFor(ref, rev)}
                stale={
                  picture && staleShown(slot)
                    ? {
                        onKeep: keepStale.busy.has(slotId)
                          ? undefined
                          : () => void keepStale.keep(slot),
                        onDiscard: () => unmark(ref, rev, picture.id ?? 0, name),
                      }
                    : null
                }
                onRename={(next) => {
                  /* ИМЯ ДЕТАЛИ ЕДЕТ В ПРОМПТ ФЛЭТА (ревью раунда 4, MIN-2): посреди GENERATE или
                     CLEAR оно не меняется, а пока переименование пишется, вход удержан — GENERATE
                     ждёт, и прогон не снимет наполовину переименованный вход. */
                  if (!rowsWritable(readFlatInput(techCardId))) {
                    notify({
                      sev: 'error',
                      subject: 'DETAIL',
                      text: 'not renamed',
                      bad: 'input busy',
                      detail:
                        'the flat input is busy — a run is being saved or started, or the prompt is being cleared; the detail was not renamed',
                    });
                    return;
                  }
                  const release = holdFlatInput(techCardId);
                  writes.setBenchSlot
                    .mutateAsync({
                      slot: ref,
                      // A rename must ECHO the plate. `picture_id` is not optional and 0 means
                      // UNMARK, so a rename that sent 0 would quietly empty the slot it was renaming.
                      pictureId: slot.pictureId ?? 0,
                      expectedSlotRev: rev,
                      newDetailName: next,
                    })
                    // Отказ сказан швом записи (`onError` мутации).
                    .catch(() => {})
                    .finally(release);
                }}
                // СНЯТИЕ ДЕТАЛИ НИЧЕМ НЕ ЗАПЕРТО ОТСЮДА: единственный довод запрета («выпущенный
                // лист ссылается на слот») умер вместе с версиями листа.
                // ⚠ СЕРВЕР СНОСИТ ТОЛЬКО ПУСТОЙ СЛОТ (`slot_filled`), поэтому заполненный сначала
                // пустеет (плита остаётся в истории), и лишь потом сносится. Отказ любого шага
                // говорит шов мутации, а промис возвращает дверь в покой.
                onDelete={async () => {
                  if ((slot.pictureId ?? 0) > 0)
                    await writes.setBenchSlot.mutateAsync({
                      slot: ref,
                      pictureId: 0,
                      expectedSlotRev: rev,
                    });
                  await writes.deleteDetailSlot.mutateAsync(slotId);
                }}
                galleryItem={
                  picture?.media
                    ? mediaFullToViewerItem(picture.media as common_MediaFull)
                    : undefined
                }
              />
            </div>
          );
        })}

        {/* ═══ ЯЧЕЙКА МИНТА — ДВЕ ДВЕРИ, ТЕ ЖЕ, ЧТО У ПУСТОЙ СТОРОНЫ: положить файл или нарисовать
            (жалоба владельца 2026-09-07; разбор — в шапке `NewDetailCell`).

            ⚠ У ВЫПУЩЕННОЙ КАРТОЧКИ ЕЁ НЕТ ВОВСЕ, и это не сокращение экрана. Всё, что она умеет, —
            завести новую деталь; на замороженной карточке завести нельзя, поэтому раньше здесь
            стояла ячейка, у которой ОБА жеста молча ничего не делали. Дверь, которая не открывается,
            читается как поломка — ровно тот довод, по которому у нижней половины нет и рендер-слота.
            Уже заведённые детали при этом остаются на ленте: их плиты — содержимое карточки. */}
        {!disabled && (
          <div className='min-w-0' style={CELL_STYLE}>
            <NewDetailCell
              techCardId={techCardId}
              band={band}
              onPlaceMedia={(media, name) => placeMedia(media, mintDetailRef(), 0, name)}
              onPlacePicture={mintDetailFromPicture}
            />
          </div>
        )}
      </div>

      {/* ═══ СНЯТЫЕ ВИДЫ — ТОЛЬКО ЗАПОЛНЕННЫЕ 3/4, ТОЛЬКО С ✕ (D-18', Codex B-08) ═══════════════════
          Владелец снял 3/4 «вообще везде», но плиты, которые уже стоят, по-прежнему на верстаке:
          их читают прогоны и лист. Поэтому они видны здесь, отдельным рядом В КОНЦЕ блока (это не
          работа, а хвост), и снимаются одной дверью. Пустой снятый слот не рисуется вовсе — на нём
          нечего снимать, а пустая ячейка звала бы заполнить вид, которого больше нет. Ряд исчезает
          вместе с последней плитой: снятие оптимистично, как у всякой плиты верстака. */}
      {legacyShown.length > 0 && (
        <>
          <GroupLabel
            action={
              <Text size='micro' variant='label' component='span'>
                3/4 is retired · ✕ takes a plate off
              </Text>
            }
          >
            legacy views ({legacyShown.length})
          </GroupLabel>
          <div data-flat-legacy='' className='flex items-stretch gap-2 overflow-x-auto pb-1'>
            {legacyShown.map(({ slot, ref, rev, picture }) => (
              <div key={slot.id ?? slot.viewKey} className='min-w-0' style={CELL_STYLE}>
                <LegacySlotCell
                  label={viewLabel(slot.viewKey)}
                  picture={picture}
                  footnote={slotFootnote(band, picture, shelfOrdinals)}
                  saving={isSaving(ref)}
                  disabled={disabled}
                  onUnmark={() => unmark(ref, rev)}
                  galleryItem={
                    picture.media
                      ? mediaFullToViewerItem(picture.media as common_MediaFull)
                      : undefined
                  }
                />
              </div>
            ))}
          </div>
        </>
      )}
    </Section>
  );
}
