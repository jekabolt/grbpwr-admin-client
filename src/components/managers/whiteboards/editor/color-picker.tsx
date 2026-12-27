import {
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { hexToHsv, hsvToHex, type HSV } from 'lib/colour-hsv';
import { Button, Input } from 'ui';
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
 * FigJam's custom colour, on the panel: eyedropper and HEX on top, the hue strip, then the
 * saturation/brightness square. The hue is the picker's own state: grey, black and white carry
 * none, and reading it back from them would snap the strip to red.
 */
export function ColorPicker({ value, save }: { value: string | undefined; save: SavePaint }) {
  const parsed = value ? hexToHsv(value.toLowerCase()) : null;
  const [hue, setHue] = useState(parsed?.h ?? 0);
  const hsv: HSV = parsed
    ? { ...parsed, h: parsed.s > 0.02 && parsed.v > 0.02 ? parsed.h : hue }
    : { h: hue, s: 1, v: 1 };
  const gesture = useRef(Symbol());
  const square = useRef<HTMLDivElement>(null);
  const Picker = dropper();

  function pick(next: HSV) {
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
    <div className='grid gap-2'>
      <div className='flex items-center gap-2'>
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
                .then(({ sRGBHex }) => save(sRGBHex.toLowerCase()))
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
          // Re-seeded from the selection after every pick; typed text stays until Enter.
          key={value}
          name='board-hex'
          aria-label='Custom color HEX'
          placeholder='#RRGGBB'
          defaultValue={value?.toUpperCase() ?? ''}
          className='flex-1'
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            const hex = e.currentTarget.value.trim().replace(/^#?/, '#').toLowerCase();
            if (e.key === 'Enter' && /^#[0-9a-f]{6}$/.test(hex)) save(hex);
          }}
        />
      </div>
      <Input
        type='range'
        name='board-hue'
        aria-label='Hue'
        min={0}
        max={359}
        value={Math.round(hsv.h)}
        data-colour-hue
        className='w-full border border-textColor'
        style={{
          background: hueStrip,
        }}
        onPointerDown={() => (gesture.current = Symbol())}
        onChange={(e: ChangeEvent<HTMLInputElement>) =>
          pick({ h: Number(e.target.value), s: hsv.s || 1, v: hsv.v || 1 })
        }
      />
      <div
        ref={square}
        role='application'
        aria-label='Saturation and brightness'
        tabIndex={0}
        className='relative h-44 cursor-crosshair touch-none'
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

export const PAINT_BUTTON =
  'ui-hit size-8 border border-borderColor outline-offset-1 aria-pressed:outline-2 aria-pressed:outline-textColor aria-expanded:outline-2 aria-expanded:outline-textColor disabled:opacity-40';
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
      className='grid gap-1 max-md:!grid-cols-5'
      style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}
    >
      {paints.map(([name, hex]) => (
        <Button
          key={name}
          title={name}
          aria-label={name}
          aria-pressed={value?.toLowerCase() === hex}
          onClick={() => pick(name, hex)}
          className={PAINT_BUTTON}
          style={{ backgroundColor: hex }}
        >
          <span className='sr-only'>{name}</span>
        </Button>
      ))}
      {children}
    </div>
  );
}

/** FigJam's 2×11 palette: 21 board colours, then the rainbow swatch that opens the custom picker. */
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
        <Button
          title='Custom color'
          aria-label='Custom color'
          aria-expanded={custom}
          aria-pressed={own}
          onClick={() => setCustom(!custom)}
          className={PAINT_BUTTON}
          style={{
            background: own ? value : customPaint,
          }}
        >
          <span className='sr-only'>Custom color</span>
        </Button>
      </Swatches>
      {custom && <ColorPicker value={value} save={save} />}
    </div>
  );
}
