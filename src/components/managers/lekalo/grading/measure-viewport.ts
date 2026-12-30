import { useLayoutEffect, useRef } from 'react';

// Temporarily frame the selected segment in the space left by the menu.
// The CAD camera, millimetre geometry and stored zoom stay untouched.
export function useMeasurementViewport(reading: unknown) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = panel.current?.closest<HTMLElement>('[data-grade-menu="measurements"]');
    const studio = menu?.closest('#lekalo-grade-studio');
    const sheet = studio?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]');
    if (!reading || !sheet || !menu) return;
    const footer = studio?.querySelector<HTMLElement>('.grade-footer');
    const originalHeight = footer?.style.minHeight ?? '';
    // A docked editor occupies the footer. Give the CAD camera the remaining
    // rectangle so the opposite end of the piece stays visible, too.
    const dock = () => {
      if (!footer) return;
      const bounds = menu.getBoundingClientRect();
      const bottom =
        !menu.hidden && panel.current?.hasAttribute('data-edge-edit') && bounds.left <= 1;
      const height = bottom ? Math.ceil(bounds.height) + 'px' : originalHeight;
      if (footer.style.minHeight !== height) footer.style.minHeight = height;
    };
    const { translate, clipPath } = sheet.style;
    const reset = () => {
      sheet.style.translate = translate;
      sheet.style.clipPath = clipPath;
    };
    const position = () => {
      dock();
      reset();
      if (menu.hidden) return;
      const frame = sheet.getBoundingClientRect();
      const bounds = menu.getBoundingClientRect();
      if (
        !bounds.width ||
        !bounds.height ||
        bounds.left >= frame.right ||
        bounds.top >= frame.bottom
      )
        return;
      const lines = Array.from(
        sheet.querySelectorAll('[data-grade-overlay="sheet"] [data-grade-measure]'),
        (line) => line.getBoundingClientRect(),
      );
      if (!lines.length) return;
      const bottom = bounds.left <= frame.left + 1;
      const edge = bottom ? bounds.top : bounds.left;
      const start = bottom ? frame.top : frame.left;
      const end = Math.max(...lines.map((r) => (bottom ? r.bottom : r.right)));
      const first = Math.min(...lines.map((r) => (bottom ? r.top : r.left)));
      // A point label extends past the line. Use the same clearance when
      // deciding to move as when applying the offset after a rotation.
      const clearance = 36;
      if (end <= edge - clearance || first < start || edge <= start + 32) return;
      const shift = Math.ceil(Math.min(end - edge + clearance, Math.max(0, first - start - 12)));
      if (!shift) return;
      sheet.style.translate = bottom ? '0 -' + shift + 'px' : '-' + shift + 'px 0';
      sheet.style.clipPath = bottom ? 'inset(' + shift + 'px 0 0)' : 'inset(0 0 0 ' + shift + 'px)';
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    observer.observe(sheet);
    // The CAD renderer applies its new viewBox after the panel's resize
    // callback. Re-evaluate the measured span in the final camera frame.
    const change = new MutationObserver(position);
    change.observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    change.observe(sheet, {
      attributes: true,
      attributeFilter: ['viewBox', 'data-sheet-viewport-unit'],
    });
    return () => {
      change.disconnect();
      observer.disconnect();
      if (footer) footer.style.minHeight = originalHeight;
      reset();
    };
  }, [reading]);
  return panel;
}
