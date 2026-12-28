import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type {
  common_Material,
  common_TechCardBomKind,
  common_TechCardSeam,
} from 'api/proto-http/admin';
import { formatCompositionCell } from 'components/managers/materials/components/material-code';
import { useMaterials } from 'components/managers/materials/components/useMaterials';
import { parseComposition } from 'components/managers/product/components/composition/composition-picker';
import { CompositionModal } from 'components/managers/product/components/composition/composition-modal/composition-modal';
import { compositionToValue } from 'components/managers/product/components/composition/composition-modal/utils';
import { useTechCard } from 'components/managers/tech-cards/components/useTechCardQuery';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import {
  Select,
  addDoorClass,
  Button,
  Close,
  ConfirmationModal,
  DataTable,
  EmptyCell,
  Pill,
  Section,
  Text,
  ComboField,
  CheckboxField,
  DecimalField,
  InputField,
  SelectField,
} from 'ui';

import { EmptyState, GROUP_SEAM } from './core';
import { draftedKey, useDrafted } from './drafted-contract';
import { BoardMovedPill, DraftedPill } from './head/mood-organs';

import {
  KIND_HOME_SECTION,
  kindLabel,
  kindOptionsForSection,
  isKindEligibleSection,
  UNSET_KIND,
} from '../bom-kind';
import { sectionShort } from '../bom-line-picker';
import {
  bomPurposeLabel,
  defaultRoleForPurpose,
  isRollGoodsSection,
  purposeEditorOptions,
  UNSET_PURPOSE,
} from '../bom-purpose';
import { defaultRoleFor, roleCollision } from '../bom-roles';
import {
  bornBomLine,
  changeLinePurpose,
  hasFusingDataForBomLine,
  holdNames,
  lineExitHold,
  releaseBomLineRefs,
} from '../form-writers';
import { unitOptions } from '../tech-card-options';
import { wireInt, type TechCardFormData } from '../schema';
import { useSeamLengthsMm } from '../cut-strips/seam-lengths';
import { cutStripNorm } from '../cut-strips/norm';
import { CutStripModal } from '../cut-strip-editor/cut-strip-fields';
import { useCutStrip } from '../cut-strip-editor/use-cut-strip';
import { useBindingStripTeardown } from '../use-binding-strip-teardown';
import { useTopstitchLineTeardown } from '../use-topstitch-line-teardown';
import { TopstitchThreadModal } from '../topstitch-thread-fields';
import type { TopstitchOperation } from '../topstitch-lines';
import { measured } from '../use-colourway-auto';
import { bomLineHold, type BomLineHold } from '../bom-line-hold';
import { formQtySteps, slotNorm, type FormQtyOperation, type SlotNorm } from './slot-norm';

/**
 * ═══ MATERIAL SLOTS — СЛОТЫ МАТЕРИАЛОВ ВМЕСТО СПЕЦИФИКАЦИИ (B-16 / B-19 / B-20 круга 20) ═══════
 *
 * Владелец дословно: «в место BILL OF MATERIALS оно должно распозновать сколько видов тканей и
 * какие у нас слоты могут быть и потом эти слоты будут наследоваться в уже во вкладке бом их можно
 * добавлять и тут и в бом вкладке» (B-16); «оно должно предлагать и нитки и фурнитуру если она
 * есть и колонки SUPPLIER там не должно быть — выбор уже реальной ткани пер колорвей будет в
 * других вкладках» (B-19); «колонки COLOR и PANTONE … убрать тоже и как то его нормально назвать»
 * (B-20).
 *
 * ─── 1. СЛОТ — ЭТО СТРОКА BOM. ВИД НАД `bomItems[]`, А НЕ НОВАЯ СУЩНОСТЬ ────────────────────────
 *
 * Второго списка «видов тканей» здесь нет и не заводится. Строка BOM УЖЕ есть роль-без-артикула:
 * она называется слотом в коде вкладки BOM (`SlotIdentityFields`), уже рождается черновиком
 * construction, уже группируется по назначению у всех потребителей (раскладки, привязки выкроек,
 * псевдонимы деталей, кат-лист). Отдельная сущность «слот» дала бы ровно то, что владелец называет
 * проблемой, — ВТОРОЕ место, откуда потом «наследовать» в BOM, — и потребовала бы кода
 * наследования, разрешения конфликтов и миграции существующих карточек. Вид над тем же массивом
 * наследует БЕСПЛАТНО: строка, рождённая здесь, стоит на вкладке BOM плиткой в своей группе сразу,
 * без сохранения и без единого дополнительного вызова.
 *
 * ─── 2. ЗАКОН ЗАПИСИ: `setValue`, И НИКОГДА `useFieldArray` ─────────────────────────────────────
 *
 * Во всём дереве ровно ОДИН `useFieldArray` над `bomItems` — редактор вкладки BOM. Два массива
 * полей на одно имя в этом RHF не синхронизируются (память `rhf-fieldarray-mutations-dont-broadcast`),
 * и второй молча терял бы строки первого. Поэтому здесь: чтение — `useWatch`, правка ячейки —
 * обычный лист формы по пути (`bomItems.3.name`), добавление и удаление — `setValue` по КОРНЮ
 * массива: только запись на имя массива переизлучает `_subjects.array` и пересинхронизирует
 * владельца. Владелец при этом смонтирован всегда — вкладки тех-карты СКРЫТЫ атрибутом `hidden`,
 * а не размонтированы (`components/index.tsx`). Сломать это может ровно одно: сделать вкладку BOM
 * условно-рендерящейся.
 *
 * ─── 3. ТАБЛИЦА БЕСЦВЕТНА И БЕЗАРТИКУЛЬНА — ЭТО РЕШЕНИЕ, А НЕ ЭКОНОМИЯ ──────────────────────────
 *
 * B-16 просил колонку PANTONE с подсказкой, B-20 — убрать COLOR и PANTONE. Противоречие разрешено
 * в пользу бесцветности, и не по хронологии сообщения, а по модели данных: цвет — факт КОЛОРВЕЯ
 * (`common_TechCardColorwayUsage` несёт `color`/`pantone` по строке рецепта), поэтому один слот в
 * трёх колорвеях имеет ТРИ пантона, а в ячейку влезает один. Сам B-19 говорит это прямым текстом:
 * «выбор уже реальной ткани пер колорвей будет в других вкладках».
 *
 * ⚠ ЧТО ИМЕННО СТАЛО С ПАНТОНОМ СТРОКИ — СКАЗАНО ЗДЕСЬ ПРЯМО, ПОТОМУ ЧТО РАНЬШЕ ЗДЕСЬ СТОЯЛА
 * НЕПРАВДА. Подпись обещала, что «`pantone-picker.tsx` цел», а соседняя (`studio-tab.tsx`) — что
 * «новая таблица берёт их себе»; таблица их не взяла, и пикер остался БЕЗ ЕДИНОГО ВЫЗЫВАЮЩЕГО во
 * всём `src/`. Файлы сняты вместе с блоком, который их звал (`construction-bom-table.tsx`), — по
 * тому же правилу, по которому сняты B-11 и B-12: спрятанный орган возвращается следующим
 * вызывающим, а мёртвый файл под обещанием «его возьмут» живёт кругами.
 *
 * ПОЛЕ ПРИ ЭТОМ ЖИВО И НИЧЕГО НЕ ТЕРЯЕТ: колонка `tech_card_bom_item.pantone` (0363) на месте,
 * `bomItems[].pantone` возится схемой и мапперами ПРОТИВ ПОТЕРИ (см. довод у самого поля в
 * `schema.ts`), и ПИШЕТ его сегодня ровно один автор — черновик construction
 * (`head/construction-draft-model.ts`), то есть модель. РУЧНОГО редактора у него в этом клиенте
 * нет ни на одной вкладке, и это осознанно: цвет — факт КОЛОРВЕЯ, и выбирают его там.
 *
 * Артикул, поставщик и цена не показываются по той же причине: слот — это РОЛЬ в изделии, а не
 * покупка. Дверь `›` ведёт в редактор ЭТОЙ строки на вкладке BOM, где артикул и выбирают вместе со
 * снимком его каталожных полей (писатель один — пикер здесь оставил бы на строке цену прошлого
 * артикула, и по ней побежал бы костинг).
 */

