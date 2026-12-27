import { useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Button, Input, initials } from 'ui';
import {
  boardPaints,
  colors,
  connectorTools,
  highlighterPaints,
  markerPaints,
  strokeWidths,
  tapes,
  type Shape,
  type Tape,
} from '../model/objects';
import { TapePattern } from '../objects/drawing';
import { shapeNames, shapePaths } from '../objects/shape';
import type { Tool } from './use-camera';

// FigJam's bottom toolbar, copied from its editor on 22 Dec 2026: Select and Hand; three drawn
// slots (drawing tools, sticky notes, shapes and connectors) that open a tray above the bar while
// their tool is on; then Text, Section, Table, Stamp, Comment, Actions and "+". Colours and
// sizes are FigJam's; the drawings and icons are our own.

export type PenStyle = { stroke: string; strokeWidth: number };
export type DockStyle = {
  marker: PenStyle;
  highlighter: PenStyle;
  tape: Tape;
  sticky: keyof typeof colors;
  shape: Shape;
  shapeFill: string;
  stamp: string;
};

const PENS = ['marker', 'highlighter', 'tape', 'eraser'] as const;
type Pen = (typeof PENS)[number];
const PEN_NAMES: Record<Pen, string> = {
  marker: 'Marker',
  highlighter: 'Highlighter',
  tape: 'Washi tape',
  eraser: 'Eraser',
};
// The shapes FigJam's tray keeps at hand; the rest live in More shapes.
const TRAY_SHAPES: Shape[] = [
  'Rectangle',
  'Ellipse',
  'Diamond',
  'Triangle',
  'Downward triangle',
  'Rounded rectangle',
  'Cylinder',
];
const CONNECTOR_NAMES = {
  elbow: 'Bent connector',
  curve: 'Curved connector',
  line: 'Connector',
  plain: 'Connector, no endpoints',
} as const;
const CONNECTOR_ICONS = {
  elbow: 'M3 13.5V8.5Q3 6 5.5 6H13M10.5 3.5L13 6l-2.5 2.5',
  curve: 'M3 13.5C3 6 8 6 13 6M10.5 3.5L13 6l-2.5 2.5',
  line: 'M3 13L13 3M8.5 3H13v4.5',
  plain: 'M3 13L13 3',
} as const;
const BASIC: Shape[] = [
  'Rectangle',
  'Ellipse',
  'Diamond',
  'Triangle',
  'Downward triangle',
  'Rounded rectangle',
  'Pentagon',
  'Octagon',
  'Plus',
  'Left arrow',
  'Arrow',
  'Chevron',
  'Star',
  'Speech bubble',
];
const FLOWCHART: Shape[] = [
  'Parallelogram',
  'Left parallelogram',
  'Cylinder',
  'Horizontal cylinder',
  'File',
  'Folder',
  'Document',
  'Multiple documents',
  'Predefined process',
  'Shield',
  'Trapezoid',
  'Manual input',
  'Hexagon',
  'Internal storage',
  'Or',
  'Summing junction',
];
// FigJam's stamp wheel, clockwise from the top; '@' is the author's initials.
const STAMPS = ['👍', '+1', '⭐', '❓', '👎', '•', '@', '❤️'];
const STAMP_NAMES: Record<string, string> = {
  '👍': 'Thumbs up',
  '+1': 'Plus one',
  '⭐': 'Star',
  '❓': 'Question',
  '👎': 'Thumbs down',
  '•': 'Dot',
  '@': 'Profile',
  '❤️': 'Heart',
};

const BAR =
  'flex items-center gap-1 rounded-(--fj-radius) bg-(--fj-surface) shadow-(--fj-elevation-200)';
const TRAY = cn(
  BAR,
  'absolute bottom-full left-1/2 mb-2 min-h-12 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap justify-center px-2 py-1',
);
const ICON_BUTTON =
  'ui-hit flex size-8 items-center justify-center rounded-(--fj-radius-small) text-(--fj-ink) hover:bg-(--fj-hover) press:bg-(--fj-line) press:text-(--fj-ink) disabled:opacity-40';
const ON =
  'bg-(--fj-accent) text-(--fj-surface) hover:bg-(--fj-accent) press:bg-(--fj-accent-pressed) press:text-(--fj-surface)';
