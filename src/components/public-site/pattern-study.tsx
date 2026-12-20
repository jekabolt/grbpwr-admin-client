import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from 'ui';

import contours from './shirt-contours.json';
import './pattern-study.css';

const sizes = ['XS', 'S', 'M', 'L', 'XL'];
const board = { width: 540, height: 384 };
const placements = [
  { x: 147, y: 145, angle: -11, w: 105, h: 204 },
  { x: 297, y: 143, angle: -2, w: 149, h: 203 },
  { x: 439, y: 191, angle: 22, w: 101, h: 176 },
  { x: 270, y: 306, angle: -7, w: 207, h: 57 },
  { x: 109, y: 300, angle: 13, w: 59, h: 84 },
];

const pieces = contours.map((piece, index) => {
  const { w, h, ...placement } = placements[index];
  return {
    ...piece,
    ...placement,
    number: String(index + 1).padStart(2, '0'),
    scale: Math.min(w / piece.width, h / piece.height),
  };
});
type Piece = (typeof pieces)[number];
type View = 'cut' | 'grade';
type Drag = { piece: string; pointer: number; x: number; y: number; dx: number; dy: number };

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function polygonCoordinates(points: string) {
  return points.split(/[ ,]/).map(Number);
}

function GradeDrawing({ piece, size }: { piece: Piece; size: number }) {
  const selected = useRef<SVGPolygonElement>(null);
  const scale = Math.min(290 / piece.width, 254 / piece.height);

  useLayoutEffect(() => {
    const polygon = selected.current;
    if (!polygon) return;
    const target = piece.points[size];
    const current = polygon.getAttribute('points') ?? target;
    if (reducedMotion() || current === target) {
      polygon.setAttribute('points', target);
      return;
    }

    const from = polygonCoordinates(current);
    const to = polygonCoordinates(target);
    let frame: number;
    const started = performance.now();
    function draw(now: number) {
      if (!polygon) return;
      const progress = Math.min((now - started) / 530, 1);
      if (progress === 1) {
        polygon.setAttribute('points', target);
        return;
      }
      const eased = 1 - (1 - progress) ** 3;
      const pairs = [];
      for (let index = 0; index < from.length; index += 2) {
        const x = from[index] + (to[index] - from[index]) * eased;
        const y = from[index + 1] + (to[index + 1] - from[index + 1]) * eased;
        pairs.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      }
      polygon.setAttribute('points', pairs.join(' '));
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [piece, size]);

  return (
    <svg className='lk-study-canvas' viewBox='0 0 540 384' aria-hidden='true'>
      <path className='lk-study-gridline' d='M32 40H508V344H32ZM32 192H508M237 40V344' />
      <path className='lk-study-register' d='M23 40H41M32 31V49M499 344H517M508 335V353' />
      <g transform={`translate(237 192) scale(${scale})`}>
        {piece.points.map((points, index) => (
          <polygon key={sizes[index]} className='lk-grade-guide' points={points} />
        ))}
        <polygon ref={selected} className='lk-grade-selected' points={piece.points[2]} />
      </g>
      <text className='lk-grade-size' x='478' y='100' textAnchor='end'>
        {sizes[size]}
      </text>
      <text className='lk-study-svg-label' x='478' y='125' textAnchor='end'>
        {piece.label}
      </text>
    </svg>
  );
}

function CutDrawing({ active, onSelect }: { active: Piece; onSelect: (piece: Piece) => void }) {
  const [drag, setDrag] = useState<Drag>();
  const pointer = useRef<Drag>(undefined);

  function xy(svg: SVGSVGElement, clientX: number, clientY: number) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return new DOMPoint();
    return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  }

  function lift(event: PointerEvent<SVGGElement>, piece: Piece) {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || !event.isPrimary || event.button !== 0) return;
    const point = xy(svg, event.clientX, event.clientY);
    pointer.current = {
      piece: piece.id,
      pointer: event.pointerId,
      x: point.x,
      y: point.y,
      dx: 0,
      dy: 0,
    };
    setDrag(pointer.current);
    onSelect(piece);
    svg.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = pointer.current;
    if (!current || current.pointer !== event.pointerId) return;
    const point = xy(event.currentTarget, event.clientX, event.clientY);
    const dx = Math.max(-68, Math.min(68, point.x - current.x));
    const dy = Math.max(-64, Math.min(64, point.y - current.y));
    setDrag({ ...current, dx, dy });
  }

  function drop(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current?.pointer !== event.pointerId) return;
    pointer.current = undefined;
    setDrag(undefined);
  }

  return (
    <svg
      className='lk-study-canvas lk-cut-canvas'
      viewBox={`0 0 ${board.width} ${board.height}`}
      aria-hidden='true'
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
    >
      <path className='lk-study-gridline' d='M32 40H508V344H32ZM32 192H508M270 40V344' />
      <path className='lk-study-register' d='M23 40H41M32 31V49M499 344H517M508 335V353' />
      {[...pieces.filter((piece) => piece !== active), active].map((piece) => {
        const lifted = drag?.piece === piece.id;
        const x = piece.x + (lifted ? drag.dx : 0);
        const y = piece.y + (lifted ? drag.dy : 0);
        return (
          <g
            key={piece.id}
            className='lk-cut-piece'
            data-lifted={lifted}
            data-selected={piece === active}
            style={{ transform: `translate(${x}px, ${y}px) rotate(${piece.angle}deg)` }}
            onPointerDown={(event) => lift(event, piece)}
          >
            <g transform={`scale(${piece.scale})`}>
              <polygon className='lk-cut-shadow' points={piece.points[2]} />
              <polygon className='lk-cut-outline' points={piece.points[2]} />
              {piece.notches.map((mark) => {
                const [cx, cy] = mark.split(',');
                return (
                  <circle
                    key={mark}
                    className='lk-cut-notch'
                    cx={cx}
                    cy={cy}
                    r={1.8 / piece.scale}
                  />
                );
              })}
            </g>
            <text className='lk-study-svg-label' y='6' textAnchor='middle'>
              {piece.number}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function PatternStudy() {
  const [search, setSearch] = useSearchParams();
  const view: View = search.get('pattern') === 'grading' ? 'grade' : 'cut';
  const [active, setActive] = useState(pieces[0]);
  const [size, setSize] = useState(2);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running || view !== 'grade') return;
    const timer = window.setTimeout(() => {
      setSize(size + 1);
      if (size === sizes.length - 2) setRunning(false);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [running, size, view]);

  function changeView(next: View) {
    if (view === next) return;
    setSearch(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === 'grade') params.set('pattern', 'grading');
        else params.delete('pattern');
        return params;
      },
      { replace: true, preventScrollReset: true },
    );
    if (next === 'grade' && !reducedMotion()) {
      setSize(0);
      setRunning(true);
    } else {
      setRunning(false);
    }
  }

  function toggleSequence() {
    if (running) {
      setRunning(false);
      return;
    }
    setSize(0);
    setRunning(true);
  }

  return (
    <figure className='lk-study' data-view={view} aria-label='Explore a shirt pattern'>
      <div className='lk-study-bar'>
        <span>
          <span className='lk-study-subject'>Shirt / </span>pattern study
        </span>
        <div className='lk-study-views' role='group' aria-label='Pattern view'>
          <Button type='button' aria-pressed={view === 'cut'} onClick={() => changeView('cut')}>
            Cut pieces
          </Button>
          <Button type='button' aria-pressed={view === 'grade'} onClick={() => changeView('grade')}>
            Grading
          </Button>
        </div>
      </div>
      <div className='lk-study-stage'>
        {view === 'cut' ? (
          <CutDrawing active={active} onSelect={setActive} />
        ) : (
          <GradeDrawing key={active.id} piece={active} size={size} />
        )}
      </div>
      <figcaption className='lk-study-caption'>
        <div className='lk-study-pieces' role='group' aria-label='Pattern piece'>
          {pieces.map((piece) => (
            <Button
              key={piece.id}
              type='button'
              aria-pressed={piece === active}
              onClick={() => setActive(piece)}
            >
              {piece.label}
            </Button>
          ))}
        </div>
        {view === 'cut' ? (
          <p>Drag a piece to inspect it.</p>
        ) : (
          <div className='lk-study-grade-controls'>
            <div className='lk-study-sizes' role='group' aria-label='Shirt size'>
              {sizes.map((label, index) => (
                <Button
                  key={label}
                  type='button'
                  aria-pressed={size === index}
                  onClick={() => {
                    setRunning(false);
                    setSize(index);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
            <Button type='button' className='lk-study-sequence' onClick={toggleSequence}>
              {running ? 'Pause' : 'Play sizes'}
            </Button>
          </div>
        )}
      </figcaption>
    </figure>
  );
}
