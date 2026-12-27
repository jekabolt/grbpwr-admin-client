import { useState, type ChangeEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Button, Close, Input, Tooltip, TooltipProvider, initials } from 'ui';
import {
  stampPaints,
  colors,
  connectorTools,
  highlighterPaints,
  markerPaints,
  strokeWidths,
  tapes,
  type Shape,
  type Tape,
} from '../model/objects';
import { ColorPicker, customPaint, PaintChoice, PAINT_BUTTON } from './color-picker';
import { TapePattern } from '../objects/drawing';
import { shapeNames, ShapeIcon } from '../objects/shape';
import type { Tool } from './use-camera';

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
const PEN_ICONS: Record<Pen, string> = {
  marker: 'M3 10 11 2l3 3-8 8H3zM9 4l3 3M2 14h6',
  highlighter: 'M2 10 10 2l4 4-8 8zM4 8l4 4M2 14l2-2',
  tape: 'M8 3a5 5 0 1 0 0 10h6V9h-1.1A5 5 0 0 0 8 3zM8 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
  eraser: 'M2 9l7-7 5 5-7 7H6zM5 6l5 5M7 14h7',
};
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
// Stamp grid; '@' is the author's initials.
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

const BAR = 'flex items-center gap-1 border border-borderColor bg-bgColor p-1';
const TRAY = cn(
  BAR,
  'absolute bottom-full left-1/2 mb-2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap justify-center',
);
const ICON_BUTTON = 'flex size-8 items-center justify-center p-0';
function Divider() {
  return (
    <span aria-hidden className='mx-1 h-6 w-px shrink-0 self-center max-md:hidden bg-borderColor' />
  );
}

function Tip({ label, keys, children }: { label: string; keys?: string; children: ReactElement }) {
  return (
    <Tooltip trigger={children}>
      {label}
      {keys && <span className='ml-2 text-labelColor'>{keys}</span>}
    </Tooltip>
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
        className={PAINT_BUTTON}
        style={{ backgroundColor: hex }}
      >
        <span className='sr-only'>{name}</span>
      </Button>
    </Tip>
  );
}

function CustomSwatch({ value, save }: { value: string; save: (hex: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className='flex'>
      <Tip label='Custom'>
        <Button
          aria-label='Custom'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={PAINT_BUTTON}
          style={{ background: customPaint }}
        >
          <span className='sr-only'>Custom</span>
        </Button>
      </Tip>
      {open && (
        <div className='absolute bottom-full left-1/2 mb-2 w-60 max-h-[45dvh] -translate-x-1/2 overflow-auto overscroll-contain border border-textColor bg-bgColor p-2'>
          <ColorPicker value={value} save={save} />
        </div>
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
      <Button
        aria-label={label}
        variant='secondary'
        size='sm'
        className={ICON_BUTTON}
        onClick={run}
      >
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
          tile(c, CONNECTOR_NAMES[c], () => pick(c), <Glyph d={CONNECTOR_ICONS[c]} size={20} />),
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
            <ShapeIcon shape={shape} size={20} />,
          ),
        ),
    ]),
  ];
  return (
    <div
      role='dialog'
      aria-label='Shapes'
      className='absolute bottom-2 left-2 top-18 z-10 flex w-60 flex-col bg-bgColor border border-textColor'
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <div className='flex items-center justify-between border-b border-borderColor bg-pageBg px-stack py-1.5 text-textColor'>
        <span className='font-bold'>Shapes</span>
        <Close aria-label='Close shapes' onClick={close} />
      </div>
      <div className='border-b border-borderColor p-stack'>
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
      <div className='grid flex-1 content-start min-h-0 gap-stack overflow-y-auto p-stack'>
        {groups
          .filter(([, items]) => items.length)
          .map(([title, items]) => (
            <section key={title} aria-label={title} className='grid gap-1'>
              <span className='px-1 text-small font-bold text-textColor'>{title}</span>
              <div className='grid grid-cols-4 gap-1 justify-items-center'>{items}</div>
            </section>
          ))}
      </div>
    </div>
  );
}

function StampFace({ stamp }: { stamp: string }) {
  if (stamp === '+1')
    return (
      <span className='font-bold' style={{ color: stampPaints.plus }}>
        +1
      </span>
    );
  if (stamp === '•')
    return (
      <svg aria-hidden width='20' height='20'>
        <circle cx='10' cy='10' r='8' fill={stampPaints.dot} />
      </svg>
    );
  if (stamp.startsWith('@'))
    return (
      <span
        className='px-1 text-small font-bold text-bgColor'
        style={{ backgroundColor: stampPaints.profile }}
      >
        {stamp.slice(1)}
      </span>
    );
  return <>{stamp}</>;
}

