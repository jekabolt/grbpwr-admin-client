import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { monster } from 'components/people/monsters';
import { PatternFace } from 'components/people/pattern-face';
import { useBoardDrag } from './use-board-drag';
import block from './block.svg';
import sketch from './sketch.webp';
import sample from './sample-01.webp';

const references = [
  { item: 'sketch', name: 'Pencil sketch of the short-sleeve shirt', src: sketch },
  { item: 'look', name: 'Short-sleeve poplin shirt reference', src: sample },
  { item: 'swatch', name: 'Colour swatches', src: null },
  { item: 'graphic', name: 'Print artwork', src: block },
];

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
  const board = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!board.current || !previewMotion || started) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.3) return;
        setStarted(true);
        observer.disconnect();
      },
      { threshold: 0.3 },
    );
    observer.observe(board.current);
    return () => observer.disconnect();
  }, [previewMotion, started]);

  const [active, select] = useState(-1);
  const bind = useBoardDrag(select);
  return (
    <section className='lp-chapter lp-mood' id='moodboard' aria-labelledby='moodboard-heading'>
      <div
        ref={board}
        className='lp-board lk-study-stage'
        data-preview-motion={previewMotion}
        data-started={started}
      >
        {references.map(({ item, name, src }, index) => (
          <div
            key={item}
            className={'lp-reference lp-' + item}
            data-front={active === index || undefined}
            role='group'
            aria-label={name}
            tabIndex={0}
            {...bind(index)}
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
