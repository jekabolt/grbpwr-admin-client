import { useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { monster } from 'components/people/monsters';
import { PatternFace } from 'components/people/pattern-face';
import block from './block.svg';
import flat from './flat.webp';
import sample from './sample-01.webp';

const references = [
  { item: 'sketch', name: 'Technical flat', src: flat },
  { item: 'look', name: 'Poplin shirt reference', src: sample },
  { item: 'swatch', name: 'Colour swatches', src: null },
  { item: 'graphic', name: 'Print artwork', src: block },
];

type Point = { x: number; y: number };
type Drag = Point & { pointer: number; place: (x: number, y: number) => Point };

// Measure the rotated corners once per gesture. Store the result in board
// units so the layout follows the board when the viewport changes.
function placement(node: HTMLDivElement) {
  const board = node.parentElement!.getBoundingClientRect();
  const item = node.getBoundingClientRect();
  // Take over the live position, even halfway through a collaborator's drag.
  const [x, y = 0] = getComputedStyle(node).translate.split(' ').map(parseFloat);
  const edge = Math.min(board.width * 0.035, 36);
  const vertical = Math.min(edge, item.height / 4);
  const left = board.left - edge - item.left;
  const right = board.right + edge - item.right;
  const top = board.top - vertical - item.top;
  const bottom = board.bottom + vertical - item.bottom;
  return (dx: number, dy: number) => ({
    x: (100 * (x + Math.max(left, Math.min(right, dx)))) / board.width,
    y: (100 * (y + Math.max(top, Math.min(bottom, dy)))) / board.height,
  });
}

const faces = { Mia: monster(260), Alex: monster(539) };

function Collaborator({ name }: { name: keyof typeof faces }) {
  return (
    <span className={name === 'Alex' ? 'lp-cursor lp-second' : 'lp-cursor'} tabIndex={0}>
      {name}
      <span className='lp-monster' aria-hidden>
        <PatternFace {...faces[name]} size={60} />
      </span>
    </span>
  );
}

export function Moodboard() {
  const [params] = useSearchParams();
  const previewMotion = params.get('preview') !== 'still';
  const [offsets, setOffsets] = useState<Record<number, Point>>({});
  const [active, select] = useState(-1);
  const drag = useRef<Drag | null>(null);
  function shift(index: number, point: Point) {
    setOffsets((prev) => ({ ...prev, [index]: point }));
  }
  function lift(e: PointerEvent<HTMLDivElement>, index: number) {
    if (e.button !== 0 || !e.isPrimary) return;
    const node = e.currentTarget;
    const place = placement(node);
    shift(index, place(0, 0));
    node.setPointerCapture(e.pointerId);
    select(index);
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, place };
  }
  function move(e: PointerEvent, index: number) {
    const d = drag.current;
    if (d?.pointer === e.pointerId) shift(index, d.place(e.clientX - d.x, e.clientY - d.y));
  }
  function nudge(e: KeyboardEvent<HTMLDivElement>, index: number) {
    const positions: Record<string, [number, number]> = {
      ArrowLeft: [-8, 0],
      ArrowRight: [8, 0],
      ArrowUp: [0, -8],
      ArrowDown: [0, 8],
      Home: [0, 0],
    };
    const point = positions[e.key];
    if (!point) return;
    e.preventDefault();
    select(index);
    shift(index, e.key === 'Home' ? { x: 0, y: 0 } : placement(e.currentTarget)(...point));
  }
  return (
    <section className='lp-chapter lp-mood' id='moodboard' aria-labelledby='moodboard-heading'>
      <div className='lp-board lk-study-stage' data-preview-motion={previewMotion}>
        {references.map(({ item, name, src }, index) => (
          <div
            key={item}
            className={'lp-reference lp-' + item}
            data-front={active === index || undefined}
            role='group'
            aria-label={name}
            tabIndex={0}
            style={{
              translate: offsets[index]
                ? offsets[index].x + 'cqw ' + offsets[index].y + 'cqh'
                : '0px',
              animation: offsets[index] ? 'none' : undefined,
            }}
            onPointerDown={(e) => lift(e, index)}
            onPointerMove={(e) => move(e, index)}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onKeyDown={(e) => nudge(e, index)}
          >
            {src ? (
              <img draggable={false} src={src} alt={name} loading='lazy' />
            ) : (
              <>
                <i />
                <i />
                <i />
              </>
            )}
          </div>
        ))}
        <Collaborator name='Mia' />
        <Collaborator name='Alex' />
        <span className='lp-board-label'>SH–01 / Shared moodboard</span>
      </div>
      <div className='lp-copy'>
        <h2 id='moodboard-heading'>Start with a shared moodboard.</h2>
        <p>
          Bring sketches, fabric swatches and reference photos onto one canvas. Move them around
          together until the team agrees on the cut, colour and print.
        </p>
      </div>
    </section>
  );
}
