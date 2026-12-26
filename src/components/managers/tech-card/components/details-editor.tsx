import { common_MediaFull, common_TechCard } from 'api/proto-http/admin';
import { MediaSelector } from 'components/managers/media/components/media-selector';
import { useMediaIntake } from 'components/managers/media/utils/useMediaIntake';
import { useResolvedMedia } from 'components/managers/media/utils/useMediaQuery';
import { useUploadMedia } from 'components/managers/media/utils/useUploadMedia';
import { useEffect, useMemo, useState, type JSX } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { AiEnhance } from 'components/managers/tech-card/ai-enhance/ai-enhance';
import {
  Select,
  AddDoor,
  Button,
  Chip,
  Input,
  Media,
  Pill,
  Section,
  Text,
  Textarea,
  Toolbar,
  Close,
} from 'ui';
import {
  MediaViewer,
  type MediaViewerItem,
  mediaFullToViewerItem,
} from 'components/shared/media-viewer/media-viewer';
import { InertDoor } from './design/bench-slot';
import { cardFactsContext } from './design/core/card-facts';
import { isBoardRow } from './design/core/mood-gate';
import { useCardFacts } from './design/head/card-facts-form';
import { useUndoHistory } from './undo-history';
import { GROUP_SEAM } from './design/core';
import { DraftedField } from './design/core/drafted-field';
import { draftedKey, useDrafted } from './design/drafted-contract';
import { useAcceptOnEdit } from './design/head/drafted-provider';
import {
  BoardMovedPill,
  DraftedPill,
  GoTo,
  LockedBar,
  scrollToOrgan,
} from './design/head/mood-organs';
import { REFERENCE_KIND } from './design/mood-board';
import { upsertDetail, type FormDetail } from './form-writers';
import { TechCardFormData } from './schema';
import { detailAspects, detailKeyLabel } from './tech-card-options';

