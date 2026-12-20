import { useEffect, useState } from 'react';

import { HATCH, Tile, Tiles } from 'ui';

// The storefront's catalog loading, borrowed: hatched pictures and captions that keep
// scrambling into a new random file name and size until the real list lands.
const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const WORDS = ['image', 'pattern', 'sketch', 'note', 'lookbook', 'fitting', 'fabric', 'scan'];
const EXTS = ['jpg', 'png', 'dxf', 'pdf', 'md', 'mp4'];
const STEP_MS = 40;
const STEPS = 10;
const WORD_MS = 1200;

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const phrase = () => `${pick(WORDS)}.${pick(EXTS)}`;
const size = () => `${(Math.random() * 9 + 0.5).toFixed(1)} ${pick(['kb', 'mb'])}`;

function useScramble(make: () => string) {
  const [target, setTarget] = useState(make);
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setTarget(make()), WORD_MS);
    return () => window.clearInterval(id);
  }, [make]);
  useEffect(() => {
    let step = 0;
    const id = window.setInterval(() => {
      step += 1;
      const p = step / STEPS;
      setShown(
        step >= STEPS
          ? target
          : target.replace(/[^ .]/g, (c) =>
              Math.random() < p ? c : CHARS[Math.floor(Math.random() * CHARS.length)],
            ),
      );
      if (step >= STEPS) window.clearInterval(id);
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [target]);
  return shown;
}

function LoadingFile() {
  const name = useScramble(phrase);
  const sub = useScramble(size);
  return (
    <Tile
      lowercase
      media={<div aria-hidden style={{ background: HATCH }} className='aspect-square w-full' />}
      name={<span className='block truncate tabular-nums'>{name}</span>}
      sub={<span className='tabular-nums'>{sub}</span>}
    />
  );
}

export function LoadingTiles({ min, count = 12 }: { min: number; count?: number }) {
  return (
    <div aria-busy='true' aria-label='loading'>
      <Tiles min={min}>
        {Array.from({ length: count }, (_, i) => (
          <LoadingFile key={i} />
        ))}
      </Tiles>
    </div>
  );
}