function StampGrid({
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
  // A board opened without a known author still gets a face on its profile stamp.
  const profile = `@${initials(author) || '?'}`;
  return (
    <div
      role='menu'
      aria-label='Stamps'
      className='absolute bottom-full left-1/2 mb-2 grid w-max -translate-x-1/2 grid-cols-3 gap-1 border border-textColor bg-bgColor p-1'
    >
      {STAMPS.map((s) => {
        const value = s === '@' ? profile : s;
        return (
          <Button
            key={s}
            role='menuitem'
            aria-label={STAMP_NAMES[s]}
            aria-pressed={stamp === value}
            onClick={() => pick(value)}
            variant={stamp === value ? 'main' : 'secondary'}
            size='sm'
            className='flex size-11 items-center justify-center p-0 text-stat'
          >
            <StampFace stamp={value} />
          </Button>
        );
      })}
      <Button
        role='menuitem'
        aria-label='Emoji stamps'
        onClick={emoji}
        variant='secondary'
        size='sm'
        className='flex size-11 items-center justify-center p-0 text-stat'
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
  const [stampsOpen, setStampsOpen] = useState(false);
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
    active = tool === id,
  ) => (
    <Tip key={id} label={label} keys={keys}>
      <Button
        aria-label={label}
        aria-pressed={active}
        disabled={!writable && id !== 'select' && id !== 'hand'}
        onClick={run}
        variant={active ? 'main' : 'secondary'}
        size='sm'
        className={ICON_BUTTON}
      >
        <Glyph d={icon} />
      </Button>
    </Tip>
  );

  return (
    <TooltipProvider delayDuration={300}>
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
          'absolute bottom-2 left-1/2 w-max -translate-x-1/2 max-md:grid max-md:grid-cols-6',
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
                  variant={p === pen ? 'main' : 'secondary'}
                  size='sm'
                  className={ICON_BUTTON}
                >
                  <Glyph d={PEN_ICONS[p]} />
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
                    variant={on ? 'main' : 'secondary'}
                    size='sm'
                    className={ICON_BUTTON}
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
                    className={cn(PAINT_BUTTON, 'flex items-center justify-center')}
                  >
                    <svg aria-hidden width='20' height='20' viewBox='0 0 20 20'>
                      <defs>
                        <TapePattern id={`tray-tape-${t}`} tape={t} size={10} />
                      </defs>
                      <rect
                        x='0.5'
                        y='0.5'
                        width='19'
                        height='19'
                        fill={`url(#tray-tape-${t})`}
                        className='stroke-borderColor'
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
                  variant={fillOpen ? 'main' : 'secondary'}
                  size='sm'
                  className={cn(ICON_BUTTON, 'w-10 gap-0.5')}
                >
                  <span
                    className='size-4 border border-borderColor'
                    style={{ backgroundColor: style.shapeFill }}
                  />
                  <Glyph d='M5 7l3 3 3-3' size={10} />
                </Button>
              </Tip>
              {fillOpen && (
                <span className='absolute bottom-full left-1/2 mb-2 grid max-h-[45dvh] w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-2 overflow-auto overscroll-contain border border-textColor bg-bgColor p-2'>
                  <PaintChoice
                    value={style.shapeFill}
                    save={(shapeFill) => setStyle({ shapeFill })}
                    onPreset={() => setFillOpen(false)}
                  />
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
                  variant={tool === c ? 'main' : 'secondary'}
                  size='sm'
                  className={ICON_BUTTON}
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
                  variant={activeShape === shape ? 'main' : 'secondary'}
                  size='sm'
                  className={ICON_BUTTON}
                >
                  <ShapeIcon shape={shape} size={20} />
                </Button>
              </Tip>
            ))}
            <Tip label='Mind map'>
              <Button
                aria-label='Mind map'
                aria-pressed={tool === 'mindmap'}
                onClick={() => onTool('mindmap')}
                variant={tool === 'mindmap' ? 'main' : 'secondary'}
                size='sm'
                className={ICON_BUTTON}
              >
                <Glyph d='M2 8h3m0 0l3-4h2m-5 4l3 4h2M10 4h4M10 12h4' />
              </Button>
            </Tip>
            <Divider />
            <Button
              aria-expanded={library}
              onClick={() => setLibrary(!library)}
              variant={library ? 'main' : 'secondary'}
              size='sm'
              className='whitespace-nowrap'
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
        {button(shown, PEN_NAMES[shown], shown === 'marker' ? 'M' : '', PEN_ICONS[shown], () =>
          choosePen(shown),
        )}
        {button('sticky', 'Sticky note', 'S', 'M2 2h12v8l-4 4H2zM10 14v-4h4')}
        {button(
          'shape',
          'Shapes and connectors',
          'R',
          <>
            <rect x='2' y='2' width='7' height='7' />
            <circle cx='10.5' cy='10.5' r='3.5' />
          </>,
          undefined,
          shapeTool,
        )}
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
        <span className='flex'>
          {button(
            'stamp',
            'Stamp',
            'E',
            'M8 2.5a2 2 0 011.2 3.6L9.5 9h3a1 1 0 011 1v1.5h-11V10a1 1 0 011-1h3l.3-2.9A2 2 0 018 2.5zM3 13.5h10',
            () => {
              setStampsOpen(tool !== 'stamp' || !stampsOpen);
              onTool('stamp');
            },
          )}
          {tool === 'stamp' && stampsOpen && writable && (
            <StampGrid
              author={author}
              stamp={style.stamp}
              pick={(stamp) => {
                setStyle({ stamp });
                setStampsOpen(false);
              }}
              emoji={() => {
                setStampsOpen(false);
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
            variant={actionsOpen ? 'main' : 'secondary'}
            size='sm'
            className={ICON_BUTTON}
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
    </TooltipProvider>
  );
}
