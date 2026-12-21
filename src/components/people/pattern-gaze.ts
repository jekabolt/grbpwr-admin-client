// One shared pointer and at most one update per frame, even in a long people list.
const visible = new Set<SVGGElement>();
let observer: IntersectionObserver | undefined;
let mounted = 0;
const moving = new Set<Animation>();
let listeners: AbortController | undefined;
let pointer: DOMPoint | undefined;
let releaseTimer: number | undefined;
let frame = 0;

function update() {
  frame = 0;
  // Read the resting eye centres before writing styles. The inverse matrix
  // accounts for the piece's tilt, SVG scaling and letterboxing in the sampler.
  const positions = [];
  for (const face of visible) {
    const matrix = face.getScreenCTM();
    if (!matrix || matrix.a * matrix.d === matrix.b * matrix.c) continue;
    const point = pointer?.matrixTransform(matrix.inverse());
    const x = point?.x ?? 0;
    const y = point?.y ?? 0;
    const distance = Math.max(21, Math.hypot(x, y));
    positions.push({ face, x: x / distance, y: y / distance });
  }
  for (const { face, x, y } of positions) {
    face.style.setProperty('--look-x', `${x * 4.1}px`);
    face.style.setProperty('--look-y', `${y * 3.2}px`);
  }
  if (moving.size) refreshGaze();
}

// The menu and profile can move under a stationary pointer. Ignore the SVG's
// own pupil transitions so they never start another tracking loop.
function transition({ target, propertyName }: TransitionEvent) {
  if (propertyName !== 'transform' && propertyName !== 'height') return;
  if (!(target instanceof HTMLElement) || !target.querySelector('.pattern-face')) return;
  for (const animation of target.getAnimations()) {
    if ('transitionProperty' in animation && animation.transitionProperty === propertyName) {
      moving.add(animation);
      const done = () => {
        moving.delete(animation);
        refreshGaze();
      };
      void animation.finished.then(done, done);
    }
  }
  refreshGaze();
}

function move(event: PointerEvent) {
  if (event.pointerType === 'touch' && !event.isPrimary) return;
  clearTimeout(releaseTimer);
  pointer = new DOMPoint(event.clientX, event.clientY);
  refreshGaze();
}

// A tap ends with pointerleave. Keep its target briefly so the glance is visible.
function release(event: PointerEvent) {
  if (event.pointerType === 'touch' && event.isPrimary) {
    clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(rest, 700);
  }
}

function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch') rest();
}

export function refreshGaze() {
  if (pointer && !frame) frame = requestAnimationFrame(update);
}

function rest() {
  clearTimeout(releaseTimer);
  pointer = undefined;
  if (!frame) frame = requestAnimationFrame(update);
}

export function followPointer(face: SVGGElement | null) {
  if (!face) return;
  if (mounted++ === 0) {
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const face = entry.target as SVGGElement;
          if (entry.isIntersecting) visible.add(face);
          else visible.delete(face);
        }
        if (!frame) frame = requestAnimationFrame(update);
      });
    }
    listeners = new AbortController();
    const { signal } = listeners;
    const capture = { signal, capture: true, passive: true };
    window.addEventListener('scroll', refreshGaze, capture);
    window.addEventListener('resize', refreshGaze, { signal });
    window.addEventListener('pointermove', move, capture);
    window.addEventListener('pointerdown', move, capture);
    window.addEventListener('pointerup', release, capture);
    window.addEventListener('pointercancel', rest, capture);
    window.addEventListener('transitionrun', transition, capture);
    document.documentElement.addEventListener('pointerleave', leave, { signal });
    window.addEventListener('blur', rest, { signal });
  }
  if (observer) observer.observe(face);
  else visible.add(face);
  refreshGaze();
  return () => {
    observer?.unobserve(face);
    visible.delete(face);
    if (--mounted === 0) {
      observer?.disconnect();
      observer = undefined;
      listeners?.abort();
      listeners = undefined;
      clearTimeout(releaseTimer);
      moving.clear();
      cancelAnimationFrame(frame);
      pointer = undefined;
      frame = 0;
    }
  };
}
