import { useFloatingPad } from './canvas-input';
import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button, Input, ChevronDownIcon, ArrowRightIcon } from 'ui';
import { NumberKeypad, typeKeypadKeyV1, type KeypadKey } from 'components/shared/number-keypad';
import type { ShirtPoint } from './fixture';
import { coords } from './contour-review';
import './contour-focus.css';

// Controls are portalled to the same canvas. Chromium can drop the native click
// after drawing. Complete one stationary tap here, never a cancelled pinch or swipe.
// Numeric pads, rail gestures and the drawing itself have their own recognisers.
function bindCommandTaps(canvas: HTMLElement) {
  function command(target: EventTarget | null) {
    if (!(target instanceof Element) || target.closest('[data-contour-keypad]')) return null;
    return target.closest<HTMLButtonElement>('button[data-contour-command]');
  }
  let pending: { button: HTMLButtonElement; finger: Touch; label: string | null } | undefined;
  const cancel = () => {
    pending = undefined;
  };
  const away = (a: Touch, b?: Touch) =>
    !b ||
    b.identifier !== a.identifier ||
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) > 10;
  function start(e: TouchEvent) {
    const button = command(e.target);
    pending =
      e.touches.length === 1 && button && !button.disabled && canvas.contains(button)
        ? { button, finger: e.touches[0]!, label: button.textContent }
        : undefined;
  }
  function move(e: TouchEvent) {
    if (pending && (e.touches.length !== 1 || away(pending.finger, e.touches[0]))) cancel();
  }
  function end(e: TouchEvent) {
    const tap = pending;
    cancel();
    const button = command(e.target);
    if (!button || !e.cancelable || e.defaultPrevented) return;
    e.preventDefault();
    const last = e.changedTouches[0];
    if (
      button === tap?.button &&
      last &&
      !e.touches.length &&
      !button.disabled &&
      tap.label === button.textContent &&
      !away(tap.finger, last) &&
      button.contains(document.elementFromPoint(last.clientX, last.clientY))
    )
      button.click();
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancel();
  };
  const second = (e: PointerEvent) => {
    if (pending && !e.isPrimary) cancel();
  };
  window.addEventListener('touchstart', start, { passive: true, capture: true });
  window.addEventListener('touchmove', move, { passive: true, capture: true });
  window.addEventListener('touchcancel', cancel, true);
  canvas.addEventListener('touchend', end, { passive: false });
  window.addEventListener('pointerdown', second, true);
  window.addEventListener('keydown', escape, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', cancel);
  document.addEventListener('visibilitychange', cancel);
  return () => {
    window.removeEventListener('touchstart', start, true);
    window.removeEventListener('touchmove', move, true);
    window.removeEventListener('touchcancel', cancel, true);
    canvas.removeEventListener('touchend', end);
    window.removeEventListener('pointerdown', second, true);
    window.removeEventListener('keydown', escape, true);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('resize', cancel);
    document.removeEventListener('visibilitychange', cancel);
  };
}

// Keep the running SVG and its camera mounted. A manual popover takes the
// existing surface out of clipping containers, including the split 2D/3D view.
export function useContourSurface(canvas: HTMLDivElement | null) {
  useLayoutEffect(() => {
    if (!canvas) return;
    canvas.dataset.contourFocus = '';
    const unbind = bindCommandTaps(canvas);
    if (canvas.showPopover) {
      canvas.popover = 'manual';
      canvas.showPopover();
    }
    const siblings: HTMLElement[] = [];
    for (
      let node: HTMLElement | null = canvas;
      node && node !== document.body;
      node = node.parentElement
    ) {
      for (const other of Array.from(node.parentElement?.children ?? [])) {
        if (other !== node && other instanceof HTMLElement && !other.inert) {
          other.inert = true;
          siblings.push(other);
        }
      }
    }
    return () => {
      unbind();
      for (const other of siblings) other.inert = false;
      if (canvas.matches('[popover]')) {
        canvas.hidePopover();
        canvas.removeAttribute('popover');
      }
      delete canvas.dataset.contourFocus;
    };
  }, [canvas]);
}