type Line = NonNullable<TechCardFormData['bomItems']>[number];
/**
 * ТРИ СЕМЕЙСТВА — ОДНА ТАБЛИЦА (B-19: «должно предлагать и нитки и фурнитуру если она есть»).
 * Три отдельных блока превратили бы секцию в лестницу из шести коробок, а «блок никогда не
 * содержит блок» запрещает вложить три таблицы-блока в одну. Заголовок-строка внутри таблицы —
 * ровно та ступень лестницы правил, которую DESIGN.md отводит под-группе.
 */
type Family = 'cloth' | 'thread' | 'hardware';

const FAMILY_ORDER: Family[] = ['cloth', 'thread', 'hardware'];

/** Слово семейства — в плейсхолдере рождения под таблицей и на пилюле строки (макет: `CLOTH`
 *  ink, `THREAD` / `HARDWARE` обычная). Одно слово, как в макете: «& trims» — не семейство. */
const FAMILY_TITLE: Record<Family, string> = {
  cloth: 'cloth',
  thread: 'thread',
  hardware: 'hardware',
};

/** Секция, которой рождается строка по выбору своего семейства в плейсхолдере. */
const FAMILY_SEED_SECTION: Record<Family, string> = {
  cloth: 'TECH_CARD_BOM_SECTION_FABRIC',
  thread: 'TECH_CARD_BOM_SECTION_THREAD',
  hardware: 'TECH_CARD_BOM_SECTION_HARDWARE',
};

/**
 * ЕДИНИЦА, В КОТОРОЙ СЕМЕЙСТВО СЧИТАЕТСЯ ПО УМОЛЧАНИЮ — ПОДСКАЗКА В ПУСТОМ ПОЛЕ, А НЕ ЗНАЧЕНИЕ.
 * Ткань и нитку меряют метрами, фурнитуру считают штуками; напечатать это серым дешевле, чем
 * заставлять руку выбирать очевидное. Записать за человека — нельзя: `unit` входит в подписываемый
 * дайджест MATERIALS (см. блок над таблицей).
 */
const FAMILY_UNIT_HINT: Record<Family, string> = { cloth: 'm', thread: 'm', hardware: 'pcs' };

function familyOf(section?: string): Family {
  // Рулонный товар — те же четыре секции, что раскладываются и несут назначение.
  if (isRollGoodsSection(section)) return 'cloth';
  if (section === 'TECH_CARD_BOM_SECTION_THREAD') return 'thread';
  // Всё остальное — фурнитура, отделка, лейблы, упаковка, прочее: одна пара глаз на них хватает.
  return 'hardware';
}

/** Кто держит эту строку — колорвей (его SKU) или лист выкроек — держит ✕ и называет причину. */
type Blocker = { sku: string } | { sheet: string };

