// One pointer listener and at most one frame per move, even in a long people list.
const visible = new Set<SVGGElement>();
let observer: IntersectionObserver | undefined;
let mounted = 0;
let pointer: PointerEvent | undefined;
let frame = 0;

function update() {
  frame = 0;
  // Read the resting eye centres before writing styles. The inverse matrix
  // accounts for the piece's tilt, SVG scaling and letterboxing in the sampler.
  const positions = [];
  const cursor = pointer && new DOMPoint(pointer.clientX, pointer.clientY);
  for (const face of visible) {
    const matrix = face.getScreenCTM();
    if (!matrix || matrix.a * matrix.d === matrix.b * matrix.c) continue;
    const point = cursor?.matrixTransform(matrix.inverse());
    const x = point?.x ?? 0;
    const y = point?.y ?? 0;
    const distance = Math.max(26, Math.hypot(x, y));
    positions.push({ face, x: x / distance, y: y / distance });
  }
  for (const { face, x, y } of positions) {
    face.style.setProperty('--look-x', `${x * 4.1}px`);
    face.style.setProperty('--look-y', `${y * 3.2}px`);
  }
}

function move(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  pointer = event;
  refresh();
}

function refresh() {
  if (pointer && !frame) frame = requestAnimationFrame(update);
}

function rest() {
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
    window.addEventListener('scroll', refresh, true);
    window.addEventListener('resize', refresh);
    window.addEventListener('pointermove', move, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', rest);
    window.addEventListener('blur', rest);
  }
  if (observer) observer.observe(face);
  else visible.add(face);
  refresh();
  return () => {
    observer?.unobserve(face);
    visible.delete(face);
    if (--mounted === 0) {
      observer?.disconnect();
      observer = undefined;
      window.removeEventListener('scroll', refresh, true);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('pointermove', move, true);
      document.documentElement.removeEventListener('pointerleave', rest);
      window.removeEventListener('blur', rest);
      cancelAnimationFrame(frame);
      pointer = undefined;
      frame = 0;
    }
  };
}
