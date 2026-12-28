import { useState, type ReactElement, type ReactNode } from 'react';
import { StickyStack, PenTip, type DockDrag } from './dock-tools';
import './tool-dock.css';
import { cn } from 'lib/utility';
import {
  Button,
  GenericPopover,
  Glyph,
  ChatBubbleIcon,
  ChevronDownIcon,
  CursorArrowIcon,
  HandIcon,
  EraserIcon,
  TextIcon,
  LINE,
  Tooltip,
  TooltipProvider,
} from 'ui';
import {
  colors,
  connectorTools,
  basicShapes,
  highlighterPaints,
  markerPaints,
  strokeWidths,
  tapeChoices,
  type Shape,
  type Tape,
} from '../model/objects';
import {
  ColorPicker,
  customPaint,
  PaintChoice,
  PAINT_BUTTON,
  PaintSample,
  Swatch,
} from './color-picker';
import { TapePattern } from '../objects/drawing';
import type { StampChoice } from '../model/stamps';
import { StickerPicker } from './sticker-picker';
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
  stamp: StampChoice;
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

const BAR = 'ui-command-strip flex items-center gap-1 border border-borderColor bg-bgColor p-1';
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

function ShapeMenu({
  tool,
  style,
  setStyle,
  onTool,
  writable,
}: Pick<
  React.ComponentProps<typeof ToolDock>,
  'tool' | 'style' | 'setStyle' | 'onTool' | 'writable'
>) {
  const [panel, setPanel] = useState<'Shapes' | 'Color' | null>(null);
  const activeShape = tool === 'ellipse' ? 'Ellipse' : tool === 'shape' ? style.shape : undefined;
  const active =
    !!activeShape || tool === 'mindmap' || (connectorTools as readonly string[]).includes(tool);
  const title = panel ?? 'Shapes';
  const choose = (next: Tool, shape?: Shape) => {
    if (shape) setStyle({ shape });
    onTool(next);
    setPanel(null);
  };
  const tile = (name: string, icon: ReactNode, selected: boolean, run: () => void) => (
    <Tip key={name} label={name}>
      <Button
        aria-label={name}
        aria-pressed={selected}
        onClick={run}
        variant={selected ? 'main' : 'secondary'}
        size='sm'
        className={ICON_BUTTON}
      >
        {icon}
      </Button>
    </Tip>
  );
  return (
    <GenericPopover
      anchorToToolbar
      noTail
      title={title}
      open={writable && active && panel !== null}
      onOpenChange={(open) => {
        if (open && !active) onTool('shape');
        setPanel(open ? 'Shapes' : null);
      }}
      className='w-max max-w-[calc(100vw-1rem)]'
      triggerTooltip='Shapes and connectors (R)'
      triggerProps={{ asChild: true }}
      contentProps={{
        side: 'top',
        align: 'center',
        sideOffset: 8,
        'aria-label': title,
        onKeyDown: (event) => {
          // A focused icon's tooltip can consume Escape before the popover.
          if (event.key === 'Escape') setPanel(null);
        },
      }}
      openElement={
        <Button
          aria-label='Shapes and connectors'
          aria-pressed={active}
          disabled={!writable}
          variant={active ? 'main' : 'secondary'}
          size='sm'
          className={ICON_BUTTON}
        >
          <ToolPath
            d={
              <>
                <rect {...LINE} x='2' y='2' width='7' height='7' />
                <circle {...LINE} cx='10.5' cy='10.5' r='3.5' />
              </>
            }
          />
        </Button>
      }
    >
      {panel === 'Color' ? (
        <div className='grid gap-2'>
          <PaintChoice
            value={style.shapeFill}
            save={(shapeFill) => setStyle({ shapeFill })}
            onPreset={() => setPanel('Shapes')}
          />
          <Button
            variant='secondary'
            size='sm'
            className='ui-menu-row w-full'
            onClick={() => setPanel('Shapes')}
          >
            back to shapes
          </Button>
        </div>
      ) : (
        <div className='grid grid-cols-6 gap-1'>
          <Tip label='Color'>
            <Button
              aria-label='Color'
              variant='secondary'
              size='sm'
              className={ICON_BUTTON}
              onClick={() => setPanel('Color')}
            >
              <PaintSample color={style.shapeFill} />
              <ChevronDownIcon aria-hidden className='size-3' />
            </Button>
          </Tip>
          {connectorTools.map((c) =>
            tile(CONNECTOR_NAMES[c], <ToolPath d={CONNECTOR_ICONS[c]} />, tool === c, () =>
              choose(c),
            ),
          )}
          {tile('Mind map', <Glyph name='mind-map' />, tool === 'mindmap', () => choose('mindmap'))}
          {basicShapes.map((shape) =>
            tile(
              shapeNames[shape] ?? shape,
              <ShapeIcon shape={shape} size={20} />,
              activeShape === shape,
              () => choose('shape', shape),
            ),
          )}
        </div>
      )}
    </GenericPopover>
  );
}

