import {
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { hexToHsv, hsvToHex, type HSV } from 'lib/colour-hsv';
import { Button, Input } from 'ui';

/** A pick and the gesture it belongs to: one drag over the square is one undo step. */
export type SavePaint = (hex: string, gesture?: symbol) => void;

type Dropper = new () => { open(): Promise<{ sRGBHex: string }> };
const dropper = () => (window as unknown as { EyeDropper?: Dropper }).EyeDropper;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * FigJam's custom colour, on the dark panel: eyedropper and HEX on top, the hue strip, then the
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
            className='ui-hit flex size-8 items-center justify-center rounded-(--fj-radius-small) text-(--fj-surface) hover:bg-(--fj-dark-hover)'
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
          className='ui-hit h-8 flex-1 border-transparent bg-(--fj-dark-hover) text-(--fj-surface)'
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
        className='h-3 min-h-0 cursor-pointer appearance-none rounded-full border-0 p-0'
        style={{
          background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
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
        className='relative h-44 cursor-crosshair rounded-(--fj-radius-small)'
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvToHex({ h: hsv.h, s: 1, v: 1 })})`,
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
          className='pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-(--fj-surface) shadow-[0_0_0_1px_rgb(0_0_0/0.3)]'
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
        />
      </div>
    </div>
  );
}
