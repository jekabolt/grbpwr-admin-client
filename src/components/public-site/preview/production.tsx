import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Amount } from './controls';
import { FabricMarker } from './fabric-marker';
import './costing.css';

const numbers = new Intl.NumberFormat('en-GB');
const euros = (amount: number) => '€' + numbers.format(amount);
const metresPerShirt = 1.5;
const poplinPerMetre = 8;
const sewingAndTrims = 14;
const perShirt = metresPerShirt * poplinPerMetre + sewingAndTrims;
const sampleBatch = 100;

function useRollIntro() {
  const roll = useRef<HTMLDivElement>(null);
  const [params] = useSearchParams();
  const [extraShirts] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 6 : 20,
  );
  const [remaining, setRemaining] = useState<number>(
    params.get('preview') === 'still' ? 0 : extraShirts,
  );
  const [manual, setManual] = useState<number>();
  const playing = manual === undefined && remaining > 0;
  useEffect(() => {
    if (!playing || !roll.current) return;
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.45) return;
        observer.disconnect();
        const start = performance.now() + 180;
        function advance(now: number) {
          const t = Math.max(0, Math.min(1, (now - start) / 1350));
          setRemaining(extraShirts * (1 - t * t * (3 - 2 * t)));
          if (t < 1) frame = requestAnimationFrame(advance);
        }
        frame = requestAnimationFrame(advance);
      },
      { threshold: 0.45 },
    );
    observer.observe(roll.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [playing, extraShirts]);
  // Keep the exact fabric position on takeover, even between two shirt counts.
  const quantity = manual ?? Math.round(sampleBatch - remaining);
  return { roll, quantity, setManual, playing, remaining };
}

export function Costing() {
  const { roll, quantity, setManual, playing, remaining } = useRollIntro();
  return (
    <section
      className='lp-chapter lp-cost'
      id='costing'
      aria-labelledby='cost-heading'
      onPointerDownCapture={(e) => {
        if (
          playing &&
          e.isPrimary &&
          e.button === 0 &&
          (e.target as Element).closest('button, [role="spinbutton"]')
        )
          setManual(quantity);
      }}
    >
      <div className='lp-copy'>
        <h2 id='cost-heading'>What will the batch cost?</h2>
        <p>
          One SH–01 shirt takes {metresPerShirt} m of poplin. Pull the fabric left to add shirts, or
          roll it back to make fewer.
        </p>
        <div className='lp-batch'>
          <div className='lp-shirts'>
            Shirts
            <Amount value={quantity} onChange={setManual} />
          </div>
          <div className='lp-estimate' aria-live={playing ? 'off' : 'polite'} aria-atomic='true'>
            <div>
              Fabric needed
              <strong>{numbers.format(quantity * metresPerShirt) + ' m'}</strong>
            </div>
            <div>
              Batch cost
              <strong>{euros(quantity * perShirt)}</strong>
            </div>
          </div>
        </div>
        <small>
          {euros(perShirt)} per shirt includes poplin at {euros(poplinPerMetre)}/m and{' '}
          {euros(sewingAndTrims)} for sewing and trims.
        </small>
      </div>
      <FabricMarker ref={roll} remaining={remaining} value={quantity} onChange={setManual} />
    </section>
  );
}
