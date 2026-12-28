import { common_TechCardMachineType } from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { Fragment } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { AddDoor, Text, EmptyCell } from 'ui';
import { parseDecimalNumber } from 'utils/decimal';

import type { AssemblyBlock } from './assembly-blocks';
import { canInsertIntoUnit, type AssemblyResult } from './assembly-frontier';
import { stateWord } from './assembly-node-views';
import { type FoundPiece } from './nesting/dxf-geometry';
import { operationHeading } from './operation-options';
import type { WorkCatalog } from './operation-work';
import { useOperationWorkCatalog } from './useOperationWorkCatalog';
import { pieceRefKey } from './piece-block-refs';
import { PieceRef, useFormAssemblyPieces } from './piece-picker';
import { PieceSilhouette, SILHOUETTE_INK } from './piece-silhouette';
import { TechCardFormData } from './schema';
import { unitDisplayName } from 'lib/assembly-unit-name';
import type { PieceShapeMap } from './use-piece-shapes';

// РЕДАКТОР ОПЕРАЦИЙ УЗЛА — ВТОРАЯ РОЛЬ ДОКА.
//
// ГЛАВНОЕ, ЧТО НАДО ПОНЯТЬ ПРО ЭТОТ ЭКРАН: принадлежность шага узлу — ВЫЧИСЛЯЕМАЯ ПРОЕКЦИЯ, а не
// поле. В данных её нет: `assembly-blocks.ts` выводит её из входов транзитивно и пересчитывает на
// каждое изменение. Отсюда три следствия, и каждое видно в разметке ниже:
//
//   1) «Вставить операцию в узел» напрямую невыразимо. Можно вставить шаг НА ПОЗИЦИЮ и дать ему
//      ТАКИЕ ВХОДЫ, чтобы проекция отнесла его к узлу. Оба условия обеспечивает точка вставки:
//      позицию — адресом, состав — ключом узла в `inputKeys`. Молчаливое «вставил внутрь —
//      оказалось снаружи» и есть главный провал, которого этот экран не имеет права допустить.
//   2) Шаги узла НЕ ОБЯЗАНЫ идти подряд глобально: заготовительный шаг детали, которую узел съест,
//      принадлежит узлу, где бы он ни стоял до её поедания. «Между 40 и 50 внутри узла» и «на
//      позиции 5 в общей последовательности» — разные системы координат, и разделитель обязан
//      сказать, когда они расходятся.
//   3) Окно допустимых позиций у вставки своё: обработка САМОГО узла законна только там, где узел
//      уже на столе и ещё не съеден. Это ровно `frontierBefore[k]`, и точка вставки рисуется
//      только там, где ответ утвердительный. Точка, ведущая в отказ, хуже отсутствующей.
//
// ЧЕГО ЭКРАН НЕ ДЕЛАЕТ: не правит поля шага (клик по строке возвращает док в режим шага), не
// переставляет шаги (это рельс, у него своя ручка и свой мутатор) и не растворяет узел (это
// ховер-полоса бокса).
//
// ЧТО ЗДЕСЬ ОБЩЕЕ С РЕЛЬСОМ, А ЧТО СВОЁ. Общее — СЛОВА: заголовок шага считает `operationHeading`,
// состояние узла называет `stateWord`, силуэты рисует `PieceSilhouette`. Именно они разъезжаются
// молча, и потому их здесь не переписывают. Своя — только строка: у рельса она умеет
// перетаскивание и приём брошенной детали, а мини-рельсу узла ни то, ни другое не принадлежит.

/** Мера строки-глифа: та же квадратная полочка, что в рельсе, — сетка одна на оба списка. */
const ROW_GLYPH = `mr-0.5 size-4 ${SILHOUETTE_INK}`;
const ROW_GLYPH_LIMIT = 3;
const NONE_OP_TYPE = 'TECH_CARD_OPERATION_TYPE_UNKNOWN';

/**
 * Мера мини-рельса, px. Ширина дока — ширина экрана, и на полутора тысячах пикселей номер шага и
 * его SMV перестают читаться как одна строка. Самый длинный настоящий заголовок («machine · outer
 * shell · collar top + collar under + collar stand») укладывается сюда с запасом, остальное
 * подрезается — как и в рельсе.
 */
const RAIL_MEASURE = 720;

