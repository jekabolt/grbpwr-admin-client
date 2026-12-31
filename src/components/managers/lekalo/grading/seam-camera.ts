import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { fitPaper, movePaper, type PaperView } from './fit-paper';

type Contact = { x: number; y: number };
const center = (p: Contact, q: Contact) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
const distance = (p: Contact, q: Contact) => Math.max(4, Math.hypot(p.x - q.x, p.y - q.y));

// Keep a single camera for all seam parts. The first finger can be holding
// a notch. Cancel its edit before a second finger starts moving the paper.
export type CameraMemory = RefObject<PaperView>;
export function useSeamCamera(key: string, memory?: CameraMemory) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, resize] = useState({ width: 1, height: 1 });
  const [view, setView] = useState(fitPaper);
  const live = useRef(fitPaper);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const svg = root;
    live.current = memory?.current ?? fitPaper;
    setView(live.current);
    const contacts = new Map<number, Contact>();
    let start: Contact | undefined;
    let edit: Element | undefined;
    let moved = false;
    let switching = false;
    function measure() {
      const { width, height } = svg.getBoundingClientRect();
      if (width && height)
        resize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
    }
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    measure();
    function change(a: Contact, b: Contact, factor: number) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const local = (p: Contact) => ({
        x: (p.x - rect.left) / rect.width - 0.5,
        y: (p.y - rect.top) / rect.height - 0.5,
      });
      const from = local(a),
        to = local(b);
      live.current = movePaper(live.current, factor, from, to);
      if (memory) memory.current = live.current;
      setView(live.current);
    }
    const point = (e: PointerEvent | WheelEvent) => ({ x: e.clientX, y: e.clientY });
    function wheel(event: WheelEvent) {
      if (contacts.size || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      const at = point(event);
      change(
        at,
        at,
        Math.exp(
          -Math.max(-400, Math.min(400, event.deltaY * (event.deltaMode === 1 ? 16 : 1))) * 0.002,
        ),
      );
    }
    function down(e: PointerEvent) {
      if ((e.button !== 0 && e.button !== 1) || contacts.size >= 2) return;
      const target = e.target instanceof Element ? e.target : svg;
      if (!contacts.size) {
        start = point(e);
        moved = false;
        // The small offset handle disappears when the mark moves away
        // from the endpoint. Its parent piece keeps pointer capture.
        edit =
          e.button === 0 && target.closest('[data-seam-drag],[data-match-handle]')
            ? target.closest('[data-seam-piece]') ?? undefined
            : undefined;
      } else {
        moved = true;
        if (edit) {
          const [id, p] = [...contacts][0];
          const node = edit;
          edit = undefined;
          switching = true;
          node.dispatchEvent(
            new PointerEvent('pointercancel', {
              bubbles: true,
              pointerId: id,
              isPrimary: true,
              clientX: p.x,
              clientY: p.y,
            }),
          );
          switching = false;
        }
      }
      contacts.set(e.pointerId, point(e));
      if (!edit) (target.closest('[data-seam-piece]') ?? svg).setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
      const p = contacts.get(e.pointerId);
      if (!p) return;
      const q = point(e);
      const other = [...contacts.values()].find((c) => c !== p);
      contacts.set(e.pointerId, q);
      if (edit) return;
      if (other) {
        change(center(p, other), center(q, other), distance(q, other) / distance(p, other));
      } else if (start && (moved || Math.hypot(q.x - start.x, q.y - start.y) > 5)) {
        const from = moved ? p : start;
        moved = true;
        if (svg.dataset.patternZoom !== '1') change(from, q, 1);
      }
    }
    function end(e: PointerEvent) {
      if (switching) return;
      contacts.delete(e.pointerId);
      if (!contacts.size) edit = undefined;
    }
    function reset() {
      contacts.clear();
      edit = undefined;
      moved = false;
    }
    function tap(e: MouseEvent) {
      if (moved && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    function claim(e: TouchEvent) {
      if (
        e.cancelable &&
        (e.touches.length > 1 ||
          (e.target instanceof Element && e.target.closest('[data-match-handle],[data-seam-drag]')))
      )
        e.preventDefault();
    }
    svg.addEventListener('touchstart', claim, { passive: false });
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('lostpointercapture', end);
    svg.addEventListener('click', tap, true);
    svg.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('blur', reset);
    return () => {
      observer.disconnect();
      svg.removeEventListener('touchstart', claim);
      svg.removeEventListener('pointerdown', down);
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerup', end);
      svg.removeEventListener('pointercancel', end);
      svg.removeEventListener('lostpointercapture', end);
      svg.removeEventListener('click', tap, true);
      svg.removeEventListener('wheel', wheel);
      window.removeEventListener('blur', reset);
    };
  }, [key, memory]);
  return {
    ref,
    size,
    view,
    update: (edit: (v: PaperView) => PaperView) => {
      live.current = edit(live.current);
      if (memory) memory.current = live.current;
      setView(live.current);
    },
    reset: () => {
      live.current = fitPaper;
      if (memory) memory.current = fitPaper;
      setView(fitPaper);
    },
  };
}