const TRAY_ON = 'bg-(--fj-accent-soft) hover:bg-(--fj-accent-soft)';
const SWATCH =
  'ui-hit flex size-7 items-center justify-center rounded-full outline-offset-1 aria-pressed:outline-2 aria-pressed:outline-(--fj-accent) disabled:opacity-40';
const RAINBOW =
  'conic-gradient(#f24822, #ffc943, #66d575, #5ad8cc, #3dadff, #874fff, #f849c1, #f24822)';

function Divider() {
  return <span aria-hidden className='mx-1 h-6 w-px shrink-0 self-center bg-(--fj-line)' />;
}

/** FigJam's dark hover label: the name, then the key in grey. */
function Tip({ label, keys, children }: { label: string; keys?: string; children: ReactNode }) {
  return (
    <span className='group/tip relative flex'>
      {children}
      <span
        role='tooltip'
        className='pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-(--fj-radius-small) bg-(--fj-dark) px-2 py-1 text-small text-(--fj-surface) opacity-0 transition-opacity group-hover/tip:opacity-100 group-hover/tip:delay-300'
      >
        {label}
        {keys && <span className='text-(--fj-on-dark-muted)'>{keys}</span>}
      </span>
    </span>
  );
}

function Glyph({ d, size = 20 }: { d: ReactNode; size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox='0 0 16 16'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.2'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      {typeof d === 'string' ? <path d={d} /> : d}
    </svg>
  );
}

function ShapeGlyph({ shape, size = 18 }: { shape: Shape; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox='-4 -4 108 108' fill='none'>
      <path
        d={shapePaths[shape]}
        stroke='currentColor'
        strokeWidth='1.3'
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

/** Our drawings of FigJam's pens: a body that peeks over the bar and rises when chosen. */
function PenArt({ pen, color, tape }: { pen: Pen; color: string; tape: Tape }) {
  const pattern = `pen-tape-${tape}`;
  return (
    <svg aria-hidden width='28' height='52' viewBox='0 0 28 52'>
      {pen === 'marker' && (
        <>
          <path d='M5 18L11 4h6l6 14z' fill='#f5f5f5' stroke='#c4c4c4' />
          <path d='M11 4l3-4 3 4z' fill={color} />
          <rect x='5' y='18' width='18' height='34' rx='3' fill='#f5f5f5' stroke='#c4c4c4' />
          <rect x='5' y='26' width='18' height='4' fill={color} />
        </>
      )}
      {pen === 'highlighter' && (
        <>
          <path d='M10 10V4l8-4v10z' fill={color} />
          <path d='M6 20l4-10h8l4 10z' fill='#f5f5f5' stroke='#c4c4c4' />
          <rect x='5' y='20' width='18' height='32' rx='3' fill='#f5f5f5' stroke='#c4c4c4' />
          <rect x='5' y='32' width='18' height='20' fill={color} />
        </>
      )}
      {pen === 'tape' && (
        <>
          <defs>
            <TapePattern id={pattern} tape={tape} size={8} />
          </defs>
          <path d='M4 4l3 2 3-2 3 2 3-2 3 2 3-2 2 2v28H4z' fill={`url(#${pattern})`} />
          <rect x='4' y='30' width='20' height='22' rx='3' fill='#f5f5f5' stroke='#c4c4c4' />
        </>
      )}
      {pen === 'eraser' && (
        <>
          <rect x='5' y='2' width='18' height='34' rx='4' fill='#ffafa3' stroke='#e98d80' />
          <rect x='5' y='36' width='18' height='16' fill='#5551ff' />
          <rect x='11' y='36' width='6' height='16' fill='#ffffff' opacity='0.8' />
        </>
      )}
    </svg>
  );
}

function StickyArt({ color }: { color: string }) {
  return (
    <svg aria-hidden width='52' height='52' viewBox='0 0 52 52'>
      <path d='M4 12h38v40H4z' fill={color} style={{ filter: 'brightness(0.9)' }} />
      <path
        d='M10 4h38v34L38 48H10z'
        fill={color}
        style={{ filter: 'drop-shadow(0 1px 2px rgb(0 0 0 / 0.18))' }}
      />
      <path d='M48 38H38v10z' fill='#000000' opacity='0.08' />
    </svg>
  );
}

function ShapesArt() {
  // Laid out so the square and the arrow sit whole in the slot and the circle only peeks
  // in from below, as in FigJam's slot.
  return (
    <svg aria-hidden width='52' height='44' viewBox='0 0 52 44' fill='none'>
      <rect
        x='4'
        y='2'
        width='20'
        height='20'
        rx='1'
        fill='#ffffff'
        stroke='#757575'
        strokeWidth='1.5'
      />
      <path
        d='M30 14v-4q0-5 5-5h12M44 2l3 3-3 3'
        stroke='#757575'
        strokeWidth='1.5'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <circle cx='38' cy='30' r='9' fill='#ffffff' stroke='#757575' strokeWidth='1.5' />
    </svg>
  );
}

/** One drawn slot: FigJam's 40-high window the art slides up in. */
function Slot({
  label,
  keys,
  width,
  on,
  disabled,
  onClick,
  children,
}: {
  label: string;
  keys: string;
  width: string;
  on: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tip label={label} keys={keys}>
      <Button
        aria-label={label}
        aria-pressed={on}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'ui-hit group/slot relative flex h-10 items-start justify-center overflow-hidden rounded-(--fj-radius-small) hover:bg-(--fj-hover) press:bg-(--fj-hover) disabled:opacity-40',
          width,
          on && 'bg-(--fj-hover)',
        )}
      >
        <span
          className={cn(
            'transition-transform',
            on ? 'translate-y-1' : 'translate-y-3 group-hover/slot:translate-y-2',
          )}
        >
          {children}
        </span>
      </Button>
    </Tip>
  );
}