/**
 * Подпись дока в режиме узла: `▣ COLLAR · 4 steps · 12.5 min`.
 *
 * Живёт здесь, а не в фулскрине, вместе со всем остальным словарём этого режима: подпись и то, что
 * она подписывает, обязаны меняться одной правкой.
 */
export function unitDockTitle(block: AssemblyBlock, smv: string): string {
  const n = block.steps.length;
  const steps = `${n} ${n === 1 ? 'step' : 'steps'}`;
  return `▣ ${unitDisplayName({ key: block.key, outputUnitName: block.name })} · ${steps}${smv ? ` · ${smv} min` : ''}`;
}

export function unitDockFacts(block: AssemblyBlock, smv: string): string {
  const n = block.steps.length;
  return `${n} ${n === 1 ? 'step' : 'steps'}${smv ? ` · ${smv} min` : ''}`;
}

/** Экранный номер шага. Номера позиционные всюду: сервер пересчитывает их при сохранении. */
const stepNumber = (index: number) => (index + 1) * 10;

export function AssemblyUnitEditor({
  block,
  blocks,
  res,
  smv,
  terminal,
  frozen,
  selectedIndex,
  pieceShapes,
  onPickStep,
  onInsert,
}: {
  /** Узел и его шаги — проекция `assemblyBlocks`, в порядке последовательности. */
  block: AssemblyBlock;
  /** Все блоки карточки: ими называется, ЧЬИ шаги стоят в разрыве между двумя строками узла. */
  blocks: AssemblyBlock[];
  res: AssemblyResult;
  /** Σ SMV шагов узла — считает `useRailGrouping`, тем же счётом, что и шапки рельса. */
  smv: string;
  /** Узел — готовое изделие (единственный живой). */
  terminal: boolean;
  frozen: boolean;
  /** Шаг, открытый во ВТОРОЙ роли дока: строка светится, и связь двух ролей видна. */
  selectedIndex: number;
  pieceShapes: PieceShapeMap;
  /** Клик по строке — вернуть док в режим шага с этим шагом. */
  onPickStep: (index: number) => void;
  /** Точка вставки нажата: открыть создание шага на позиции `at` с ключом узла в составе. */
  onInsert: (at: number) => void;
}) {
  // Каталог работ — ОДНОЙ подпиской на весь док: имя шага в мини-рельсе спрашивает работу тем же
  // счётом, что рельс. Ключ у запроса общий на приложение, второго обращения к сети нет.
  const { catalog: workCatalog } = useOperationWorkCatalog();
  // Индекс шага → ключ его блока. Нужен РАЗРЫВУ: сказать «2 steps of other units between» можно
  // только зная, что стоящие между шаги действительно в узлах, а не в хвосте «вне узлов».
  const blockOfIndex = new Map<number, string>();
  for (const b of blocks) for (const i of b.steps) blockOfIndex.set(i, b.key);

  const eatenAt = res.consumedBy.get(block.key);
  const displayName = unitDisplayName({ key: block.key, outputUnitName: block.name });
  const rows = block.steps;

  /** Разрыв между двумя соседними строками узла: сколько чужих шагов стоит между ними и чьи они. */
  const gapWords = (from: number, to: number): string => {
    const n = to - from - 1;
    if (n <= 0) return '';
    let inUnits = 0;
    for (let i = from + 1; i < to; i += 1) if (blockOfIndex.get(i)) inUnits += 1;
    const steps = `${n} ${n === 1 ? 'step' : 'steps'}`;
    // ТРИ ФОРМУЛИРОВКИ, ПОТОМУ ЧТО СЛУЧАЯ ТРИ. «steps of other units» — правда только когда между
    // строками стоят шаги ДРУГИХ УЗЛОВ; шаг, не достигающий ни одного узла, живёт в хвосте «вне
    // узлов», и назвать его чужим узлом значило бы соврать ровно там, где эта фраза и заведена —
    // чтобы «после 40» не оказалось не там, где человек ждал.
    if (inUnits === n) return `${steps} of other units between`;
    if (inUnits === 0) return `${steps} outside units between`;
    return `${steps} between, none of them in this unit`;
  };

  // ТОЧКА ВСТАВКИ ЖИВЁТ ТОЛЬКО ТАМ, ГДЕ ОНА СДЕРЖИТ ОБЕЩАНИЕ. Позиция `k` годится, если узел на
  // этот момент уже на столе и ещё не съеден: тогда шаг с ключом узла во входах проекция отнесёт
  // именно к нему. Раньше производящего шага узла не существует вовсе, и вставка «в узел» там —
  // обещание, которого не сдержать ничем.
  const canInsertAt = (k: number) => !frozen && canInsertIntoUnit(res, block.key, k);

  // Причина отсутствия точки вставки в голове списка называется ОДИН РАЗ, а не над каждой строкой:
  // она одна на всю область заготовительных шагов, и повторённая пять раз стала бы шумом.
  let saidNotYet = false;

  return (
    // МЕРА СТРОКИ, А НЕ ВСЯ ШИРИНА ДОКА. Док широк как экран, и растянутая на него строка разносит
    // номер и SMV на полтора метра пустоты: глаз перестаёт связывать «40» с «1.5» в одной строке.
    // Редактор шага занимает всю ширину законно — там сетка полей; список остаётся списком.
    // Число инлайном, а не классом: это единственная мера единственного списка, а не токен сетки.
    <div className='flex flex-col' style={{ maxWidth: RAIL_MEASURE }}>
      {rows.length === 0 && (
        <Text size='micro' variant='label'>
          this unit has no steps — nothing produces it
        </Text>
      )}
      <div className='grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-1'>
        {rows.map((index, i) => {
          const next = rows[i + 1];
          const at = index + 1;
          const offered = canInsertAt(at);
          const gap = next === undefined ? '' : gapWords(index, next);
          // Заготовительная область: узла ещё нет на столе, и сказать об этом надо один раз.
          const notYet = !offered && !frozen && block.producedAt >= at;
          const sayNotYet = notYet && !saidNotYet;
          if (sayNotYet) saidNotYet = true;
          return (
            <Fragment key={index}>
              <UnitStepRow
                index={index}
                selected={index === selectedIndex}
                pieceShapes={pieceShapes}
                onSelect={() => onPickStep(index)}
                workCatalog={workCatalog}
              />
              {offered && (
                <AddDoor
                  shape='inline'
                  className='min-h-8 justify-center self-stretch'
                  aria-label={`insert a step after step ${stepNumber(index)}`}
                  title={`insert after ${stepNumber(index)} in ${displayName}`}
                  onClick={() => onInsert(at)}
                >
                  step
                </AddDoor>
              )}
              {next !== undefined && (gap || sayNotYet) && (
                <Text
                  size='micro'
                  variant='label'
                  component='span'
                  className='col-span-full min-w-0 [overflow-wrap:anywhere]'
                >
                  {gap || `unit available from step ${stepNumber(block.producedAt)}`}
                </Text>
              )}
            </Fragment>
          );
        })}
      </div>
      {/* КУДА УЗЕЛ ДЕВАЕТСЯ ДАЛЬШЕ — последней строкой, и это не украшение: ею же объясняется,
          почему после неё вставлять уже некуда. Слова — те же, что на полотне (`stateWord`): два
          органа, называющие одно состояние по-разному, читаются как два разных состояния. */}
      {rows.length > 0 && (
        <div className='mt-1 flex items-baseline gap-1.5 border-t border-hairline pt-1'>
          <Text size='micro' variant='label' component='span' className='min-w-0 truncate'>
            {stateWord(block, terminal)}
            {block.absorbedInto && eatenAt !== undefined
              ? ` takes it at step ${stepNumber(eatenAt)}`
              : ''}
          </Text>
          <Text
            size='micro'
            variant='label'
            component='span'
            className='ml-auto min-w-0 max-w-[50%] truncate'
            title={displayName}
          >
            {displayName}
          </Text>
        </div>
      )}
    </div>
  );
}

