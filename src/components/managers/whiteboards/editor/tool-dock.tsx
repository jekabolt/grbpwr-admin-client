import { useState, type ChangeEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from 'lib/utility';
import {
  Button,
  GenericPopover,
  Glyph,
  Input,
  ChatBubbleIcon,
  CursorArrowIcon,
  HandIcon,
  EraserIcon,
  ChevronDownIcon,
  TextIcon,
  LINE,
  Tooltip,
  TooltipProvider,
  initials,
} from 'ui';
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
const PEN_ICONS: Record<Pen, ReactElement> = {
  marker: <Glyph name='pen' />,
  highlighter: <ToolPath d='M2 10 10 2l4 4-8 8zM4 8l4 4M2 14l2-2' />,
  tape: (
    <ToolPath d='M8 3a5 5 0 1 0 0 10h6V9h-1.1A5 5 0 0 0 8 3zM8 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4' />
  ),
  eraser: <EraserIcon aria-hidden className='size-5' />,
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
export type StampPanel = 'stamps' | 'emoji' | null;
const EMOJI = [
  '👍',
  '👎',
  '❤️',
  '⭐',
  '✅',
  '❓',
  '🎯',
  '💡',
  '🎉',
  '🔍',
  '🚩',
  '📌',
  '💬',
  '🔥',
  '👀',
  '😂',
  '😍',
  '🤔',
  '😮',
  '😢',
  '🙌',
  '👏',
  '💯',
  '🚀',
];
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
  // At phone landscape heights both toolbars can leave less than one button
  // above the tray. Let the menu cover this tray, keeping the main dock free.
  'max-sm:[@media(max-height:26rem)]:[&>[data-toolbar-anchor]]:top-full',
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

function ToolPath({ d, size = 20 }: { d: ReactNode; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox='0 0 16 16' {...LINE}>
      {typeof d === 'string' ? <path {...LINE} d={d} /> : d}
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
  return (
    <GenericPopover
      anchorToToolbar
      title='Custom color'
      className='w-max max-w-[calc(100vw-1rem)]'
      noTail
      triggerTooltip='Custom'
      triggerProps={{ asChild: true }}
      contentProps={{ side: 'top', align: 'center', sideOffset: 8, 'aria-label': 'Custom color' }}
      openElement={
        <Button aria-label='Custom' className={PAINT_BUTTON} style={{ background: customPaint }}>
          <span className='sr-only'>Custom</span>
        </Button>
      }
    >
      <ColorPicker value={value} save={save} />
    </GenericPopover>
  );
}

function ShapeLibrary({ pick }: { pick: (tool: Tool, shape?: Shape) => void }) {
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
          tile(c, CONNECTOR_NAMES[c], () => pick(c), <ToolPath d={CONNECTOR_ICONS[c]} size={20} />),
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
    <div className='grid gap-stack'>
      <div className='top-0 z-10 bg-bgColor pb-1 [@media(min-height:36rem)]:sticky'>
        <Input
          name='shape-search'
          aria-label='Search shapes'
          inputMode='search'
          placeholder='search shapes'
          value={query}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
        />
      </div>
      <div className='grid content-start gap-stack'>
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
    <div role='menu' aria-label='Stamps' className='grid grid-cols-3 gap-1'>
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

function ShapeTray({
  tool,
  style,
  setStyle,
  onTool,
}: Pick<React.ComponentProps<typeof ToolDock>, 'tool' | 'style' | 'setStyle' | 'onTool'>) {
  const [library, setLibrary] = useState(false);
  const [fillOpen, setFillOpen] = useState(false);
  const activeShape = tool === 'ellipse' ? 'Ellipse' : tool === 'shape' ? style.shape : undefined;
  const choose = (next: Tool, shape?: Shape) => {
    if (shape) setStyle({ shape });
    onTool(next);
  };
  return (
    <div role='toolbar' aria-label='Shapes and connectors' className={TRAY}>
      <GenericPopover
        anchorToToolbar
        title='Color'
        noTail
        triggerTooltip='Color'
        open={fillOpen}
        onOpenChange={setFillOpen}
        triggerProps={{ asChild: true }}
        contentProps={{ side: 'top', align: 'center', sideOffset: 8, 'aria-label': 'Color' }}
        className='w-max max-w-[calc(100vw-1rem)]'
        openElement={
          <Button
            aria-label='Color'
            variant={fillOpen ? 'main' : 'secondary'}
            size='sm'
            className={cn(ICON_BUTTON, 'w-10 gap-0.5')}
          >
            <span
              className='size-4 border border-borderColor'
              style={{ backgroundColor: style.shapeFill }}
            />
            <ChevronDownIcon aria-hidden className='size-3' />
          </Button>
        }
      >
        <PaintChoice
          value={style.shapeFill}
          save={(shapeFill) => setStyle({ shapeFill })}
          onPreset={() => setFillOpen(false)}
        />
      </GenericPopover>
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
            <ToolPath d={CONNECTOR_ICONS[c]} />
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
          <Glyph name='mind-map' />
        </Button>
      </Tip>
      <Divider />
      <GenericPopover
        anchorToToolbar
        title='Shapes'
        noTail
        open={library}
        onOpenChange={setLibrary}
        triggerProps={{ asChild: true }}
        contentProps={{ side: 'top', align: 'end', sideOffset: 8, 'aria-label': 'Shapes' }}
        openElement={
          <Button variant={library ? 'main' : 'secondary'} size='sm' className='whitespace-nowrap'>
            More shapes
          </Button>
        }
      >
        <ShapeLibrary
          pick={(next, shape) => {
            choose(next, shape);
            setLibrary(false);
          }}
        />
      </GenericPopover>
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
  stampPanel,
  onStampPanel,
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
  stampPanel: StampPanel;
  onStampPanel: (panel: StampPanel) => void;
  /** A panel that sits on the dock at its width: the actions palette. */
  above?: ReactNode;
  /** FigJam's "+", after the last button. */
  children?: ReactNode;
}) {
  const [lastPen, setLastPen] = useState<Pen>('marker');
  const stampTitle = stampPanel === 'emoji' ? 'Sticker library' : 'Stamps';
  const pickStamp = (stamp: string) => {
    setStyle({ stamp });
    onTool('stamp');
    onStampPanel(null);
  };
  const pen = (PENS as readonly string[]).includes(tool) ? (tool as Pen) : undefined;
  const shown = pen ?? lastPen;
  const shapeTool =
    tool === 'shape' ||
    tool === 'ellipse' ||
    tool === 'mindmap' ||
    (connectorTools as readonly string[]).includes(tool);
  const penStyle = pen === 'marker' || pen === 'highlighter' ? style[pen] : undefined;
  const penPaints = pen === 'highlighter' ? highlighterPaints : markerPaints;

  const choosePen = (next: Pen) => {
    setLastPen(next);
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
        {typeof icon === 'string' ? <ToolPath d={icon} /> : icon}
      </Button>
    </Tip>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div
        role='toolbar'
        aria-label='Tools'
        className={cn(
          BAR,
          'absolute bottom-2 left-1/2 w-max -translate-x-1/2 max-sm:grid max-sm:grid-cols-6',
        )}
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
                  {PEN_ICONS[p]}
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
          <ShapeTray tool={tool} style={style} setStyle={setStyle} onTool={onTool} />
        )}
        {button('select', 'Select', 'V', <CursorArrowIcon aria-hidden className='size-5' />)}
        {button('hand', 'Hand', 'H', <HandIcon aria-hidden className='size-5' />)}
        <Divider />
        {button(shown, PEN_NAMES[shown], shown === 'marker' ? 'M' : '', PEN_ICONS[shown], () =>
          choosePen(shown),
        )}
        {button('sticky', 'Sticky note', 'S', 'M2 2h12v8l-4 4H2zM10 14v-4h4')}
        {button(
          'shape',
          'Shapes and connectors',
          'R',
          <ToolPath
            d={
              <>
                <rect {...LINE} x='2' y='2' width='7' height='7' />
                <circle {...LINE} cx='10.5' cy='10.5' r='3.5' />
              </>
            }
          />,
          undefined,
          shapeTool,
        )}
        <Divider />
        {button('text', 'Text', 'T', <TextIcon aria-hidden className='size-5' />)}
        {button('section', 'Section', '⇧S', 'M2.5 2.5h11v11h-11zM2.5 6.5h4v-4')}
        {button('table', 'Table', '⇧T', <Glyph name='table' />)}
        <GenericPopover
          anchorToToolbar
          title={stampTitle}
          noTail
          open={writable && stampPanel !== null}
          onOpenChange={(open) => {
            if (open) onTool('stamp');
            onStampPanel(open ? 'stamps' : null);
          }}
          className='w-max max-w-[calc(100vw-1rem)]'
          triggerTooltip='Stamp (E)'
          triggerProps={{ asChild: true }}
          contentProps={{ side: 'top', align: 'center', sideOffset: 8, 'aria-label': stampTitle }}
          openElement={
            <Button
              aria-label='Stamp'
              aria-pressed={tool === 'stamp'}
              disabled={!writable}
              variant={tool === 'stamp' ? 'main' : 'secondary'}
              size='sm'
              className={ICON_BUTTON}
            >
              <ToolPath d='M8 2.5a2 2 0 011.2 3.6L9.5 9h3a1 1 0 011 1v1.5h-11V10a1 1 0 011-1h3l.3-2.9A2 2 0 018 2.5zM3 13.5h10' />
            </Button>
          }
        >
          {stampPanel === 'emoji' ? (
            <div className='grid grid-cols-6 gap-1'>
              {EMOJI.map((emoji, i) => (
                <Button
                  autoFocus={i === 0}
                  key={emoji}
                  aria-label={emoji}
                  aria-pressed={style.stamp === emoji}
                  variant={style.stamp === emoji ? 'main' : 'secondary'}
                  size='sm'
                  className='flex size-11 items-center justify-center p-0 text-stat'
                  onClick={() => pickStamp(emoji)}
                >
                  {emoji}
                </Button>
              ))}
            </div>
          ) : (
            <StampGrid
              author={author}
              stamp={style.stamp}
              pick={pickStamp}
              emoji={() => onStampPanel('emoji')}
            />
          )}
        </GenericPopover>
        {button('comment', 'Comment', 'C', <ChatBubbleIcon aria-hidden className='size-5' />)}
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
            <ToolPath
              d={
                <>
                  <path d='M4.5 2l2.5 2.5-2.5 2.5L2 4.5z' />
                  <circle cx='11.5' cy='4.5' r='2.5' />
                  <rect x='2.5' y='9' width='5' height='5' />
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
