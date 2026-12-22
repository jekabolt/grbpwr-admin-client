import { dragIntent, type DragIntent } from '../drag-intent';
import { useCanvasGrab } from '../use-canvas-grab';
import { useId, useMemo, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from 'ui';
import { StudyGrid } from '../pattern-study';
import {
  clamp,
  edit,
  handles,
  makeSleeve,
  zero,
  type Delta,
  type Draft,
  type Sleeve,
  type Arm,
} from './sleeve-curve';

const sizes = ['XS', 'S', 'M', 'L', 'XL'];
const base = sizes.indexOf('M');
const original = makeSleeve({});
const contour = original.d;
// Match the hero's 1.8-unit dots in this drawing's wider viewBox.
const dotRadius = (1.8 * 748) / 540;

function SleeveMarkings({ sleeve, size }: { sleeve: Sleeve; size?: string }) {
  const { outline, marks } = sleeve;
  const start = outline[0][1] + 54;
  const end = outline[7][1] - 54;
  const mid = (start + end) / 2 + 29;
  return (
    <>
      {marks.map(({ x, y }, index) => (
        <circle key={index} className='lk-cut-notch' cx={x} cy={y} r={dotRadius} />
      ))}
      <path
        className='lp-grain'
        d={`M300 ${start}V${mid - 30} M290 ${start + 16}l10 -16 10 16 M300 ${mid + 30}V${end}m-10 -16l10 16 10 -16`}
      />
      <text x='300' y={mid + 10} textAnchor='middle' className='lp-piece-name'>
        {size ? 'SLV_L / ' + size : 'SLV_L'}
      </text>
    </>
  );
}

function EdgeLengths({
  sleeve,
  bounds,
  x,
  y,
}: {
  sleeve: Sleeve;
  bounds: Sleeve['bounds'];
  x: number;
  y: number;
}) {
  const { outline, lengths } = sleeve;
  const { left, right, top, bottom } = bounds;
  return (
    <g className='lp-edge-lengths' textAnchor='middle' dominantBaseline='central'>
      <text x='300' y={top + y < 68 ? outline[0][1] + 32 : top - 32}>
        {lengths.cap}
      </text>
      <text
        transform={`translate(${right + (right + x > 624 ? -58 : 34)} ${outline[5][1]}) rotate(90)`}
      >
        {lengths.right}
      </text>
      <text x='300' y={bottom + y > 558 ? outline[7][1] - 32 : bottom + 32}>
        {lengths.hem}
      </text>
      <text
        transform={`translate(${left + (left + x < -24 ? 58 : -34)} ${outline[9][1]}) rotate(-90)`}
      >
        {lengths.left}
      </text>
    </g>
  );
}

// Each tile is a clipped view of the same drawing, in trimmed A4 coordinates.
const tiles = [
  { id: 'A1', dx: -42, dy: -14, angle: -5 },
  { id: 'A2', dx: -3, dy: -28, angle: 1.5 },
  { id: 'A3', dx: 38, dy: -12, angle: 4 },
  { id: 'B1', dx: -37, dy: 20, angle: 3 },
  { id: 'B2', dx: 4, dy: 26, angle: -2 },
  { id: 'B3', dx: 46, dy: 14, angle: -4 },
];

function Printout({ assembled }: { assembled: boolean }) {
  return (
    <g className='lp-printout' aria-hidden>
      {tiles.map(({ id, dx, dy, angle }, i) => {
        const x = (i % 3) * 200;
        const y = i < 3 ? 0 : 282;
        return (
          <g key={id} transform={`translate(${x} ${y})`}>
            <g
              className='lp-tile'
              style={{
                transform: assembled ? 'none' : `translate(${dx}px,${dy}px) rotate(${angle}deg)`,
                transitionDelay: `${[85, 0, 120, 125, 40, 75][i]}ms`,
              }}
            >
              <rect className='lk-cut-shadow' width='200' height='282' />
              <rect className='lp-sheet-paper' width='200' height='282' />
              <svg width='200' height='282' viewBox={`${x} ${y} 200 282`} overflow='hidden'>
                <path className='lp-sheet-ink' fill='none' stroke='currentColor' d={contour} />
                <SleeveMarkings sleeve={original} />
              </svg>
              <text x='16' y={y ? 262 : 34}>
                {id}
              </text>
              <path
                className='lp-register'
                d={y ? 'M163 255h22m-11 -11v22' : 'M163 26h22m-11 -11v22'}
              />
            </g>
          </g>
        );
      })}
      <path className='lp-folds' d='M200 0V564M400 0V564M0 282H600' />
    </g>
  );
}

function Tracing({ onComplete }: { onComplete: () => void }) {
  const id = useId();
  return (
    <g className='lp-processing' aria-hidden>
      <defs>
        <clipPath id={id}>
          <rect className='lp-sweep' x='-600' width='600' height='564' />
        </clipPath>
      </defs>
      <path d={contour} className='lp-trace' clipPath={`url(#${id})`} />
      <path
        className='lp-sweep'
        d='M0 0V564'
        stroke='currentColor'
        strokeWidth='1'
        vectorEffect='non-scaling-stroke'
        onAnimationEnd={onComplete}
      />
      <text x='300' y='44' textAnchor='middle'>
        Tracing outline…
      </text>
    </g>
  );
}

type Drag = { intent: DragIntent; id: number; start: DOMPoint; origin: Delta; moved: boolean };
function local(e: PointerEvent<SVGGElement>) {
  const matrix = e.currentTarget.ownerSVGElement!.getScreenCTM()!;
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
}

export function SleeveArt() {
  const [params] = useSearchParams();
  const [phase, setPhase] = useState<'paper' | 'tracing' | 'editable'>('paper');
  const joined = phase === 'editable';
  const [draft, setDraft] = useState<Draft>({});
  const [position, place] = useState(zero);
  const drag = useRef<Drag | null>(null);
  const board = useRef<SVGSVGElement>(null);
  useCanvasGrab(board, drag);
  const [selected, select] = useState(-1);
  const [size, setSize] = useState(base);
  const grades = useMemo(
    () => (joined ? sizes.map((_, i) => makeSleeve(draft, i - base)) : [original]),
    [draft, joined],
  );
  const sleeve = joined ? grades[size] : original;
  const { outline } = sleeve;
  const outer = grades[grades.length - 1];
  const { bounds } = outer;
  const offset = (p: Delta) => ({
    x: clamp(p.x, -95 - bounds.left, 695 - bounds.right),
    y: clamp(p.y, 52 - bounds.top, 629 - bounds.bottom),
  });
  const { x, y } = offset(position);
  function control(node: number, arm?: Arm) {
    const origin = arm ? draft[arm.key] ?? zero : node < 0 ? { x, y } : draft[node] ?? zero;
    function setPoint(dx: number, dy: number) {
      if (arm) {
        setDraft((prev) => ({
          ...prev,
          [arm.key]: { x: clamp(dx, -62, 62), y: clamp(dy, -62, 62) },
        }));
      } else if (node < 0) place(offset({ x: dx, y: dy }));
      else setDraft((prev) => edit(prev, node, dx, dy));
    }
    function tap() {
      if (arm) return setPoint(0, 0);
      const handle = handles.find((h) => h.node === node);
      if (!handle) return;
      const [dx, dy] = handle.tap;
      if (origin.x === dx && origin.y === dy) setPoint(0, 0);
      else setPoint(dx, dy);
    }
    function release(e: PointerEvent<SVGGElement>) {
      if (drag.current?.id === e.pointerId) drag.current = null;
    }
    return {
      tabIndex: joined ? 0 : -1,
      onPointerDown(e: PointerEvent<SVGGElement>) {
        if (!joined || !e.isPrimary || e.button !== 0 || drag.current) return;
        if (e.pointerType !== 'touch') {
          e.preventDefault();
          select(node);
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          intent: dragIntent(e, true),
          id: e.pointerId,
          start: local(e),
          origin,
          moved: false,
        };
      },
      onPointerMove(e: PointerEvent<SVGGElement>) {
        const action = drag.current;
        if (!action || action.id !== e.pointerId || action.intent(e) !== 'drag') return;
        const p = local(e);
        const dx = p.x - action.start.x,
          dy = p.y - action.start.y;
        if (!action.moved && Math.hypot(dx, dy) < 5) return;
        if (!action.moved) select(node);
        action.moved = true;
        setPoint(action.origin.x + dx, action.origin.y + dy);
      },
      onPointerUp(e: PointerEvent<SVGGElement>) {
        const action = drag.current;
        if (action?.id !== e.pointerId) return;
        drag.current = null;
        if (!action.moved && action.intent(e) !== 'scroll') {
          select(node);
          tap();
        }
      },
      onPointerCancel: release,
      onLostPointerCapture: release,
      onKeyDown(e: KeyboardEvent<SVGGElement>) {
        const arrows: Record<string, number[]> = {
          ArrowLeft: [-5, 0],
          ArrowRight: [5, 0],
          ArrowUp: [0, -5],
          ArrowDown: [0, 5],
        };
        const delta = arrows[e.key];
        if (delta) setPoint(origin.x + delta[0], origin.y + delta[1]);
        else if (e.key === 'Home') setPoint(0, 0);
        else if (e.key === 'Enter' || e.key === ' ') tap();
        else if (e.key !== 'Escape') return;
        select(e.key === 'Escape' ? -1 : node);
        e.preventDefault();
      },
    };
  }
  return (
    <div
      className='lp-sheets lk-study-stage'
      data-phase={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) select(-1);
      }}
    >
      {phase === 'paper' && (
        <Button
          className='lp-paper-toggle'
          onClick={() => setPhase(params.get('preview') === 'still' ? 'editable' : 'tracing')}
        >
          <span className='sr-only'>Convert PDF sleeve to an editable DXF outline</span>
        </Button>
      )}
      <span className='sr-only' role='status'>
        {phase === 'tracing'
          ? 'Joining six PDF pages and tracing the sleeve.'
          : joined
            ? `SLV_L graded from XS to XL. Size ${sizes[size]} is ready to edit.`
            : ''}
      </span>
      {joined && (
        <div className='lp-grade-sizes' role='group' aria-label='Sleeve size'>
          {sizes.map((label, index) => (
            <Button key={label} aria-pressed={index === size} onClick={() => setSize(index)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      <svg
        ref={board}
        className='lp-sheet-board'
        viewBox='-74 -44 748 652'
        role='group'
        aria-label='Editable sleeve. Tap or drag a point to change the contour. Use Home to reset a point.'
        aria-hidden={!joined}
      >
        <svg
          x='-74'
          y='-44'
          width='748'
          height='652'
          viewBox='0 0 540 384'
          preserveAspectRatio='none'
        >
          <StudyGrid />
        </svg>
        <Printout assembled={phase !== 'paper'} />
        {phase === 'tracing' && <Tracing onComplete={() => setPhase('editable')} />}
        <g className='lp-result' transform={`translate(${x} ${y})`}>
          <path className='lk-cut-shadow' d={outer.d} />
          <g
            className='lp-move-cut'
            role='group'
            aria-label='Move sleeve with pointer or arrow keys'
            {...control(-1)}
          >
            <path className='lk-cut-outline lp-grade-paper' d={outer.d} />
            {joined &&
              grades.map((grade, index) => (
                <path
                  key={sizes[index]}
                  className='lp-grade-line'
                  data-active={index === size}
                  data-base={index === base}
                  d={grade.d}
                  pathLength='1'
                  style={{ animationDelay: Math.abs(index - base) * 160 + 'ms' }}
                />
              ))}
            <SleeveMarkings sleeve={sleeve} size={sizes[size]} />
          </g>
          <EdgeLengths sleeve={sleeve} bounds={bounds} x={x} y={y} />
          {handles.map(({ node, name }) => {
            const [cx, cy] = outline[node];
            return (
              <g
                key={node}
                role='button'
                className='lp-edit-node'
                aria-label={name}
                transform={`translate(${cx} ${cy})`}
                {...control(node)}
              >
                <circle r='26' fill='transparent' />
                <circle className='lp-joint' r={dotRadius} />
              </g>
            );
          })}
          {sleeve.arms
            .filter((arm) => arm.node === selected)
            .map((arm) => (
              <g key={arm.key}>
                <path className='lp-tangent' d={`M${outline[arm.node]}L${arm.point}`} />
                <g
                  role='button'
                  className='lp-edit-node lp-bend'
                  aria-label={arm.name}
                  transform={`translate(${arm.point})`}
                  {...control(arm.node, arm)}
                >
                  <circle r='14' fill='transparent' />
                  <rect x='-5' y='-5' width='10' height='10' />
                </g>
              </g>
            ))}
        </g>
      </svg>
    </div>
  );
}
