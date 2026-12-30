import { useLayoutEffect, useSyncExternalStore, useRef } from 'react';

// Publish the CAD sheet's actual millimetres per CSS pixel. Only the lens
// and the fit readout need to redraw while the user pinches the sheet.
export function createGradeScale() {
  let unit = 1;
  const listeners = new Set<() => void>();
  return {
    read: () => unit,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: number) {
      if (!Number.isFinite(next) || next <= 0 || next === unit) return;
      unit = next;
      listeners.forEach((listener) => listener());
    },
  };
}
export type GradeScale = ReturnType<typeof createGradeScale>;
export function useGradeUnit(scale: GradeScale) {
  return useSyncExternalStore(scale.subscribe, scale.read, scale.read);
}
export function GradeFitReadout({
  scale,
  bounds,
}: {
  scale: GradeScale;
  bounds?: { width: number; height: number };
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const unit = useGradeUnit(scale);
  useLayoutEffect(() => {
    const el = ref.current;
    const desk = el?.closest('#lekalo-grade-studio');
    const svg = desk?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]');
    if (!el || !svg) return;
    function show() {
      if (!el || !svg) return;
      // Reference the same CAD bounds as focusPattern(..., true).
      const b = bounds;
      if (!b) return;
      const w = svg.clientWidth,
        h = svg.clientHeight;
      if (!w || !h) return;
      const pad = Math.max(b.width, b.height) * 0.2;
      el.textContent =
        Math.round((100 * Math.max((b.width + pad) / w, (b.height + pad) / h)) / unit) + '%';
    }
    show();
    const observer = new ResizeObserver(show);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [unit, bounds]);
  return <span ref={ref}>FIT</span>;
}
