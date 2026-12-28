// One shared gaze target and at most one update per frame, even in a long people list.
const visible = new Set<SVGGElement>();
let observer: IntersectionObserver | undefined;
let mounted = 0;
const moving = new Set<Animation>();
let listeners: AbortController | undefined;
let pointer: DOMPoint | undefined;
let touch = false;
let releaseTimer: number | undefined;
let frame = 0;

// A touch ends long before typing does. Read the field again each frame so
// scrolling or opening the keyboard never leaves the eyes on the old tap.
function fieldTarget() {
  const field = document.activeElement;
  if (!touch || !(field instanceof HTMLElement) || !document.hasFocus()) return;
  if (
    !field.isContentEditable &&
    !field.matches(
      'textarea, select, [role="textbox"], input:not([type="file"], [type="hidden"], [type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="image"], [type="range"], [type="color"])',
    )
  )
    return;
  const rect = field.getBoundingClientRect();
  if (rect.width && rect.height)
    return new DOMPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function update() {
  frame = 0;
  // Read the eye centres before writing styles. The inverse matrix
  // accounts for the piece's tilt, SVG scaling and letterboxing in the sampler.
  const positions = [];
  const cursor = touch ? undefined : pointer;
  const target = fieldTarget() ?? pointer;
  for (const face of visible) {
    const matrix = face.getScreenCTM();
    if (!matrix || matrix.a * matrix.d === matrix.b * matrix.c) continue;
    const point = target?.matrixTransform(matrix.inverse());
    const x = point?.x ?? 0;
    const y = point?.y ?? 0;
    const distance = Math.max(21, Math.hypot(x, y));
    // A wider response than the pupils keeps the body steady near the eyes.
    // Use screen axes so even a tilted piece leans towards the pointer.
    const dx = cursor ? cursor.x - matrix.e : 0;
    const dy = cursor ? cursor.y - matrix.f : 0;
    const reach = Math.hypot(dx, dy, 140);
    positions.push({ face, x: x / distance, y: y / distance, lean: dx / reach, lift: dy / reach });
  }
  for (const { face, x, y, lean, lift } of positions) {
    const svg = face.ownerSVGElement!;
    svg.style.setProperty('--lean', String(lean));
    svg.style.setProperty('--lift', String(lift));
    face.style.setProperty('--look-x', `${x * 4.1}px`);
    face.style.setProperty('--look-y', `${y * 3.2}px`);
  }
  if (moving.size) refreshGaze();
}

// The menu and profile can move under a stationary pointer. Ignore the SVG's
// own body and pupil transitions so they never start another tracking loop.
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

function dragging(event: MouseEvent) {
  // Dense interactive surfaces still react to taps and hover. While drawing
  // or panning, avoid reading every sticker's screen transform on each sample.
  return (
    event.buttons !== 0 &&
    event.target instanceof Element &&
    !!event.target.closest('[data-pause-gaze-on-drag]')
  );
}

// Safari can send mouse movement without a corresponding pointermove.
// Ignore duplicate coordinates and compatibility mouse events after a tap.
function mouseMove(event: MouseEvent) {
  if (dragging(event)) return;
  if (touch || (pointer?.x === event.clientX && pointer.y === event.clientY)) return;
  pointer = new DOMPoint(event.clientX, event.clientY);
  refreshGaze();
}

function move(event: PointerEvent) {
  if (event.pointerType === 'touch' && !event.isPrimary) return;
  if (event.type === 'pointermove' && dragging(event)) return;
  clearTimeout(releaseTimer);
  touch = event.pointerType === 'touch';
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
  if ((pointer || touch) && !frame) frame = requestAnimationFrame(update);
}

function rest() {
  clearTimeout(releaseTimer);
  pointer = undefined;
  if (!frame) frame = requestAnimationFrame(update);
}

// A single interactive illustration should track immediately, even when WebKit
// hasn't reported an intersection for the transformed SVG group.
export function followWhileMounted(face: SVGGElement | null) {
  return followPointer(face, true);
}

export function followPointer(face: SVGGElement | null, always = false) {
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
    touch = window.matchMedia('(pointer: coarse)').matches;
    listeners = new AbortController();
    const { signal } = listeners;
    const capture = { signal, capture: true, passive: true };
    window.addEventListener('focusin', refreshGaze, capture);
    window.addEventListener('focusout', refreshGaze, capture);
    window.addEventListener('focus', refreshGaze, { signal });
    window.visualViewport?.addEventListener('resize', refreshGaze, { signal });
    window.visualViewport?.addEventListener('scroll', refreshGaze, { signal });
    window.addEventListener('scroll', refreshGaze, capture);
    window.addEventListener('resize', refreshGaze, { signal });
    window.addEventListener('pointermove', move, capture);
    window.addEventListener('mousemove', mouseMove, capture);
    window.addEventListener('pointerdown', move, capture);
    window.addEventListener('pointerup', release, capture);
    window.addEventListener('pointercancel', rest, capture);
    window.addEventListener('transitionrun', transition, capture);
    document.documentElement.addEventListener('pointerleave', leave, { signal });
    window.addEventListener('blur', rest, { signal });
  }
  if (observer && !always) observer.observe(face);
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
