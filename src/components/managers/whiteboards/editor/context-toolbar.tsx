import { caps, endCap, type Cap } from '../model/connectors';
import { CapIcon } from '../objects/connector';
import {
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { FileName } from 'components/managers/files/components/file-name';
import { cn } from 'lib/utility';
import {
  Button,
  ChevronDownIcon,
  CropIcon,
  EmptyCell,
  EyeNoneIcon,
  EyeOpenIcon,
  FlipIcon,
  GenericPopover,
  Glyph,
  Input,
  LINE,
  RotateCounterClockwiseIcon,
  TextIcon,
} from 'ui';
import {
  basicShapes,
  isConnector,
  strokeWidths,
  boardPaints,
  colors,
  type BoardObject,
  type ObjectKind,
} from '../model/objects';
import type { Arrangement } from '../model/arrange';
import { BoardMenu, type MenuAnchor } from './board-menu';
import {
  cropTo,
  fitRatio,
  flipImage,
  fullImage,
  imageZoom,
  ratios,
  turnImage,
  zoomImage,
  type Ratio,
} from '../model/image';
import { ShapeIcon, shapeNames, shapeLineStyle } from '../objects/shape';
import { strokeOf } from '../objects/drawing';
import { sectionColors } from '../objects/section';
import {
  bulleted,
  linkAll,
  linkUrl,
  markedAll,
  textSize,
  textSizes,
  toggleAll,
  toggleBullets,
} from '../model/text';
import { PaintChoice, PaintSample, Swatches } from './color-picker';
import { withFontSize } from './text-fit';

const BUTTON = 'flex min-h-8 min-w-8 items-center justify-center gap-1 px-1.5';
const BAR =
  'relative flex max-w-[min(44rem,100%)] flex-wrap items-center justify-center gap-1 border border-borderColor bg-bgColor p-1';
type Panel =
  | 'route'
  | 'startCap'
  | 'endCap'
  | 'ink'
  | 'weight'
  | 'shape'
  | 'sticky'
  | 'fill'
  | 'cells'
  | 'line'
  | 'text'
  | 'align'
  | 'ratio'
  | 'alt'
  | 'section'
  | 'border'
  | 'lock'
  | 'size'
  | 'link'
  | 'textAlign';
type StyleChange = (kinds: ObjectKind[], patch: Partial<BoardObject>, gesture?: symbol) => void;

function sharedValue<T>(values: T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

function Icon({ d }: { d: string | JSX.Element }) {
  if (typeof d !== 'string') return d;
  return (
    <svg aria-hidden width='16' height='16' viewBox='0 0 16 16'>
      <path {...LINE} d={d} />
    </svg>
  );
}

const ICONS = {
  text: <TextIcon aria-hidden className='size-4' />,
  back: 'M13 8H3M8 3L3 8l5 5',
  more: (
    <svg aria-hidden width='16' height='16' fill='currentColor'>
      {[3, 8, 13].map((x) => (
        <circle key={x} cx={x} cy='8' r='1.3' />
      ))}
    </svg>
  ),
  replace: 'M2.5 3.5h11v9h-11zM2.5 10l3-3 3 3 2-2 3 3M11 1.5v4M9 3.5h4',
  crop: <CropIcon aria-hidden className='size-4' />,
  fit: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
  rotate: <RotateCounterClockwiseIcon aria-hidden className='size-4 -scale-x-100' />,
  flipX: <FlipIcon aria-hidden className='size-4' />,
  flipY: <FlipIcon aria-hidden className='size-4 rotate-90' />,
  done: <Glyph name='check' className='size-4' />,
  border: 'M2.5 2.5h11v11h-11zM5 5h6v6H5z',
  rename: 'M9.5 5.5h-8v5h8M12 2.5v11M10.5 2.5h3M10.5 13.5h3M14.5 5.5v5h-2',
  eye: <EyeOpenIcon aria-hidden className='size-4' />,
  eyeClosed: <EyeNoneIcon aria-hidden className='size-4' />,
  lock: <Glyph name='lock' className='size-4' />,
  shrink: 'M2 2l4 4M6 3v3H3M14 2l-4 4M10 3v3h3M2 14l4-4M3 10h3v3M14 14l-4-4M13 10h-3v3',
  tidy: 'M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z',
  section: 'M2.5 4.5h11v9h-11zM2.5 4.5v-2h5v2',
  'Align left': 'M2.5 2v12M5 5.5h8M5 10.5h5',
  'Align center': 'M8 2v12M4 5.5h8M5.5 10.5h5',
  'Align right': 'M13.5 2v12M3 5.5h8M6 10.5h5',
  'Align top': 'M2 2.5h12M5.5 5v8M10.5 5v5',
  'Align middle': 'M2 8h12M5.5 4v8M10.5 5.5v5',
  'Align bottom': 'M2 13.5h12M5.5 3v8M10.5 6v5',
  bold: 'M4.5 2.5h4.25a2.75 2.75 0 0 1 0 5.5H4.5zM4.5 8h5a2.75 2.75 0 0 1 0 5.5h-5z',
  strike:
    'M2.5 8h11M11 4.75C10.5 3.5 9.4 2.5 8 2.5 6.1 2.5 4.8 3.6 4.8 5M5 11.25c.5 1.25 1.6 2.25 3 2.25 1.9 0 3.2-1.1 3.2-2.5',
  link: <Glyph name='link' className='size-4' />,
  unlink:
    'M7 4.5l1.25-1.25a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.25 1.25a2.5 2.5 0 0 1-3.5-3.5L5.5 8M2 2l12 12',
  list: 'M6 4h8M6 8h8M6 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5',
  left: 'M2.5 4h11M2.5 8h7M2.5 12h9',
  center: 'M2.5 4h11M4.5 8h7M3.5 12h9',
  right: 'M2.5 4h11M6.5 8h7M4.5 12h9',
};
const TEXT_KINDS: ObjectKind[] = ['sticky', 'shape', 'text'];
const ALIGNS = [
  'Align left',
  'Align center',
  'Align right',
  'Align top',
  'Align middle',
  'Align bottom',
] as const;
const ALIGN_KEYS = ['⌥A', '⌥H', '⌥D', '⌥W', '⌥V', '⌥S'];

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
          variant={option === value ? 'main' : 'secondary'}
          size='sm'
          className={cn(BUTTON, 'px-2.5')}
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
  editLabel,
  selectionActions,
  compact,
  editing,
  held,
  items,
  single,
  below,
  change,
  edit,
  sticky,
  tidy,
  arrange,
  layoutCount,
  wrap,
  sortStickies,
  section,
  cropping,
  crop,
  replaceImage,
  openDxf,
  openGraded,
  loadingGraded,
  cells,
}: {
  editLabel: () => void;
  selectionActions?: ReactNode;
  compact: boolean;
  editing: boolean;
  held: boolean;
  items: BoardObject[];
  single: BoardObject | undefined;
  /** Panels open under the toolbar: it sits under the selection, or there is no room above. */
  below: boolean;
  change: StyleChange;
  /** Rewrites each selected, unlocked object: for changes that differ per object. */
  edit: (rewrite: (item: BoardObject) => BoardObject) => void;
  sticky: (color: keyof typeof colors) => void;
  tidy?: () => void;
  arrange: (action: Arrangement) => void;
  layoutCount: number;
  wrap: () => void;
  sortStickies: (by: 'color' | 'author') => void;
  /** The single selected section's own commands. */
  section?: {
    rename: () => void;
    toggleHidden: () => void;
    /** 'all' locks the section with its contents, 'background' the section alone. */
    lock: (scope: 'all' | 'background' | null) => void;
    locked: 'all' | 'background' | null;
    /** Absent while the section is empty. */
    fit?: () => void;
  };
  /** The single selected image is in crop mode. */
  cropping: boolean;
  crop: (on: boolean) => void;
  replaceImage: () => void;
  openDxf: () => void;
  openGraded: () => void;
  loadingGraded: boolean;
  /** The single selected table: its chosen cells' colour, and Merge when several are chosen. */
  cells?: {
    edit?: () => void;
    menu?: (at: MenuAnchor) => void;
    fill: string | undefined;
    paint: (hex: string) => void;
    merge?: () => void;
  };
}) {
  const [open, setOpen] = useState<Panel | null>(null);
  const [formatting, setFormatting] = useState(false);
  const [moreText, setMoreText] = useState(false);
  const shape = compact && single?.kind === 'shape';
  const showText = shape && (editing || formatting);
  // Organize opens the board menu (with its submenu) under its button.
  const [organize, setOrganize] = useState<MenuAnchor | null>(null);
  const sizeField = useRef<HTMLInputElement>(null);
  const writing = useRef<HTMLTextAreaElement | null>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const shapeItems = items.filter((o) => o.kind === 'shape');
  const texts = items.filter((o) => o.kind === 'text');
  const notes = items.filter((o) => o.kind === 'sticky');
  const fill = sharedValue(shapeItems.map((o) => o.fill ?? boardPaints.White));
  const line = sharedValue(shapeItems.map((o) => o.stroke ?? boardPaints['Dark gray']));
  const lineStyle = sharedValue(shapeItems.map(shapeLineStyle));
  const textColor = sharedValue(texts.map((o) => o.textColor ?? boardPaints.Black));
  const noteColor = sharedValue(notes.map((o) => o.color));

  function control(panel: Panel, label: string, face: ReactNode, body: ReactNode, chevron = true) {
    const format = ['size', 'textAlign', 'text', 'sticky', 'link'].includes(panel);
    return (
      <GenericPopover
        anchorToToolbar
        noTail
        title={label}
        open={open === panel}
        onOpenChange={(next) =>
          setOpen((current) => (next ? panel : current === panel ? null : current))
        }
        triggerProps={{ asChild: true }}
        contentProps={{
          side: below ? 'bottom' : 'top',
          align: 'center',
          sideOffset: 8,
          'aria-label': label,
          ...(format &&
            editing && {
              onOpenAutoFocus: (e) => {
                const input = document.activeElement;
                if (input instanceof HTMLTextAreaElement) {
                  writing.current = input;
                  e.preventDefault();
                  if (panel === 'link') linkField.current?.focus({ preventScroll: true });
                }
              },
              onMouseDownCapture: (e) => {
                if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
              },
              onCloseAutoFocus: (e) => {
                e.preventDefault();
                if (document.activeElement === document.body)
                  writing.current?.focus({ preventScroll: true });
                writing.current = null;
              },
            }),
        }}
        className='w-max max-w-[calc(100vw-1rem)]'
        openElement={
          <Button
            title={label}
            aria-label={label}
            variant={open === panel ? 'main' : 'secondary'}
            size='sm'
            className={BUTTON}
          >
            {face}
            {chevron && !compact && <ChevronDownIcon aria-hidden className='size-3' />}
          </Button>
        }
      >
        {body}
      </GenericPopover>
    );
  }

  const iconButton = (label: string, icon: keyof typeof ICONS, onClick: () => void, on = false) => (
    <Button
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      variant={on ? 'main' : 'secondary'}
      size='sm'
      className={BUTTON}
    >
      <Icon d={ICONS[icon]} />
    </Button>
  );
  const groups: ReactNode[] = [];
  if (single && isConnector(single.drawing)) {
    const { color, width } = strokeOf(single);
    const set = (patch: Partial<BoardObject>) => {
      change(['drawing'], patch);
      setOpen(null);
    };
    const arrow = (cap: Cap, reverse = false) => (
      <svg
        width={22}
        height={18}
        viewBox='0 0 22 18'
        aria-hidden
        fill='currentColor'
        stroke='currentColor'
        strokeLinecap='round'
        strokeLinejoin='round'
      >
        <g transform={reverse ? 'translate(2 9) rotate(180)' : 'translate(20 9)'}>
          <path d='M-18 0H-1' strokeWidth={2} />
          <CapIcon cap={cap} />
        </g>
      </svg>
    );
    const capChoice = (key: 'startCap' | 'endCap', value: Cap) => {
      const start = key === 'startCap';
      return control(
        key,
        start ? 'Start cap' : 'End cap',
        arrow(value, start),
        <div className='flex gap-1'>
          {caps.map((cap) => (
            <Button
              key={cap}
              size='sm'
              title={cap}
              aria-label={cap}
              aria-pressed={value === cap}
              variant={value === cap ? 'main' : 'secondary'}
              className={BUTTON}
              onClick={() => set({ [key]: cap })}
            >
              {arrow(cap, start)}
            </Button>
          ))}
        </div>,
        false,
      );
    };
    const mode =
      single.drawing === 'curve' ? 'Curved' : single.drawing === 'elbow' ? 'Bent' : 'Straight';
    const routes = { Straight: 'line', Bent: 'elbow', Curved: 'curve' } as const;
    groups.push(
      <>
        {control(
          'ink',
          'Connector color',
          <PaintSample color={color} />,
          <PaintChoice
            value={color}
            save={(stroke, g) => change(['drawing'], { stroke }, g)}
            onPreset={() => setOpen(null)}
          />,
          false,
        )}
        {control(
          'route',
          'Connector type',
          <svg aria-hidden width={20} height={18} fill='none' stroke='currentColor' strokeWidth={2}>
            <path
              d={
                mode === 'Curved'
                  ? 'M1 15C12 15 8 3 19 3'
                  : mode === 'Bent'
                    ? 'M1 15H8Q10 15 10 13V5Q10 3 12 3H19'
                    : 'M1 15L19 3'
              }
            />
          </svg>,
          <div className='flex flex-col gap-2'>
            <Segment
              options={['Straight', 'Bent', 'Curved'] as const}
              value={mode}
              pick={(v) => set({ drawing: routes[v], endCap: endCap(single), bend: undefined })}
            />
            {single.bend && (
              <Button size='sm' variant='secondary' onClick={() => set({ bend: undefined })}>
                Reset bend
              </Button>
            )}
          </div>,
        )}
        {control(
          'weight',
          'Connector stroke',
          <svg aria-hidden width={18} height={16} stroke='currentColor'>
            <path d='M1 4H17' strokeWidth='1.5' />
            <path d='M1 12H17' strokeWidth={4} />
          </svg>,
          <div className='flex flex-col gap-2'>
            <Segment
              options={['Thin', 'Medium', 'Thick'] as const}
              value={width <= 2 ? 'Thin' : width <= 4 ? 'Medium' : 'Thick'}
              pick={(v) => set({ strokeWidth: { Thin: 2, Medium: 4, Thick: 6 }[v] })}
            />
            <Segment
              options={['Solid', 'Dashed', 'Dotted'] as const}
              value={single.strokeStyle === 'None' ? undefined : single.strokeStyle ?? 'Solid'}
              pick={(strokeStyle) => set({ strokeStyle })}
            />
          </div>,
          false,
        )}
        {capChoice('startCap', single.startCap ?? 'None')}
        <Button
          title='Reverse arrow'
          aria-label='Reverse arrow'
          variant='secondary'
          className={BUTTON}
          size='sm'
          onClick={() => set({ startCap: endCap(single), endCap: single.startCap ?? 'None' })}
        >
          <svg
            aria-hidden
            width={16}
            height={16}
            fill='none'
            stroke='currentColor'
            strokeWidth={1.5}
          >
            <path d='M1 5H14L11 2M15 11H2L5 14' />
          </svg>
        </Button>
        {capChoice('endCap', endCap(single))}
        <Button
          title='Edit label'
          aria-label='Edit label'
          variant='secondary'
          className={BUTTON}
          size='sm'
          onClick={editLabel}
        >
          T
        </Button>
      </>,
    );
  }
  if (
    items.length &&
    items.every(
      (o) => o.kind === 'drawing' && (o.drawing === 'marker' || o.drawing === 'highlighter'),
    )
  ) {
    const ink = sharedValue(items.map((o) => strokeOf(o).color));
    const weight = sharedValue(
      items.map((o) => {
        const widths = strokeWidths[o.drawing === 'highlighter' ? 'highlighter' : 'marker'];
        return (['Thin', 'Thick'] as const).find((k) => widths[k] === strokeOf(o).width);
      }),
    );
    groups.push(
      <>
        {control(
          'ink',
          'Stroke color',
          <PaintSample color={ink} />,
          <PaintChoice
            value={ink}
            save={(stroke, g) => change(['drawing'], { stroke }, g)}
            onPreset={() => setOpen(null)}
          />,
        )}
        {control(
          'weight',
          'Stroke width',
          <svg aria-hidden width='18' height='16' viewBox='0 0 18 16' stroke='currentColor'>
            <path d='M1 4h16' strokeWidth='1.5' />
            <path d='M1 11h16' strokeWidth='4' />
          </svg>,
          <Segment
            options={['Thin', 'Thick'] as const}
            value={weight}
            pick={(size) => {
              edit((o) => ({
                ...o,
                strokeWidth:
                  strokeWidths[o.drawing === 'highlighter' ? 'highlighter' : 'marker'][size],
              }));
              setOpen(null);
            }}
          />,
        )}
      </>,
    );
  }
  if (notes.length)
    groups.push(
      control(
        'sticky',
        'Sticky color',
        <PaintSample color={noteColor && colors[noteColor]} />,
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
        <div className='grid grid-cols-6 gap-1'>
          {basicShapes.map((shape) => (
            <Button
              key={shape}
              title={shapeNames[shape] ?? shape}
              aria-label={shapeNames[shape] ?? shape}
              aria-pressed={shape === single.shape}
              onClick={() => change(['shape'], { shape })}
              variant={shape === single.shape ? 'main' : 'secondary'}
              size='sm'
              className={cn(BUTTON, 'size-8 p-0')}
            >
              <ShapeIcon shape={shape} size={20} />
            </Button>
          ))}
        </div>,
      ),
    );
  if (single?.kind === 'section' && section) {
    const { stroke } = sectionColors(single);
    groups.push(
      <span className='flex max-w-full flex-wrap items-center justify-center gap-1'>
        {control(
          'section',
          'Section color',
          <PaintSample color={single.fill ?? boardPaints.White} />,
          <PaintChoice
            value={single.fill ?? boardPaints.White}
            save={(hex, g) => change(['section'], { fill: hex, stroke: undefined }, g)}
          />,
        )}
        {control(
          'border',
          'Border',
          <Icon d='M2.5 4h11M2.5 8h11M2.5 12h11' />,
          <div className='grid gap-2'>
            <Segment
              options={['Solid', 'Dashed', 'None'] as const}
              value={single.strokeStyle === 'Dotted' ? undefined : single.strokeStyle ?? 'Solid'}
              pick={(strokeStyle) => change(['section'], { strokeStyle })}
            />
            <PaintChoice
              value={stroke}
              save={(hex, g) => change(['section'], { stroke: hex }, g)}
            />
          </div>,
        )}
      </span>,
      <span className='flex max-w-full flex-wrap items-center justify-center gap-1'>
        {iconButton('Rename section', 'rename', section.rename)}
        {iconButton(
          single.contentsHidden ? 'Show contents' : 'Hide contents',
          single.contentsHidden ? 'eyeClosed' : 'eye',
          section.toggleHidden,
          !!single.contentsHidden,
        )}
        <span className='flex items-center'>
          {iconButton(
            section.locked ? 'Unlock' : 'Lock all',
            'lock',
            () => section.lock(section.locked ? null : 'all'),
            !!section.locked,
          )}
          {control(
            'lock',
            'Lock options',
            null,
            <div className='grid w-48 gap-0.5'>
              {(
                [
                  ['all', 'Lock all'],
                  ['background', 'Lock background only'],
                ] as const
              ).map(([scope, label]) => (
                <Button
                  key={scope}
                  aria-pressed={section.locked === scope}
                  variant={section.locked === scope ? 'main' : 'secondary'}
                  size='sm'
                  className={cn(BUTTON, 'justify-start')}
                  onClick={() => {
                    section.lock(section.locked === scope ? null : scope);
                    setOpen(null);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>,
          )}
        </span>
        {section.fit && iconButton('Resize to fit', 'shrink', section.fit)}
      </span>,
    );
  }
  if (shapeItems.length)
    groups.push(
      control(
        'fill',
        'Color',
        <PaintSample color={fill} />,
        <div className='grid gap-2'>
          <Segment
            options={Object.keys(FILL_MODES) as FillMode[]}
            value={fillMode(sharedValue(shapeItems.map((o) => o.fillOpacity)))}
            pick={(mode) => change(['shape'], { fillOpacity: FILL_MODES[mode] })}
          />
          <PaintChoice value={fill} save={(hex, g) => change(['shape'], { fill: hex }, g)} />
        </div>,
      ),
    );
  if (cells) {
    groups.push(
      control(
        'cells',
        'Color',
        <PaintSample color={cells.fill} />,
        <Swatches
          paints={Object.entries(colors)}
          value={cells.fill === '' ? colors.White : cells.fill}
          columns={10}
          pick={(name, hex) => cells.paint(name === 'White' ? '' : hex)}
        />,
      ),
    );
    if (cells.edit)
      groups.push(
        <Button variant='secondary' size='sm' onClick={cells.edit}>
          Edit table
        </Button>,
      );
    if (cells.menu)
      groups.push(
        <Button
          size='sm'
          variant='secondary'
          aria-haspopup='menu'
          onClick={(event: MouseEvent<HTMLButtonElement>) => {
            const box = event.currentTarget.getBoundingClientRect();
            setOpen(null);
            cells.menu?.({ x: box.left, y: box.bottom + 4, trigger: event.currentTarget });
          }}
        >
          Table actions
        </Button>,
      );
    if (cells.merge)
      groups.push(
        <Button
          variant='secondary'
          size='sm'
          title='Merge cells ⌥M'
          aria-label='Merge cells'
          onClick={cells.merge}
          className={BUTTON}
        >
          <svg
            aria-hidden
            width='16'
            height='16'
            viewBox='0 0 16 16'
            fill='none'
            stroke='currentColor'
          >
            <rect x='1.5' y='3.5' width='13' height='9' />
            <path d='M5 8h6M9 6l2 2-2 2M7 6 5 8l2 2' />
          </svg>
        </Button>,
      );
  }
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
          <PaintChoice
            value={line}
            save={(stroke, g) =>
              change(
                ['shape'],
                { stroke, ...(lineStyle === 'None' ? { strokeStyle: 'Solid' as const } : {}) },
                g,
              )
            }
          />
        </div>,
      ),
    );
  if (texts.length)
    groups.push(
      control(
        'text',
        'Text color',
        <PaintSample color={textColor} />,
        <PaintChoice
          value={textColor}
          save={(hex, g) => change(['text'], { textColor: hex }, g)}
        />,
      ),
    );
  // Stickies keep just their colour and size controls.
  const texty = items.length && items.every((o) => TEXT_KINDS.includes(o.kind)) ? items : [];
  if (shape && !showText) {
    groups.push(iconButton('Edit text', 'text', editLabel));
  } else if (texty.length) {
    if (showText) {
      groups.length = 0;
      groups.push(
        iconButton('Shape properties', 'back', () => {
          if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
          setFormatting(false);
        }),
      );
    }
    const size = sharedValue(texty.map(textSize));
    const sizeName = Object.entries(textSizes).find(([, n]) => n === size)?.[0];
    const resize = (fontSize: number) => {
      edit((o) => withFontSize(o, fontSize));
      writing.current?.focus({ preventScroll: true });
      setOpen(null);
    };
    const applySize = () => {
      const n = Math.round(sizeField.current?.valueAsNumber ?? NaN);
      if (n >= 1 && n <= 400) resize(n);
      else sizeField.current?.focus();
    };
    groups.push(
      control(
        'size',
        'Text size',
        <span className='min-w-6 tabular-nums'>{sizeName ?? size ?? <EmptyCell />}</span>,
        <div className='ui-command-strip grid w-[min(25rem,calc(100vw-2.25rem))] grid-cols-[minmax(0,1fr)_3.25rem_2rem] gap-1 md:grid-cols-[minmax(0,1fr)_3.5rem_2.75rem]'>
          <div className='grid grid-cols-6 min-[22rem]:gap-1'>
            {Object.entries(textSizes).map(([name, n]) => (
              <Button
                key={name}
                aria-pressed={n === size}
                onClick={() => resize(n)}
                title={String(n)}
                variant={n === size ? 'main' : 'secondary'}
                size='sm'
                className='min-w-0 px-0'
              >
                {name}
              </Button>
            ))}
          </div>
          <Input
            key={size}
            ref={sizeField}
            type='number'
            name='text-size'
            inputMode='numeric'
            enterKeyHint='done'
            className='min-w-0 px-1 text-center tabular-nums'
            onFocus={(e) => e.currentTarget.select()}
            aria-label='Custom text size'
            min={1}
            max={400}
            defaultValue={size ?? ''}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applySize();
              }
            }}
          />
          {iconButton('Apply text size', 'done', applySize)}
        </div>,
      ),
    );
    if (!notes.length) {
      const mark = (kind: 'bold' | 'strike') => {
        const on = texty.every((o) => markedAll(o, kind));
        edit((o) => (markedAll(o, kind) === on ? { ...o, marks: toggleAll(o, kind) } : o));
      };
      const listed = texty.every(bulleted);
      const link = texty.find((o) => o.marks?.some((m) => m.kind === 'link'))?.marks;
      const setLink = (url: string | undefined) => {
        edit((o) => ({ ...o, marks: linkAll(o, url) }));
        writing.current?.focus({ preventScroll: true });
        setOpen(null);
      };
      const bold = iconButton(
        'Bold ⌘B',
        'bold',
        () => mark('bold'),
        texty.every((o) => markedAll(o, 'bold')),
      );
      const marks = (
        <span className='flex items-center gap-1'>
          {!compact && bold}
          {iconButton(
            'Strikethrough ⇧⌘X',
            'strike',
            () => mark('strike'),
            texty.every((o) => markedAll(o, 'strike')),
          )}
          {control(
            'link',
            'Link ⇧⌘U',
            <Icon d={ICONS.link} />,
            <div className='flex w-72 max-w-full items-center gap-1'>
              <Input
                ref={linkField}
                name='text-link'
                aria-label='Link URL'
                placeholder='Type or paste URL'
                defaultValue={link?.find((m) => m.kind === 'link')?.url ?? ''}
                className='flex-1'
                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                  const url = linkUrl(e.currentTarget.value.trim());
                  if (e.key === 'Enter' && url) setLink(url);
                }}
              />
              {iconButton('Remove link', 'unlink', () => setLink(undefined))}
              {iconButton('Apply link', 'done', () => {
                const url = linkUrl(linkField.current?.value.trim() ?? '');
                if (url) setLink(url);
              })}
            </div>,
            false,
          )}
          {iconButton(
            'Bulleted list ⇧⌘8',
            'list',
            () => edit((o) => (bulleted(o) === listed ? { ...o, ...toggleBullets(o) } : o)),
            listed,
          )}
        </span>
      );
      if (!compact) groups.push(marks);
      else if (moreText) {
        groups.length = 0;
        groups.push(
          iconButton('Back to text formatting', 'back', () => setMoreText(false)),
          marks,
        );
      } else groups.push(bold);
      const align = sharedValue(texty.map((o) => o.alignment ?? 'left'));
      const vertical = sharedValue(shapeItems.map((o) => o.verticalAlignment ?? 'top'));
      if (!compact || !moreText)
        groups.push(
          control(
            'textAlign',
            'Text alignment',
            <Icon d={ICONS[align ?? 'left']} />,
            <div className='grid grid-cols-3 gap-1'>
              {(['left', 'center', 'right'] as const).map((alignment) => (
                <Button
                  key={alignment}
                  title={`Align ${alignment}`}
                  aria-label={`Text align ${alignment}`}
                  aria-pressed={alignment === align}
                  onClick={() => {
                    change(TEXT_KINDS, { alignment });
                    // Shapes have a second axis in the same menu.
                    if (!shapeItems.length) setOpen(null);
                  }}
                  variant={alignment === align ? 'main' : 'secondary'}
                  size='sm'
                  className={BUTTON}
                >
                  <Icon d={ICONS[alignment]} />
                </Button>
              ))}
              {shapeItems.length > 0 &&
                (['top', 'middle', 'bottom'] as const).map((verticalAlignment) => (
                  <Button
                    key={verticalAlignment}
                    title={`Align ${verticalAlignment}`}
                    aria-label={`Text align ${verticalAlignment}`}
                    aria-pressed={verticalAlignment === vertical}
                    onClick={() => change(['shape'], { verticalAlignment })}
                    variant={verticalAlignment === vertical ? 'main' : 'secondary'}
                    size='sm'
                    className={BUTTON}
                  >
                    <Icon d={ICONS[`Align ${verticalAlignment}`]} />
                  </Button>
                ))}
            </div>,
          ),
        );
      if (compact && !moreText)
        groups.push(iconButton('More text options', 'more', () => setMoreText(true)));
    }
  }
  const image = single?.kind === 'image' ? single : undefined;
  const imageChange = (patch: Partial<BoardObject>) => change(['image'], patch);
  const imageExtras = image && (
    <span className='flex items-center gap-1'>
      {iconButton(
        'Image border',
        'border',
        () => imageChange({ imageBorder: !image.imageBorder }),
        !!image.imageBorder,
      )}
      {control(
        'alt',
        'Add image description',
        <span>Alt text</span>,
        <div className='grid w-64 gap-2 text-small text-labelColor'>
          Adding alt text for images helps visually impaired users, or those using screen readers.
          <Input
            key={image.alt}
            name='image-alt'
            aria-label='Image description'
            placeholder='Add image description'
            defaultValue={image.alt ?? ''}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              e.stopPropagation();
              if (e.key === 'Enter')
                imageChange({ alt: e.currentTarget.value.trim() || undefined });
            }}
            onBlur={(e: ChangeEvent<HTMLInputElement>) => {
              const alt = e.target.value.trim() || undefined;
              if (alt !== image.alt) imageChange({ alt });
            }}
          />
        </div>,
      )}
    </span>
  );
  if (image && cropping) {
    const full = fullImage(image);
    const ratio: Ratio = image.imageShape === 'circle' ? 'Circle' : 'Custom';
    return (
      <div role='toolbar' aria-label='Crop image' className={BAR}>
        <Input
          name='image-scale'
          type='range'
          aria-label='Scale image'
          min={1}
          max={4}
          step={0.05}
          value={imageZoom(image, full)}
          className='mx-2 w-32'
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.stopPropagation()}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            imageChange(cropTo(image, zoomImage(image, full, Number(e.target.value))))
          }
        />
        {control(
          'ratio',
          'Aspect ratio',
          <Icon d={ICONS.crop} />,
          <div className='grid w-40 gap-0.5'>
            {(Object.keys(ratios) as Ratio[]).map((name) => (
              <Button
                key={name}
                aria-pressed={name === ratio}
                variant={name === ratio ? 'main' : 'secondary'}
                size='sm'
                className={cn(BUTTON, 'justify-between')}
                onClick={() => {
                  const value = ratios[name];
                  imageChange({
                    ...(value < 0 ? {} : cropTo(fitRatio(image, full, value), full)),
                    imageShape: name === 'Circle' ? 'circle' : undefined,
                  });
                  setOpen(null);
                }}
              >
                {name}
                <span className='text-labelColor'>
                  {name === 'Square' || name === 'Circle'
                    ? '1:1'
                    : name === 'Landscape'
                      ? '4:3'
                      : name === 'Portrait'
                        ? '3:4'
                        : name === 'Wide'
                          ? '16:9'
                          : ''}
                </span>
              </Button>
            ))}
          </div>,
        )}
        {iconButton('Resize to fit', 'fit', () => imageChange(cropTo(full, full)))}
        {iconButton('Rotate image', 'rotate', () => imageChange(turnImage(image)))}
        {iconButton('Flip horizontal', 'flipX', () => imageChange(flipImage(image, 'x')))}
        {iconButton('Flip vertical', 'flipY', () => imageChange(flipImage(image, 'y')))}
        <span aria-hidden className='mx-1 h-6 w-px bg-borderColor' />
        {iconButton('Finish editing', 'done', () => crop(false))}
        {imageExtras}
      </div>
    );
  }
  if (image?.dxfSource)
    groups.push(
      <span className='flex max-w-full items-center gap-1'>
        <Button
          variant='secondary'
          size='sm'
          className={cn(BUTTON, 'max-w-40 px-2')}
          aria-label={'DXF · ' + image.dxfSource.name}
          title={image.dxfSource.name}
          onClick={openDxf}
        >
          <FileName name={'DXF · ' + image.dxfSource.name} />
        </Button>
        {image.dxfSource.rul && (
          <Button
            variant='secondary'
            size='sm'
            className={cn(BUTTON, 'shrink-0 whitespace-nowrap px-2')}
            title={image.dxfSource.rul.name}
            loading={loadingGraded}
            onClick={openGraded}
          >
            sizes · RUL
          </Button>
        )}
      </span>,
    );
  if (image)
    groups.push(
      <span className='flex items-center gap-1'>
        {iconButton('Replace image', 'replace', replaceImage)}
        {iconButton('Crop image', 'crop', () => crop(true))}
      </span>,
      imageExtras,
    );
  if (layoutCount > 1) {
    // FigJam's multi-select tail: the align panel, then tidy and wrap, or Organize when the
    // objects cannot be tidied but hold stickies.
    groups.push(
      control(
        'align',
        'Align',
        <Icon d={ICONS['Align left']} />,
        <div className='flex gap-1'>
          {ALIGNS.map((action, i) => (
            <Button
              variant='secondary'
              size='sm'
              key={action}
              title={`${action} ${ALIGN_KEYS[i]}`}
              aria-label={action}
              className={BUTTON}
              onClick={() => arrange(action)}
            >
              <Icon d={ICONS[action]} />
            </Button>
          ))}
        </div>,
      ),
    );
    groups.push(
      tidy || !notes.length ? (
        <span className='flex items-center gap-1'>
          {tidy && iconButton('Tidy up ⌃⌥T', 'tidy', tidy)}
          {iconButton('Wrap in new section ⌘S', 'section', wrap)}
        </span>
      ) : (
        <Button
          aria-haspopup='menu'
          aria-expanded={!!organize}
          variant={organize ? 'main' : 'secondary'}
          size='sm'
          className={cn(BUTTON, 'px-2')}
          onClick={(e: MouseEvent<HTMLButtonElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setOrganize(organize ? null : { x: r.left, y: r.bottom + 8, trigger: e.currentTarget });
          }}
        >
          <Icon d={ICONS.tidy} />
          Organize
          <ChevronDownIcon aria-hidden className='size-3' />
        </Button>
      ),
    );
  }

  if (selectionActions) {
    // These tools already fit beside Delete. Keep the target stationary on hold.
    if (held && single?.kind !== 'sticky' && !isConnector(single?.drawing)) groups.length = 0;
    groups.push(selectionActions);
  }
  if (!groups.length) return null;
  return (
    <div
      role='toolbar'
      aria-label='Object properties'
      onPointerDownCapture={() => {
        // Keep text controls mounted when a button takes focus from the editor.
        if (shape && editing) setFormatting(true);
      }}
      onMouseDownCapture={(e) => {
        // Keep the keyboard and toolbar in place until the press reaches its button.
        if (editing && texty.length && e.currentTarget.contains(e.target as Node))
          e.preventDefault();
      }}
      className={cn(
        BAR,
        compact && 'whiteboard-compact-properties',
        compact &&
          selectionActions &&
          isConnector(single?.drawing) &&
          'whiteboard-connector-properties',
      )}
    >
      {groups.map((group, i) => (
        <span key={i} className='flex max-w-full flex-wrap items-center justify-center gap-1'>
          {i > 0 && !compact && <span aria-hidden className='mx-1 h-6 w-px bg-borderColor' />}
          {group}
        </span>
      ))}
      {organize && (
        <BoardMenu
          at={organize}
          label='Organize'
          close={() => setOrganize(null)}
          items={[
            {
              label: 'Sort stickies by',
              items: [
                { label: 'Color', run: () => sortStickies('color') },
                { label: 'Author', run: () => sortStickies('author') },
              ],
            },
            { label: 'Wrap in new section', keys: '⌘S', run: wrap },
          ]}
        />
      )}
    </div>
  );
}
