import { useRef } from 'react';

import { cn } from 'lib/utility';
import { HEADER_TEXT } from './section-header';

export type ViewSwitchOption<T extends string> = {
  value: T;
  /** One or two words. It names the VIEW, never the action that reaches it. */
  label: string;
  /** What that view shows — the segment's tooltip. */
  hint?: string;
  /** This one segment cannot be chosen now (its `hint` says why); the others stay live. */
  disabled?: boolean;
  /**
   * A short tally at the segment's right edge (`2/6`). Only with `columns`. `attention` while the
   * thing behind the segment is incomplete, `error` while it holds an error, `mut` when done.
   */
  count?: { text: string; tone?: 'mut' | 'attention' | 'error' };
};

const COUNT_TONE = {
  mut: 'text-labelColor',
  attention: 'text-highlightColor',
  error: 'text-error',
} as const;

const GRID_COLUMNS = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' } as const;
const TOUCH_TAP_SLOP_PX = 10;
const TOUCH_CLICK_DEDUPE_MS = 1_000;

/**
 * Exclusive view switch — the non-form counterpart of `SegmentedField`.
 *
 * For "which way am I looking at this data" controls (a schematic vs a list, a board vs a table):
 * state that lives in a preference, not in a record. Every option is on screen at all times, so
 * the strip states the current view instead of naming the next one, and its width never changes
 * with the selection.
 *
 * ПОЧЕМУ НЕ ЧИП-ПЕРЕКЛЮЧАТЕЛЬ. Один чип, меняющий подпись на «как список» / «как схема», сообщал
 * ЦЕЛЬ, а не положение: с открытой схемой он читался «список», и понять, где ты, можно было
 * только по полотну под ним. Заодно он менял ширину на каждое нажатие — а прижатый к правому краю
 * контейнера, ширина которого зависит от режима, ещё и уезжал через полэкрана. Полоса из двух
 * сегментов снимает обе беды разом: подпись — это состояние, а ширина постоянна.
 *
 * ШРИФТ НЕ МЕНЯЕТ НАСЫЩЕННОСТЬ. Выбранный сегмент заливается, но не жирнеет: FeatureMono
 * моноширинный, а его подмены (Inter/Arial) — нет, и на подменном шрифте жирный сегмент был бы
 * шире обычного. Ширина полосы обязана быть одинаковой в любом положении.
 */