/**
 * CONSTRUCTION — ОПИСАНО АСПЕКТ ЗА АСПЕКТОМ (блок шага MOODBOARD, макет `_step-mood.js`,
 * `zAspectsBlock`). Хранится в `details[]`; показываются только аспекты с содержимым или добавленные
 * в этой сессии — не стена пустых полей. Пустые аспекты не сохраняются (маппер их роняет) и уходят
 * из вида на следующей загрузке; стандартный аспект, показанный в сессии, остаётся на месте и с
 * пустым текстом — карточка не исчезает из-под курсора.
 *
 * ═══ КАК ВЫГЛЯДИТ РЯД АСПЕКТА ПОСЛЕ r2 (пп. 5–8, слово владельца) ═══════════════════════════════
 *
 * Было: подпись 11px чернилами, под текстом — лента кадров 100×100, и в КАЖДОМ аспекте, даже
 * пустом, ВСЕГДА стоял полосатый приёмный квадрат 100×100. Владелец (2026-09-06, п.7): «у каждого
 * аспекта плейсхолдер картинки — при многих аспектах 2/3 экрана пустота». Считать легко: четыре
 * аспекта без картинок — четыре пустых квадрата с полями, больше четырёхсот пикселей ни о чём.
 *
 * Стало:
 *   · п.8 — ПОДПИСЬ АСПЕКТА ЕСТЬ ЯРЛЫК: 10px, капслок, серый — та же метрика, какой подписаны поля
 *     GENERAL INFORMATION. Имя созданного аспекта не правится (и не правилось), и теперь это ВИДНО:
 *     ярлык не притворяется значением, правится ровно то, что под ним, — текст.
 *   · п.7 — ДВЕРЬ КАРТИНКИ ОДНА И ТА ЖЕ ВЕЗДЕ: текстовый чип `+ image` одной строкой под текстом.
 *     Кадры, если они есть, стоят лентой НАД ней; нет кадров — нет и пустого квадрата, только
 *     дверь. Один орган в одном месте, а не «маленькая кнопка тут, большой квадрат там».
 *     Три жеста при этом целы: клик открывает библиотеку (`MediaSelector`), а ⌘V и брошенный файл
 *     ловит `useMediaIntake` НА ВСЁМ РЯДУ аспекта (`AspectRow`) — то же, что делал слот, только
 *     приёмник теперь размером с ряд, а не с квадрат.
 *   · п.6 — ДВЕРЬ `+ aspect` УЕХАЛА ВНИЗ СПИСКА, плейсхолдер-рядом под последним аспектом; из
 *     шапки блока убрана. Место двери — там, где появится её результат.
 *   · п.5 — из шапки сняты `FROM THE MOODBOARD` и счётчик `N OF M DRAFTED ASPECTS`; осталось одно
 *     предупреждение `MOODBOARD MOVED ON` — оно про потерю, не про счёт.
 *
 * ═══ ЧТО ЗДЕСЬ НЕ РИСУЕТСЯ — SILHOUETTE И FABRIC ══════════════════════════════════════════════
 *
 * Эти два ключа `details[]` правит блок GENERAL INFORMATION выше (та же строка, вторая
 * поверхность). Макет их в CONSTRUCTION не показывает — и здесь их нет: одно поле на двух блоках
 * одной страницы читалось бы как два разных поля. Строки при этом никуда не деваются: этот орган их
 * не видит, не удаляет и в пикер не предлагает.
 *
 * ═══ ШАПКА БЛОКА — СВОЯ, И РЯД ПИЛЮЛЬ СТОИТ В НЕЙ (r1, по макету `step-1.png`) ═════════════════
 *
 * Редактор рисует СВОЮ `Section` — `construction · described aspect by aspect` — и ставит
 * `ConstructionAction` (после r2 — только `MOODBOARD MOVED ON`, когда он есть) в её `action`, в
 * правый угол линейки, как макет. Раньше обёртку держал композитор (`design/studio-tab.tsx`) и
 * слота `action` не отдавал, и ряд стоял первой строкой ПОД линейкой. Обёртка осталась здесь тем
 * же приёмом, что у `MaterialSlots`. Экземпляр по-прежнему один
 * (`components/index.tsx` отдаёт его в студию пропом `constructionAspects`), и композитор кладёт
 * его в стек КАК ЕСТЬ, без своей `Section` вокруг, — иначе коробка в коробке.
 *
 * ═══ ДВЕРЬ «FROM CONSTRUCTION ▸ · pastes N lines» ════════════════════════════════════════════════
 *
 * В макете она вставляет строки конструкции в промпт ФЛЭТА. У продукта эта дверь ЕСТЬ и живёт у
 * самого поля-адресата — `garment description` на шаге FLAT (`design/references-section.tsx`,
 * B-15, «fit first, then one line per filled aspect»). Второго писателя того же правила здесь не
 * заводится; дверь стоит инертной С ПРИЧИНОЙ, которая называет, где стоит живая, а число строк
 * считается тем же правилом (посадка + заполненные аспекты).
 */

/** Ключи, которые правит GENERAL INFORMATION; здесь они не рисуются. */
const GENERAL_KEYS = ['silhouette', 'fabric'];
const STANDARD_KEYS = detailAspects.map((a) => a.key).filter((k) => !GENERAL_KEYS.includes(k));