export function ToolDock({
  onInteract,
  hiddenTray,
  setHiddenTray,
  drag,
  tool,
  writable,
  onTool,
  style,
  setStyle,
  onActions,
  actionsOpen = false,
  stampPanel,
  onStampPanel,
  above,
  children,
}: {
  onInteract: () => void;
  hiddenTray: Tool | null;
  setHiddenTray: (tool: Tool | null) => void;
  tool: Tool;
  writable: boolean;
  onTool: (t: Tool) => void;
  drag?: DockDrag;
  style: DockStyle;
  setStyle: (patch: Partial<DockStyle>) => void;
  onActions: () => void;
  /** Lights the Actions button while its palette is open. */
  actionsOpen?: boolean;
  stampPanel: boolean;
  onStampPanel: (open: boolean) => void;
  /** A panel that sits on the dock at its width: the actions palette. */
  above?: ReactNode;
  /** FigJam's "+", after the last button. */
  children?: ReactNode;
}) {
  const [lastPen, setLastPen] = useState<Pen>('marker');
  const pen = (PENS as readonly string[]).includes(tool) ? (tool as Pen) : undefined;
  const shown = pen ?? lastPen;
  const penStyle =
    pen === 'marker' || pen === 'highlighter'
      ? { ...style[pen], widths: strokeWidths[pen] }
      : undefined;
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
        aria-expanded={id === 'sticky' || id === shown ? active && hiddenTray !== id : undefined}
        onClick={() => {
          // A second press frees the canvas under the palette without changing tools.
          setHiddenTray(active && hiddenTray !== id ? id : null);
          run();
        }}
        {...(id === 'sticky' || id === 'marker' || id === 'highlighter' ? drag?.(id) : {})}
        variant={active ? 'main' : 'secondary'}
        size='sm'
        className={cn(ICON_BUTTON, 'touch-none', {
          'dock-marker': id === 'marker' || id === 'highlighter',
          'dock-sticky': id === 'sticky',
        })}
      >
        {typeof icon === 'string' ? <ToolPath d={icon} /> : icon}
      </Button>
    </Tip>
  );

  return (
    <TooltipProvider delayDuration={300} disableHoverableContent>
      <div
        role='toolbar'
        aria-label='Tools'
        onPointerDownCapture={onInteract}
        onClickCapture={(event) => {
          if (event.detail === 0) onInteract();
        }}
        className={cn(
          BAR,
          'whiteboard-dock absolute bottom-2 left-1/2 w-max -translate-x-1/2 max-sm:grid max-sm:grid-cols-[repeat(6,auto)] max-sm:justify-items-center',
        )}
      >
        {above}
        {pen && writable && hiddenTray !== pen && (
          <div role='toolbar' aria-label='Drawing tools' className={cn(TRAY, 'bg-pageBg')}>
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
            {penStyle && (
              <>
                {(['Thin', 'Thick'] as const).map((w) => {
                  const value = penStyle.widths[w];
                  const on = penStyle.strokeWidth === value;
                  return (
                    <Tip key={w} label={w}>
                      <Button
                        aria-label={w}
                        aria-pressed={on}
                        onClick={() => setPen({ strokeWidth: value })}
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
              </>
            )}
            {pen === 'tape' ? (
              tapeChoices.map((t, i) => (
                <Tip key={t} label={t}>
                  <Button
                    aria-label={t}
                    aria-pressed={t === style.tape}
                    onClick={() => setStyle({ tape: t })}
                    variant={t === style.tape ? 'main' : 'secondary'}
                    size='sm'
                    className={ICON_BUTTON}
                  >
                    <svg aria-hidden width='20' height='20' viewBox='0 0 20 20'>
                      <defs>
                        <TapePattern id={`tray-tape-${i}`} tape={t} size={10} />
                      </defs>
                      <rect
                        x='0.5'
                        y='0.5'
                        width='19'
                        height='19'
                        fill={`url(#tray-tape-${i})`}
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
        {tool === 'sticky' && writable && hiddenTray !== 'sticky' && (
          <div role='toolbar' aria-label='Sticky colors' className={cn(TRAY, 'bg-pageBg')}>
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
        {button('select', 'Select', 'V', <CursorArrowIcon aria-hidden className='size-5' />)}
        {button('hand', 'Hand', 'H', <HandIcon aria-hidden className='size-5' />)}
        <Divider />
        {button(
          shown,
          PEN_NAMES[shown],
          shown === 'marker' ? 'M' : shown === 'highlighter' ? '⇧M' : '',
          shown === 'marker' || shown === 'highlighter' ? (
            <PenTip ink={style[shown].stroke} wide={shown === 'highlighter'} />
          ) : (
            PEN_ICONS[shown]
          ),
          () => choosePen(shown),
        )}
        {button('sticky', 'Sticky note', 'S', <StickyStack paper={colors[style.sticky]} />)}
        <ShapeMenu
          tool={tool}
          writable={writable}
          style={style}
          setStyle={setStyle}
          onTool={onTool}
        />
        <Divider />
        {button('text', 'Text', 'T', <TextIcon aria-hidden className='size-5' />)}
        {button('section', 'Section', '⇧S', 'M2.5 2.5h11v11h-11zM2.5 6.5h4v-4')}
        {button('table', 'Table', '⇧T', <Glyph name='table' />)}
        <StickerPicker
          open={writable && stampPanel}
          active={tool === 'stamp'}
          disabled={!writable}
          choice={style.stamp}
          drag={drag}
          change={(stamp) => setStyle({ stamp })}
          activate={() => onTool('stamp')}
          setOpen={onStampPanel}
        />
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