const blockerWord = (blockers: Blocker[]): string => {
  const skus = blockers.flatMap((b) => ('sku' in b ? [b.sku] : []));
  const sheets = blockers.flatMap((b) => ('sheet' in b ? [b.sheet] : []));
  return [
    skus.length > 0 ? `colourway ${skus.join(', ')}` : '',
    sheets.length > 0 ? `patterns ${sheets.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
};

export function MaterialSlots({
  techCardId,
  readOnly,
  auxMode = null,
  onGoTab,
}: {
  techCardId?: number;
  readOnly?: boolean;
  auxMode?: 'own' | 'bought' | null;
  /** Дверь на вкладку BOM: `?tab=bom&bom=<line_key>` — существующий диплинк редактора строки. */
  onGoTab?: (tab: string, extra?: Record<string, string>) => void;
}) {
  const { control, getValues, setValue, setFocus } = useFormContext<TechCardFormData>();
  const teardownBinding = useBindingStripTeardown();
  const teardownTopstitch = useTopstitchLineTeardown();
  const lines = (useWatch({ control, name: 'bomItems' }) ?? []) as Line[];
  const sizeIds = (useWatch({ control, name: 'sizeIds' }) ?? []).map(wireInt);
  // REPEATS-правки шагов видны в NORM сразу: шаги читаются из живой формы, не из прочитанной карты.
  const operations = useWatch({ control, name: 'operations' }) as FormQtyOperation[] | undefined;
  const cutStrips = useWatch({ control, name: 'cutStrips' });
  const { data: materialsData } = useMaterials('', true);
  const materials = useMemo(() => materialsData?.materials ?? [], [materialsData]);

  // Единственное, ради чего читается карточка: рецепты колорвеев пишутся СВОИМ RPC, эта форма их
  // не видит в своём состоянии и не может очистить своим сохранением — значит и удалять строку,
  // на которую они смотрят, отсюда нельзя. Ключ запроса тот же, что у редактора карточки, поэтому
  // это попадание в кэш, а не второй сетевой вызов.
  const { data: card } = useTechCard(techCardId);
  const colorways = card?.colorways;
  const seamLengthsMm = useSeamLengthsMm(card?.seams);
  const readOperations = card?.techCard?.operations;
  const qtySteps = useMemo(
    () => formQtySteps(operations, readOperations),
    [operations, readOperations],
  );
  const cutKeys = useMemo(
    () => new Set((cutStrips ?? []).map((strip) => strip.bomLineKey?.trim() ?? '').filter(Boolean)),
    [cutStrips],
  );
  const [openStripKey, setOpenStripKey] = useState('');
  const [openTopstitchKey, setOpenTopstitchKey] = useState('');
  const topstitchKeys = useMemo(
    () =>
      new Set(
        ((operations ?? []) as TopstitchOperation[]).flatMap((operation) =>
          (operation.topstitchLines ?? []).map((line) => line.bomLineKey).filter(Boolean),
        ),
      ),
    [operations],
  );

  const stripNorm = (line: Line): string =>
    cutStripNorm(card?.cutStripNorms, line.lineKey, card?.techCard?.baseSampleSizeId);

  // Сверка по `bom_item_id`, а `line_key` только запасным путём — ровно так же, как это делает
  // вкладка BOM: чтение не отдаёт `bom_line_key` на usage вовсе, и это тот же FK, на котором
  // сервер отвечает RESTRICT. Ни разу не сохранённая строка имеет id 0, и сослаться на неё некому.
  const blockersOf = (line: Line): Blocker[] => {
    // Deleting INTERLINING is an explicit cascade: its colourway usage and fusing-owned pattern
    // state leave in the same backend transaction. Other material families keep their blockers.
    if (line.section === 'TECH_CARD_BOM_SECTION_INTERLINING') return [];
    const key = line.lineKey?.trim() ?? '';
    const bomItemId = wireInt(line.id);
    const users: Blocker[] = (colorways ?? [])
      .filter((c) =>
        (c.usages ?? []).some(
          (u) =>
            (bomItemId > 0 && wireInt(u.bomItemId) === bomItemId) ||
            (!!key && u.bomLineKey === key),
        ),
      )
      .map((c, index) => ({
        sku: c.baseSku?.trim() || c.colorCode?.trim() || `colourway ${index + 1}`,
      }));
    // The last line of a fabric scope holds that scope's sheets, piece links and markers: gone, they
    // would sit «without a material». Named like the colourways, and cleared the same way — elsewhere.
    const held = key ? holdNames(lineExitHold(getValues, key, card?.markers)) : [];
    return [...users, ...held.map((sheet) => ({ sheet }))];
  };

  /**
   * ПОРЯДОК ТАБЛИЦЫ = ПОРЯДОК МАССИВА. Строки не фильтруются и не пересортировываются: индекс
   * строки таблицы — это НАСТОЯЩИЙ индекс формы, и по нему же пишутся ячейки. Семейства собираются
   * ПОЗИЦИЯМИ, а не копиями строк, — копия развела бы экран с формой на первой же правке.
   */
  const families = useMemo(() => {
    const buckets: Record<Family, number[]> = { cloth: [], thread: [], hardware: [] };
    lines.forEach((l, i) => buckets[familyOf(l.section)].push(i));
    return FAMILY_ORDER.map((key) => ({ key, rows: buckets[key] })).filter(
      (f) => f.rows.length > 0,
    );
  }, [lines]);

  // ФОКУС ЕДЕТ ЗА РОЖДЁННОЙ СТРОКОЙ, И ТОЛЬКО ЗА НЕЙ. Ключ запоминается в ref, а не в состоянии:
  // это не то, что рисуется, а разовое намерение — и оно обязано пережить ровно один рендер.
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const key = pendingFocus.current;
    if (!key) return;
    const i = lines.findIndex((l) => l.lineKey === key);
    if (i < 0) return;
    pendingFocus.current = null;
    setFocus(`bomItems.${i}.name` as never);
  }, [lines, setFocus]);

  const addSlot = (family: Family) => {
    const cur = (getValues('bomItems') ?? []) as unknown[];
    // Роль пустая НАМЕРЕННО: назвать слот — это и есть тот единственный ответ, ради которого чип
    // нажимают. Пустая роль у непривязанной строки — видимый долг (zod встаёт на этой же ячейке),
    // а не мусор, и молча она не исчезает.
    const line = bornBomLine({ section: FAMILY_SEED_SECTION[family], name: '' });
    pendingFocus.current = line.lineKey as string;
    setValue('bomItems', [...cur, line] as never, { shouldDirty: true });
  };

  // ✕ СПРАШИВАЕТ, А НЕ СНОСИТ (владелец: «why can we remove a material slot without a single
  // warning»). Подтверждение держит КЛЮЧ строки, а не индекс: пока окно открыто, массив может
  // сдвинуться (черновик дописал строку), и индекс указал бы на соседа. Чистка ссылок — та же,
  // что у вкладки BOM (`releaseBomLineRefs`): операции, детали, лейблы.
  // Строка без ключа (старая, ни разу не пересохранённая) адресуется индексом — как раньше.
  const [confirm, setConfirm] = useState<{ index: number; key: string } | null>(null);
  const slotIndex = (c: { index: number; key: string }, list: Line[]) =>
    c.key ? list.findIndex((l) => l.lineKey?.trim() === c.key) : c.index;
  const confirmLine = confirm ? lines[slotIndex(confirm, lines)] : undefined;
  const confirmDeletesFusing = confirmLine
    ? hasFusingDataForBomLine(getValues, confirmLine)
    : false;
  const askRemove = (index: number) =>
    setConfirm({ index, key: lines[index]?.lineKey?.trim() ?? '' });
  const removeSlot = async (c: { index: number; key: string }): Promise<boolean> => {
    const cur = (getValues('bomItems') ?? []) as Line[];
    const at = slotIndex(c, cur);
    const line = cur[at];
    if (!line || blockersOf(line).length > 0) return false;
    const lineKey = line.lineKey?.trim() ?? '';
    if (lineKey && !(await teardownBinding({ bomLineKeys: [lineKey] }))) return false;
    if (lineKey) teardownTopstitch({ bomLineKeys: [lineKey] });
    releaseBomLineRefs(getValues, setValue, line);
    setValue('bomItems', cur.filter((_, j) => j !== at) as never, { shouldDirty: true });
    return true;
  };

  const goToLine = (line: Line) =>
    onGoTab?.('bom', line.lineKey?.trim() ? { bom: line.lineKey.trim() } : {});

  // «DRAFTED» — ИЗ ОДНОГО СОСТОЯНИЯ СТУДИИ (волна 25.09, `drafted-contract.ts`): рождённая
  // черновиком строка носит синюю `drafted`, пока стоит на карточке и её не приняли (`accept all`
  // в блоке черновика или правка ячейки строки); набранная рукой пилюли не носит вовсе.
  const drafted = useDrafted();
  const draftedOf = (line: Line): boolean =>
    !!line.lineKey?.trim() && drafted.isLive(draftedKey.bom(line.lineKey.trim()));

  /**
   * ОДНА ДВЕРЬ РОЖДЕНИЯ, И ОНА ВНИЗУ СПИСКА (п. 13 владельца, дословно: «вместо + CLOTH + THREAD
   * + HARDWARE сверху — снизу просто плейсхолдер, где выбираешь пункт»).
   *
   * Три чипа в шапке были ТРЕМЯ кнопками на один жест, да ещё и в противоположном от списка
   * углу: рука выбирала семейство наверху, а строка появлялась внизу. Теперь орган один и стоит
   * там, где появится результат, — селект под последней строкой таблицы; выбор семейства И ЕСТЬ
   * нажатие, поэтому второй кнопки «добавить» рядом нет. Селект возвращается в исходную подпись
   * сразу после рождения: он не хранит состояние, он его СОВЕРШАЕТ.
   *
   * ВИД — ДОМАШНИЙ РЯД-ПЛЕЙСХОЛДЕР (владелец, 2026-09-26, O-49: «add a slot должен быть оформлен
   * по дизайну как плейсхолдер как везде мы это делаем»). Тот же пунктирный ряд во всю ширину, что
   * `+ aspect` у CONSTRUCTION (`details-editor.tsx`): та же рамка, те же поля, кегль и ховер, и
   * левый край — край рядов над ним, а не поле ячейки. Орган остался нативным селектом, сменился
   * только вид: `block` вместо `flex` (внутренность селекта раскладывает браузер), и знак ▾ в
   * подписи остаётся — `appearance-none` снимает родную стрелку, и без знака список не отличить
   * от кнопки.
   */
  const addPlaceholder = readOnly ? null : (
    <Select
      native
      data-b16-family-select=''
      aria-label='add a material slot'
      value=''
      onChange={(e) => {
        const family = e.target.value as Family | '';
        if (family) addSlot(family);
      }}
      className={cn(addDoorClass(), 'block cursor-pointer appearance-none')}
    >
      <option value=''>+ add a slot ▾</option>
      {FAMILY_ORDER.map((family) => (
        <option key={family} value={family}>
          {FAMILY_TITLE[family]}
        </option>
      ))}
    </Select>
  );

  return (
    <Section
      title='material slots'
      /* T58 (05.10): подзаголовок «— what this is made of» снят по слову владельца. */
      /* ⚠ ШАПКА ПУСТА, КРОМЕ ПРЕДУПРЕЖДЕНИЯ, И ЭТО РЕШЕНИЕ ВЛАДЕЛЬЦА (п. 12): «FROM THE MOODBOARD
         · 4 OF 6 DRAFTED SLOTS — не нужно, убрать». Пилюля происхождения и счётчик черновика
         ушли; провенанс отдельной строки по-прежнему стоит в её собственной колонке `from`, где
         он относится к чему-то конкретному. `moodboard moved on` остаётся: это не украшение
         счёта, а предупреждение, что доска ушла вперёд написанного. */
      action={<BoardMovedPill techCardId={techCardId ?? 0} />}
      /* ШОВ ОДИН НА ВЕСЬ ШАГ MOOD (r3b, M-1) — `GROUP_SEAM`, 20px, как у соседних блоков шага. */
      className={GROUP_SEAM}
    >
      <div data-b16-slots=''>
        {lines.length === 0 ? (
          <EmptyState>
            <span className='uppercase text-textColor'>no material slots yet</span>
            {readOnly ? '' : ' · draft the construction above, or add one by hand'}
          </EmptyState>
        ) : (
          /**
           * ═══ EST USAGE — ЕДИНСТВЕННОЕ «СКОЛЬКО», КОТОРОЕ У СЛОТА ЕСТЬ, И ОНО СОВЕЩАТЕЛЬНОЕ ═════
           *
           * Владелец тем же дыханием, что и сам блок: «EST USAGE тоже апроксимация аи» (B-16), и
           * рядом — «так же можно менять руками все поля». Оба слова взяты дословно: колонку
           * заполняет черновик construction, а ячейка при этом остаётся живой рукой.
           *
           * ПОЧЕМУ СВОЁ ПОЛЕ (0365), А НЕ `qty_per_garment` И НЕ РЕЦЕПТ КОЛОРВЕЯ. У мерной строки
           * на стадии замысла нет ни одного адреса «сколько»: норма живёт в рецепте колорвея,
           * которого ещё нет. У счётной адрес есть — `qty_per_garment`, — но это ПОДПИСАННАЯ норма
           * закупки: она входит в себестоимость, в потребность цеха и в проекцию подписи MATERIALS,
           * и приближение модели там означало бы, что кнопка черновика правит деньги и протухает
           * утверждённые подписи. Два поля — «оценка тканям» и «qty фурнитуре» — были бы ложным
           * расщеплением одного вопроса. Поэтому одно поле на любой секции, всегда советующее и
           * никогда не деньги: его не читают ни костинг, ни план материалов, ни кат-лист.
           *
           * ⚠ ОТСУТСТВИЕ ОСТАЁТСЯ ОТСУТСТВИЕМ, И ЭТО НЕ ФИГУРА РЕЧИ. У `google.type.Decimal` нет
           * `optional`, поэтому сервер знает ровно два способа услышать пустоту: ключа НЕТ — «не
           * трогай сохранённое», `{value:''}` — «очисти». Форма держит это различие своим третьим
           * состоянием (`undefined` против `''`, довод у `estUsageOut` в `schema.ts`), а экран
           * обязан ему соответствовать: у строки без оценки ячейка ПУСТА, и сохранение из неё не
           * говорит про оценку ничего. Ровно так эта строка кода перестаёт быть тем, чем в этом
           * репозитории уже был пантон, — командой «очисти», выехавшей из дефолта схемы.
           *
           * ЕДИНИЦА — СУЩЕСТВУЮЩЕЕ ПОЛЕ СТРОКИ (`unit`), И ПИСАТЕЛЬ У НЕГО ТОТ ЖЕ, ЧТО НА ВКЛАДКЕ
           * BOM: открытый список-подсказка (`ComboField` + `unitOptions`), а не закрытый. Radix
           * Select над чужим написанием («yd» от модели) нарисовал бы ПУСТОЙ триггер и стёр бы его
           * первым же выбором — та же ловушка, ради которой ниже дописываются отключённые пункты
           * назначения и вида. Умолчание семейства («m» ткани и нитке, «pcs» фурнитуре) стоит
           * ПЛЕЙСХОЛДЕРОМ и НИКОГДА не записывается за человека: `unit` входит в подписываемый
           * дайджест MATERIALS, и запись туда как побочный эффект набора совещательного числа
           * протухила бы подпись — ту самую, которую эта колонка обязана не трогать.
           */
          /* ⚠ `py-stack` ВМЕСТО ШТАТНЫХ `py-1` — ПРОСЬБА ВЛАДЕЛЬЦА (п. 14: «между рядами сделай
             больше гэп»), и она не про вкус: в строке теперь три составных органа (имя+пилюля,
             состав, число+единица), и на четырёх пикселях они читались одной кашей. Волосяная
             линия остаётся — разделяет по-прежнему она, воздух её только даёт разглядеть. */
          /* ⚠ ОДНА СЕТКА НА ВСЕ СТРОКИ (п. 50 владельца: «все блоки разного размера постоянно … кривая
             таблица»). `table-fixed` + `colgroup`: ширины колонок задаёт таблица, а не содержимое
             ячеек, поэтому ни длина имени, ни пилюля семейства, ни выбранное назначение не двигают
             соседние колонки. Ширина колонки оси — по самому длинному известному ярлыку
             («mesh / second layer»), остальное режется многоточием с полным текстом в `title`.
             На телефоне имя и действия занимают первую строку, назначение и норма — вторую. */
          <DataTable className='min-w-0 table-fixed sm:min-w-293.5 sm:[&_td]:py-stack max-sm:block max-sm:[&>tbody]:block max-sm:[&>tbody>tr>td]:border-b-0 max-sm:[&>tbody>tr>td]:p-0 max-sm:[&>tbody>tr>td]:min-w-0'>
            <colgroup className='max-sm:hidden'>
              <col />
              <col className='w-20 sm:w-50' />
              <col className='hidden sm:table-column sm:w-[18%]' />
              <col className='hidden sm:table-column sm:w-37.5' />
              {auxMode !== 'bought' && <col className='w-20 sm:w-16' />}
              {auxMode !== 'bought' && <col className='hidden sm:table-column sm:w-16' />}
              <col className='hidden sm:table-column sm:w-36' />
              <col className='hidden sm:table-column sm:w-22.5' />
              <col className='w-16 sm:w-27.5' />
            </colgroup>
            <thead className='max-sm:sr-only'>
              <tr>
                <th data-align='left'>component</th>
                {/* ОДНА КОЛОНКА НА ДВЕ ВЗАИМОИСКЛЮЧАЮЩИЕ ОСИ: назначение бывает только у
                    рулонного товара, вид — только вне его (и не у лейблов), поэтому в ячейке
                    всегда ровно один контрол или прочерк, и двух тут не бывает по построению. */}
                <th data-align='left'>purpose / kind</th>
                <th data-align='left' className='hidden sm:table-cell'>
                  composition
                </th>
                <th className='hidden sm:table-cell'>est usage</th>
                {auxMode !== 'bought' && <th>{auxMode === 'own' ? 'norm / pc' : 'norm'}</th>}
                {auxMode !== 'bought' && <th className='hidden sm:table-cell'>spare</th>}
                <th data-align='left' className='hidden sm:table-cell'>
                  cut
                </th>
                <th data-align='left' className='hidden sm:table-cell'>
                  from
                </th>
                <th>
                  <span className='sr-only'>row actions</span>
                </th>
              </tr>
            </thead>
            {/* ПЛОСКИЙ СПИСОК, ПИЛЮЛЯ СЕМЕЙСТВА В КАЖДОЙ СТРОКЕ — как в макете; заголовков
                семейств нет. Порядок — семействами (ткань, нитки, фурнитура), позициями формы. */}
            <tbody>
              {families.flatMap((family) =>
                family.rows.map((index) => (
                  <SlotRow
                    key={lines[index].lineKey || `row-${index}`}
                    index={index}
                    family={family.key}
                    drafted={draftedOf(lines[index])}
                    onEdited={(line) =>
                      line.lineKey?.trim() && drafted.acceptKey(draftedKey.bom(line.lineKey.trim()))
                    }
                    lines={lines}
                    readOnly={!!readOnly}
                    onGo={onGoTab ? goToLine : undefined}
                    onRemove={askRemove}
                    blockersOf={blockersOf}
                    norm={stripNorm(lines[index])}
                    topstitch={topstitchKeys.has(lines[index].lineKey?.trim() ?? '')}
                    hold={bomLineHold(
                      lines[index].lineKey,
                      cutStrips,
                      operations as TopstitchOperation[] | undefined,
                    )}
                    counted={slotNorm(lines[index], qtySteps, cutKeys)}
                    auxMode={auxMode}
                    sizeIds={sizeIds}
                    seams={card?.seams ?? []}
                    material={materials.find(
                      (material) => wireInt(material.id) === wireInt(lines[index].materialId),
                    )}
                    onOpenStrip={setOpenStripKey}
                    onOpenTopstitch={setOpenTopstitchKey}
                  />
                )),
              )}
            </tbody>
          </DataTable>
        )}
        {/* ДВЕРЬ — ПОД СПИСКОМ, А НЕ ЕГО ПОСЛЕДНЕЙ СТРОКОЙ (владелец, 2026-09-26, O-48: «после
            последнего чилда в списке не делать подчеркивание и если еще снизу есть плейсхолдер
            для добавления делать гэп между последним элементом и плейсхолдером побольше»).
            Последний слот кончается воздухом — линейку под последней строкой снимает сам
            `DataTable`, — а дверь отступает от него на шаг (16px), и только когда слоты есть: под
            фразой пустого списка она стоит штатным шагом блока (10px), отступать ей там не от
            чего. Строкой таблицы дверь больше не стоит: это не запись, а место, где запись
            появится, и её левый край — край рядов, а не поле ячейки (O-49). */}
        {addPlaceholder && (
          <div data-b16-add-row='' className={lines.length > 0 ? 'mt-4' : 'mt-stack'}>
            {addPlaceholder}
          </div>
        )}
      </div>
      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={!!confirmLine}
        onOpenChange={(o) => {
          if (!o) setConfirm(null);
        }}
        onConfirm={() => {
          if (!confirm) return;
          void removeSlot(confirm).then((removed) => {
            if (removed) setConfirm(null);
          });
        }}
        title='delete slot?'
        confirmLabel='delete slot'
        width='sm'
      >
        <Text size='micro' variant='label'>
          {confirmDeletesFusing ? 'fusing data deleted' : 'slot and links deleted'}
        </Text>
      </ConfirmationModal>
      <CutStripModal
        openKey={openStripKey}
        onClose={() => setOpenStripKey('')}
        sizeIds={sizeIds}
        seams={card?.seams ?? []}
        readOnly={!!readOnly}
        seamLengthsMm={seamLengthsMm}
      />
      <TopstitchThreadModal
        openKey={openTopstitchKey}
        onClose={() => setOpenTopstitchKey('')}
        norms={card?.cutStripNorms}
        baseSizeId={card?.techCard?.baseSampleSizeId}
        readOnly={!!readOnly}
      />
    </Section>
  );
}

function SlotRow({
  index,
  family,
  drafted,
  onEdited,
  lines,
  readOnly,
  onGo,
  onRemove,
  blockersOf,
  norm,
  topstitch,
  hold,
  counted,
  auxMode,
  sizeIds,
  seams,
  material,
  onOpenStrip,
  onOpenTopstitch,
}: {
  index: number;
  family: Family;
  /** Строка рождена черновиком и ещё не просмотрена — синяя пилюля и лёгкий синий фон строки. */
  drafted: boolean;
  /** Правка ячейки этой строки и уход из неё — строка просмотрена. Пилюля зовёт то же (M3). */
  onEdited: (line: Line) => void;
  lines: Line[];
  readOnly: boolean;
  onGo?: (line: Line) => void;
  onRemove: (index: number) => void;
  blockersOf: (line: Line) => Blocker[];
  norm: string;
  topstitch: boolean;
  /** Строку режут полосы или шьют линии отстрочки: единица и назначение заперты (Р2). */
  hold: BomLineHold;
  /** Счётная норма слота: Σ шагов, ручное число или ничего (мерная / режется в длину). */
  counted: SlotNorm;
  auxMode: 'own' | 'bought' | null;
  sizeIds: number[];
  seams: common_TechCardSeam[];
  material?: common_Material;
  onOpenStrip: (lineKey: string) => void;
  onOpenTopstitch: (lineKey: string) => void;
}) {
  const { getValues, setValue } = useFormContext<TechCardFormData>();
  const teardownBinding = useBindingStripTeardown();
  const line = lines[index];
  const cutStrip = useCutStrip({
    line,
    sizeIds,
    seams,
    material,
    placement: line.name,
  });
  const section = line.section;
  const rollGoods = isRollGoodsSection(section);
  const kindEligible = isKindEligibleSection(section);
  const kindItems = kindOptionsForSection(section);

  const purposeSet = !!line.purpose && line.purpose !== UNSET_PURPOSE;
  const kindSet = !!line.kind && line.kind !== UNSET_KIND;

  /**
   * ЧУЖОЙ ТОКЕН ДОПИСЫВАЕТСЯ В СПИСОК ОТКЛЮЧЁННЫМ ПУНКТОМ — тем же приёмом, что на вкладке BOM.
   * Radix рисует над значением, которого нет среди пунктов, ПУСТОЙ триггер: экран говорит «не
   * задано» там, где форма держит `zipper`, и первый же выбор молча затирает его. Причина у вида
   * бывает двух родов (вид живёт в одной домашней секции — строку перевезли; либо токен новее
   * этой сборки), у назначения — только вторая, и подписи обязаны их различать.
   */
  const foreignPurpose =
    purposeSet && rollGoods && !purposeEditorOptions.some((o) => o.value === line.purpose);
  const foreignKind = kindSet && kindEligible && !kindItems.some((i) => i.value === line.kind);
  const kindHome = kindSet ? KIND_HOME_SECTION[line.kind as common_TechCardBomKind] : undefined;

  // Роль по умолчанию как ПОДСКАЗКА в пустом поле, а не как значение: назначение уже сказано, и
  // повторять его руками незачем — но и присваивать за человека нечего.
  const rolePlaceholder =
    (rollGoods ? defaultRoleForPurpose(line.purpose) : kindLabel(line.kind)) ||
    defaultRoleFor(section) ||
    'name this slot';

  // Совещательно, никогда не блокирует: две строки на одну роль законны (полочка и капюшон), но
  // роль печатается без квалификатора секции всюду, где её читают, поэтому дубль стоит назвать.
  const duplicate = roleCollision(lines, line.name, index) >= 0;
  /* Полный текст оси для `title` ячейки: ярлык в ней режется многоточием, а не переносится. */
  const axisTitle = rollGoods
    ? bomPurposeLabel(line.purpose)
    : kindEligible
      ? kindLabel(line.kind) ?? sectionShort(section) ?? undefined
      : undefined;

  const rawFiber = (line.composition ?? '').trim();
  /**
   * ═══ СОСТАВ ПРИВЯЗАННОЙ СТРОКИ — СНИМОК КАТАЛОГА, И ПИСАТЬ ЕГО ЗДЕСЬ НЕЛЬЗЯ ═══════════════════
   *
   * У строки, привязанной к артикулу, `composition` — это НЕ то, что человек про эту роль думает, а
   * СНИМОК каталожного артикула, который кладёт туда `materialLineFields`
   * (`materials/components/material-code.ts` — `materialCompositionCode`). У структурно заведённого
   * материала снимок — JSON: `{"fibre":[{"code":"Cotton","percent":60},…]}`.
   *
   * ⚠ ЗДЕСЬ СТОЯЛ СВОБОДНЫЙ ТЕКСТОВЫЙ ПИСАТЕЛЬ НА КАЖДОЙ СТРОКЕ, И ОН ТИХО ПОРТИЛ ДАННЫЕ. Оператор
   * видел в ячейке фигурные скобки, «прибирал» их или ронял одну — и снимок заменялся. Экран при
   * этом не краснел НИГДЕ: вкладка BOM у привязанной строки читает состав с САМОГО МАТЕРИАЛА
   * (`bom-field.tsx` — плита каталога), а не со строки, поэтому там всё выглядело правильно; а
   * `parseCompositionCode` на испорченной строке возвращает ноль долей, и ярлык ухода молча терял
   * волокна. Отказ ячейки — единственное место, где эту потерю видно ВОВРЕМЯ.
   *
   * Поэтому правило ровно то же, что на вкладке BOM (`bom-field.tsx:1110-1113`): привязана — только
   * читаем, и сказано почему; не привязана — поля ЕЁ, и пишет их тот же орган, что там же.
   */
  const linked = wireInt(line.materialId) > 0;
  // Полосы и линии отстрочки держат единицу и назначение строки: смена превращала карту в
  // несохраняемую. Сняли полосы и линии — ячейки снова живые (всё из живой формы).
  const unitLocked = linked || hold.held;
  /**
   * ЧИТАЕМАЯ ПРОЕКЦИЯ СНИМКА. Сырой JSON человеку нечитаем, а показать его сырым — ровно тот
   * дефект, ради которого `formatCompositionCell` и написана (она же стоит на бумаге). Пусто в
   * ответ на неразборный JSON — намеренно, поэтому падение назад на `rawFiber` ниже: строка,
   * которую разобрать нечем, всё равно обязана быть видна, иначе «состав пуст» соврёт.
   */
  const readableFiber = formatCompositionCell(rawFiber);

  /**
   * У НИТКИ НЕТ СОСТАВА ИЗДЕЛИЯ (D-44; владелец, O-47: «THREAD не должен добалятся в композишен в
   * MATERIAL SLOTS»). Нитка сшивает вещь, а не составляет её, и на ярлык не идёт: у её строки здесь
   * прочерк — ни двери, ни текста. Значение в форме не трогается, снимок артикула лежит там инертно.
   */
  const noFibre = family === 'thread';

  /**
   * ОЦЕНКА ЧИТАЕТСЯ БЕЗ ЕДИНОГО ДЕФОЛТА. `estUsage` у строки без оценки — `undefined`, и оно
   * ОБЯЗАНО таким остаться до самого провода: `?? ''` здесь — местная переменная для рендера, а не
   * запись в форму. Стоит подставить пустоту в форму — и сохранение начнёт говорить «очисти» за
   * каждую строку, которой оценку никто не давал.
   */
  const est = (line.estUsage ?? '').trim();
  const unit = (line.unit ?? '').trim();
  const unitHint = FAMILY_UNIT_HINT[familyOf(section)];

  const blockers = blockersOf(line);
  const blocked = blockers.length > 0;
  const ownNormEligible = auxMode === 'own' && measured(section) && !cutStrip.checked && !topstitch;
  const ownNorm = (line.consumptionPerUnit ?? '').trim();

  /* ПРАВКА ЯЧЕЙКИ = ПРОСМОТР (D-07). Строка спецификации — вещь, а не текст: её живость меряется
     существованием, и правка имени рамку сама не гасит. Поэтому строка сравнивает свои поля на
     входе фокуса в неё и на выходе из неё; разошлись — строка принята. Переход фокуса между
     ячейками ОДНОЙ строки — не выход (`relatedTarget` внутри). */
  const rowSig = [
    line.name,
    line.composition,
    line.estUsage,
    line.consumptionPerUnit,
    line.qtyPerGarment,
    line.spareQty,
    line.unit,
    line.purpose,
    line.kind,
  ]
    .map((v) => String(v ?? ''))
    .join('\u0001');
  const sigAtFocus = useRef<string | null>(null);

  return (
    <tr
      data-b16-row={index}
      data-drafted={drafted || undefined}
      className={cn(
        'max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_6rem] max-sm:items-center max-sm:gap-2 max-sm:border-b max-sm:border-hairline max-sm:py-stack',
        drafted && 'bg-warning/5',
      )}
      onFocusCapture={() => {
        if (sigAtFocus.current === null) sigAtFocus.current = rowSig;
      }}
      onBlurCapture={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        const was = sigAtFocus.current;
        sigAtFocus.current = null;
        if (was !== null && was !== rowSig) onEdited(line);
      }}
    >
      {/**
       * ═══ ОДНА СТРОКА — ОДНО ПОЛЕ И ОДНА ПИЛЮЛЯ (п. 9 владельца) ════════════════════════════
       *
       * Дословно: «три прямоугольника, два кликабельных один под другим (CLOTH), расстояния
       * разные, слишком близко, неорганично». Стопка была не «плотной», а РАЗНОРОДНОЙ: поле
       * имени, читаемая пилюля и чужой по смыслу селект оси стояли одной колонкой с тремя
       * разными зазорами, и глаз читал их как три равных органа.
       *
       * Теперь: имя — единственный контрол ячейки, пилюля семейства стоит СПРАВА от него на той
       * же линии (она read-only и по типу — `Pill`, а не `Chip`, то есть нажать её нельзя по
       * построению), ось назначения/вида уехала в СВОЮ колонку. Зазор в строке ровно один.
       */}
      <td data-align='left' className='align-top'>
        {/* ОДНА ЛИНИЯ, БЕЗ ПЕРЕНОСА: пилюля под полем делала строку выше соседей (п. 50). */}
        {/* ПИЛЮЛЯ РОСТОМ С ПОЛЕ (п. 51: «чипс … такой же по высоте как текстбокс рядом»):
            линия тянет детей по высоте (`items-stretch`), пилюля берёт рост поля имени. */}
        <div className='flex items-stretch gap-1.5'>
          <div className='min-w-0 flex-1'>
            {readOnly ? (
              <Text
                component='span'
                className='block truncate font-bold'
                title={line.name}
                data-b16-name={index}
              >
                {line.name?.trim() || 'unnamed'}
              </Text>
            ) : (
              <InputField
                name={`bomItems.${index}.name`}
                label='role in the garment'
                srLabel
                placeholder={rolePlaceholder}
                data-b16-name={index}
              />
            )}
          </div>
          {/* СЕМЕЙСТВО — ПИЛЮЛЕЙ (макет: `CLOTH` ink, `THREAD`/`HARDWARE` обычная), вместо
              заголовков семейств над группами строк. */}
          {/* ОДНА ШИРИНА НА ВСЕ ТРИ СЕМЕЙСТВА (п. 50: «CLOTH THREAD HARDWARE всегда разной
              длинны») — по самому длинному, HARDWARE; короткие стоят по центру той же коробки. */}
          <Pill
            tone={family === 'cloth' ? 'ink' : 'mut'}
            data-b16-kind={family}
            className='hidden w-19 shrink-0 justify-center self-stretch sm:flex'
          >
            {FAMILY_TITLE[family]}
          </Pill>
          {/* Совещательное предупреждение живёт на той же линии, а не четвёртым этажом. */}
          {duplicate && (
            <Pill tone='mut' data-b16-dup={index} className='shrink-0 self-center'>
              same role
            </Pill>
          )}
        </div>
      </td>
      {/* ОСЬ СТРОКИ — СВОЯ КОЛОНКА, И В НЕЙ РОВНО ОДНА ИЗ ДВУХ. Назначение законно только на
          рулонной строке, вид — только вне рулонных и вне лейблов; сервер отвергает пару вроде
          «hardware + purpose=main» напрямую, поэтому контрол, которому здесь не место, не
          рисуется вовсе, а не рисуется отключённым, — и у лейбла ячейка честно пуста. */}
      {/* ОДНА СТРОКА ВСЕГДА (п. 50: «canvas interfacing вообще занимают две строчки»): значение
          триггера и ярлык чтения не переносятся, лишнее — многоточием, полный текст — в `title`. */}
      <td
        data-align='left'
        className='align-top max-sm:col-start-1 max-sm:row-start-2 [&_button>span:first-child]:min-w-0 [&_button>span:first-child]:truncate [&_button]:whitespace-nowrap'
        data-b16-axis-cell={index}
        title={axisTitle}
      >
        {rollGoods &&
          (readOnly || hold.held ? (
            <Text
              size='micro'
              variant='label'
              component='p'
              className='truncate'
              data-b16-axis={index}
            >
              {bomPurposeLabel(line.purpose)}
            </Text>
          ) : (
            /* ПОДПИСЬ КОНТРОЛА — В ЗАГОЛОВКЕ КОЛОНКИ, А НЕ НАД КАЖДОЙ ЯЧЕЙКОЙ. `SelectField`
               рисует `FormLabel` всегда и `srLabel` не знает (общий примитив, чужой файл),
               поэтому она глушится здесь — экранному читателю она по-прежнему слышна, а
               глаз получает ряд контролов на одной линии вместо лесенки из подписей. */
            <div data-b16-axis={index} className='[&_label]:sr-only'>
              <SelectField
                name={`bomItems.${index}.purpose`}
                label='purpose'
                // One writer with the BOM tab: the scope's only line takes its sheets along.
                onValueChange={(value: string | undefined) => {
                  if (
                    bomLineHold(
                      getValues(`bomItems.${index}.lineKey`) as string | undefined,
                      getValues('cutStrips'),
                      getValues('operations') as TopstitchOperation[] | undefined,
                    ).held
                  )
                    return;
                  const out = changeLinePurpose(getValues, setValue, index, value ?? UNSET_PURPOSE);
                  if (out.kind !== 'done') {
                    useSnackBarStore
                      .getState()
                      .showMessage(
                        out.kind === 'clash'
                          ? `blocks clash: ${out.blocks.join(', ')}`
                          : `used by ${out.names.join(', ')}`,
                        'error',
                      );
                  }
                }}
                items={[
                  ...purposeEditorOptions,
                  ...(foreignPurpose
                    ? [
                        {
                          value: line.purpose as string,
                          label: `${bomPurposeLabel(line.purpose)} — unknown to this app version`,
                          disabled: true,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ))}
        {kindEligible &&
          (readOnly ? (
            <Text
              size='micro'
              variant='label'
              component='p'
              className='truncate'
              data-b16-axis={index}
            >
              {kindLabel(line.kind) ?? sectionShort(section)}
            </Text>
          ) : (
            <div data-b16-axis={index} className='[&_label]:sr-only'>
              <SelectField
                name={`bomItems.${index}.kind`}
                label='kind'
                items={[
                  { value: UNSET_KIND, label: '— unset —' },
                  ...kindItems,
                  ...(foreignKind
                    ? [
                        {
                          value: line.kind as string,
                          label: `${kindLabel(line.kind) ?? line.kind} — ${
                            kindHome
                              ? `belongs to ${sectionShort(kindHome) || 'another section'}`
                              : 'unknown to this app version'
                          }`,
                          disabled: true,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ))}
        {!rollGoods && !kindEligible && <EmptyCell />}
      </td>
      {/* ОДНА СТРОКА ВСЕГДА (п. 51: пояснение под составом делало строку выше соседей).
          Причина отказа связанной строки — «чей это состав и где его меняют» — живёт в `title`
          ячейки вместе с полным текстом состава; сам состав в одну линию, лишнее — многоточием. */}
      <td
        data-align='left'
        className='hidden align-top sm:table-cell'
        data-b16-fiber-cell={index}
        title={
          linked && !readOnly && !noFibre
            ? `${readableFiber || rawFiber || 'not stated'}\nfrom the linked article — change it on the BOM tab`
            : undefined
        }
      >
        {noFibre ? (
          <EmptyCell />
        ) : readOnly || linked ? (
          <Text
            component='p'
            className='truncate leading-6 lg:leading-6'
            data-b16-fiber={index}
            data-b16-fiber-locked={linked ? '' : undefined}
          >
            {readableFiber || rawFiber || <EmptyCell />}
          </Text>
        ) : (
          <FibreField index={index} raw={rawFiber} readable={readableFiber} />
        )}
      </td>
      <td className='hidden align-top sm:table-cell' data-b16-est-cell={index}>
        {readOnly ? (
          est ? (
            <Text component='span' data-b16-est={index}>
              {est} {unit || <EmptyCell>{unitHint}</EmptyCell>}
            </Text>
          ) : (
            /* ПУСТО — ЭТО ОТВЕТ, А НЕ ПРОБЕЛ. Ноль здесь означал бы «модель посчитала и вышел
               ноль», а прочерк — «оценки нет»; это разные утверждения, и таблица обязана
               произносить второе. */
            <EmptyCell />
          )
        ) : (
          /**
           * ЧИСЛО И ЕДИНИЦА — ОДНА КОРОБКА (п. 11 владельца: «два тупо белых прямоугольника»).
           *
           * Два поля рядом были ДВУМЯ утверждениями об одном ответе: «1.45» и «m» — это одна
           * величина, и рамка вокруг каждой половины предлагала читать их порознь. Рамку теперь
           * рисует коробка, половинки — нет (`border-none`), делит их волосяная линия; фокус
           * подсвечивает коробку целиком (`focus-within`), поэтому орган ведёт себя как ОДНО
           * поле, оставаясь двумя настоящими контролами формы (число — десятичное, единица —
           * открытый список: закрытый Radix стёр бы чужое написание, довод выше).
           */
          /* РОСТ КОРОБКИ ЗАДАН, А НЕ «НЕ МЕНЬШЕ» (п. 51): `datalist` единицы добавлял строке
             лишний пиксель против связанной строки, где единица — простой текст. */
          <div
            data-b16-est-box={index}
            className='flex h-6.5 items-stretch border border-borderColor bg-bgColor focus-within:border-textColor'
          >
            <div className='min-w-0 flex-1'>
              <DecimalField
                name={`bomItems.${index}.estUsage`}
                label='est usage'
                srLabel
                data-b16-est={index}
                className='min-h-6 border-none bg-transparent text-right focus:border-none'
              />
            </div>
            <div className='w-13 shrink-0 border-l border-hairline' data-b16-unit={index}>
              {unitLocked ? (
                /* ЕДИНИЦА ПРИВЯЗАННОЙ СТРОКИ — СНИМОК СЛОТА, ровно как её состав слева:
                   `materialLineFields` кладёт сюда единицу строки (для THREAD — `m`) при привязке, и вкладка BOM
                   своего писателя на этой ветке тоже не рисует. Причина названа один раз на
                   строку — в ячейке состава; вторая копия той же фразы была бы прозой, которую
                   B-17 снял. */
                <Text
                  component='span'
                  data-b16-unit-locked=''
                  className='flex min-h-6 items-center px-2'
                >
                  {unit || <EmptyCell>{unitHint}</EmptyCell>}
                </Text>
              ) : (
                <ComboField
                  name={`bomItems.${index}.unit`}
                  label='unit'
                  srLabel
                  options={unitOptions}
                  placeholder={unitHint}
                  className='min-h-6 border-none bg-transparent text-labelColor focus:border-none'
                />
              )}
            </div>
          </div>
        )}
      </td>
      {auxMode !== 'bought' && (
        <td
          className='align-top text-right max-sm:col-start-2 max-sm:row-start-2'
          data-b16-norm={index}
        >
          {topstitch ? (
            norm || (
              <Text size='micro' variant='label'>
                no pattern
              </Text>
            )
          ) : counted.kind === 'ops' ? (
            /* ЧИСЛО СТАВЯТ ШАГИ — только чтение; в слот оно не пишется, сервер выводит его сам. */
            <span className='flex items-baseline justify-end gap-1.5 whitespace-nowrap'>
              <Text component='span' className='font-bold tabular-nums'>
                {counted.qty}
              </Text>
              <Text
                component='span'
                size='micro'
                variant='label'
                title={counted.opNumbers.join(' · ') || undefined}
              >
                {counted.ops} ops
              </Text>
            </span>
          ) : counted.kind === 'manual' ? (
            readOnly ? (
              countText(line.qtyPerGarment) || <EmptyCell />
            ) : (
              <DecimalField
                name={`bomItems.${index}.qtyPerGarment`}
                label='norm'
                srLabel
                maxDecimals={0}
                data-b16-qty={index}
                className='min-w-0 text-right'
              />
            )
          ) : auxMode === 'own' ? (
            cutStrip.checked ? (
              norm || (
                <Text size='micro' variant='label'>
                  no pattern
                </Text>
              )
            ) : ownNormEligible ? (
              readOnly ? (
                ownNorm ? (
                  <Text component='span'>
                    {ownNorm} {unit}
                  </Text>
                ) : (
                  <Text component='span' className='text-error'>
                    no norm
                  </Text>
                )
              ) : (
                <div className='flex min-w-0 items-center gap-1'>
                  <DecimalField
                    name={`bomItems.${index}.consumptionPerUnit`}
                    label='norm'
                    srLabel
                    placeholder='no norm'
                    className='min-w-0 text-right placeholder:text-error'
                  />
                  {unit ? <Text component='span'>{unit}</Text> : null}
                </div>
              )
            ) : (
              <EmptyCell />
            )
          ) : (
            norm ||
            (topstitch || cutStrip.checked ? (
              <Text size='micro' variant='label'>
                no pattern
              </Text>
            ) : (
              <EmptyCell />
            ))
          )}
        </td>
      )}
      {auxMode !== 'bought' && (
        <td className='hidden align-top text-right sm:table-cell' data-b16-spare={index}>
          {topstitch || counted.kind === 'none' ? (
            <EmptyCell />
          ) : readOnly ? (
            countText(line.spareQty) || <EmptyCell />
          ) : (
            <DecimalField
              name={`bomItems.${index}.spareQty`}
              label='spare'
              srLabel
              maxDecimals={0}
              data-b16-spare-input={index}
              className='min-w-0 text-right'
            />
          )}
        </td>
      )}
      <td data-align='left' className='hidden align-top sm:table-cell'>
        {topstitch ? (
          <div className='flex items-center gap-2'>
            <Pill tone='ink'>from lines</Pill>
            <Button
              variant='underline'
              size='xs'
              onClick={() => onOpenTopstitch(line.lineKey?.trim() ?? '')}
            >
              lines
            </Button>
          </div>
        ) : cutStrip.eligible ? (
          <div className='flex items-center gap-2'>
            <CheckboxField
              name='cutStrips'
              label='cut to length'
              checked={cutStrip.checked}
              onCheckedChange={(checked: boolean) => {
                void (async () => {
                  const key = line.lineKey?.trim() ?? '';
                  if (!checked && key && !(await teardownBinding({ bomLineKeys: [key] }))) return;
                  if (checked && auxMode === 'own') {
                    setValue(`bomItems.${index}.consumptionPerUnit`, '' as never, {
                      shouldDirty: true,
                    });
                  }
                  const strip = cutStrip.toggle(checked);
                  if (checked && strip?.lineKey) onOpenStrip(strip.lineKey);
                })();
              }}
              readOnly={readOnly}
            />
            {cutStrip.checked && (
              <Button
                variant='underline'
                size='xs'
                onClick={() => onOpenStrip(cutStrip.strip?.lineKey ?? '')}
              >
                lengths
              </Button>
            )}
          </div>
        ) : (
          <EmptyCell />
        )}
      </td>
      <td data-align='left' className='hidden align-top sm:table-cell' data-b16-from={index}>
        {/* ОТКУДА СТРОКА — синяя `drafted`, пока строка черновика не просмотрена; пусто иначе.
            Пилюля — и есть «принять» этой строки (фиксап M3). */}
        <DraftedPill
          live={drafted}
          disabled={readOnly}
          onAccept={() => onEdited(line)}
          data-provenance='drafted'
        />
      </td>
      <td className='align-top max-sm:col-start-2 max-sm:row-start-1'>
        <div className='flex items-center justify-end gap-1'>
          {onGo && (
            <Button
              type='button'
              variant='secondary'
              size='xs'
              className='whitespace-nowrap'
              data-b16-go={index}
              onClick={() => onGo(line)}
            >
              bom
            </Button>
          )}
          {/* ✕ ИНЕРТЕН, А НЕ СПРЯТАН, КОГДА СТРОКУ РЕЖЕТ КОЛОРВЕЙ. Диалог со списком колорвеев уже
              есть на вкладке BOM; здесь достаточно НАЗВАТЬ причину и оставить `›` — переход это не
              запись, и он ведёт ровно туда, где отказ разрешается. */}
          {!readOnly && (
            <Close
              aria-label='remove material slot'
              disabled={blocked}
              data-b16-remove={index}
              data-inert={blocked ? `used by ${blockerWord(blockers)}` : undefined}
              title={blocked ? `used by ${blockerWord(blockers)}` : 'remove this slot'}
              onClick={() => onRemove(index)}
            />
          )}
        </div>
      </td>
    </tr>
  );
}

/**
 * ═══ СОСТАВ — ОДИН ОРГАН, ОДНА ВЫСОТА, ОДИН КЕГЛЬ (п. 10 владельца) ════════════════════════════
 *
 * Дословно: «FIBRE CONTENT и кнопки CLEAR и SELECT разного размера». Так и было: общий пикер
 * (`CompositionPicker`) рисует ПОДПИСЬ поля, плиту значения и рядом ДВЕ кнопки разных размеров
 * (`xs` у clear, `sm` у select) — в форме продукта, где у поля есть своя строка, это читается, а в
 * ячейке таблицы, где подпись уже дал заголовок колонки, распадается на три разнокалиберных
 * прямоугольника.
 *
 * ЗДЕСЬ — ТА ЖЕ САМАЯ ДВЕРЬ, ДРУГАЯ ОПРАВА. Редактор состава остаётся ровно один на весь
 * репозиторий — `CompositionModal`, и пишет он тем же `compositionToValue`, что и пикер: второго
 * ПИСАТЕЛЯ этой строки не заводится (свободный текст над этим полем уже однажды молча портил
 * снимок каталога — довод в ячейке выше). Меняется только оправа: значение, ✕ и `select ▸` стоят
 * в ОДНОЙ рамке, одной высоты и одного кегля, а подпись поля живёт в заголовке колонки.
 *
 * Плита НЕ кнопка: ✕ и дверь — настоящие кнопки, и класть их внутрь третьей было бы невалидной
 * разметкой, которую браузер чинит на свой вкус.
 */
/** Целое число слота для чтения: «12.000» с провода → «12». */
function countText(raw?: string): string {
  const value = Number((raw ?? '').trim().replace(/,/g, '.'));
  return (raw ?? '').trim() && Number.isFinite(value) ? String(value) : '';
}

function FibreField({ index, raw, readable }: { index: number; raw: string; readable: string }) {
  const { setValue } = useFormContext<TechCardFormData>();
  const [open, setOpen] = useState(false);
  const name = `bomItems.${index}.composition`;
  const write = (value: string) =>
    setValue(name as never, value as never, { shouldDirty: true, shouldValidate: true });

  return (
    <>
      <div
        data-b16-fiber-box={index}
        className='flex min-h-6.5 items-stretch border border-borderColor bg-bgColor focus-within:border-textColor'
      >
        <Text
          component='span'
          data-b16-fiber={index}
          className={cn(
            'flex min-w-0 flex-1 items-center truncate px-2 py-1',
            !readable && !raw && 'text-borderColor',
          )}
        >
          {readable || raw || 'not stated'}
        </Text>
        {!!raw && (
          <Close
            size='sm'
            data-b16-fiber-clear={index}
            title='clear the composition'
            aria-label='clear the composition'
            onClick={() => write('')}
          />
        )}
        <Button
          variant='surface'
          data-b16-fiber-door={index}
          onClick={() => setOpen(true)}
          className='flex shrink-0 items-center border-l border-hairline px-2 text-textBaseSize hover:bg-textColor hover:text-bgColor'
        >
          select ▸
        </Button>
      </div>
      <CompositionModal
        isOpen={open}
        selectedComposition={parseComposition(raw)}
        selectComposition={(c) => write(compositionToValue(c))}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
