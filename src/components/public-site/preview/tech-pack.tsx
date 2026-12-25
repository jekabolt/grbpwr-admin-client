import { useState } from 'react';
import { Button } from 'ui';
import steps from './tech-pack-1.webp';
import assembly from './tech-pack-2.webp';
import pieces from './tech-pack-3.webp';
import { useBoardDrag } from './use-board-drag';
import './tech-pack.css';

const pages = [
  { src: assembly, name: 'Assembly order' },
  { src: pieces, name: 'Cut pieces' },
  { src: steps, name: 'Illustrated sewing steps' },
];

export function TechPack() {
  const [order, setOrder] = useState(() => pages.map((_, index) => index));
  function raise(index: number) {
    setOrder((stack) =>
      stack.at(-1) === index ? stack : [...stack.filter((i) => i !== index), index],
    );
  }
  const bind = useBoardDrag(raise);
  return (
    <section className='lp-chapter' id='tech-pack' aria-labelledby='pack-heading'>
      <figure className='lk-study-stage lp-pack-sheets' aria-label='Production tech pack PDF'>
        {pages.map(({ src, name }, index) => {
          const drag = bind(index);
          return (
            <Button
              key={src}
              {...drag}
              style={{ ...drag.style, zIndex: order.indexOf(index) }}
              aria-label={name + ' — bring to front'}
              aria-pressed={order.at(-1) === index}
              onClick={() => raise(index)}
            >
              <img src={src} loading='lazy' draggable={false} alt='' />
            </Button>
          );
        })}
      </figure>
      <div className='lp-copy'>
        <h2 id='pack-heading'>What the factory gets.</h2>
        <p>
          Export one PDF with materials, graded measurements, cut pieces and illustrated sewing
          instructions.
        </p>
      </div>
    </section>
  );
}