export function DetailsEditor({
  techCard,
  canEdit = true,
  isAux = false,
}: {
  techCard?: common_TechCard;
  canEdit?: boolean;
  isAux?: boolean;
}): JSX.Element {
  const { control, getValues, setValue } = useFormContext<TechCardFormData>();
  const details = (useWatch({ control, name: 'details' }) ?? []) as FormDetail[];
  const fit = (useWatch({ control, name: 'fit' }) ?? '') as string;
  // Факты карточки для `ai ✦` аспектов (item 41) — тот же композитор, что у GENERAL INFORMATION.
  const enhanceContext = cardFactsContext(useCardFacts(isBoardRow));
  // «Стоит и во входе» — картинка, поднятая референсом шага FLAT (строка `moodboardMedia` вида
  // REFERENCE). Ровно этим отличается картинка аспекта от входа прогона, и отличие ПОКАЗАНО пилюлей
  // под кадром, а не рассказано оговоркой.
  const boardRows = (useWatch({ control, name: 'moodboardMedia' }) ?? []) as {
    mediaId?: number;
    kind?: string;
  }[];
  const inputIds = useMemo(
    () =>
      new Set(
        boardRows
          .filter((r) => r.kind === REFERENCE_KIND)
          .map((r) => r.mediaId)
          .filter((id): id is number => !!id),
      ),
    [boardRows],
  );
  const techCardId = techCard?.id ?? 0;

  const [shownStandard, setShownStandard] = useState<string[]>(() =>
    STANDARD_KEYS.filter((k) => details.some((d) => d.key === k)),
  );
  const [customKeys, setCustomKeys] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const [newAspect, setNewAspect] = useState('');
  const [newStandard, setNewStandard] = useState('');
  // session cache of just-picked media so thumbnails show before a reload
  const [cache, setCache] = useState<Map<number, string>>(new Map());
  const uploadMedia = useUploadMedia({ silent: true });
  const undoHistory = useUndoHistory();
  // the reference strip opened in the shared viewer (null = closed). Each aspect
  // browses its own images, so we stash the built item list alongside the index.
  const [viewer, setViewer] = useState<{
    key: string;
    ids: number[];
    items: MediaViewerItem[];
    index: number;
  } | null>(null);

  // Reveal a standard aspect the moment it has content (covers data arriving after mount, e.g. an
  // async form reset) — but only ever grow the set, never shrink it reactively, so clearing text
  // mid-edit can't yank the card out from under the user.
  useEffect(() => {
    const filledNow = STANDARD_KEYS.filter((k) => details.some((d) => d.key === k));
    if (filledNow.length === 0) return;
    setShownStandard((prev) => {
      const missing = filledNow.filter((k) => !prev.includes(k));
      return missing.length ? [...prev, ...missing] : prev;
    });
  }, [details]);

  const mediaById = useMemo(() => {
    const m = new Map<number, common_MediaFull>();
    for (const rm of [
      ...(techCard?.resolvedTechnicalMedia ?? []),
      ...(techCard?.resolvedMoodboardMedia ?? []),
    ])
      if (rm.media?.id != null) m.set(rm.media.id, rm.media);
    return m;
  }, [techCard?.resolvedTechnicalMedia, techCard?.resolvedMoodboardMedia]);
  // The resolved sketch maps carry only the sketch media; detail reference images are plain
  // library media ids, so resolve them from the media library too (otherwise they show as "#id"
  // after a reload) — every one of them, not only the newest 500 library files:
  // `useResolvedMedia` reads past that window (live bug 06.10).
  const libraryMap = useResolvedMedia(
    details.flatMap((d) => d.mediaIds ?? []),
    mediaById,
  );

  const detailByKey = (key: string) => details.find((d) => d.key === key);

  // upsert the aspect's row by key; drop it when it has neither text nor images.
  // ТЕЛО УЕХАЛО В `form-writers.ts` — там же, где рождаются строки BOM. Здесь была ВТОРАЯ копия
  // одного правила (первая — поля общих сведений), и черновик construction завёл бы третью.
  const upsert = (key: string, patch: Partial<FormDetail>) =>
    upsertDetail(getValues, setValue, key, patch);
  const liveIds = (key: string) =>
    ((getValues('details') ?? []) as FormDetail[]).find((d) => d.key === key)?.mediaIds ?? [];

  const addImages = (key: string, picked: common_MediaFull[]) => {
    const ids = picked.map((m) => m.id).filter((x): x is number => x != null);
    setCache((prev) => {
      const m = new Map(prev);
      for (const p of picked) {
        if (p.id != null)
          m.set(p.id, p.media?.thumbnail?.mediaUrl || p.media?.fullSize?.mediaUrl || '');
      }
      return m;
    });
    // read the current ids from live form state (not the render snapshot) so two quick picks
    // don't clobber each other
    const cur = liveIds(key);
    upsert(key, { mediaIds: Array.from(new Set([...cur, ...ids])) });
  };

  const removeImage = (key: string, id: number) => {
    const cur = liveIds(key);
    upsert(key, { mediaIds: cur.filter((x) => x !== id) });
  };

  // hide an aspect card again: clear its content (if any) and forget it was shown. A standard
  // aspect can always be re-added from the picker; a custom one is gone until retyped.
  const removeAspect = (key: string) => {
    upsert(key, { text: '', mediaIds: [] });
    if (STANDARD_KEYS.includes(key)) setShownStandard((prev) => prev.filter((k) => k !== key));
    else setCustomKeys((prev) => prev.filter((k) => k !== key));
  };

  const mediaOf = (id: number) => mediaById.get(id) ?? libraryMap.get(id);
  const urlOf = (id: number) => {
    const m = mediaOf(id);
    return cache.get(id) || m?.media?.thumbnail?.mediaUrl || m?.media?.fullSize?.mediaUrl || '';
  };

  // Build the viewer strip for an aspect (full-size on the stage, thumb for nav).
  const viewerItemsFor = (ids: number[]): MediaViewerItem[] =>
    ids.map((id) => {
      const m = mediaById.get(id) ?? libraryMap.get(id);
      const thumb = urlOf(id);
      return {
        src: m?.media?.fullSize?.mediaUrl || m?.media?.compressed?.mediaUrl || thumb,
        thumbnail: thumb,
        pixelPreview: m?.media?.pixelPreview,
        blurhash: m?.media?.blurhash,
      };
    });

  const replaceImage = async (dataUrl: string, item: MediaViewerItem) => {
    if (!viewer) throw new Error('slot closed');
    const targetIndex = viewer.items.indexOf(item);
    const sourceId = viewer.ids[targetIndex];
    const before = liveIds(viewer.key);
    if (targetIndex < 0 || !sourceId || before[targetIndex] !== sourceId)
      throw new Error('slot changed');

    undoHistory.cut('detail-upload');

    const uploaded = await uploadMedia.mutateAsync(dataUrl);
    const newId = uploaded.id;
    if (!newId) throw new Error('upload failed');

    const latest = liveIds(viewer.key);
    if (latest[targetIndex] !== sourceId) throw new Error('slot changed');

    const nextIds = latest.slice();
    nextIds[targetIndex] = newId;
    upsert(viewer.key, { mediaIds: nextIds });
    setCache((prev) =>
      new Map(prev).set(
        newId,
        uploaded.media?.thumbnail?.mediaUrl || uploaded.media?.fullSize?.mediaUrl || '',
      ),
    );
    setViewer((prev) => {
      if (!prev || prev.key !== viewer.key || prev.ids[targetIndex] !== sourceId) return prev;
      const items = prev.items.slice();
      const ids = prev.ids.slice();
      items[targetIndex] = mediaFullToViewerItem(uploaded);
      ids[targetIndex] = newId;
      return { ...prev, items, ids };
    });
  };

  // visible = standard aspects shown this session (filled, or explicitly added) + custom keys
  // present in data or added this session — never the full standard list by default.
  const visibleStandard = STANDARD_KEYS.filter((k) => shownStandard.includes(k));
  const presentCustom = details
    .map((d) => d.key)
    .filter((k): k is string => !!k && !STANDARD_KEYS.includes(k) && !GENERAL_KEYS.includes(k));
  const visibleCustom = Array.from(new Set([...presentCustom, ...customKeys])).filter(
    (k) => !STANDARD_KEYS.includes(k) && !GENERAL_KEYS.includes(k),
  );
  const allKeys = [...visibleStandard, ...visibleCustom];
  const remainingStandard = detailAspects.filter(
    (a) => !GENERAL_KEYS.includes(a.key) && !shownStandard.includes(a.key),
  );
  // ЧТО УЕХАЛО БЫ ВО ФЛЭТ ДВЕРЬЮ «FROM CONSTRUCTION»: посадка, затем по строке на заполненный
  // аспект — правило двери у поля-адресата (`references-section.tsx`, `takeAspects`). Здесь только
  // ЧИСЛО, тем же счётом; текст не собирается — второго писателя у правила нет.
  const pasteLines =
    (fit.trim() ? 1 : 0) +
    details.filter((d) => (d.key ?? '').trim() && (d.text ?? '').trim()).length;

  const addAspect = () => {
    const own = newAspect.trim();
    const key = own || newStandard;
    if (!key) return;
    if (own) {
      if (!allKeys.includes(own) && !GENERAL_KEYS.includes(own))
        setCustomKeys((prev) => (prev.includes(own) ? prev : [...prev, own]));
    } else if (!shownStandard.includes(key)) {
      setShownStandard((prev) => [...prev, key]);
    }
    setNewAspect('');
    setNewStandard('');
    setPicker(false);
  };

  // O-40 / O-48: the last row ends in air (no rule under it); the door (and the picker that
  // replaces it) stands a step (16px) below it — only when rows exist.
  const afterRows = allKeys.length > 0 ? 'mt-4 ' : '';

  return (
    /* СВОЯ `Section`; в её `action` — одно предупреждение доски (разбор в шапке файла).
       `data-c19-aspects` — якорь проб, остался на содержимом блока. */
    <Section
      title='construction'
      question='· described aspect by aspect'
      action={<ConstructionAction techCardId={techCardId} />}
      /* ЗАЗОР «ШАПКА БЛОКА → СОДЕРЖИМОЕ» — ТЕМ ЖЕ ТОКЕНОМ, ЧТО У CARD DETAILS (r3 п.3/15/34/38),
         объявленным в `design/core`. ЗАМЕРЕНО: без него шов здесь 10px против 20px эталона —
         `mb-stack` шапки и `mt` от `space-y-stack` секции СХЛОПЫВАЮТСЯ (соседние маржины в обычном
         потоке), и max(10,10) остаётся десятью.

         ⚠ `GROUP_GAP` СЮДА НЕ ПРИМЕНЯЕТСЯ, И ЭТО НЕ ПРОПУСК: он живёт на `GroupLabel`, а в этом
         блоке НИ ОДНОЙ линейки группы нет — список аспектов начинается прямо под шапкой. Завести
         тут группу только ради того, чтобы было куда положить токен, значило бы придумать ярус,
         которого владелец не просил. */
      className={GROUP_SEAM}
    >
      <div className='space-y-stack' data-c19-aspects=''>
        {/* СПИСОК И ЕГО ПОСЛЕДНИЙ, ПУСТОЙ РЯД — ОДИН СТОЛБИК. Дверь `+ aspect` стоит там, где
          появится аспект, а не в шапке блока (п.6): ряд-плейсхолдер держит тот же левый край и тот
          же ритм, что заполненные ряды над ним, поэтому «добавить» читается как продолжение
          списка, а не как отдельный орган. Пустой список ничего не объясняет словами — там этот
          ряд и есть всё содержимое блока, и он сам говорит, что делать. */}
        <div data-c19-aspect-list=''>
          {allKeys.map((key, i) => {
            const d = detailByKey(key);
            return (
              <AspectRow
                key={key}
                aspectKey={key}
                last={i === allKeys.length - 1}
                text={d?.text ?? ''}
                ids={d?.mediaIds ?? []}
                inputIds={inputIds}
                urlOf={urlOf}
                mediaOf={mediaOf}
                onText={(text) => upsert(key, { text })}
                enhanceContext={enhanceContext}
                onAddImages={(picked) => addImages(key, picked)}
                onRemoveImage={(id) => removeImage(key, id)}
                onRemoveAspect={() => removeAspect(key)}
                onOpenViewer={(index, ids) =>
                  setViewer({ key, ids, items: viewerItemsFor(ids), index })
                }
              />
            );
          })}
          {/* ВОЗДУХ ПОД ПОСЛЕДНИМ РЯДОМ (владелец, 2026-09-26, O-40): «от плейсхолдера + aspect до
            подчеркивания выше сделай больше гэп»; и O-48: «после последнего чилда в списке не
            делать подчеркивание». Линейка стоит только МЕЖДУ рядами — последний ряд кончается
            воздухом, — а дверь и пикер, встающий на её место, отступают от него на один шаг, и
            только когда над ними есть ряды: в пустом списке дверь остаётся первой строкой под
            шапкой, без лишнего зазора. */}
          {!picker ? (
            <AddDoor afterRows={!!afterRows} onClick={() => setPicker(true)} data-c19-aspect-add=''>
              aspect
            </AddDoor>
          ) : (
            /* ПИКЕР ВСТАЁТ РОВНО НА МЕСТО РЯДА-ПЛЕЙСХОЛДЕРА — той же последней строкой списка, а не
             отдельным органом ниже: двух дверей «добавить» на экране не бывает ни на миг. Полоса
             контролов (`Toolbar` — единственная рамка, которой внутри блока можно): словарь, своё
             имя, `add`, `close`. Якорь проб стоит на обёртке: `Toolbar` чужие пропы не пропускает,
             и `data-*` на нём молча терялся бы. */
            <div data-c19-aspect-picker='' className={afterRows || undefined}>
              <Toolbar>
                {remainingStandard.length > 0 && (
                  <Select
                    native
                    aria-label='aspect kind'
                    value={newStandard}
                    onChange={(e) => setNewStandard(e.target.value)}
                    className='min-h-5.5 w-44 appearance-none rounded-none border border-borderColor bg-bgColor px-2 py-1 text-textBaseSize focus:border-textColor focus:outline-none'
                  >
                    <option value=''>— not set —</option>
                    {remainingStandard.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.label}
                      </option>
                    ))}
                  </Select>
                )}
                <Input
                  name='new-aspect'
                  aria-label='your own aspect'
                  value={newAspect}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setNewAspect(e.target.value)
                  }
                  placeholder='or your own, e.g. lining'
                  className='w-48'
                />
                <Button
                  type='button'
                  variant='secondary'
                  size='xs'
                  onClick={addAspect}
                  data-c19-aspect-confirm=''
                >
                  add
                </Button>
                <Button
                  type='button'
                  variant='secondary'
                  size='xs'
                  onClick={() => setPicker(false)}
                >
                  close
                </Button>
              </Toolbar>
            </div>
          )}
        </div>

        {/* ДВЕРЬ ВСТАВКИ ВО ФЛЭТ — см. шапку файла: живая стоит у поля-адресата на шаге FLAT, здесь —
          инертная с причиной, и число строк тем же правилом. */}
        <div className='flex flex-wrap items-center gap-2' data-c19-paste-lines={pasteLines}>
          <InertDoor
            label='from construction ▸'
            size='sm'
            reason={`this door stands at the garment description on the FLAT step — it pastes ${pasteLines} line${
              pasteLines === 1 ? '' : 's'
            } from here (fit first, then one line per filled aspect)`}
          />
          <Text size='micro' variant='label' component='span'>
            pastes {pasteLines} line{pasteLines === 1 ? '' : 's'} · the door itself stands at the
            garment description on FLAT
          </Text>
        </div>
        {pasteLines === 0 && !isAux && (
          <LockedBar
            reason='nothing is written in the construction yet · nothing to paste'
            door={
              <GoTo onClick={() => scrollToOrgan('[data-c19-general]')} data-c19-to-general=''>
                general information
              </GoTo>
            }
            data-c19-paste-lock=''
          />
        )}

        {/* click-to-enlarge preview of the aspect's reference images */}
        <MediaViewer
          items={viewer?.items ?? []}
          index={viewer?.index ?? 0}
          open={!!viewer}
          onOpenChange={(open) => !open && setViewer(null)}
          onIndexChange={(index) => setViewer((v) => (v ? { ...v, index } : v))}
          onReplace={canEdit ? replaceImage : undefined}
        />
      </div>
    </Section>
  );
}

