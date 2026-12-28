import { fabrics } from 'components/people/patterns';
import { refreshGaze } from 'components/people/pattern-gaze';
const gestures: Record<string, string[]> = {
  laugh: ['scaleY(.75)', 'translateY(-9px) rotate(8deg)', 'scaleY(.9)', 'translateY(-3px)'],
  love: ['scale(1.19)', 'scale(.99)', 'scale(1.13)'],
  sad: ['rotate(-12deg) translateY(3px)', 'rotate(8deg)'],
  angry: ['rotate(-13deg)', 'rotate(12deg)', 'rotate(-11deg)', 'rotate(8deg)'],
  dizzy: ['rotate(-24deg)', 'rotate(22deg)', 'rotate(-12deg)'],
  surprise: ['scale(.79)', 'translateY(-8px) scale(1.18)'],
  skeptical: ['rotate(14deg)', 'rotate(12deg)'],
  fire: ['scale(.9,1.22) skewX(-5deg)', 'scale(1.1,.98) skewX(9deg)', 'scale(.93,1.14)'],
  seen: ['scale(1.15,.42)', 'scale(1.15,1.16)'],
  please: ['translateY(-5px)', 'translateY(1px)', 'translateY(-4px)'],
  ok: ['rotate(14deg) scale(1.08)', 'rotate(-9deg)'],
  'thumbs-up': ['translateY(-9px) rotate(-10deg)', 'translateY(-3px) rotate(5deg)'],
  'thumbs-down': ['translateY(7px) rotate(9deg)', 'translateY(1px) rotate(-4deg)'],
  star: ['rotate(40deg) scale(1.12)', 'rotate(-13deg)'],
  question: ['rotate(16deg)', 'rotate(13deg)', 'rotate(-8deg)'],
};