export function ViewSwitch<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  disabled,
  quiet,
  columns,
}: {
  value: T;
  options: readonly ViewSwitchOption<T>[];
  onChange: (next: T) => void;
  /** Announced as the group name. "sequence view", "orders layout". */
  label: string;
  className?: string;
  disabled?: boolean;
  /**
   * IN A BLOCK OR GROUP HEADER (owner, item 38): no framed segments. The current view is plain
   * ink text, the others are underlined words — the header door's own metric.
   */
  quiet?: boolean;
  /**
   * MANY SEGMENTS: lay them on an equal-width grid that wraps into rows (8 measurement groups →
   * 2 rows of 4). Every segment then fills its cell and may carry a `count`. Not with `quiet`.
   */
  columns?: keyof typeof GRID_COLUMNS;
}) {
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const touchPointer = useRef<{
    pointerId: number;
    value: T;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const committedTouch = useRef<{ value: T; at: number } | null>(null);
  // Клавиатурный вход в группу — ровно один сегмент, и он обязан существовать всегда. Если
  // текущее значение ни одному не соответствует (чужая запись в предпочтениях, снятый вид),
  // табом в полосу было бы не попасть вовсе — тогда вход берёт первый сегмент.
  const current = options.findIndex((o) => o.value === value);
  const entry = current >= 0 ? current : 0;
  // Сетка — только для рамочных сегментов: тихий вариант живёт в шапке и сеткой не бывает.
  const grid = columns !== undefined && !quiet;

  const go = (i: number) => {
    const next = options[(i + options.length) % options.length];
    if (!next || next.disabled) return;
    onChange(next.value);
    refs.current[(i + options.length) % options.length]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (disabled) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      go(i + step);
      return;
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      go(e.key === 'Home' ? 0 : options.length - 1);
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat || options[i].disabled) return;
      onChange(options[i].value);
    }
  };

  return (
    <div
      role='radiogroup'
      aria-label={label}
      className={cn(
        grid ? cn('grid pl-px pt-px', GRID_COLUMNS[columns]) : 'inline-flex items-stretch',
        className,
      )}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        const off = disabled || !!o.disabled;
        return (
          // СЕГМЕНТЫ — SPAN'Ы, А НЕ КНОПКИ, и это несущее решение: переключатель вида обязан
          // работать на выпущенной карточке, которую целиком глушит внешний `<fieldset disabled>`.
          // Настоящая `<button>` там мертва, и своими пропами этого не исправить, а `span` под
          // запрет не попадает — он не орган формы. Ровно та же причина, что у `nonForm` в `Chip`.
          // Отсюда и ручные роль, tabindex и клавиатура. Ставить сюда что-либо пишущее в данные
          // нельзя: заморозке такой орган не подотчётен.
          <span
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role='radio'
            aria-checked={on}
            aria-label={grid && o.count ? `${o.label} ${o.count.text}` : undefined}
            aria-disabled={off || undefined}
            tabIndex={disabled ? undefined : i === entry ? 0 : -1}
            title={o.hint}
            onPointerDown={
              off
                ? undefined
                : (event) => {
                    if (event.pointerType !== 'touch') return;
                    touchPointer.current = {
                      pointerId: event.pointerId,
                      value: o.value,
                      startX: event.clientX,
                      startY: event.clientY,
                      moved: false,
                    };
                  }
            }
            onPointerMove={
              off
                ? undefined
                : (event) => {
                    const active = touchPointer.current;
                    if (
                      event.pointerType !== 'touch' ||
                      !active ||
                      active.pointerId !== event.pointerId
                    )
                      return;
                    if (
                      Math.hypot(event.clientX - active.startX, event.clientY - active.startY) >
                      TOUCH_TAP_SLOP_PX
                    )
                      active.moved = true;
                  }
            }
            onPointerCancel={
              off
                ? undefined
                : (event) => {
                    if (
                      event.pointerType === 'touch' &&
                      touchPointer.current?.pointerId === event.pointerId
                    )
                      touchPointer.current = null;
                  }
            }
            onPointerUp={
              off
                ? undefined
                : (event) => {
                    if (event.pointerType !== 'touch') return;
                    const active = touchPointer.current;
                    if (active?.pointerId === event.pointerId) touchPointer.current = null;
                    if (
                      !active ||
                      active.pointerId !== event.pointerId ||
                      active.value !== o.value ||
                      active.moved
                    )
                      return;
                    committedTouch.current = { value: o.value, at: Date.now() };
                    onChange(o.value);
                  }
            }
            onClick={
              off
                ? undefined
                : () => {
                    const touch = committedTouch.current;
                    committedTouch.current = null;
                    if (touch?.value === o.value && Date.now() - touch.at <= TOUCH_CLICK_DEDUPE_MS)
                      return;
                    onChange(o.value);
                  }
            }
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              quiet
                ? cn(
                    'inline-flex select-none items-center px-1.5 py-px transition-colors',
                    HEADER_TEXT,
                  )
                : grid
                  ? // Рамки склеены в один пиксель по обеим осям: каждый сегмент заходит на
                    // соседа слева и сверху, а `pl-px pt-px` полосы возвращает этот пиксель.
                    '-ml-px -mt-px flex h-8 min-w-0 select-none items-center justify-between gap-2 border px-2 text-micro uppercase tracking-label transition-colors'
                  : '-ml-px inline-flex select-none items-center border px-2 py-px text-micro uppercase tracking-label transition-colors first:ml-0',
              'min-h-6 [@media(pointer:coarse)]:min-h-11',
              !grid && '[@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:justify-center',
              off ? 'cursor-not-allowed' : 'cursor-pointer',
              // `relative` НА ВЫБРАННОМ — не украшение. Сегменты склеены `-ml-px`, то есть их
              // рамки лежат в одном пикселе, и позже нарисованный сосед закрывает край залитого
              // чернилами сегмента своей серой рамкой: чёрный блок получал светлую кромку с одной
              // стороны и не с другой. Позиционированный элемент рисуется поверх статичных в том
              // же контексте, поэтому хватает `relative` — z-index заводить не нужно.
              quiet
                ? on
                  ? 'text-textColor'
                  : cn('text-labelColor underline', !off && 'hover:text-textColor')
                : on
                  ? 'relative border-textColor bg-textColor text-bgColor'
                  : cn(
                      'border-borderColor bg-bgColor text-labelColor',
                      !off && 'hover:text-textColor',
                    ),
              o.disabled && !on && 'text-borderColor',
            )}
          >
            {grid ? <span className='min-w-0 truncate'>{o.label}</span> : o.label}
            {grid && o.count ? (
              <span
                className={cn(
                  'shrink-0 tabular-nums',
                  on ? 'text-bgColor' : COUNT_TONE[o.count.tone ?? 'mut'],
                )}
              >
                {o.count.text}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}