export function Command({
  children,
  pressed,
  onClick,
  disabled,
  label,
  menu,
  main,
}: {
  children: ReactNode;
  pressed?: boolean;
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  menu?: boolean;
  main?: boolean;
}) {
  return (
    <Button
      data-contour-command=''
      type='button'
      className={
        'flex lowercase min-h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-2 text-small disabled:opacity-40 ' +
        (main
          ? 'w-24 border border-textColor bg-textColor text-bgColor disabled:border-borderColor disabled:bg-pageBg disabled:text-labelColor'
          : pressed
            ? 'bg-highlightColor/10 text-highlightColor'
            : 'hover:bg-pageBg')
      }
      variant='surface'
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      {menu && <ChevronDownIcon />}
    </Button>
  );
}

const KEYPAD_KEYS: readonly KeypadKey[] = [
  { key: '7' },
  { key: '8' },
  { key: '9' },
  { key: '⌫', area: 'erase', tone: 'side' },
  { key: '4' },
  { key: '5' },
  { key: '6' },
  { key: '+0.1', area: 'plus', tone: 'side' },
  { key: '1' },
  { key: '2' },
  { key: '3' },
  { key: '−0.1', area: 'minus', tone: 'side' },
  { key: '±', area: 'sign' },
  { key: '0' },
  { key: '.', area: 'dot' },
];

export type NumberField = {
  description?: string;
  caption?: string;
  label: string;
  value: string;
  update: (s: string) => void;
  unit?: string;
  disabled?: boolean;
  invalid?: boolean;
  switchSign?: () => void;
  inlineLabel?: boolean;
};
export function Fields({
  items,
  pad,
  onPad,
  touch,
  right,
  flip,
  floating = false,
  keypadHost,
}: {
  floating?: boolean;
  keypadHost?: HTMLElement | null;
  items: NumberField[];
  pad?: number;
  onPad: (n?: number) => void;
  touch: boolean;
  right: boolean;
  flip: () => void;
}) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const fresh = useRef(true);
  const item = pad === undefined ? undefined : items[pad];
  const canAdvance = pad !== undefined && items[1 - pad] && !items[1 - pad]?.disabled;
  function hidePad() {
    if (pad !== undefined) inputs.current[pad]?.blur();
    onPad();
  }
  function press(key: string) {
    if (!item || pad === undefined) return;
    if (key === 'Next') {
      if (canAdvance) inputs.current[1 - pad]?.focus({ preventScroll: true });
      else hidePad();
      return;
    }
    if (key === '±' && item.switchSign) return item.switchSign();
    const text = typeKeypadKeyV1(item.value, key, fresh.current);
    if (text === null) return;
    fresh.current = false;
    item.update(text);
  }
  const floatingPad = useFloatingPad(floating && !!item && !item.disabled, right);
  const keypad = item && !item.disabled && pad !== undefined && (
    <div
      ref={floatingPad.ref}
      data-floating-pad={floating ? '' : undefined}
      data-contour-keypad={right ? 'right' : 'left'}
      className={
        'absolute bottom-full mb-2 w-76 border border-borderColor bg-bgColor p-2 ' +
        (right ? 'right-2' : 'left-2')
      }
      // Keep the field focused without suppressing WebKit's tap-generated click.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className='mb-1 flex items-center'>
        <span
          className='mr-auto px-1 tabular-nums'
          {...(floating ? floatingPad.handle : {})}
          data-pad-handle={floating ? '' : undefined}
        >
          {floating && <span aria-hidden='true'>⠿ </span>}
          {item.description ??
            (item.label === '°' ? 'Angle' : item.label === 'mm' ? 'Distance' : item.label)}{' '}
          · {item.value || '0'} {item.unit ?? 'mm'}
        </span>
        <Command
          label='Switch keypad side'
          onClick={() => {
            floatingPad.reset();
            flip();
          }}
        >
          <ArrowRightIcon className={right ? 'rotate-180' : ''} />
        </Command>
        <Command label='Hide keypad' onClick={hidePad}>
          <ChevronDownIcon />
        </Command>
      </div>
      <NumberKeypad
        keys={[
          ...KEYPAD_KEYS,
          {
            key: 'Next',
            area: 'next',
            tone: 'next',
            name: canAdvance ? items[1 - pad]?.label : undefined,
            label: canAdvance ? items[1 - pad]?.caption ?? items[1 - pad]?.label : 'done',
          },
        ]}
        onPress={press}
      />
    </div>
  );
  return (
    <>
      {items.map(
        ({ label, caption, description, value, update, disabled, invalid, unit = 'mm' }, i) => (
          <label
            key={label}
            data-contour-field={label}
            className={
              'relative flex shrink-0 items-center border text-micro ' +
              (invalid
                ? 'border-error'
                : pad === i
                  ? 'border-highlightColor'
                  : 'border-borderColor focus-within:border-textColor')
            }
          >
            <span className='pointer-events-none absolute left-2 text-labelColor'>
              {caption ?? label}
            </span>
            <Input
              ref={(el: HTMLInputElement | null) => {
                inputs.current[i] = el;
              }}
              value={value}
              inputMode={touch ? 'none' : 'decimal'}
              disabled={disabled}
              aria-invalid={invalid}
              aria-label={
                (description ?? (label === 'mm' ? 'Distance' : label)) + ' (' + unit + ')'
              }
              className={
                'border-0 pr-2 text-right text-small tabular-nums [@media(any-pointer:coarse)]:min-h-11 ' +
                ((caption ?? label).length > 2
                  ? label === 'Offset'
                    ? 'w-36 pl-14'
                    : 'w-32 pl-12'
                  : 'w-26 pl-6')
              }
              onClick={() => {
                if (touch && pad !== i) onPad(i);
              }}
              onFocus={(e) => {
                e.currentTarget.select();
                fresh.current = true;
                if (touch) onPad(i);
              }}
              onChange={(e) => {
                fresh.current = false;
                update(e.currentTarget.value);
              }}
            />
          </label>
        ),
      )}
      {keypadHost && keypad ? createPortal(keypad, keypadHost) : keypad}
    </>
  );
}

