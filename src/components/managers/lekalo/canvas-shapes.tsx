import { useCadKeyboardHints } from './use-cad-keyboard-hints';
import { v4 as uuidv4 } from 'uuid';
import { useId, useRef, useState, type PointerEvent } from 'react';
import { Button, Close, CheckIcon, Input, Text } from 'ui';
import type { FindDrawingSnap } from './drawing-snap';
import type { ShirtPoint } from './fixture';
import { assertPatternOutline, type WorkspacePatternPiece } from './workspace-pieces';

export type CanvasShape = 'rectangle' | 'circle' | 'ellipse';
type Bounds = { x: number; y: number; width: number; height: number };
type ShapeDrag = { id: number; svg: SVGSVGElement; x: number; y: number; start: ShirtPoint };

const minSize = 1;
const maxSize = 2000;
const label = { rectangle: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse' };
const formatCm = (mm: number) => String(Math.round(mm * 10) / 100);

export function patternShapeCursor(shape: CanvasShape | 'pen') {
  const symbol = {
    rectangle: '<rect x="14" y="13" width="10" height="8"/>',
    circle: '<circle cx="19" cy="17" r="5"/>',
    ellipse: '<ellipse cx="19" cy="17" rx="6" ry="4"/>',
    pen: '<path d="m14 21 2-6 5-4 3 3-5 5-5 2Zm2-6 4 4"/>',
  }[shape];
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="27" height="25"><g fill="none" stroke="white" stroke-width="3"><path d="M1 8h14M8 1v14"/>' +
    symbol +
    '</g><g fill="none" stroke="black"><path d="M1 8h14M8 1v14"/>' +
    symbol +
    '</g></svg>';
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 8 8, crosshair`;
}

function toPattern(svg: SVGSVGElement, clientX: number, clientY: number) {
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: -point.y };
}

function boundsForDrag(
  shape: CanvasShape,
  a: ShirtPoint,
  b: ShirtPoint,
  constrained: boolean,
): Bounds {
  if (shape === 'circle') {
    const radius = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x - radius, y: a.y - radius, width: radius * 2, height: radius * 2 };
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const width = Math.abs(dx);
  const height = constrained ? width : Math.abs(dy);
  return { x: dx < 0 ? a.x - width : a.x, y: dy < 0 ? a.y - height : a.y, width, height };
}

function outlineFor(shape: CanvasShape, { x, y, width, height }: Bounds): ShirtPoint[] {
  if (shape === 'rectangle')
    return [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ];

  return Array.from({ length: 64 }, (_, index) => {
    const angle = (index * Math.PI) / 32;
    return {
      x: x + (width * (1 + Math.cos(angle))) / 2,
      y: y + (height * (1 + Math.sin(angle))) / 2,
    };
  });
}

export function useCanvasShapes(
  onSave: (piece: WorkspacePatternPiece) => void,
  findSnap: FindDrawingSnap,
) {
  const [constrained, setConstrained] = useState(false);
  const [mode, setMode] = useState<CanvasShape>();
  const [draft, setDraft] = useState<Bounds>();
  const [entry, setEntry] = useState<{ start: ShirtPoint; left: number; top: number }>();
  const [error, setError] = useState('');
  const drag = useRef<ShapeDrag | undefined>(undefined);

  function cancel() {
    const current = drag.current;
    drag.current = undefined;
    if (current?.svg.hasPointerCapture(current.id)) current.svg.releasePointerCapture(current.id);
    setDraft(undefined);
    setEntry(undefined);
    setError('');
  }

  function begin(next?: CanvasShape) {
    cancel();
    setMode(next);
    setConstrained(false);
  }

  function save(bounds: Bounds) {
    if (!mode) return;
    try {
      if (
        ![bounds.width, bounds.height].every(
          (n) => Number.isFinite(n) && n >= minSize && n <= maxSize,
        )
      )
        throw new Error('Enter dimensions from 0.1 to 200 cm. Maximum circle radius is 100 cm.');
      const outline = outlineFor(mode, bounds);
      assertPatternOutline(outline);
      onSave({ id: `piece-${uuidv4()}`, name: label[mode], outline });
      cancel();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return false;
    const svg =
      event.target instanceof Element &&
      event.target.closest<SVGSVGElement>('svg[data-sheet-viewport]');
    if (!svg) return false;
    const start =
      (!constrained && findSnap(event)?.world) || toPattern(svg, event.clientX, event.clientY);
    if (!start) return false;
    event.preventDefault();
    event.stopPropagation();
    cancel();
    drag.current = { id: event.pointerId, svg, x: event.clientX, y: event.clientY, start };
    svg.setPointerCapture(event.pointerId);
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId || !mode) return false;
    const end =
      (!event.shiftKey && !constrained && findSnap(event)?.world) ||
      toPattern(active.svg, event.clientX, event.clientY);
    if (end) setDraft(boundsForDrag(mode, active.start, end, event.shiftKey || constrained));
    return true;
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId || !mode) return false;
    cancel();
    if (cancelled) return true;
    if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < 4) {
      const area = event.currentTarget.getBoundingClientRect();
      setEntry({ start: active.start, left: active.x - area.left, top: active.y - area.top });
    } else {
      const end =
        (!event.shiftKey && !constrained && findSnap(event)?.world) ||
        toPattern(active.svg, event.clientX, event.clientY);
      if (end) save(boundsForDrag(mode, active.start, end, event.shiftKey || constrained));
    }
    return true;
  }

  const overlay = mode && draft && <CanvasShapePreview mode={mode} bounds={draft} />;
  const controls =
    mode &&
    (entry ? (
      <ShapeDimensions
        mode={mode}
        equalSides={constrained}
        left={entry.left}
        top={entry.top}
        error={error}
        onCancel={cancel}
        onCommit={(width, height) => {
          const { x, y } = entry.start;
          save(
            mode === 'circle'
              ? { x: x - width / 2, y: y - height / 2, width, height }
              : { x, y: y - height, width, height },
          );
        }}
      />
    ) : (
      error && (
        <Text
          component='p'
          role='alert'
          className='pointer-events-none absolute bottom-12 left-9 z-20 bg-bgColor px-2 py-1'
        >
          {error}
        </Text>
      )
    ));

  return {
    mode,
    constrained,
    setConstrained,
    begin,
    cancel,
    pick,
    move,
    finish,
    controls,
    overlay,
  };
}

function ShapeDimensions({
  mode,
  equalSides,
  left,
  top,
  error,
  onCommit,
  onCancel,
}: {
  mode: CanvasShape;
  equalSides: boolean;
  left: number;
  top: number;
  error: string;
  onCommit: (width: number, height: number) => void;
  onCancel: () => void;
}) {
  const keyboardHints = useCadKeyboardHints();
  const id = useId();
  const circle = mode === 'circle';
  return (
    <form
      aria-label={`${label[mode]} dimensions`}
      className='absolute z-20 flex max-w-[calc(100%-var(--spacing)*4)] flex-wrap items-end gap-2 border border-borderColor bg-bgColor p-2 text-micro'
      style={{
        left: `clamp(8px, ${left + 10}px, max(8px, calc(100% - ${circle ? 170 : 250}px)))`,
        top: `clamp(8px, ${top + 10}px, max(8px, calc(100% - 122px)))`,
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const first = Number(fields.get('width')) * 10;
        if (circle) onCommit(first * 2, first * 2);
        else onCommit(first, equalSides ? first : Number(fields.get('height')) * 10);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <label htmlFor={`${id}-width`} className='grid gap-1'>
        <span>{circle ? 'Radius' : 'Width'} (cm)</span>
        <Input
          autoFocus
          name='width'
          id={`${id}-width`}
          aria-label={circle ? 'Radius (cm)' : 'Width (cm)'}
          type='number'
          inputMode='decimal'
          required
          step='any'
          min={circle ? 0.05 : 0.1}
          max={circle ? 100 : 200}
          className='w-16 min-w-0'
        />
      </label>
      {!circle && !equalSides && (
        <label htmlFor={`${id}-height`} className='grid gap-1'>
          <span>Height (cm)</span>
          <Input
            name='height'
            id={`${id}-height`}
            aria-label='Height (cm)'
            type='number'
            inputMode='decimal'
            required
            step='any'
            min={0.1}
            max={200}
            className='w-16 min-w-0'
          />
        </label>
      )}
      <span className='flex items-center gap-1'>
        <Button
          type='submit'
          size='xs'
          variant='main'
          aria-label='Create'
          title={keyboardHints ? 'Create (Enter)' : 'Create'}
          className='grid! size-8 place-items-center p-0'
        >
          <CheckIcon width={14} height={14} aria-hidden />
        </Button>
        <Close
          type='button'
          aria-label='Cancel'
          title={keyboardHints ? 'Cancel (Esc)' : 'Cancel'}
          onClick={onCancel}
        />
      </span>
      {error && (
        <span role='alert' className='basis-full'>
          {error}
        </span>
      )}
    </form>
  );
}

function CanvasShapePreview({ mode, bounds }: { mode: CanvasShape; bounds: Bounds }) {
  const { x, y, width, height } = bounds;
  const cx = x + width / 2;
  const cy = -y - height / 2;
  return (
    <g pointerEvents='none' data-canvas-shape-preview={mode}>
      <polygon
        points={outlineFor(mode, bounds)
          .map((point) => `${point.x},${-point.y}`)
          .join(' ')}
        fill='var(--color-highlightColor)'
        fillOpacity={0.12}
        stroke='var(--color-highlightColor)'
        vectorEffect='non-scaling-stroke'
      />
      <g transform={`translate(${cx} ${cy})`}>
        <svg x='0' y='0' width='1' height='1' overflow='visible' aria-hidden>
          <text
            x='0'
            y='0'
            textAnchor='middle'
            fill='var(--color-textColor)'
            stroke='var(--color-bgColor)'
            paintOrder='stroke'
            fontSize={Math.max(14, Math.min(42, width / 8))}
            strokeWidth={3}
          >
            {mode === 'circle'
              ? `r ${formatCm(width / 2)} cm`
              : `${formatCm(width)} × ${formatCm(height)} cm`}
          </text>
        </svg>
      </g>
    </g>
  );
}
