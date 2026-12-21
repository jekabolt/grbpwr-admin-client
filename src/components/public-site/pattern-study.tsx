import { useEffect, useRef, useState, type PointerEvent } from 'react';

import { wsSession } from 'lib/workspace/storage';
import { studies, type Study } from './pattern-studies';
import './pattern-study.css';

const board = { width: 540, height: 384 };
const studyKey = 'landing.pattern-study';

function chooseStudy() {
  let previous: string[] = [];
  try {
    previous = wsSession.getItem(studyKey)?.split(',') ?? [];
  } catch {
    // The drawing also works with browser storage disabled.
  }
  // Draw each garment once per round, avoiding a repeat across rounds.
  let pool = studies.filter(({ name }) => !previous.includes(name));
  if (!pool.length) {
    pool = studies.filter(({ name }) => name !== previous.at(-1));
    previous = [];
  }
  const study = pool[Math.floor(Math.random() * pool.length)];
  return { study, history: [...previous, study.name].join(',') };
}

type Piece = Study['pieces'][number];
type Drag = { piece: string; pointer: number; x: number; y: number; dx: number; dy: number };

function CutDrawing({ pieces }: Pick<Study, 'pieces'>) {
  const [active, setActive] = useState(pieces[0]);
  const [drag, setDrag] = useState<Drag>();
  const pointer = useRef<Drag>(undefined);
  const canvas = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = canvas.current;
    if (!svg) return;
    // Mobile browsers can apply the root SVG's pan-y even on a draggable group.
    function keepPieceDrag(event: TouchEvent) {
      if (event.target instanceof Element && event.target.closest('.lk-cut-piece')) {
        event.preventDefault();
      }
    }
    svg.addEventListener('touchstart', keepPieceDrag, { passive: false });
    return () => svg.removeEventListener('touchstart', keepPieceDrag);
  }, []);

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
    setActive(piece);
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
      ref={canvas}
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
              <path className='lk-cut-shadow' d={piece.path} />
              <path className='lk-cut-outline' d={piece.path} />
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
            <text className='lk-study-svg-label' y={piece.labelY ?? 6} textAnchor='middle'>
              {piece.number}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function PatternStudy() {
  const [{ study, history }] = useState(chooseStudy);

  useEffect(() => {
    try {
      wsSession.setItem(studyKey, history);
    } catch {
      // Storage is optional on the public page.
    }
  }, [history]);

  return (
    <figure className='lk-study' aria-label={`${study.name} pattern study`}>
      <div className='lk-study-bar'>{study.name} / pattern study</div>
      <div className='lk-study-stage'>
        <CutDrawing pieces={study.pieces} />
      </div>
      <figcaption className='lk-study-caption'>Drag a piece to inspect it.</figcaption>
    </figure>
  );
}