export function hoverSticker(button: HTMLButtonElement, id: string) {
  const art = button.querySelector('svg');
  if (!art || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const seq = gestures[id] ?? ['translateY(-6px) scale(1.12)', 'rotate(-8deg)'];
  art.getAnimations().forEach((a) => a.cancel());
  art.animate(
    [
      { transform: 'none' },
      ...seq.map((transform) => ({ transform })),
      { transform: 'translateY(-4px) scale(1.13) rotate(-4deg)' },
    ],
    { duration: 430, easing: 'ease-out' },
  );
}

// Each sticker swaps its front and back at the edge-on frame. Keep the two
// drawings mounted only for the duration of a shuffle.
export function animateShuffle(
  menu: HTMLElement,
  trigger: HTMLButtonElement | null,
  finish: () => void,
) {
  const mix = menu.querySelector<HTMLButtonElement>('.sticker-shuffle')!;
  const animations: Animation[] = [];
  const play = (el: Element, frames: Keyframe[], duration = 740) => {
    const a = el.animate(frames, { duration, fill: 'both' });
    animations.push(a);
    return a;
  };
  const hub = mix.getBoundingClientRect();
  const pitch = hub.width;
  const x = hub.x + hub.width / 2,
    y = hub.y + hub.height / 2;
  const direction = Math.random() < 0.5 ? 1 : -1;
  const easeOut = 'cubic-bezier(.16,.76,.16,1)',
    easeIn = 'cubic-bezier(.52,0,.81,.56)';
  const tiles = Array.from(menu.querySelectorAll<HTMLButtonElement>('[data-sticker]'), (btn) => {
    const rect = btn.getBoundingClientRect();
    return { btn, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  for (const t of tiles) {
    const before = t.btn.querySelector('.sticker-former')!;
    const after = t.btn.querySelector('svg')!;
    after.getAnimations().forEach((a) => a.cancel());
    const dx = x - t.x,
      dy = y - t.y,
      dist = Math.max(1, Math.hypot(dx, dy));
    const a = (Math.atan2(-dy, -dx) * direction + Math.PI) / (2 * Math.PI);
    const wait = 0.015 + a * 0.1;
    const flip = 0.365 + a * 0.105;
    const landing = 0.794 + a * 0.107;
    const spin = direction * (20 + 12 * Math.sin(a * 19));
    const transform = (q: number, bend: number, r: number, scale: number, tilt: number) =>
      'perspective(420px) translate(' +
      (q * dx - ((bend * dy) / dist) * direction) +
      'px,' +
      (q * dy + ((bend * dx) / dist) * direction) +
      'px) rotate(' +
      r +
      'deg) rotateY(' +
      tilt +
      'deg) scale(' +
      scale +
      ')';
    play(before, [
      { opacity: 1, offset: 0 },
      { opacity: 1, offset: flip - 0.003 },
      { opacity: 0, offset: flip },
      { opacity: 0 },
    ]);
    play(after, [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: flip },
      { opacity: 1, offset: flip + 0.003 },
      { opacity: 1 },
    ]);
    play(t.btn, [
      { transform: 'none', offset: 0 },
      { transform: transform(0, 0, 0, 1, 0), offset: wait, easing: easeOut },
      {
        transform: transform(-0.035, 0, -spin * 0.38, 1.05, 0),
        offset: wait + 0.095,
        easing: easeIn,
      },
      { transform: transform(0.57, 18, spin * 0.54, 0.76, 32), offset: flip - 0.09 },
      { transform: transform(0.9, 5, spin, 0.34, 90), offset: flip },
      {
        transform: transform(0.84, -8, -spin, 0.47, -74),
        offset: flip + 0.085,
        easing: 'cubic-bezier(.14,.55,.3,1)',
      },
      { transform: transform(-0.028, -2, spin * 0.19, 1.1, 0), offset: landing, easing: easeOut },
      { transform: transform(0, 0, 0, 1, 0), offset: 1 },
    ]);
  }

  const flash = document.createElement('div');
  flash.className = 'sticker-flash';
  flash.setAttribute('aria-hidden', 'true');
  menu.appendChild(flash);
  for (let i = 0; i < 16; i++) {
    const theta = ((i + 0.5) * Math.PI) / 8;
    const len = pitch * (i % 2 === 0 ? 1.18 : 1.75);
    const star = document.createElement('i');
    flash.appendChild(star);
    star.style.background = fabrics[i % fabrics.length];
    const move = (q: number, scale: number) =>
      'translate(' +
      Math.cos(theta) * len * q +
      'px,' +
      Math.sin(theta) * len * q +
      'px) rotate(' +
      (i * 29 + q * 65) +
      'deg) scale(' +
      scale +
      ')';
    play(star, [
      { transform: move(0.1, 0), opacity: 0, offset: 0 },
      { transform: move(0.15, 0.16), opacity: 0, offset: 0.36 + 0.02 * (i % 4), easing: easeOut },
      { transform: move(0.73, i % 2 ? 1 : 0.76), opacity: 1, offset: 0.59, easing: easeOut },
      { transform: move(1, 0.12), opacity: 0, offset: 0.93 },
      { opacity: 0 },
    ]);
  }
  play(mix, [
    { transform: 'scale(1)' },
    { transform: 'scale(.82)', offset: 0.24, easing: easeOut },
    { transform: 'scale(1.17)', offset: 0.47, easing: easeOut },
    { transform: 'scale(.97)', offset: 0.74 },
    { transform: 'none' },
  ]);
  play(mix.firstElementChild!, [
    { transform: 'rotate(0)', easing: 'cubic-bezier(.5,0,.17,1)' },
    { transform: 'rotate(' + direction * 360 + 'deg)' },
  ]);

  if (trigger?.firstElementChild)
    play(
      trigger.firstElementChild,
      [
        { transform: 'scale(.84) rotate(-8deg)' },
        { transform: 'scale(1.1) rotate(6deg)' },
        { transform: 'none' },
      ],
      410,
    );
  animations[0].onfinish = finish;
  return {
    speedUp: () => animations.forEach((a) => a.updatePlaybackRate(2.35)),
    cancel: () => {
      animations[0].onfinish = null;
      animations.forEach((a) => a.cancel());
      flash.remove();
      refreshGaze();
    },
  };
}
