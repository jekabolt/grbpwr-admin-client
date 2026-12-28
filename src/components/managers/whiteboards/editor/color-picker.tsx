import {
  useRef,
  useId,
  useState,
  type ChangeEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { hexToHsv, hsvToHex, type HSV } from 'lib/colour-hsv';
import { Button, CheckIcon, ChevronLeftIcon, Glyph, Input, Text, Tooltip } from 'ui';
import { boardPaints } from '../model/objects';

const hueStops = [0, 60, 120, 180, 240, 300, 360].map((h) => hsvToHex({ h, s: 1, v: 1 }));
const hueStrip = `linear-gradient(to right, ${hueStops.join(',')})`;
export const customPaint = `conic-gradient(${[boardPaints.Red, boardPaints.Yellow, boardPaints.Green, boardPaints.Teal, boardPaints.Blue, boardPaints.Violet, boardPaints.Pink, boardPaints.Red].join(',')})`;

/** A pick and the gesture it belongs to: one drag over the square is one undo step. */
export type SavePaint = (hex: string, gesture?: symbol) => void;

type Dropper = new () => { open(): Promise<{ sRGBHex: string }> };
const dropper = () => (window as unknown as { EyeDropper?: Dropper }).EyeDropper;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Custom colour: eyedropper and HEX, the hue strip, then the
 * saturation/brightness square. The hue is the picker's own state: grey, black and white carry
 * none, and reading it back from them would snap the strip to red.
 */
export function ColorPicker({
  value,
  save,
  back,
}: {
  value: string | undefined;
  save: SavePaint;
  back?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const errorId = useId();
  const hex = draft ?? value?.toUpperCase() ?? '';
  function apply() {
    const raw = hex.trim().replace(/^#/, '').toLowerCase();
    const next = '#' + (raw.length === 3 ? raw.replace(/./g, '$&$&') : raw);
    if (!hexToHsv(next)) {
      setError(true);
      return;
    }
    resetDraft();
    save(next);
  }
  function resetDraft() {
    setDraft(null);
    setError(false);
  }
  const parsed = value ? hexToHsv(value.toLowerCase()) : null;
  const [hue, setHue] = useState(parsed?.h ?? 0);
  const hsv: HSV = parsed
    ? { ...parsed, h: parsed.s > 0.02 && parsed.v > 0.02 ? parsed.h : hue }
    : { h: hue, s: 1, v: 1 };
  const gesture = useRef(Symbol());
  const square = useRef<HTMLDivElement>(null);
  const Picker = dropper();

  function pick(next: HSV) {
    resetDraft();
    setHue(next.h);
    save(hsvToHex(next), gesture.current);
  }
  function at(e: ReactPointerEvent<HTMLDivElement>) {
    const box = square.current!.getBoundingClientRect();
    pick({
      h: hsv.h,
      s: clamp((e.clientX - box.left) / box.width),
      v: 1 - clamp((e.clientY - box.top) / box.height),
    });
  }
  return (
    <div className='grid w-60 max-w-full items-center gap-2 max-sm:[@media(max-height:34rem)]:grid-cols-2 sm:[@media(max-height:26rem)]:w-136 sm:[@media(max-height:26rem)]:grid-cols-[15rem_1fr_1fr]'>
      <div className='grid gap-1 max-sm:[@media(max-height:34rem)]:col-span-2'>
        <div className='flex min-w-0 items-center gap-1'>
          {back && (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              title='Back to colors'
              aria-label='Back to colors'
              className='flex size-8 shrink-0 items-center justify-center p-0'
              onClick={back}
            >
              <ChevronLeftIcon aria-hidden className='size-4' />
            </Button>
          )}
          <Input
            name='board-hex'
            aria-label='Custom color HEX'
            aria-invalid={error}
            aria-describedby={error ? errorId : undefined}
            autoComplete='off'
            autoCapitalize='characters'
            spellCheck={false}
            enterKeyHint='done'
            placeholder='#RRGGBB'
            value={hex}
            className='flex-1'
            onChange={(e) => {
              setDraft(e.target.value);
              setError(false);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.stopPropagation();
              apply();
            }}
          />
          <Button
            type='button'
            variant='main'
            size='sm'
            disabled={draft === null}
            aria-label='Apply HEX color'
            title='Apply HEX color'
            className='flex size-8 shrink-0 items-center justify-center p-0'
            onClick={apply}
          >
            <Glyph name='check' />
          </Button>
        </div>
        {error && (
          <Text component='p' id={errorId} role='alert' variant='errorLabel' size='micro'>
            Use 3 or 6 hex digits, e.g. #FF8800.
          </Text>
        )}
      </div>
      <div className='flex min-w-0 items-center gap-1'>
        {Picker && (
          <Button
            title='Pick a color from the screen'
            aria-label='Eyedropper'
            variant='secondary'
            size='sm'
            className='flex size-8 items-center justify-center p-0'
            onClick={() =>
              new Picker()
                .open()
                .then(({ sRGBHex }) => {
                  resetDraft();
                  save(sRGBHex.toLowerCase());
                })
                // Esc cancels the dropper: nothing to report.
                .catch(() => undefined)
            }
          >
            <svg
              aria-hidden
              width='16'
              height='16'
              viewBox='0 0 16 16'
              fill='none'
              stroke='currentColor'
            >
              <path d='M9.5 4.5l2 2M3 13l1-3 6-6 2 2-6 6zM10.5 2.5l3 3' strokeLinejoin='round' />
            </svg>
          </Button>
        )}
        <Input
          type='range'
          name='board-hue'
          aria-label='Hue'
          min={0}
          max={359}
          value={Math.round(hsv.h)}
          data-colour-hue
          className='min-w-0 flex-1 border border-textColor'
          style={{
            background: hueStrip,
          }}
          onPointerDown={() => (gesture.current = Symbol())}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            pick({ h: Number(e.target.value), s: hsv.s || 1, v: hsv.v || 1 })
          }
        />
      </div>
      <div
        ref={square}
        role='application'
        aria-label='Saturation and brightness'
        tabIndex={0}
        className='relative h-[clamp(4rem,calc(var(--popover-body-max,20rem)-8.5rem),11rem)] cursor-crosshair touch-none'
        style={{
          background: `linear-gradient(to top, var(--color-textColor), transparent), linear-gradient(to right, var(--color-bgColor), ${hsvToHex({ h: hsv.h, s: 1, v: 1 })})`,
        }}
        onPointerDown={(e) => {
          gesture.current = Symbol();
          e.currentTarget.setPointerCapture(e.pointerId);
          at(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && at(e)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.01;
          const d = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, step],
            ArrowDown: [0, -step],
          }[e.key];
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          pick({ h: hsv.h, s: clamp(hsv.s + d[0]), v: clamp(hsv.v + d[1]) });
        }}
      >
        <span
          aria-hidden
          className='pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 border-2 border-bgColor outline outline-textColor'
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function PaintSample({ color }: { color?: string }) {
  // A dashed placeholder means the selection contains different colours.
  if (!color) return <span className='size-4 border border-dashed border-borderColor' />;
  if (color.toLowerCase() === boardPaints.White) return <span className='size-4 bg-pageBg' />;
  return <span className='size-4' style={{ backgroundColor: color }} />;
}

export const PAINT_BUTTON =
  'ui-hit relative flex size-8 items-center justify-center hover:opacity-80 disabled:opacity-40';

// Use the same borderless paint and selected mark in the dock and the object menu.
export function Swatch({
  name,
  hex,
  on,
  pick,
  disabled,
}: {
  name: string;
  hex: string;
  on: boolean;
  pick: () => void;
  disabled?: boolean;
}) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  const light = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114 > 128000;
  return (
    <Tooltip
      trigger={
        <Button
          aria-label={name}
          aria-pressed={on}
          disabled={disabled}
          onClick={pick}
          variant='surface'
          className={PAINT_BUTTON}
          style={{ backgroundColor: hex }}
        >
          {on && <CheckIcon aria-hidden className={light ? 'text-textColor' : 'text-bgColor'} />}
        </Button>
      }
    >
      {name}
    </Tooltip>
  );
}

export function Swatches({
  paints,
  value,
  columns,
  pick,
  children,
}: {
  paints: [string, string][];
  value: string | undefined;
  columns: number;
  pick: (name: string, hex: string) => void;
  children?: ReactNode;
}) {
  return (
    <div
      className='grid gap-1 bg-pageBg p-1 max-md:!grid-cols-5'
      style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}
    >
      {paints.map(([name, hex]) => (
        <Swatch
          key={name}
          name={name}
          hex={hex}
          on={value?.toLowerCase() === hex.toLowerCase()}
          pick={() => pick(name, hex)}
        />
      ))}
      {children}
    </div>
  );
}

/** Show either presets or the editor so the colour square stays reachable in a short popover. */
export function PaintChoice({
  value,
  save,
  onPreset,
}: {
  value: string | undefined;
  save: SavePaint;
  onPreset?: () => void;
}) {
  const [custom, setCustom] = useState(false);
  if (custom) return <ColorPicker value={value} save={save} back={() => setCustom(false)} />;
  const paints = Object.entries(boardPaints);
  const own = !!value && !paints.some(([, hex]) => hex === value.toLowerCase());
  return (
    <div className='grid gap-2'>
      <Swatches
        paints={paints}
        value={value}
        columns={11}
        pick={(_, hex) => {
          save(hex);
          onPreset?.();
        }}
      >
        {own ? (
          <Swatch name='Custom color' hex={value} on pick={() => setCustom(true)} />
        ) : (
          <Button
            title='Custom color'
            aria-label='Custom color'
            aria-pressed={false}
            onClick={() => setCustom(true)}
            className={PAINT_BUTTON}
            style={{
              background: customPaint,
            }}
          >
            <span className='sr-only'>Custom color</span>
          </Button>
        )}
      </Swatches>
    </div>
  );
}