function HexField({ value, save }: { value: string; save: (hex: string) => void }) {
  return (
    <Input
      key={value}
      name='tray-hex'
      aria-label='Custom color HEX'
      placeholder='#RRGGBB'
      defaultValue={value}
      className='ui-hit w-24'
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        const hex = e.currentTarget.value.trim().replace(/^#?/, '#').toLowerCase();
        if (e.key === 'Enter' && /^#[0-9a-f]{6}$/.test(hex)) save(hex);
      }}
    />
  );
}

function Swatch({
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
  return (
    <Tip label={name}>
      <Button
        aria-label={name}
        aria-pressed={on}
        disabled={disabled}
        onClick={pick}
        className={SWATCH}
      >
        <span
          className='size-5 rounded-full border border-(--fj-line)'
          style={{ backgroundColor: hex }}
        />
      </Button>
    </Tip>
  );
}

function CustomSwatch({ value, save }: { value: string; save: (hex: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className='relative flex'>
      <Tip label='Custom'>
        <Button
          aria-label='Custom'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={SWATCH}
        >
          <span className='size-5 rounded-full' style={{ background: RAINBOW }} />
        </Button>
      </Tip>
      {open && (
        <span className={cn(BAR, 'absolute bottom-full right-0 mb-3 p-2')}>
          <HexField
            value={value}
            save={(hex) => {
              save(hex);
              setOpen(false);
            }}
          />
        </span>
      )}
    </span>
  );
}

/** FigJam's More shapes: a side sheet with search and three groups. */
function ShapeLibrary({
  close,
  pick,
}: {
  close: () => void;
  pick: (tool: Tool, shape?: Shape) => void;
}) {
  const [query, setQuery] = useState('');
  const name = (shape: Shape) => shapeNames[shape] ?? shape;
  const match = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const tile = (key: string, label: string, run: () => void, art: ReactNode) => (
    <Tip key={key} label={label}>
      <Button aria-label={label} className={cn(ICON_BUTTON, 'size-12')} onClick={run}>
        {art}
      </Button>
    </Tip>
  );
  const groups: [string, ReactNode[]][] = [
    [
      'Connectors',
      connectorTools
        .filter((c) => match(CONNECTOR_NAMES[c]))
        .map((c) =>
          tile(c, CONNECTOR_NAMES[c], () => pick(c), <Glyph d={CONNECTOR_ICONS[c]} size={26} />),
        ),
    ],
    ...(
      [
        ['Basic', BASIC],
        ['Flowchart', FLOWCHART],
      ] as const
    ).map(([title, list]): [string, ReactNode[]] => [
      title,
      list
        .filter((shape) => match(name(shape)))
        .map((shape) =>
          tile(
            shape,
            name(shape),
            () => pick('shape', shape),
            <ShapeGlyph shape={shape} size={26} />,
          ),
        ),
    ]),
  ];
  return (
    <div
      role='dialog'
      aria-label='Shapes'
      className='absolute bottom-3 left-3 top-18 flex w-60 flex-col rounded-(--fj-radius) bg-(--fj-surface) shadow-(--fj-elevation-400)'
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <div className='flex items-center justify-between py-2 pl-4 pr-2 text-(--fj-ink)'>
        <span className='font-bold'>Shapes</span>
        <Button aria-label='Close' className={ICON_BUTTON} onClick={close}>
          <Glyph d='M4 4l8 8M12 4l-8 8' size={16} />
        </Button>
      </div>
      <div className='border-b border-(--fj-line) px-4 pb-3'>
        <Input
          name='shape-search'
          autoFocus
          aria-label='Search shapes'
          inputMode='search'
          placeholder='search shapes'
          value={query}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
        />
      </div>
      <div className='grid flex-1 content-start gap-3 overflow-y-auto p-3'>
        {groups
          .filter(([, items]) => items.length)
          .map(([title, items]) => (
            <section key={title} aria-label={title} className='grid gap-1'>
              <span className='px-1 text-small font-bold text-(--fj-ink)'>{title}</span>
              <div className='grid grid-cols-4 justify-items-center'>{items}</div>
            </section>
          ))}
      </div>
    </div>
  );
}

/** Stamp faces that are not plain emoji: +1, the dot and the author's initials. */
export function StampFace({ stamp }: { stamp: string }) {
  if (stamp === '+1') return <span className='font-bold text-(--fj-accent)'>+1</span>;
  if (stamp === '•')
    return (
      <span
        aria-hidden
        className='block size-7 rounded-full bg-(--fj-pink) shadow-(--fj-elevation-200)'
      />
    );
  if (stamp.startsWith('@'))
    return (
      <span className='flex size-8 items-center justify-center rounded-full bg-(--fj-select) text-small font-bold text-(--fj-surface)'>
        {stamp.slice(1)}
      </span>
    );
  return <>{stamp}</>;
}

function StampWheel({
  author,
  stamp,
  pick,
  emoji,
}: {
  author: string;
  stamp: string;
  pick: (stamp: string) => void;
  emoji: () => void;
}) {
  const radius = 84;
  // A board opened without a known author still gets a face on its profile stamp.
  const profile = `@${initials(author) || '?'}`;
  return (
    <div
      role='menu'
      aria-label='Stamps'
      className='absolute bottom-full left-1/2 mb-3 size-58 -translate-x-1/2 rounded-full bg-(--fj-surface) shadow-(--fj-elevation-400)'
    >
      {STAMPS.map((s, i) => {
        const angle = (i / STAMPS.length) * Math.PI * 2 - Math.PI / 2;
        const value = s === '@' ? profile : s;
        return (
          <Button
            key={s}
            role='menuitem'
            aria-label={STAMP_NAMES[s]}
            aria-pressed={stamp === value}
            onClick={() => pick(value)}
            className='absolute flex size-12 items-center justify-center rounded-full text-[26px] hover:bg-(--fj-hover) aria-pressed:bg-(--fj-hover)'
            style={{
              // Offsets, not a transform: Button's own press style moves it with translate-y.
              left: `calc(50% - 24px + ${Math.cos(angle) * radius}px)`,
              top: `calc(50% - 24px + ${Math.sin(angle) * radius}px)`,
            }}
          >
            <StampFace stamp={value} />
          </Button>
        );
      })}
      <Button
        role='menuitem'
        aria-label='Emoji stamps'
        onClick={emoji}
        className='absolute inset-0 m-auto flex size-18 items-center justify-center rounded-full border border-(--fj-line) text-[32px] hover:bg-(--fj-hover)'
      >
        😀
      </Button>
    </div>
  );
}

export function ToolDock({
  tool,
  writable,
  onTool,
  style,
  setStyle,
  author,
  onActions,
  actionsOpen = false,
  onEmoji,
  above,
  children,
}: {
  tool: Tool;
  writable: boolean;
  onTool: (t: Tool) => void;
  style: DockStyle;
  setStyle: (patch: Partial<DockStyle>) => void;
  author: string;
  onActions: () => void;
  /** Lights the Actions button while its palette is open. */
  actionsOpen?: boolean;
  onEmoji: () => void;
  /** A panel that sits on the dock at its width: the actions palette. */
  above?: ReactNode;
  /** FigJam's "+", after the last button. */
  children?: ReactNode;
}) {
  const [lastPen, setLastPen] = useState<Pen>('marker');
  const [library, setLibrary] = useState(false);
  const [wheel, setWheel] = useState(false);
  const [fillOpen, setFillOpen] = useState(false);
  const pen = (PENS as readonly string[]).includes(tool) ? (tool as Pen) : undefined;
  const shown = pen ?? lastPen;
  const shapeTool =
    tool === 'shape' ||
    tool === 'ellipse' ||
    tool === 'mindmap' ||
    (connectorTools as readonly string[]).includes(tool);
  const activeShape = tool === 'ellipse' ? 'Ellipse' : tool === 'shape' ? style.shape : undefined;
  const penStyle = pen === 'marker' || pen === 'highlighter' ? style[pen] : undefined;
  const penPaints = pen === 'highlighter' ? highlighterPaints : markerPaints;
  const inkOf = (p: Pen) => (p === 'highlighter' ? style.highlighter.stroke : style.marker.stroke);

  const choosePen = (next: Pen) => {
    setLastPen(next);
    onTool(next);
  };
  const choose = (next: Tool, shape?: Shape) => {
    if (shape) setStyle({ shape });
    onTool(next);
  };
  const setPen = (patch: Partial<PenStyle>) =>
    (pen === 'marker' || pen === 'highlighter') && setStyle({ [pen]: { ...style[pen], ...patch } });
  const button = (
    id: Tool,
    label: string,
    keys: string,
    icon: ReactNode,
    run: () => void = () => onTool(id),
  ) => (
    <Tip key={id} label={label} keys={keys}>
      <Button
        aria-label={label}
        aria-pressed={tool === id}
        disabled={!writable && id !== 'select' && id !== 'hand'}
        onClick={run}
        className={cn(ICON_BUTTON, tool === id && ON)}
      >
        <Glyph d={icon} />
      </Button>
    </Tip>
  );

  return (
    <>
      {library && writable && (
        <ShapeLibrary
          close={() => setLibrary(false)}
          pick={(next, shape) => {
            choose(next, shape);
            setLibrary(false);
          }}
        />
      )}
      <div
        role='toolbar'
        aria-label='Tools'
        className={cn(
          BAR,
          'absolute bottom-3 left-1/2 h-12 -translate-x-1/2 px-2 max-md:h-auto max-md:w-[calc(100%-1rem)] max-md:flex-wrap max-md:justify-center max-md:py-1',
        )}
        // The dock is chrome, not canvas: a press here must not start a pan underneath.
        onPointerDown={(e) => e.stopPropagation()}
      >
        {above}
        {pen && writable && (
          <div role='toolbar' aria-label='Drawing tools' className={TRAY}>
            {PENS.map((p) => (
              <Tip key={p} label={PEN_NAMES[p]}>
                <Button
                  aria-label={PEN_NAMES[p]}
                  aria-pressed={p === pen}
                  onClick={() => choosePen(p)}
                  className={cn(
                    'ui-hit flex h-9 w-8 items-start justify-center overflow-hidden rounded-(--fj-radius-small) hover:bg-(--fj-hover)',
                    p === pen && TRAY_ON,
                  )}
                >
                  <span className='mt-1 scale-75 origin-top'>
                    <PenArt pen={p} color={inkOf(p)} tape={style.tape} />
                  </span>
                </Button>
              </Tip>
            ))}
            <Divider />
            {(['Thin', 'Thick'] as const).map((w) => {
              const value =
                pen === 'marker' || pen === 'highlighter' ? strokeWidths[pen][w] : undefined;
              const on = !!penStyle && penStyle.strokeWidth === value;
              return (
                <Tip key={w} label={w}>
                  <Button
                    aria-label={w}
                    aria-pressed={on}
                    disabled={!penStyle}
                    onClick={() => value && setPen({ strokeWidth: value })}
                    className={cn(ICON_BUTTON, on && TRAY_ON)}
                  >
                    <svg
                      aria-hidden
                      width='20'
                      height='20'
                      viewBox='0 0 20 20'
                      fill='none'
                      stroke='currentColor'
                      strokeLinecap='round'
                      strokeWidth={w === 'Thin' ? 1.2 : 3}
                    >
                      <path d='M3 13c2-6 4-6 5-2s3 4 5-2 3-2 4 0' />
                    </svg>
                  </Button>
                </Tip>
              );
            })}
            <Divider />
            {pen === 'tape' ? (
              tapes.map((t) => (
                <Tip key={t} label={t}>
                  <Button
                    aria-label={t}
                    aria-pressed={t === style.tape}
                    onClick={() => setStyle({ tape: t })}
                    className={SWATCH}
                  >
                    <svg aria-hidden width='20' height='20' viewBox='0 0 20 20'>
                      <defs>
                        <TapePattern id={`tray-tape-${t}`} tape={t} size={10} />
                      </defs>
                      <circle
                        cx='10'
                        cy='10'
                        r='9.5'
                        fill={`url(#tray-tape-${t})`}
                        stroke='#e6e6e6'
                      />
                    </svg>
                  </Button>
                </Tip>
              ))
            ) : (
              <>
                {Object.entries(penPaints).map(([name, hex]) => (
                  <Swatch
                    key={name}
                    name={name}
                    hex={hex}
                    disabled={!penStyle}
                    on={penStyle?.stroke === hex}
                    pick={() => setPen({ stroke: hex })}
                  />
                ))}
                {penStyle && (
                  <CustomSwatch value={penStyle.stroke} save={(stroke) => setPen({ stroke })} />
                )}
              </>
            )}
          </div>
        )}
        {tool === 'sticky' && writable && (
          <div role='toolbar' aria-label='Sticky colors' className={TRAY}>
            {(Object.keys(colors) as (keyof typeof colors)[]).map((name) => (
              <Swatch
                key={name}
                name={name}
                hex={colors[name]}
                on={name === style.sticky}
                pick={() => setStyle({ sticky: name })}
              />
            ))}
          </div>
        )}
        {shapeTool && writable && (
          <div role='toolbar' aria-label='Shapes and connectors' className={TRAY}>
            <span className='flex'>
              <Tip label='Color'>
                <Button
                  aria-label='Color'
                  aria-expanded={fillOpen}
                  onClick={() => setFillOpen(!fillOpen)}
                  className={cn(ICON_BUTTON, 'w-10 gap-0.5', fillOpen && TRAY_ON)}
                >
                  <span
                    className='size-4 rounded-full border border-(--fj-line)'
                    style={{ backgroundColor: style.shapeFill }}
                  />
                  <Glyph d='M5 7l3 3 3-3' size={10} />
                </Button>
              </Tip>
              {fillOpen && (
                <span className='absolute bottom-full left-1/2 mb-3 grid max-h-[45dvh] w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-2 overflow-auto overscroll-contain rounded-(--fj-radius) bg-(--fj-dark) p-2 shadow-(--fj-elevation-dark)'>
                  <span className='grid grid-cols-11 gap-1 [@media(pointer:coarse)]:max-md:grid-cols-5'>
                    {Object.entries(boardPaints).map(([name, hex]) => (
                      <Button
                        key={name}
                        aria-label={name}
                        aria-pressed={style.shapeFill === hex}
                        onClick={() => {
                          setStyle({ shapeFill: hex });
                          setFillOpen(false);
                        }}
                        className='ui-hit size-6 rounded-full border border-(--fj-dark-line) outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-(--fj-accent)'
                        style={{ backgroundColor: hex }}
                      >
                        <span className='sr-only'>{name}</span>
                      </Button>
                    ))}
                  </span>
                  <HexField value={style.shapeFill} save={(shapeFill) => setStyle({ shapeFill })} />
                </span>
              )}
            </span>
            <Divider />
            {connectorTools.map((c) => (
              <Tip key={c} label={CONNECTOR_NAMES[c]}>
                <Button
                  aria-label={CONNECTOR_NAMES[c]}
                  aria-pressed={tool === c}
                  onClick={() => onTool(c)}
                  className={cn(ICON_BUTTON, tool === c && TRAY_ON)}
                >
                  <Glyph d={CONNECTOR_ICONS[c]} />
                </Button>
              </Tip>
            ))}
            <Divider />
            {TRAY_SHAPES.map((shape) => (
              <Tip key={shape} label={shapeNames[shape] ?? shape}>
                <Button
                  aria-label={shapeNames[shape] ?? shape}
                  aria-pressed={activeShape === shape}
                  onClick={() => choose('shape', shape)}
                  className={cn(ICON_BUTTON, activeShape === shape && TRAY_ON)}
                >
                  <ShapeGlyph shape={shape} />
                </Button>
              </Tip>
            ))}
            <Tip label='Mind map'>
              <Button
                aria-label='Mind map'
                aria-pressed={tool === 'mindmap'}
                onClick={() => onTool('mindmap')}
                className={cn(ICON_BUTTON, tool === 'mindmap' && TRAY_ON)}
              >
                <Glyph d='M2 8h3m0 0l3-4h2m-5 4l3 4h2M10 4h4M10 12h4' />
              </Button>
            </Tip>
            <Divider />
            <Button
              aria-expanded={library}
              onClick={() => setLibrary(!library)}
              className='ui-hit h-8 whitespace-nowrap rounded-(--fj-radius-small) px-2 text-small text-(--fj-ink) hover:bg-(--fj-hover) press:bg-(--fj-line) press:text-(--fj-ink)'
            >
              More shapes
            </Button>
          </div>
        )}
        {button('select', 'Select', 'V', 'M4 2.5l9 4.5-4 1.5-1.5 4z')}
        {button(
          'hand',
          'Hand',
          'H',
          'M5.5 8V3.5a1 1 0 012 0V7m0-4.5a1 1 0 012 0V7m0-3.5a1 1 0 012 0V8m0-2.5a1 1 0 012 0V10a4 4 0 01-4 4H9a4 4 0 01-3.3-1.7L3.5 9a1 1 0 011.6-1.2l.4.7',
        )}
        <Divider />
        <Slot
          label={PEN_NAMES[shown]}
          keys={shown === 'marker' ? 'M' : ''}
          width='w-12'
          on={!!pen}
          disabled={!writable}
          onClick={() => choosePen(shown)}
        >
          <PenArt pen={shown} color={inkOf(shown)} tape={style.tape} />
        </Slot>
        <Slot
          label='Sticky note'
          keys='S'
          width='w-16'
          on={tool === 'sticky'}
          disabled={!writable}
          onClick={() => onTool('sticky')}
        >
          <StickyArt color={colors[style.sticky]} />
        </Slot>
        <Slot
          label='Shapes and connectors'
          keys='R'
          width='w-16'
          on={shapeTool}
          disabled={!writable}
          onClick={() => onTool('shape')}
        >
          <ShapesArt />
        </Slot>
        <Divider />
        {button('text', 'Text', 'T', 'M3 3.5h10M8 3.5v10M6 13.5h4')}
        {button(
          'section',
          'Section',
          '⇧S',
          <>
            <rect x='2.5' y='2.5' width='11' height='11' rx='1.5' />
            <path d='M2.5 6.5h4v-4' />
          </>,
        )}
        {button(
          'table',
          'Table',
          '⇧T',
          <>
            <rect x='2' y='3' width='12' height='10' rx='1' />
            <path d='M2 6.5h12M2 10h12M6 3v10' />
          </>,
        )}
        {/* FigJam opens the wheel right over the Stamp button. */}
        <span className='relative flex'>
          {button(
            'stamp',
            'Stamp',
            'E',
            'M8 2.5a2 2 0 011.2 3.6L9.5 9h3a1 1 0 011 1v1.5h-11V10a1 1 0 011-1h3l.3-2.9A2 2 0 018 2.5zM3 13.5h10',
            () => {
              setWheel(tool !== 'stamp' || !wheel);
              onTool('stamp');
            },
          )}
          {tool === 'stamp' && wheel && writable && (
            <StampWheel
              author={author}
              stamp={style.stamp}
              pick={(stamp) => {
                setStyle({ stamp });
                setWheel(false);
              }}
              emoji={() => {
                setWheel(false);
                onEmoji();
              }}
            />
          )}
        </span>
        {button('comment', 'Comment', 'C', 'M8 2.5a5.5 5.5 0 110 11H2.5V8A5.5 5.5 0 018 2.5z')}
        <Tip label='Actions' keys='⌘K'>
          <Button
            aria-label='Actions'
            aria-pressed={actionsOpen}
            disabled={!writable}
            onClick={onActions}
            className={cn(ICON_BUTTON, actionsOpen && ON)}
          >
            <Glyph
              d={
                <>
                  <path d='M4.5 2l2.5 2.5-2.5 2.5L2 4.5z' />
                  <circle cx='11.5' cy='4.5' r='2.5' />
                  <rect x='2.5' y='9' width='5' height='5' rx='1' />
                  <path d='M11.5 9v5M9 11.5h5' />
                </>
              }
            />
          </Button>
        </Tip>
        {children}
      </div>
    </>
  );
}
