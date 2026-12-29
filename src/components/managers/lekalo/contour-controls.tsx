import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Button, Input, ChevronDownIcon, ArrowRightIcon } from 'ui';
import type { ShirtPoint } from './fixture';
import { coords } from './contour-review';
import './contour-focus.css';

// Keep the running SVG and its camera mounted. A manual popover takes the
// existing surface out of clipping containers, including the split 2D/3D view.
export function useContourSurface(canvas: HTMLDivElement | null) {
  useLayoutEffect(() => {
    if (!canvas) return;
    canvas.dataset.contourFocus = '';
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

const keypadAreas: Record<string, string> = {
  '⌫': 'erase',
  '+0.1': 'plus',
  '−0.1': 'minus',
  '±': 'sign',
  '.': 'dot',
  Next: 'next',
};

export type NumberField = {
  description?: string;
  label: string;
  value: string;
  update: (s: string) => void;
  unit?: string;
  disabled?: boolean;
  invalid?: boolean;
};
export function Fields({
  items,
  pad,
  onPad,
  touch,
  right,
  flip,
}: {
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
    const value = item.value.replace(',', '.');
    if (key === 'Next') {
      if (canAdvance) inputs.current[1 - pad]?.focus({ preventScroll: true });
      else hidePad();
      return;
    }
    let text = fresh.current ? (value === '-' ? '-' : '') : value;
    if (key === '±') text = value.startsWith('-') ? value.slice(1) : '-' + value;
    else if (key === '⌫') text = text.slice(0, -1);
    else if (key === '+0.1' || key === '−0.1')
      text = String(Number(((Number(value) || 0) + (key[0] === '+' ? 0.1 : -0.1)).toFixed(3)));
    else if (key === '.') {
      if (text.includes('.')) return;
      text = (text === '-' ? '-0' : text || '0') + '.';
    } else text += key;
    fresh.current = false;
    item.update(text);
  }
  return (
    <>
      {items.map(({ label, description, value, update, disabled, invalid, unit = 'mm' }, i) => (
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
          <span className='pointer-events-none absolute left-2 text-labelColor'>{label}</span>
          <Input
            ref={(el: HTMLInputElement | null) => {
              inputs.current[i] = el;
            }}
            value={value}
            inputMode={touch ? 'none' : 'decimal'}
            disabled={disabled}
            aria-invalid={invalid}
            aria-label={(description ?? (label === 'mm' ? 'Distance' : label)) + ' (' + unit + ')'}
            className={
              'border-0 pr-2 text-right text-small tabular-nums [@media(any-pointer:coarse)]:min-h-11 ' +
              (label.length > 2 ? (label === 'Offset' ? 'w-36 pl-14' : 'w-32 pl-12') : 'w-26 pl-6')
            }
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
      ))}
      {item && !item.disabled && pad !== undefined && (
        <div
          data-contour-keypad=''
          className={
            'absolute bottom-full mb-2 w-76 border border-borderColor bg-bgColor p-2 ' +
            (right ? 'right-2' : 'left-2')
          }
          // Keep the field focused without suppressing WebKit's tap-generated click.
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className='mb-1 flex items-center'>
            <span className='mr-auto px-1 tabular-nums'>
              {item.description ??
                (item.label === '°' ? 'Angle' : item.label === 'mm' ? 'Distance' : item.label)}{' '}
              · {item.value || '0'} {item.unit ?? 'mm'}
            </span>
            <Command label='Switch keypad side' onClick={flip}>
              <ArrowRightIcon className={right ? 'rotate-180' : ''} />
            </Command>
            <Command label='Hide keypad' onClick={hidePad}>
              <ChevronDownIcon />
            </Command>
          </div>
          <div className='grid grid-cols-4 gap-1'>
            {[
              '7',
              '8',
              '9',
              '⌫',
              '4',
              '5',
              '6',
              '+0.1',
              '1',
              '2',
              '3',
              '−0.1',
              '±',
              '0',
              '.',
              'Next',
            ].map((key, i) => (
              <Button
                type='button'
                key={key}
                style={{ '--key': keypadAreas[key] ?? 'd' + key } as CSSProperties}
                variant='surface'
                className={
                  'min-h-11 border border-borderColor tabular-nums disabled:opacity-30 ' +
                  (key === 'Next'
                    ? 'bg-highlightColor/10 text-highlightColor'
                    : i % 4 === 3
                      ? 'bg-pageBg'
                      : 'hover:bg-pageBg')
                }
                onClick={() => press(key)}
              >
                {key === 'Next' ? (canAdvance ? items[1 - pad]?.label : 'done') : key}
              </Button>
            ))}
          </div>
        </div>
      )}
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
