import { useId, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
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

const original = makeSleeve({});
const contour = original.d;

function SleeveMarkings({ sleeve }: { sleeve: Sleeve }) {
  const { outline, marks } = sleeve;
  const start = outline[1][0] + 74;
  const end = outline[12][0] - 74;
  return (
    <>
      {marks.map(({ x, y, angle }, index) => (
        <path
          key={index}
          className='lp-notch'
          transform={`translate(${x} ${y}) rotate(${angle})`}
          d='M0 0V15'
        />
      ))}
      <path
        className='lp-grain'
        d={`M${start} 250H${end}m-18 -10l18 10 -18 10M${start + 18} 240l-18 10 18 10`}
      />
      <text x={(start + end) / 2} y='320' textAnchor='middle' className='lp-piece-name'>
        SLV_L
      </text>
    </>
  );
}

function EdgeLengths({ sleeve, x, y }: { sleeve: Sleeve; x: number; y: number }) {
  const { outline, lengths, bounds } = sleeve;
  const { left, right } = bounds;
  const top = Math.min(outline[9][1], outline[10][1]);
  const bottom = Math.max(outline[14][1], outline[15][1]);
  return (
    <g className='lp-edge-lengths' textAnchor='middle' dominantBaseline='central'>
      <text transform={`translate(${left + (left + x < -24 ? 44 : -34)} 282) rotate(-90)`}>
        {lengths.cap}
      </text>
      <text x={(outline[9][0] + outline[10][0]) / 2} y={top + (top + y < 6 ? 56 : -32)}>
        {lengths.top}
      </text>
      <text
        transform={`translate(${right + (right + x > 624 ? -34 : 34)} ${outline[12][1]}) rotate(90)`}
      >
        {lengths.cuff}
      </text>
      <text x={(outline[14][0] + outline[15][0]) / 2} y={bottom + (bottom + y > 558 ? -56 : 32)}>
        {lengths.bottom}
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
        <linearGradient id={id}>
          <stop stopColor='currentColor' stopOpacity='0' />
          <stop offset='1' stopColor='currentColor' stopOpacity='0.22' />
        </linearGradient>
        <clipPath id={id + '-clip'}>
          <rect className='lp-sweep' x='-710' width='710' height='564' />
        </clipPath>
        <clipPath id={id + '-page'}>
          <rect width='600' height='564' />
        </clipPath>
      </defs>
      <path d={contour} className='lp-trace' clipPath={`url(#${id}-clip)`} />
      <g clipPath={`url(#${id}-page)`}>
        <g className='lp-sweep' onAnimationEnd={onComplete}>
          <rect x='-110' width='110' height='564' fill={`url(#${id})`} />
          <path d='M0 0V564' stroke='currentColor' strokeWidth='4' />
        </g>
      </g>
      <text x='300' y='44' textAnchor='middle'>
        Tracing outline…
      </text>
    </g>
  );
}

type Drag = { id: number; start: DOMPoint; origin: Delta; moved: boolean };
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
  const [selected, select] = useState(-1);
  const sleeve = makeSleeve(draft);
  const { outline, d, bounds } = sleeve;
  const offset = (p: Delta) => ({
    x: clamp(p.x, -95 - bounds.left, 695 - bounds.right),
    y: clamp(p.y, -65 - bounds.top, 629 - bounds.bottom),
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
    return {
      tabIndex: joined ? 0 : -1,
      onPointerDown(e: PointerEvent<SVGGElement>) {
        if (!joined || !e.isPrimary || e.button !== 0 || drag.current) return;
        e.preventDefault();
        select(node);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, start: local(e), origin, moved: false };
      },
      onPointerMove(e: PointerEvent<SVGGElement>) {
        const action = drag.current;
        if (!action || action.id !== e.pointerId) return;
        const p = local(e);
        const dx = p.x - action.start.x,
          dy = p.y - action.start.y;
        if (!action.moved && Math.hypot(dx, dy) < 5) return;
        action.moved = true;
        setPoint(action.origin.x + dx, action.origin.y + dy);
      },
      onPointerUp(e: PointerEvent<SVGGElement>) {
        const action = drag.current;
        if (action?.id !== e.pointerId) return;
        drag.current = null;
        if (!action.moved) tap();
      },
      onLostPointerCapture() {
        drag.current = null;
      },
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
      onPointerDown={(e) => {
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
            ? 'SLV_L is ready to edit.'
            : ''}
      </span>
      <svg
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
          <path className='lk-cut-shadow' d={d} />
          <g
            className='lp-move-cut'
            role='group'
            aria-label='Move sleeve with pointer or arrow keys'
            {...control(-1)}
          >
            <path className='lk-cut-outline' d={d} />
            <SleeveMarkings sleeve={sleeve} />
          </g>
          <EdgeLengths sleeve={sleeve} x={x} y={y} />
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
                <circle className='lp-joint' r='4.8' />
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
