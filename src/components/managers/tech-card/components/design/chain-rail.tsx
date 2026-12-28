import type { GetDesignBandResponse } from 'api/proto-http/admin';

import { cn } from 'lib/utility';
import { type JSX, useLayoutEffect, useRef } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Button, Section, HeaderCount, Text, Tooltip, TooltipProvider, Pill } from 'ui';

import type { TechCardFormData } from '../schema';
import { pictureRepresentation } from './bench-kinds';
import {
  ASIDES,
  chainGate,
  doneCount,
  moodMinimumGate,
  railSteps,
  stepDone,
  stepState,
  type ChainCtx,
  type MoodMinimum,
  type Step,
  type StepId,
  type StepState,
} from './core/chain';
import { isBoardRow, type BoardItem } from './mood-board';
import { countThreedResults } from './threed/media';

/**
 * THE CHAIN RAIL — where this card stands, and the one navigator of the studio.
 *
 * It REPLACES `KindsStrip` (the five-cell strip of representations) rather than standing beside it:
 * two navigators for one gesture — «go to that step» — would be two places that can disagree about
 * where a person is. A cell IS the navigation, and every cell navigates the same way: it opens its
 * step (`onStepChange`), CARD DETAILS and MOODBOARD included. The rail stands at the TOP of the
 * studio and under it there is ONE step at a time — the prototype's `render()` is exactly
 * `railBlock() + RENDER[S.step]()`, and `ACTIONS['go']` sets `S.step` for any cell.
 *
 * ═══ THE CELL SHOWS THE STEP, NAME AND STATE — one line on touch screens ══════════════
 * `STEP N` · the name · the state pill. The counter sub-lines the strip used to carry («none yet»,
 * «2 renders», «fields · no run») are gone on purpose: they were the OLD rail (`A-rail.png`,
 * `D-rail-375.png`), and the current mock-up (`step-3.png`) draws the cell as number · name ·
 * pill, in black, white and dashed only. A count belongs to the step's own screen, where it is
 * next to the thing counted; on the rail it read as a second state beside the pill.
 *
 * ═══ COLOUR CARRIES NOTHING HERE ═════════════════════════════════════════════════════════════════
 * `NOW` is the filled cell, `DONE` an ink-bordered pill, `BLOCKED` and `SKIPPED` a dashed one,
 * every other word a plain grey pill. No green «done», no red «blocked»: in this admin red is money
 * lost (memory: «красный = убыток, серые ок»), and the mock-up's rule is «цвет только
 * чёрный/белый/пунктир».
 *
 * THIS IS A HINT, NOT A GUARD — the strip's own rule, kept word for word. A blocked cell still
 * OPENS: behind it is the screen that explains in full what is missing and offers the exits, and
 * closing it would hide the one place that says so. The refusal itself lives on the server.
 *
 * ═══ NO BAR UNDER THE RAIL, AND `later` (onboarding wave, П6) ══════════════════════════════════
 * The `LOCKED · step N · …` bar is gone for every card (owner: «не должно быть блока снизу LOCKED
 * step 4 · fabric render … мы просто в THE CHAIN показываем следующие блоки неактивными»). The
 * links past the next one read `later` — grey name, no pill. On a GUIDED card (`ctx.guided`) such a
 * cell is not a door: the chain is walked in order. On every other card it opens, as before.
 *
 * `Section`, not a bare strip: the rail has a title, a question and a counter in its header, which
 * is what a `Section` is for. Inside, the links are ONE ruled row (a table, the way `StatGrid`
 * is a table: one outline, inner rules) and the aside is a second full-width row pressed to it —
 * `_shell.html`'s `.steps` + `.steps-aside`, `border-top: 0`.
 */

/* The floor under which the step label and the `optional` pill stop fitting. Below it the ROW
   scrolls inside the block (`overflow-x-auto` on the wrapper), the page never does. Focus is the
   system's 2px ink outline, drawn inside the cell so it is not clipped by the scrolling wrapper. */
const CELL =
  'flex max-md:min-w-0 max-md:flex-wrap max-md:content-center max-md:gap-x-0.5! max-md:px-1! min-w-28 flex-[1_0_7rem] flex-col gap-0.5 px-stack py-1.5 text-left [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:basis-auto [@media(pointer:coarse)]:flex-row [@media(pointer:coarse)]:items-center [@media(pointer:coarse)]:gap-1 [@media(pointer:coarse)]:px-2 [@media(pointer:coarse)]:py-1';

/**
 * `3 of 5 steps` — the header counter, PLAIN TEXT (owner, item 38: «в THE CHAIN у нас есть 5 OF 5
 * STEPS в хедере справа … только обычный текст»). It was a pill; a header frames no words.
 */
function StepsCounter({ n, total }: { n: number; total: number }) {
  return <HeaderCount n={n} noun='step' total={total} data-chain-steps='' />;
}

