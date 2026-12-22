import { useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Button, Input } from 'ui';
import {
  boardPaints,
  colors,
  shapes,
  type BoardObject,
  type ObjectKind,
  type Shape,
} from '../model/objects';
import { arrangements, type Arrangement } from '../model/arrange';
import { shapePaths } from '../objects/shape';

// FigJam's dark toolbar over the selection: one row of controls, each opening its own panel on
// the side away from the selection. Only the controls that apply to the selected kinds show.

const BUTTON =
  'flex h-8 min-w-8 items-center justify-center gap-1 rounded-(--fj-radius-small) px-1.5 text-small text-(--fj-surface) hover:bg-(--fj-dark-hover) press:bg-(--fj-dark-hover) press:text-(--fj-surface) disabled:opacity-40';
const PANEL =
  'absolute left-1/2 w-max -translate-x-1/2 rounded-(--fj-radius) bg-(--fj-dark) p-2 shadow-(--fj-elevation-dark)';

type Panel = 'shape' | 'sticky' | 'fill' | 'line' | 'text' | 'arrange';
type StyleChange = (kinds: ObjectKind[], patch: Partial<BoardObject>) => void;

function sharedValue<T>(values: T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

function Chevron() {
  return (
    <svg aria-hidden width='10' height='10' viewBox='0 0 10 10' fill='none' stroke='currentColor'>
      <path d='M2 4l3 3 3-3' />
    </svg>
  );
}

function Dot({ color }: { color: string | undefined }) {
  return (
    <span
      className='size-4 rounded-full border border-(--fj-dark-line)'
      // Mixed values show an empty ring.
      style={{ backgroundColor: color ?? 'transparent' }}
    />
  );
}

function ShapeIcon({ shape, size = 16 }: { shape: Shape; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox='-4 -4 108 108' fill='none'>
      <path
        d={shapePaths[shape]}
        stroke='currentColor'
        strokeWidth='1.5'
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

function Swatches({
  paints,
  value,
  columns,
  pick,
}: {
  paints: [string, string][];
  value: string | undefined;
  columns: number;
  pick: (name: string, hex: string) => void;
}) {
  return (
    <div className='grid gap-1.5' style={{ gridTemplateColumns: `repeat(${columns}, 1.75rem)` }}>
      {paints.map(([name, hex]) => (
        <Button
          key={name}
          title={name}
          aria-label={name}
          aria-pressed={value?.toLowerCase() === hex}
          onClick={() => pick(name, hex)}
          className='size-7 rounded-full border border-(--fj-dark-line) outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-(--fj-accent)'
          style={{ backgroundColor: hex }}
        >
          <span className='sr-only'>{name}</span>
        </Button>
      ))}
    </div>
  );
}

/** The 2×11 board palette with a typed HEX for anything outside it, like FigJam's custom swatch. */
function PaintChoice({ value, save }: { value: string | undefined; save: (hex: string) => void }) {
  return (
    <div className='grid gap-2'>
      <Swatches
        paints={Object.entries(boardPaints)}
        value={value}
        columns={11}
        pick={(_, hex) => save(hex)}
      />
      <Input
        // Re-seeded from the selection after every pick; typed text stays until Enter.
        key={value}
        name='board-hex'
        aria-label='Custom color HEX'
        placeholder='#RRGGBB'
        defaultValue={value ?? ''}
        className='w-28 border-(--fj-dark-line) bg-transparent text-(--fj-surface)'
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          e.stopPropagation();
          const hex = e.currentTarget.value.trim().replace(/^#?/, '#').toLowerCase();
          if (e.key === 'Enter' && /^#[0-9a-f]{6}$/.test(hex)) save(hex);
        }}
      />
    </div>
  );
}

function Segment<T extends string>({
  options,
  value,
  pick,
}: {
  options: readonly T[];
  value: T | undefined;
  pick: (option: T) => void;
}) {
  return (
    <div className='flex gap-1'>
      {options.map((option) => (
        <Button
          key={option}
          aria-pressed={option === value}
          onClick={() => pick(option)}
          className={cn(BUTTON, 'px-2.5', option === value && 'bg-(--fj-accent)')}
        >
          {option}
        </Button>
      ))}
    </div>
  );
}

// FigJam's fill modes map onto the stored opacity: Fill 1, Transparent 0.5, No fill 0.
const FILL_MODES = { Fill: 1, Transparent: 0.5, 'No fill': 0 } as const;
type FillMode = keyof typeof FILL_MODES;
const fillMode = (opacity: number | undefined) =>
  (Object.keys(FILL_MODES) as FillMode[]).find((mode) => FILL_MODES[mode] === (opacity ?? 1));

export function ContextToolbar({
  items,
  single,
  below,
  change,
  sticky,
  tidy,
  arrange,
  layoutCount,
  lockLabel,
  toggleLock,
}: {
  items: BoardObject[];
  single: BoardObject | undefined;
  /** Panels open under the toolbar: it sits under the selection, or there is no room above. */
  below: boolean;
  change: StyleChange;
  sticky: (color: keyof typeof colors) => void;
  tidy?: () => void;
  arrange: (action: Arrangement, gap?: number) => void;
  layoutCount: number;
  lockLabel: string;
  toggleLock: () => void;
}) {
  const [open, setOpen] = useState<Panel | null>(null);
  const [gap, setGap] = useState('');
  const shapeItems = items.filter((o) => o.kind === 'shape');
  const filled = items.filter((o) => o.kind === 'shape' || o.kind === 'section');
  const texts = items.filter((o) => o.kind === 'text');
  const notes = items.filter((o) => o.kind === 'sticky');
  const fill = sharedValue(filled.map((o) => o.fill ?? boardPaints.White));
  const line = sharedValue(shapeItems.map((o) => o.stroke ?? boardPaints['Dark gray']));
  const lineStyle = sharedValue(shapeItems.map((o) => o.strokeStyle ?? 'Solid'));
  const textColor = sharedValue(texts.map((o) => o.textColor ?? boardPaints.Black));
  const noteColor = sharedValue(notes.map((o) => o.color));

  function toggle(panel: Panel) {
    setOpen((current) => (current === panel ? null : panel));
  }
  function control(panel: Panel, label: string, face: ReactNode, body: ReactNode) {
    return (
      <span className='relative flex'>
        <Button
          title={label}
          aria-label={label}
          aria-expanded={open === panel}
          onClick={() => toggle(panel)}
          className={cn(BUTTON, open === panel && 'bg-(--fj-dark-hover)')}
        >
          {face}
          <Chevron />
        </Button>
        {open === panel && (
          <div
            role='dialog'
            aria-label={label}
            className={cn(PANEL, below ? 'top-full mt-3' : 'bottom-full mb-3')}
          >
            {body}
          </div>
        )}
      </span>
    );
  }

  const groups: ReactNode[] = [];
  if (notes.length)
    groups.push(
      control(
        'sticky',
        'Sticky color',
        <Dot color={noteColor && colors[noteColor]} />,
        <Swatches
          paints={Object.entries(colors)}
          value={noteColor && colors[noteColor]}
          columns={10}
          pick={(name) => sticky(name as keyof typeof colors)}
        />,
      ),
    );
  if (single?.kind === 'shape')
    groups.push(
      control(
        'shape',
        'Shape',
        <ShapeIcon shape={single.shape} />,
        <div className='grid grid-cols-7 gap-1'>
          {shapes.map((shape) => (
            <Button
              key={shape}
              title={shape}
              aria-label={shape}
              aria-pressed={shape === single.shape}
              onClick={() => change(['shape'], { shape })}
              className={cn(BUTTON, 'size-9', shape === single.shape && 'bg-(--fj-accent)')}
            >
              <ShapeIcon shape={shape} size={20} />
            </Button>
          ))}
        </div>,
      ),
    );
  if (filled.length)
    groups.push(
      control(
        'fill',
        'Color',
        <Dot color={fill} />,
        <div className='grid gap-2'>
          {!!shapeItems.length && (
            <Segment
              options={Object.keys(FILL_MODES) as FillMode[]}
              value={fillMode(sharedValue(shapeItems.map((o) => o.fillOpacity)))}
              pick={(mode) => change(['shape'], { fillOpacity: FILL_MODES[mode] })}
            />
          )}
          <PaintChoice value={fill} save={(hex) => change(['shape', 'section'], { fill: hex })} />
        </div>,
      ),
    );
  if (shapeItems.length)
    groups.push(
      control(
        'line',
        'Line style',
        <svg aria-hidden width='16' height='16' viewBox='0 0 16 16' stroke='currentColor'>
          <path d='M2 4h12M2 8h12M2 12h12' strokeDasharray={lineStyle === 'Dashed' ? '3 2' : ''} />
        </svg>,
        <div className='grid gap-2'>
          <Segment
            options={['Solid', 'Dashed', 'None'] as const}
            value={lineStyle === 'Dotted' ? undefined : lineStyle}
            pick={(strokeStyle) => change(['shape'], { strokeStyle })}
          />
          <PaintChoice value={line} save={(stroke) => change(['shape'], { stroke })} />
        </div>,
      ),
    );
  if (texts.length)
    groups.push(
      control(
        'text',
        'Text color',
        <Dot color={textColor} />,
        <PaintChoice value={textColor} save={(hex) => change(['text'], { textColor: hex })} />,
      ),
    );
  if (layoutCount > 1)
    groups.push(
      control(
        'arrange',
        'Arrange',
        <span>Arrange</span>,
        <div className='grid w-52 gap-1'>
          {tidy && (
            <Button className={cn(BUTTON, 'justify-start')} onClick={tidy}>
              Tidy up
            </Button>
          )}
          {arrangements.map((action) => (
            <Button
              key={action}
              disabled={action.startsWith('Distribute') && gap === '' && layoutCount < 3}
              className={cn(BUTTON, 'justify-start')}
              onClick={() =>
                arrange(
                  action,
                  action.startsWith('Distribute') && gap !== '' ? Number(gap) : undefined,
                )
              }
            >
              {action}
            </Button>
          ))}
          <Input
            name='object-gap'
            type='number'
            min={0}
            aria-label='Object gap'
            placeholder='Auto spacing'
            value={gap}
            className='border-(--fj-dark-line) bg-transparent text-(--fj-surface)'
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.stopPropagation()}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              setGap(e.target.value === '' ? '' : String(Math.max(0, Number(e.target.value))))
            }
          />
        </div>,
      ),
    );
  groups.push(
    <Button className={BUTTON} onClick={toggleLock}>
      {lockLabel}
    </Button>,
  );

  return (
    <div
      role='toolbar'
      aria-label='Object properties'
      className='flex h-12 items-center gap-1 rounded-(--fj-radius) bg-(--fj-dark) px-2 shadow-(--fj-elevation-dark)'
    >
      {groups.map((group, i) => (
        <span key={i} className='flex items-center gap-1'>
          {i > 0 && <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-dark-line)' />}
          {group}
        </span>
      ))}
    </div>
  );
}
