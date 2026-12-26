import {
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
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
import type { Arrangement } from '../model/arrange';
import { BoardMenu } from './board-menu';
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
import { shapePaths } from '../objects/shape';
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
import { ColorPicker, type SavePaint } from './color-picker';
import { fittedHeight, withFontSize } from './text-fit';

// FigJam's dark toolbar over the selection: one row of controls, each opening its own panel on
// the side away from the selection. Only the controls that apply to the selected kinds show.

const BUTTON =
  'ui-hit flex h-8 min-w-8 items-center justify-center gap-1 rounded-(--fj-radius-small) px-1.5 text-small text-(--fj-surface) hover:bg-(--fj-dark-hover) press:bg-(--fj-dark-hover) press:text-(--fj-surface) disabled:opacity-40';
const PANEL =
  'absolute left-1/2 z-10 max-h-[45dvh] w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 overflow-auto overscroll-contain rounded-(--fj-radius) bg-(--fj-dark) p-2 shadow-(--fj-elevation-dark)';

type Panel =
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

function Chevron() {
  return (
    <svg aria-hidden width='10' height='10' viewBox='0 0 10 10' fill='none' stroke='currentColor'>
      <path d='M2 4l3 3 3-3' />
    </svg>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden
      width='16'
      height='16'
      viewBox='0 0 16 16'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.25'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  replace: 'M2.5 3.5h11v9h-11zM2.5 10l3-3 3 3 2-2 3 3M11 1.5v4M9 3.5h4',
  crop: 'M4.5 1.5v10h10M1.5 4.5h10v10',
  fit: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
  rotate: 'M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3',
  flipX: 'M8 1.5v13M6 4L2 12h4zM10 4l4 8h-4z',
  flipY: 'M1.5 8h13M4 6l8-4v4zM4 10l8 4v-4z',
  done: 'M3 8.5l3 3 7-7',
  border: 'M2.5 2.5h11v11h-11zM5 5h6v6H5z',
  rename: 'M9.5 5.5h-8v5h8M12 2.5v11M10.5 2.5h3M10.5 13.5h3M14.5 5.5v5h-2',
  eye: 'M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z',
  eyeClosed: 'M2 6.5q6 5.5 12 0M4.25 8.75 3.25 10.25M8 10v1.75M11.75 8.75l1 1.5',
  lock: 'M4.5 7.5h7v6h-7zM6 7.5v-2a2 2 0 0 1 4 0v2',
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
  link: 'M6.5 9.5l3-3M7 4.5l1.25-1.25a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.25 1.25a2.5 2.5 0 0 1-3.5-3.5L5.5 8',
  unlink:
    'M7 4.5l1.25-1.25a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.25 1.25a2.5 2.5 0 0 1-3.5-3.5L5.5 8M2 2l12 12',
  list: 'M6 4h8M6 8h8M6 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5',
  author:
    'M8 7a2.25 2.25 0 1 0 0-4.5A2.25 2.25 0 0 0 8 7zM3 13.5c.5-2.75 2.5-4.5 5-4.5s4.5 1.75 5 4.5',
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
      className='grid gap-1 [@media(pointer:coarse)]:max-md:!grid-cols-5'
      style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}
    >
      {paints.map(([name, hex]) => (
        <Button
          key={name}
          title={name}
          aria-label={name}
          aria-pressed={value?.toLowerCase() === hex}
          onClick={() => pick(name, hex)}
          className='ui-hit size-7 rounded-full border border-(--fj-dark-line) outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-(--fj-accent)'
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
function PaintChoice({ value, save }: { value: string | undefined; save: SavePaint }) {
  const [custom, setCustom] = useState(false);
  const paints = Object.entries(boardPaints);
  const own = !!value && !paints.some(([, hex]) => hex === value.toLowerCase());
  return (
    <div className='grid gap-2'>
      <Swatches paints={paints} value={value} columns={11} pick={(_, hex) => save(hex)}>
        <Button
          title='Custom color'
          aria-label='Custom color'
          aria-expanded={custom}
          aria-pressed={own}
          onClick={() => setCustom(!custom)}
          className='ui-hit size-7 rounded-full border border-(--fj-dark-line) outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-(--fj-accent)'
          style={{
            background: own
              ? value
              : 'conic-gradient(#f24822, #ffc943, #66d575, #5ad8cc, #3dadff, #874fff, #f849c1, #f24822)',
          }}
        >
          <span className='sr-only'>Custom color</span>
        </Button>
      </Swatches>
      {custom && <ColorPicker value={value} save={save} />}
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
  cells?: { fill: string | undefined; paint: (hex: string) => void; merge?: () => void };
}) {
  const [open, setOpen] = useState<Panel | null>(null);
  // Organize opens FigJam's dark menu (with its submenu) under its button.
  const [organize, setOrganize] = useState<{ x: number; y: number } | null>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const shapeItems = items.filter((o) => o.kind === 'shape');
  const filled = items.filter((o) => o.kind === 'shape');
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
  function control(panel: Panel, label: string, face: ReactNode, body: ReactNode, chevron = true) {
    return (
      <span className='flex'>
        <Button
          title={label}
          aria-label={label}
          aria-expanded={open === panel}
          onClick={() => toggle(panel)}
          className={cn(BUTTON, open === panel && 'bg-(--fj-dark-hover)')}
        >
          {face}
          {chevron && <Chevron />}
        </Button>
        {open === panel && (
          <div
            role='dialog'
            aria-label={label}
            className={cn(PANEL, below ? 'top-full mt-3' : 'bottom-full mb-3')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(null);
            }}
          >
            {body}
          </div>
        )}
      </span>
    );
  }

  const iconButton = (label: string, icon: keyof typeof ICONS, onClick: () => void, on = false) => (
    <Button
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(BUTTON, on && 'bg-(--fj-accent)')}
    >
      <Icon d={ICONS[icon]} />
    </Button>
  );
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
        <div className='grid grid-cols-7 gap-1 max-md:grid-cols-5'>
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
  if (single?.kind === 'section' && section) {
    const { stroke } = sectionColors(single);
    groups.push(
      <span className='flex items-center gap-1'>
        {control(
          'section',
          'Section color',
          <Dot color={single.fill ?? boardPaints.White} />,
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
      <span className='flex items-center gap-1'>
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
                  className={cn(
                    BUTTON,
                    'justify-start',
                    section.locked === scope && 'bg-(--fj-accent)',
                  )}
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
          <PaintChoice value={fill} save={(hex, g) => change(['shape'], { fill: hex }, g)} />
        </div>,
      ),
    );
  if (cells) {
    groups.push(
      control(
        'cells',
        'Color',
        <Dot color={cells.fill} />,
        <Swatches
          paints={Object.entries(colors)}
          value={cells.fill === '' ? colors.White : cells.fill}
          columns={10}
          pick={(name, hex) => cells.paint(name === 'White' ? '' : hex)}
        />,
      ),
    );
    if (cells.merge)
      groups.push(
        <Button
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
            <rect x='1.5' y='3.5' width='13' height='9' rx='1' />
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
          <PaintChoice value={line} save={(stroke, g) => change(['shape'], { stroke }, g)} />
        </div>,
      ),
    );
  if (texts.length)
    groups.push(
      control(
        'text',
        'Text color',
        <Dot color={textColor} />,
        <PaintChoice
          value={textColor}
          save={(hex, g) => change(['text'], { textColor: hex }, g)}
        />,
      ),
    );
  // FigJam's text controls, when every selected object holds text: size, then B · S · link ·
  // list, then the author line (stickies) or the alignment (shapes and text).
  const texty = items.length && items.every((o) => TEXT_KINDS.includes(o.kind)) ? items : [];
  if (texty.length) {
    const size = sharedValue(texty.map(textSize));
    const sizeName = Object.entries(textSizes).find(([, n]) => n === size)?.[0];
    const resize = (fontSize: number) => {
      edit((o) => withFontSize(o, fontSize));
      setOpen(null);
    };
    const mark = (kind: 'bold' | 'strike') => {
      const on = texty.every((o) => markedAll(o, kind));
      edit((o) => (markedAll(o, kind) === on ? { ...o, marks: toggleAll(o, kind) } : o));
    };
    const listed = texty.every(bulleted);
    const link = texty.find((o) => o.marks?.some((m) => m.kind === 'link'))?.marks;
    const setLink = (url: string | undefined) => {
      edit((o) => ({ ...o, marks: linkAll(o, url) }));
      setOpen(null);
    };
    groups.push(
      control(
        'size',
        'Text size',
        <span className='w-24 text-left'>{sizeName ?? size ?? 'Mixed'}</span>,
        <div className='grid w-40 gap-0.5'>
          {Object.entries(textSizes).map(([name, n], i) => (
            <Button
              key={name}
              aria-pressed={n === size}
              onClick={() => resize(n)}
              // FigJam previews each size in its row; the step is the panel's, not the board's.
              style={{ fontSize: 12 + i * 2 }}
              className={cn(BUTTON, 'justify-start', n === size && 'bg-(--fj-accent)')}
            >
              {name}
            </Button>
          ))}
          <span aria-hidden className='my-1 h-px bg-(--fj-dark-line)' />
          <Input
            key={size}
            type='number'
            name='text-size'
            aria-label='Custom text size'
            min={1}
            max={400}
            defaultValue={size ?? ''}
            className='ui-hit h-8 border-transparent bg-(--fj-dark-hover) text-(--fj-surface)'
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              const n = Math.round(Number(e.currentTarget.value));
              if (e.key === 'Enter' && n >= 1 && n <= 400) resize(n);
            }}
          />
        </div>,
      ),
      <span className='flex items-center gap-1'>
        {iconButton(
          'Bold ⌘B',
          'bold',
          () => mark('bold'),
          texty.every((o) => markedAll(o, 'bold')),
        )}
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
          <div className='flex w-72 items-center gap-1'>
            <Input
              ref={linkField}
              autoFocus
              name='text-link'
              aria-label='Link URL'
              placeholder='Type or paste URL'
              defaultValue={link?.find((m) => m.kind === 'link')?.url ?? ''}
              className='ui-hit h-8 flex-1 border-transparent bg-(--fj-dark-hover) text-(--fj-surface)'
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
      </span>,
    );
    if (texty.every((o) => o.kind === 'sticky')) {
      const shown = texty.every((o) => !o.authorHidden);
      groups.push(
        iconButton(
          shown ? 'Hide author' : 'Show author',
          'author',
          () =>
            edit((o) => {
              const next = { ...o, authorHidden: shown || undefined };
              return { ...next, height: fittedHeight(next) };
            }),
          shown,
        ),
      );
    } else if (texty.every((o) => o.kind !== 'sticky')) {
      const align = sharedValue(
        texty.map((o) => o.alignment ?? (o.kind === 'shape' ? 'center' : 'left')),
      );
      groups.push(
        control(
          'textAlign',
          'Text alignment',
          <Icon d={ICONS[align ?? 'left']} />,
          <div className='flex gap-1'>
            {(['left', 'center', 'right'] as const).map((alignment) => (
              <Button
                key={alignment}
                title={`Align ${alignment}`}
                aria-label={`Text align ${alignment}`}
                aria-pressed={alignment === align}
                onClick={() => change(TEXT_KINDS, { alignment })}
                className={cn(BUTTON, alignment === align && 'bg-(--fj-accent)')}
              >
                <Icon d={ICONS[alignment]} />
              </Button>
            ))}
          </div>,
        ),
      );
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
        <div className='grid w-64 gap-2 text-small text-(--fj-on-dark-muted)'>
          Adding alt text for images helps visually impaired users, or those using screen readers.
          <Input
            key={image.alt}
            name='image-alt'
            aria-label='Image description'
            placeholder='Add image description'
            defaultValue={image.alt ?? ''}
            className='border-(--fj-dark-line) bg-transparent text-(--fj-surface)'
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
      <div
        role='toolbar'
        aria-label='Crop image'
        className='relative flex min-h-12 max-w-[min(44rem,100%)] flex-wrap items-center justify-center gap-1 py-1 rounded-(--fj-radius) bg-(--fj-dark) px-2 shadow-(--fj-elevation-dark)'
      >
        <Input
          name='image-scale'
          type='range'
          aria-label='Scale image'
          min={1}
          max={4}
          step={0.05}
          value={imageZoom(image, full)}
          className='mx-2 min-h-0 w-32 appearance-auto border-0 bg-transparent p-0 accent-(--fj-surface)'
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
                className={cn(BUTTON, 'justify-between', name === ratio && 'bg-(--fj-accent)')}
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
                <span className='text-(--fj-on-dark-muted)'>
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
        <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-dark-line)' />
        {iconButton('Finish editing', 'done', () => crop(false))}
        {imageExtras}
      </div>
    );
  }
  if (image)
    groups.push(
      <span className='flex items-center gap-1'>
        {image.dxfSource && (
          <Button
            className={cn(BUTTON, 'max-w-40 px-2')}
            title={image.dxfSource.name}
            onClick={openDxf}
          >
            <span className='truncate'>DXF · {image.dxfSource.name}</span>
          </Button>
        )}
        {image.dxfSource?.rul && (
          <Button
            className={cn(BUTTON, 'px-2')}
            title={image.dxfSource.rul.name}
            disabled={loadingGraded}
            onClick={openGraded}
          >
            {loadingGraded ? 'loading…' : 'sizes · RUL'}
          </Button>
        )}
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
          className={cn(BUTTON, 'px-2', organize && 'bg-(--fj-dark-hover)')}
          onClick={(e: MouseEvent<HTMLButtonElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setOrganize(organize ? null : { x: r.left, y: r.bottom + 8 });
          }}
        >
          <Icon d={ICONS.tidy} />
          Organize
          <Chevron />
        </Button>
      ),
    );
  }

  return (
    <div
      role='toolbar'
      aria-label='Object properties'
      className='relative flex min-h-12 max-w-[min(44rem,100%)] flex-wrap items-center justify-center gap-1 py-1 rounded-(--fj-radius) bg-(--fj-dark) px-2 shadow-(--fj-elevation-dark)'
    >
      {groups.map((group, i) => (
        <span key={i} className='flex max-w-full flex-wrap items-center justify-center gap-1'>
          {i > 0 && <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-dark-line)' />}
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