function StepCell({
  step,
  state,
  note,
  onOpen,
  className,
}: {
  step: Step;
  state: StepState;
  /** The reason behind a blocked or later cell: spoken on hover where blocked, and carried by
   *  `data-locked` on both. */
  note?: string;
  onOpen?: () => void;
  className?: string;
}) {
  const active = state === 'now';
  const later = state === 'later';
  // LATER IS GREY INK, NOT A FADE. `opacity-45` over the grey number line fell under 2:1 on white;
  // the name in `labelColor` (5.7:1) beside the black names around it already reads «not yet».
  const body = (
    <>
      <Text
        size='nano'
        variant='uppercase'
        tracking='label'
        component='span'
        className={cn(active ? 'text-bgColor' : 'text-labelColor')}
      >
        <span className='[@media(pointer:coarse)]:hidden'>{step.n ? 'step ' : 'aside'}</span>
        {step.n}
      </Text>
      <Text
        size='control'
        variant='uppercase'
        tracking='label'
        component='span'
        className={cn(
          'truncate font-bold max-md:text-micro [@media(pointer:coarse)]:shrink-0',
          active ? 'text-bgColor' : later ? 'text-labelColor' : 'text-textColor',
        )}
      >
        {step.id === 'render' ? 'render' : step.label}
      </Text>
      <span>
        {state !== 'later' && (
          <Pill
            tone={
              active || state === 'done'
                ? 'ink'
                : state === 'blocked' || state === 'skipped'
                  ? 'gap'
                  : 'mut'
            }
            className={active ? 'border-bgColor text-bgColor' : undefined}
          >
            {state}
          </Pill>
        )}
      </span>
    </>
  );

  // The step on display is NOT a control: it is where you already are. A button that does nothing
  // when pressed is the very thing this rail exists to avoid.
  if (active || !onOpen) {
    return (
      <div
        aria-current={active ? 'step' : undefined}
        data-step={step.id}
        data-state={state}
        data-locked={later ? note : undefined}
        className={cn(CELL, active && 'bg-textColor', className)}
      >
        {body}
      </div>
    );
  }
  const button = (
    <Button
      variant='surface'
      data-step={step.id}
      data-state={state}
      // THE REASON IS A VALUE, NOT A STYLING. Readable by a probe through the attribute and by a
      // person through the tooltip of a blocked cell; the pill alone would vanish on monochrome print.
      data-locked={state === 'blocked' || later ? note : undefined}
      aria-label={`${step.label} · ${state}`}
      onClick={onOpen}
      className={cn(CELL, 'hover:bg-pageBg', className)}
    >
      {body}
    </Button>
  );
  if (!note || later) return button;
  return (
    <Tooltip side='bottom' align='start' className='max-w-80 normal-case' trigger={button}>
      {note}
    </Tooltip>
  );
}

/**
 * ═══ WHAT THE CHAIN READS, BUILT ONCE — the composer calls this and hands the result down ═════════
 *
 * The rail used to build the context itself, from the form and the band. It moved out for one
 * reason: the composer needs the SAME context before the rail is drawn, to decide which step a card
 * opens on (`defaultStep`, core/chain.ts), and two builders of one context are two places that can
 * disagree about whether the card is done. `now` is left `null` here: the composer fills it in
 * (`{ ...ctx, now: step }`) once the step is known — the default rule wants it empty.
 *
 * LIVE NUMBERS FROM THE FORM. The card fields decide whether step 0 is done and the board count
 * whether step 1 is; read through the form, not a frozen copy, so the rail never names the previous
 * state after an edit. ALL FOUR PICTURE COUNTS FROM ONE CLASSIFIER (G-1): renders, tiles, 3D models
 * and recolours are bucketed by `pictureRepresentation`; the 3D count folds the `.glb` and its
 * raster thumbnail into one result through `countThreedResults` (`threed/media.ts`). Hidden frames
 * are filtered out for the reason the strip filtered them: a hidden render is still a render, only
 * uncounted. The counts no longer print on the cells (see the header) — `stepDone` still reads them.
 */