/**
 * Строка мини-рельса. Читает форму КОНТЕКСТОМ, как и строка рельса: контекст проникает в порталы, и
 * доку, живущему оверлеем, ничего не надо доставлять руками.
 *
 * НЕ `<button>`: открыть шаг — ЧТЕНИЕ, а нативная кнопка внутри `<fieldset disabled>` выпущенной
 * карточки клика не получает. На выпущенной карточке режим узла обязан читаться целиком, включая
 * переход к шагу (R10).
 */
function UnitStepRow({
  index,
  selected,
  pieceShapes,
  onSelect,
  workCatalog,
}: {
  index: number;
  selected: boolean;
  pieceShapes: PieceShapeMap;
  onSelect: () => void;
  /** Каталог работ — пропом от дока: одна подписка на мини-рельс, как в большом рельсе.
   * Обязателен тем же приёмом, что аргументы композитора: `undefined` пишется вслух. */
  workCatalog: WorkCatalog | undefined;
}) {
  const { control } = useFormContext<TechCardFormData>();
  const opType = (useWatch({ control, name: `operations.${index}.operationType` }) ?? '') as string;
  const machineType = (useWatch({ control, name: `operations.${index}.machineType` }) ??
    '') as string;
  // Тот же якорь вида, что у рельса: два способа назвать шаг — это два разных имени одного шага.
  const seamClass = (useWatch({ control, name: `operations.${index}.seamClass` }) ?? '') as string;
  const topstitchMode = (useWatch({
    control,
    name: `operations.${index}.topstitchMode`,
  }) ?? '') as Parameters<typeof operationHeading>[0]['topstitchMode'];
  // ...и та же названная работа: два способа назвать шаг — это два разных имени одного шага.
  const work = (useWatch({ control, name: `operations.${index}.work` }) ?? '') as string;
  const zone = (useWatch({ control, name: `operations.${index}.zone` }) ?? '') as string;
  const note = (useWatch({ control, name: `operations.${index}.note` }) ?? '') as string;
  const smv = (useWatch({ control, name: `operations.${index}.smv` }) ?? '') as string;
  const inputKeys = (useWatch({ control, name: `operations.${index}.inputKeys` }) ??
    []) as string[];

  const allPieces = useFormAssemblyPieces();
  const linkedPieces = inputKeys
    .map((k) => allPieces.find((pc) => pc.lineKey === k))
    .filter((p): p is PieceRef => !!p);
  const glyphs = linkedPieces
    .map((p) => ({ key: p.lineKey, shape: pieceShapes?.get(pieceRefKey(p.lineKey)) ?? null }))
    .filter((g): g is { key: string; shape: FoundPiece } => !!g.shape)
    .slice(0, ROW_GLYPH_LIMIT);

  // ЗАГОЛОВОК СОБИРАЕТСЯ ТЕМ ЖЕ СЧЁТОМ, ЧТО В РЕЛЬСЕ. Второй способ назвать шаг означал бы, что
  // «шаг 30» в доке однажды перестанет совпадать с «шагом 30» на рельсе.
  const label =
    operationHeading({
      operationType: opType as Parameters<typeof operationHeading>[0]['operationType'],
      machineType: machineType as common_TechCardMachineType,
      seamClass,
      topstitchMode,
      work,
      workCatalog,
      zone: zone as Parameters<typeof operationHeading>[0]['zone'],
      pieceNames: linkedPieces.map((p) => p.name),
      note,
    }) || 'new step';
  const smvMin = parseDecimalNumber(smv);

  return (
    <span
      role='button'
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onSelect();
      }}
      aria-current={selected}
      title={`${label} — open this step in the editor`}
      className={cn(
        'ui-hit ui-menu-row col-start-1 flex min-h-8 min-w-0 cursor-pointer select-none items-center gap-1.5 border px-1 py-1 text-left transition-colors',
        selected ? 'border-textColor bg-pageBg' : 'border-transparent hover:border-borderColor',
      )}
    >
      <Text size='control' component='span' className='w-6 shrink-0 font-bold tabular-nums'>
        {stepNumber(index)}
      </Text>
      {glyphs.length > 0 && (
        <span className='flex shrink-0 items-center'>
          {glyphs.map((g) => (
            <PieceSilhouette
              key={g.key}
              found={g.shape}
              boxClassName={ROW_GLYPH}
              boxPx={{ w: 16, h: 16 }}
            />
          ))}
        </span>
      )}
      <Text
        size='control'
        component='span'
        className={cn('min-w-0 flex-1 truncate', opType === NONE_OP_TYPE && 'text-labelColor')}
      >
        {label}
      </Text>
      <Text
        size='micro'
        variant='label'
        component='span'
        className='w-8 shrink-0 text-right tabular-nums'
        title='SMV, min'
      >
        {smvMin > 0 ? smvMin.toFixed(1) : <EmptyCell />}
      </Text>
    </span>
  );
}
