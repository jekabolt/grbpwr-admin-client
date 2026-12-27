import { fabrics } from 'components/people/patterns';

// Pointer capture belongs to the canvas. Animate only the artwork so the
// selection, hit area and saved geometry stay fixed, even under rotation.
const taps = new WeakMap<SVGGElement, { at: number; count: number }>();

export function reactToStamp(art: SVGGElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const now = performance.now();
  const last = taps.get(art);
  const count = last && now - last.at < 650 ? (last.count % 3) + 1 : 1;
  taps.set(art, { at: now, count });
  const spin = count === 3;
  const tilt = count === 1 ? -9 : 14;
  for (const animation of art.getAnimations()) animation.cancel();
  art.animate(
    [
      { transform: 'translateY(0) rotate(0deg) scale(1)' },
      { transform: 'translateY(9%) rotate(0deg) scale(1.13, .8)', offset: 0.16 },
      {
        transform: `translateY(${-14 * count}%) rotate(${spin ? 180 : tilt}deg) scale(1.06, 1.15)`,
        offset: 0.48,
      },
      {
        transform: `translateY(4%) rotate(${spin ? 360 : 0}deg) scale(1.06, .94)`,
        offset: 0.82,
      },
      { transform: `translateY(0) rotate(${spin ? 360 : 0}deg) scale(1)` },
    ],
    { duration: spin ? 540 : 260 + 55 * count, easing: 'ease-in-out' },
  );
  if (spin) sparkle(art);
}

function sparkle(art: SVGGElement) {
  const size = Number(art.dataset.stampArt);
  const ns = 'http://www.w3.org/2000/svg';
  const burst = document.createElementNS(ns, 'g');
  const stars = document.createElementNS(ns, 'g');
  burst.append(stars);
  burst.setAttribute('transform', `translate(${size / 2} ${size / 2}) scale(${size / 100})`);
  burst.setAttribute('aria-hidden', 'true');
  burst.setAttribute('pointer-events', 'none');
  art.after(burst);
  for (let i = 0; i < 8; i++) {
    const star = document.createElementNS(ns, 'path');
    star.setAttribute('d', 'M0 -13Q2 -2 11 0Q2 2 0 13Q-2 2 -11 0Q-2 -2 0 -13Z');
    star.setAttribute('fill', fabrics[i % fabrics.length]);
    star.setAttribute('transform', `rotate(${i * 45 + 15}) translate(0 ${i % 2 ? -84 : -105})`);
    stars.append(star);
  }
  const animation = stars.animate(
    [
      { transform: 'scale(.32) rotate(-18deg)', opacity: 0 },
      { transform: 'scale(.78) rotate(-4deg)', opacity: 1, offset: 0.4 },
      { transform: 'scale(1) rotate(6deg)', opacity: 0 },
    ],
    { duration: 520, easing: 'ease-out' },
  );
  animation.onfinish = animation.oncancel = () => burst.remove();
}