export function useChainCtx({
  band,
  bandless,
  colorway,
  guided = false,
}: {
  band: GetDesignBandResponse;
  /** The server does not serve the band; every band-derived state is «unknown», never «locked». */
  bandless: boolean;
  /** The one colourway axis of the studio (`useColorwayChoice`), read for the 3D and render gates. */
  colorway: { id: number; label: string; archived: boolean };
  /** A guided card (onboarding wave): its `later` cells are not doors. False = every cell opens. */
  guided?: boolean;
}): ChainCtx {
  const { control } = useFormContext<TechCardFormData>();
  // BOARD ROWS ONLY (Codex B-10). `moodboardMedia` holds the flat input too — REFERENCE rows —
  // and counting them told the rail «the moodboard has pictures» over a card whose only picture was
  // a flat reference. The predicate is the board's own (`isBoardRow`), not a second reading of it.
  const moodPictures = (
    (useWatch({ control, name: 'moodboardMedia' }) as BoardItem[] | undefined) ?? []
  ).filter(isBoardRow).length;
  const moodConcept = (useWatch({ control, name: 'concept' }) as string | null | undefined) ?? '';
  const name = (useWatch({ control, name: 'name' }) as string | undefined) ?? '';
  const styleNumber = (useWatch({ control, name: 'styleNumber' }) as string | undefined) ?? '';
  const categoryId = Number(useWatch({ control, name: 'categoryId' }) ?? 0);
  const baseSampleSizeId = Number(useWatch({ control, name: 'baseSampleSizeId' }) ?? 0);
  const pastIdea =
    ((useWatch({ control, name: 'stage' }) as string | undefined) ?? '') !== 'TECH_CARD_STAGE_IDEA';

  const shown = (band.runs ?? []).flatMap((r) => r.pictures ?? []).filter((p) => !p.hiddenAt);
  const repOf = (p: (typeof shown)[number]) => pictureRepresentation(band, p);
  const counts = {
    pattern: shown.filter((p) => repOf(p) === 'pattern').length,
    /* PAIRS THAT WEAR A FABRIC (STEP 3): a row of the band per bound (colourway, slot). Absent on a
       binary older than the bindings — then zero, and the legacy `pattern` count above decides. */
    bindings: (band.assetBindings ?? []).filter((b) => (b.assetId ?? 0) > 0).length,
    render: shown.filter((p) => repOf(p) === 'render').length,
    threed: countThreedResults(shown.filter((p) => repOf(p) === 'threed')),
    onmodel: shown.filter((p) => repOf(p) === 'onmodel').length,
    /* THE PLAYGROUND'S OWN COUNT, THROUGH THE SAME ONE CLASSIFIER as its four neighbours (G-1):
       `freeform` and `cutout` are two run kinds of ONE representation, and asking the classifier
       rather than comparing `run.kind` here is what keeps the rail's tick and the screen's list
       from disagreeing about the same card. */
    playground: shown.filter((p) => repOf(p) === 'playground').length,
  };

  return {
    band,
    bandless,
    now: null,
    card: { name, styleNumber, categoryId, baseSampleSizeId, pastIdea },
    moodPictures,
    moodConcept,
    counts,
    colorway,
    guided,
  };
}

/**
 * ═══ THE MOODBOARD MINIMUM, READ FROM THE FORM — for a button that is about to spend money ═══════
 *
 * The flat's GENERATE (zone CL-D) refuses with EXACTLY the sentence the rail locks FLAT with,
 * because both read `moodMinimumGate` over the same three facts: pictures ON THE BOARD
 * (`isBoardRow`), the description, the category — a picture OR the description, AND the category
 * (D-31, 26.09: the 40-character threshold of fix-up B1 is gone).
 *
 * THE NAME AND THE OLD FIELDS ARE STABLE: `ok`, `reason`, `door` (the step of the FIRST missing
 * part — `mood` or `card`). Added: `doors` — one per missing part, each with its step, form path,
 * anchor and label (`moodboard ›` → the board, `description ›` → DESCRIPTION, `card details ›` →
 * the category) — open one with `openGateDoor(d)` (core/chain.ts); and `missing` — the parts.
 */
export function useMoodMinimumGate(): MoodMinimum {
  const { control } = useFormContext<TechCardFormData>();
  const boardPictures = (
    (useWatch({ control, name: 'moodboardMedia' }) as BoardItem[] | undefined) ?? []
  ).filter(isBoardRow).length;
  const concept = (useWatch({ control, name: 'concept' }) as string | null | undefined) ?? '';
  const categoryId = Number(useWatch({ control, name: 'categoryId' }) ?? 0);
  return moodMinimumGate({ boardPictures, concept, categoryId });
}

/**
 * ═══ У РЕЛЬСА БОЛЬШЕ НЕТ СЛОТА `action`, И ЭТО ПЕРЕЕЗД ОРГАНА, А НЕ ЕГО СНЯТИЕ (G2-2) ══════════
 *
 * Здесь стоял `ColorwaySelect` — «чей это рендер», — и довод был про МЕСТО: единственный ряд,
 * который переживает смену экрана. Довод не учёл того, что этот выбор решает: `colorway_id`
 * прогона НЕИЗМЕНЯЕМ, значит цель — часть покупки. Спрятанная на рельсе, она оставляла человека
 * с историей, где ROSSO навсегда записан семплом; сам рельс при этом отвечает на вопрос «где я»,
 * а не «за кого я плачу».
 *
 * Куда уехало: `for:` в ряду GENERATE — и у фабрик-рендера, и у 3D, — чипы в PAINT на
 * on-model. У каждого экрана орган ровно один (владелец: «не делай разные кнопки для одного и
 * того же»), и состояние по-прежнему ОДНО — `useColorwayChoice` у композитора.
 *
 * Проп удалён, а не оставлен пустым: щель без вызывающих — это дверь, о которой следующий читатель
 * решит, что она нужна, и повесит на неё второй орган выбора.
 */