/**
 * ПРАВЫЙ УГОЛ ШАПКИ БЛОКА. Макет рисовал здесь `zFromBoard() + counter(drafted, 'drafted aspect',
 * n) + chip('+ aspect') + zMoved()`; владелец (2026-09-06, п.5): «в CONSTRUCTION FROM THE MOODBOARD
 * · 5 OF 5 DRAFTED ASPECTS выглядит криво и излишне» — пилюля источника и счётчик сняты, дверь
 * `+ aspect` уехала вниз списка (п.6). Остаётся ОДНО предупреждение — «moodboard moved on», когда
 * доска ушла вперёд после черновика: оно про потерю, а не про счёт. Стоит в `action` собственной
 * `Section` редактора; экспорт оставлен композитору, который захочет собрать блок из частей.
 */
export function ConstructionAction({ techCardId }: { techCardId: number }): JSX.Element {
  return (
    <div className='flex flex-wrap items-center justify-end gap-1.5' data-c19-aspects-action=''>
      <BoardMovedPill techCardId={techCardId} />
    </div>
  );
}

/**
 * ОДИН АСПЕКТ — ЯРЛЫК, ТЕКСТ, КАДРЫ, ДВЕРЬ (пп. 7–8; разбор в шапке файла).
 *
 * ⚠ ЭТО ОТДЕЛЬНЫЙ КОМПОНЕНТ РАДИ ХУКА, А НЕ РАДИ ОПРЯТНОСТИ. Приёмник медиа (`useMediaIntake`)
 * держит своё состояние — наведение, фокус, очередь приёмки, — и у каждого аспекта оно СВОЁ:
 * ⌘V обязан лечь в тот ряд, над которым указатель, а не во все сразу. В теле `.map()` хук
 * вызвать нельзя (их число менялось бы с числом аспектов), значит ряд обязан быть компонентом.
 */