export function DetailView({
  openPath,
  points,
  center,
  scale,
  marks,
  focus,
  guide,
  selectMark,
}: {
  openPath?: boolean;
  selectMark?: (i: number) => void;
  points: ShirtPoint[];
  center: ShirtPoint;
  scale: number;
  marks: { p: ShirtPoint; name: string }[];
  focus?: number;
  guide?: ShirtPoint;
}) {
  return (
    <svg
      viewBox='-130 -58 260 116'
      className='w-full bg-pageBg'
      aria-hidden={selectMark ? undefined : true}
    >
      <g transform={'scale(' + scale + ') translate(' + -center.x + ' ' + center.y + ')'}>
        <path
          d={'M' + coords(points) + (openPath ? '' : 'Z')}
          fill={openPath ? 'none' : 'var(--color-bgColor)'}
          stroke='var(--color-highlightColor)'
          vectorEffect='non-scaling-stroke'
          strokeWidth='2'
        />
      </g>
      {guide && (
        <line
          x1={(guide.x - center.x) * scale}
          y1={(center.y - guide.y) * scale}
          x2={0}
          y2={0}
          stroke='var(--color-highlightColor)'
          strokeDasharray='3 2'
        />
      )}
      {marks.map(({ p, name }, i) => (
        <g
          key={i}
          transform={'translate(' + (p.x - center.x) * scale + ' ' + (center.y - p.y) * scale + ')'}
        >
          {selectMark && (
            <circle
              role='button'
              className='cursor-pointer'
              tabIndex={0}
              r={20}
              fill='transparent'
              aria-label={'Select point ' + name}
              onClick={() => selectMark(i)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  selectMark(i);
                }
              }}
            />
          )}
          <circle
            pointerEvents='none'
            r={i === focus ? 6 : 4}
            fill={i === focus ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
            stroke='var(--color-highlightColor)'
          />
          <text
            pointerEvents='none'
            y={p.y < center.y ? 18 : -10}
            textAnchor='middle'
            fill='var(--color-textColor)'
            stroke='var(--color-bgColor)'
            strokeWidth='3'
            paintOrder='stroke'
          >
            {name}
          </text>
        </g>
      ))}
    </svg>
  );
}