export function ChainRail({
  ctx,
  onStepChange,
  onExitGuide,
  isAux = false,
}: {
  /** What the chain reads, `now` filled in — see `useChainCtx`. */
  ctx: ChainCtx;
  /** A cell was pressed. The composer holds the step (`S.step` of the prototype) and switches. */
  onStepChange: (id: StepId) => void;
  isAux?: boolean;
  /**
   * The way out of the guide (onboarding S4, owner Q4): `show all ›`, an underlined word beside
   * the counter — the one extra organ of this header, drawn only while the card walks the guide.
   */
  onExitGuide?: () => void;
}): JSX.Element {
  // Every cell opens its step; the one on display is drawn as a place, not a control (`StepCell`).
  function open(step: Step): () => void {
    return () => onStepChange(step.id);
  }

  const cell = (step: Step, className?: string) => {
    const state = stepState(step.id, ctx);
    const gate = chainGate(step.id, ctx);
    const said = state === 'blocked' || state === 'later';
    return (
      <StepCell
        key={step.id}
        step={step}
        state={state}
        note={said && !gate.ok ? gate.reason : undefined}
        // A guided card walks the chain in order: a link whose turn has not come is not a door.
        // Every other card keeps every cell a door, as before (owner, Q3).
        onOpen={state === 'later' && ctx.guided ? undefined : open(step)}
        className={className}
      />
    );
  };

  /* THE LINKS OF THIS SERVER'S RAIL (C-10): five, or six where STEP 5 is still the only way to a
     3D model (`railSteps`, core/chain.ts). The cells, the counter and the bar walk the same list. */
  const steps = railSteps(ctx).filter((step) => !(isAux && step.id === 'threed'));
  const completed = isAux ? steps.filter((step) => stepDone(step.id, ctx)).length : doneCount(ctx);
  const strip = useRef<HTMLDivElement>(null);

  // Keep the selected step in view on direct links and rotation without moving the page.
  useLayoutEffect(() => {
    const row = strip.current;
    if (!row) return;
    const reveal = () => {
      const current = row.querySelector('[aria-current="step"]')?.getBoundingClientRect();
      if (!current) return;
      const bounds = row.getBoundingClientRect();
      if (current.left < bounds.left || current.right > bounds.right) {
        row.scrollLeft += current.left - bounds.left - (bounds.width - current.width) / 2;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [ctx.now, steps.length]);

  return (
    <Section
      title='progress'
      action={
        ctx.guided && onExitGuide ? (
          <span className='flex items-center gap-3'>
            <StepsCounter n={completed} total={steps.length} />
            <Button
              variant='underline'
              size='xs'
              className='text-labelColor hover:text-textColor'
              onClick={onExitGuide}
              data-exit-guide=''
            >
              show all ›
            </Button>
          </span>
        ) : (
          <StepsCounter n={completed} total={steps.length} />
        )
      }
    >
      <TooltipProvider>
        {/* THE LINKS IN ONE OUTLINED ROW, RULED BY HAIRLINES. The cells share the width (`flex-1` —
            grow, shrink AND a zero basis; `min-w` is the floor under the longest name). Then the
            ASIDE on a full-width row of its own, pressed to the first (`border-t-0`): PLAYGROUND is
            not a link of the chain — a row of equal cells would claim it is a step — so it stands
            apart, without a number, and does not count in «N of 5 steps». */}
        <div>
          <div
            ref={strip}
            className='relative overflow-x-auto max-md:border max-md:border-borderColor max-md:snap-x max-md:snap-mandatory'
          >
            <div className='flex min-w-max items-stretch md:border md:border-borderColor max-md:grid max-md:min-w-0 max-md:[&>*>span:last-child>span]:px-1 max-md:grid-flow-col max-md:auto-cols-[50%] max-md:[&>*]:snap-start min-[26rem]:max-sm:auto-cols-[33.333333%] sm:max-md:auto-cols-[25%]'>
              {steps.map((s, i) => cell(s, i > 0 ? 'border-l border-hairline' : undefined))}
            </div>
          </div>
          {/* Playground stays visible when later steps scroll into view. */}
          {!isAux && (
            <div className='flex items-stretch border border-t-0 border-borderColor'>
              {ASIDES.map((s, i) => cell(s, i > 0 ? 'border-l border-hairline' : undefined))}
            </div>
          )}
        </div>
      </TooltipProvider>
    </Section>
  );
}