function AspectRow({
  aspectKey,
  text,
  ids,
  inputIds,
  urlOf,
  mediaOf,
  onText,
  onAddImages,
  onRemoveImage,
  onRemoveAspect,
  onOpenViewer,
  last,
  enhanceContext,
}: {
  aspectKey: string;
  /** Факты карточки для `ai ✦` (`cardFactsContext`). */
  enhanceContext?: string;
  text: string;
  ids: number[];
  /** Кадры, которые ТА ЖЕ карточка держит референсом входа шага FLAT. */
  inputIds: Set<number>;
  urlOf: (id: number) => string;
  mediaOf: (id: number) => common_MediaFull | undefined;
  onText: (text: string) => void;
  onAddImages: (picked: common_MediaFull[]) => void;
  onRemoveImage: (id: number) => void;
  onRemoveAspect: () => void;
  onOpenViewer: (index: number, ids: number[]) => void;
  /** Последний ряд списка: линейки под ним нет, список кончается воздухом (O-48). */
  last: boolean;
}): JSX.Element {
  const label = detailKeyLabel(aspectKey);
  // «DRAFTED» — ИЗ ОДНОГО СОСТОЯНИЯ СТУДИИ (волна 25.09, `drafted-contract.ts`): синяя пилюля у
  // ярлыка и синяя рамка поля, пока текст — ровно тот, что написал черновик, и его не приняли.
  // Правка гасит обе сама; уход из поля после правки ставит запись принятой.
  const draftKey = draftedKey.detail(aspectKey);
  const draftedApi = useDrafted();
  const drafted = draftedApi.isLive(draftKey, text);
  const settle = useAcceptOnEdit(draftKey, text);
  // ПРИЁМНИК РАЗМЕРОМ С РЯД. Раньше ⌘V и бросок ловил полосатый квадрат `+ image`; квадрата больше
  // нет, а жесты остались — теперь их принимает весь ряд аспекта, включая его текстовое поле.
  // Текстовая вставка сюда не доходит: приёмник берёт из буфера только файлы.
  const intake = useMediaIntake({
    accept: 'image',
    purpose: 'construction reference',
    onMedia: onAddImages,
  });

  return (
    <div
      {...intake.regionHandlers}
      className={last ? 'py-3' : 'border-b border-hairline py-3'}
      data-c19-aspect={aspectKey}
      // Пилюля стоит у ярлыка, вне рамки поля: принятие с клавиатуры ведёт фокус в поле этого ряда.
      data-drafted-scope=''
    >
      {/* ЯРЛЫК, А НЕ ЗНАЧЕНИЕ (п.8): метрика подписи поля — 10px, капслок, серый. Имя созданного
          аспекта не правится, и строка это показывает собой. */}
      <div className='flex items-center gap-2'>
        <Text
          size='micro'
          variant='label'
          tracking='label'
          component='span'
          className='min-w-0 flex-1 truncate uppercase'
        >
          {label}
        </Text>
        {/* Пилюля — и есть «принять» этого аспекта (фиксап M3): щелчок снимает пометку. */}
        <DraftedPill
          live={drafted}
          onAccept={() => draftedApi.acceptKey(draftKey)}
          data-c19-prov={aspectKey}
          data-provenance='drafted'
        />
        <Close
          size='sm'
          aria-label={`remove aspect ${label}`}
          onClick={onRemoveAspect}
          data-c19-aspect-drop={aspectKey}
        />
      </div>

      {/* РАМКА ОДНА: пока поле подсвечено, его собственный край снят (`border-0`), и синий край
          обёртки стоит РОВНО там, где стоял серый, — текст не сдвигается ни на пиксель, когда
          подсветка гаснет. Фокус возвращает чернильный край той же обёртке (`focus-within`). */}
      <DraftedField live={drafted} pill={false} className='mt-1.5 focus-within:border-textColor'>
        <Textarea
          name={`detail-${aspectKey}`}
          rows={2}
          maxLength={2000}
          value={text}
          placeholder='how this aspect is made'
          className={drafted ? 'border-0 bg-transparent pb-7' : 'pb-7'}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onText(e.target.value)}
          onFocus={settle.onFocus}
          onBlur={settle.onBlur}
        />
        {/* `ai ✦` НА АКТИВНОМ ПОЛЕ АСПЕКТА (item 41: «в CONSTRUCTION в тексбоксе на актив нет ai
            кнопки»). Ключа «аспект» у сервера нет — ближайший `description` (описание
            конструкции). Запертая карточка гасит кнопку внешним fieldset. */}
        <AiEnhance
          field='description'
          value={text}
          onApply={onText}
          context={enhanceContext}
          maxRunes={2000}
        />
      </DraftedField>

      {/* ЛЕНТА КАДРОВ И ЕЁ ДВЕРЬ — ОДНА СТРОКА, ВСЕГДА ОДНА И ТА ЖЕ (п.7). Ветки «есть кадры /
          нет кадров» здесь НЕТ: строка рисуется одна, дверь стоит последней в ней. Нет кадров —
          в строке остаётся только дверь, и ряд аспекта короче прежнего на добрую треть; есть —
          дверь встаёт хвостом ленты, ничего не прибавляя к её высоте.
          100px, not the 40px these used to be: a construction reference is looked AT — a seam
          finish or a pocket bartack is unreadable at thumbnail size. Под кадром — пилюля
          `in the input`, если та же картинка стоит референсом флэта. */}
      {/* `items-start`, не `items-center`: у кадра, который стоит и во входе, под рамкой висит
          пилюля, и центрирование по строке уводило бы СОСЕДНИЙ кадр вниз на половину её высоты —
          лента переставала стоять по верхнему краю. */}
      <div className='mt-2 flex flex-wrap items-start gap-1.5'>
        {ids.map((id, imgIndex) => {
          const media = mediaOf(id);
          const url = urlOf(id);
          return (
            <div key={id} className='min-w-25' data-c19-aspect-pic={id}>
              <div className='relative size-25 border border-borderColor bg-pageBg'>
                <Button
                  variant='surface'
                  fixedGeometry
                  onClick={() => url && onOpenViewer(imgIndex, ids)}
                  disabled={!url}
                  aria-label='view the image'
                  className='block size-full cursor-zoom-in'
                >
                  {url ? (
                    <Media
                      src={url}
                      alt='ref'
                      pixelPreview={media?.media?.pixelPreview}
                      blurhash={media?.media?.blurhash}
                      aspectRatio='1/1'
                      fit='cover'
                    />
                  ) : (
                    <span className='flex size-full items-center justify-center text-micro'>
                      #{id}
                    </span>
                  )}
                </Button>
                <Close
                  size='sm'
                  aria-label='remove image'
                  onClick={() => onRemoveImage(id)}
                  className='absolute right-0.5 top-0.5 bg-bgColor'
                />
              </div>
              {inputIds.has(id) && (
                <div className='pt-0.5'>
                  <Pill tone='ink'>in the input</Pill>
                </div>
              )}
            </div>
          );
        })}
        {/* Дверь — хвост ленты. Она же говорит про бросок, пока файл тащат над рядом: слово вместо
            подсветки рамки, которой у ряда больше нет. */}
        <MediaSelector
          label='+ image'
          purpose='construction reference'
          aspectRatio={['Custom']}
          allowMultiple
          showVideos={false}
          saveSelectedMedia={onAddImages}
          trigger={
            <Chip dashed data-c19-aspect-image-add={aspectKey}>
              {intake.dragging ? 'drop the image' : '+ image'}
            </Chip>
          }
        />
      </div>
      {intake.dialog}
    </div>
  );
}
