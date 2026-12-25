import { dragIntent, type DragIntent } from './drag-intent';
import { useCanvasGrab } from './use-canvas-grab';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { profiles, type Profile } from './mannequin-profiles';
import { MannequinDrawing } from './mannequin-drawing';
import { wsSession } from 'lib/workspace/storage';
import { shortShirt, studies, type Study } from './pattern-studies';
import './pattern-study.css';

const board = { width: 540, height: 384 };
const mannequin = { name: 'Mannequin' } as const;
const variants: (Study | typeof mannequin)[] = [...studies, mannequin];
const studyKey = 'landing.pattern-study';
const modelKey = 'landing.model-study';

function draw<T extends { name: string }>(items: readonly T[], key: string) {
  let previous: string[] = [];
  try {
    previous = wsSession.getItem(key)?.split(',') ?? [];
  } catch {
    // The drawing also works with browser storage disabled.
  }
  // Draw each study once per round, avoiding a repeat across rounds.
  let pool = items.filter(({ name }) => !previous.includes(name));
  if (!pool.length) {
    pool = items.filter(({ name }) => name !== previous.at(-1));
    previous = [];
  }
  const study = pool[Math.floor(Math.random() * pool.length)];
  return { study, history: [...previous, study.name].join(',') };
}

type Piece = Study['pieces'][number];
type Drag = {
  intent: DragIntent;
  piece: Piece;
  pointer: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
};

export function StudyGrid() {
  return (
    <>
      <path className='lk-study-gridline' d='M32 40H508V344H32ZM32 192H508M270 40V344' />
      <path className='lk-study-register' d='M23 40H41M32 31V49M499 344H517M508 335V353' />
    </>
  );
}

function CutDrawing({ pieces }: Pick<Study, 'pieces'>) {
  const [active, setActive] = useState(pieces[0]);
  const [drag, setDrag] = useState<Drag>();
  const pointer = useRef<Drag>(undefined);
  const boardRef = useRef<SVGSVGElement>(null);
  useCanvasGrab(boardRef, pointer);

  function xy(svg: SVGSVGElement, clientX: number, clientY: number) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return new DOMPoint();
    return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  }

  function lift(event: PointerEvent<SVGGElement>, piece: Piece) {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || !event.isPrimary || event.button !== 0) return;
    // WebKit can start selecting page text once the pointer leaves the SVG.
    if (event.pointerType !== 'touch') event.preventDefault();
    const point = xy(svg, event.clientX, event.clientY);
    pointer.current = {
      intent: dragIntent(event, true),
      piece,
      pointer: event.pointerId,
      x: point.x,
      y: point.y,
      dx: 0,
      dy: 0,
    };
    if (event.pointerType !== 'touch') {
      setDrag(pointer.current);
      setActive(piece);
    }
    svg.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = pointer.current;
    if (!current || current.pointer !== event.pointerId || current.intent(event) !== 'drag') return;
    if (active !== current.piece) setActive(current.piece);
    const point = xy(event.currentTarget, event.clientX, event.clientY);
    const dx = Math.max(-68, Math.min(68, point.x - current.x));
    const dy = Math.max(-64, Math.min(64, point.y - current.y));
    setDrag({ ...current, dx, dy });
  }

  function drop(event: PointerEvent<SVGSVGElement>) {
    const current = pointer.current;
    if (current?.pointer !== event.pointerId) return;
    if (event.type === 'pointerup' && current.intent(event) === 'pending') setActive(current.piece);
    pointer.current = undefined;
    setDrag(undefined);
  }

  return (
    <svg
      ref={boardRef}
      className='lk-study-canvas lk-cut-canvas'
      viewBox={`0 0 ${board.width} ${board.height}`}
      aria-hidden='true'
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
    >
      <StudyGrid />
      {[...pieces.filter((piece) => piece !== active), active].map((piece) => {
        const lifted = drag?.piece === piece;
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

function chooseStudy() {
  const preview = new URLSearchParams(location.search).get('study') === 'mannequin';
  const selection = preview ? { study: mannequin, history: undefined } : draw(variants, studyKey);
  const pattern = 'pieces' in selection.study ? selection.study : undefined;
  const model = pattern ? undefined : draw<Profile>(profiles, modelKey);
  return { pattern, model, history: selection.history };
}

export function PatternStudy({ shirtOnly = false }: { shirtOnly?: boolean }) {
  const [{ pattern, model, history }] = useState(() =>
    shirtOnly ? { pattern: shortShirt, model: undefined, history: undefined } : chooseStudy(),
  );
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  const garment = pattern ?? studies[0];
  const profile = failed ? undefined : model?.study;
  const title = profile
    ? `Fit model / ${profile.heightMm / 10} cm`
    : `${garment.name} / pattern study`;

  useEffect(() => {
    try {
      if (history) wsSession.setItem(studyKey, history);
      if (model) wsSession.setItem(modelKey, model.history);
    } catch {
      // Storage is optional on the public page.
    }
  }, [history, model]);

  return (
    <figure className='lk-study' aria-label={title}>
      <div className='lk-study-bar'>{title}</div>
      <div className='lk-study-stage'>
        {profile ? (
          <>
            <svg className='lk-study-canvas' viewBox='0 0 540 384' aria-hidden='true'>
              <StudyGrid />
            </svg>
            <MannequinDrawing profile={profile} onFailure={fallback} />
          </>
        ) : (
          <CutDrawing pieces={garment.pieces} />
        )}
      </div>
      <figcaption className='lk-study-caption'>
        {profile ? 'Drag to rotate. Tap a line to measure.' : 'Drag a piece to inspect it.'}
      </figcaption>
    </figure>
  );
}
