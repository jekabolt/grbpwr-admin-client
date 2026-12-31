import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';

type Point = { x: number; y: number };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const overlap = (a: DOMRect, b: DOMRect) =>
  Math.max(0, Math.min(a.right, b.right + 5) - Math.max(a.left, b.left - 5)) *
  Math.max(0, Math.min(a.bottom, b.bottom + 5) - Math.max(a.top, b.top - 5));

function bounds(root: HTMLElement) {
  const box = root.getBoundingClientRect();
  const fit = root.querySelector('[data-fit-board]');
  const top = (
    fit?.querySelector(':scope > header') ??
    root.querySelector('[data-draft-notice]') ??
    root.querySelector('[data-session-stack]') ??
    root.querySelector('[data-contour-tools] > header')
  )?.getBoundingClientRect().bottom;
  const bottom = (
    fit?.querySelector(':scope > footer') ?? root.querySelector('[data-contour-tools] > footer')
  )?.getBoundingClientRect().top;
  return {
    left: box.left + 6,
    right: box.right - 6,
    top: (top || box.top) + 6,
    bottom: (bottom || box.bottom) - 6,
  };
}

function position(el: HTMLElement, p: Point) {
  el.style.left = Math.round(p.x) + 'px';
  el.style.top = Math.round(p.y) + 'px';
}

// Keep HTML inputs at screen scale, including when a piece is rotated in the SVG.
export function AtDrawing({
  children,
  target,
  avoid = '',
  kind,
}: {
  children: ReactNode;
  target: string;
  avoid?: string;
  kind: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const root = el.closest<HTMLElement>('[data-contour-focus]');
    if (!root) return;
    function place() {
      if (!root) return;
      if (getComputedStyle(el).position !== 'fixed') {
        el.style.removeProperty('left');
        el.style.removeProperty('top');
        return;
      }
      const frame = bounds(root);
      const mark = root.querySelector(target)?.getBoundingClientRect();
      const { width: w, height: h } = el.getBoundingClientRect();
      // At high zoom a seam may cross every candidate. Keep the viewport
      // controls reachable even when the seam would score a smaller overlap.
      if (kind === 'chain') {
        const actions = root.querySelector('[data-paper-actions]')?.getBoundingClientRect();
        if (actions?.height && actions.bottom + 6 + h <= frame.bottom)
          frame.top = Math.max(frame.top, actions.bottom + 6);
      }
      // A joint can bring the selection outside the visible paper. Rank
      // positions from the nearest visible point, so distant coordinates never
      // outweigh the cost of covering a control at the edge of the viewport.
      const x = mark
        ? clamp(mark.left + mark.width / 2, frame.left, frame.right)
        : (frame.left + frame.right) / 2;
      const y = mark ? clamp(mark.top + mark.height / 2, frame.top, frame.bottom) : frame.top;
      const blocked = Array.from(
        root.querySelectorAll(
          '[data-desk-tools],[data-tool-rail],[data-pattern-navigation] > div,[data-fit-consequences],[data-fit-actions],[data-endpoint],[data-table-actions],[data-live-measure],[data-layout-name],[data-blend-reach],[data-fit-dimension] text,[data-layout-delta],[data-desk-length],[data-contour-keypad]' +
            (avoid ? ',' + avoid : ''),
        ),
      )
        .filter((n) => !el.contains(n))
        .map((n) => n.getBoundingClientRect())
        .filter((b) => (kind === 'chain' ? b.width || b.height : b.width && b.height));
      // A perfectly vertical or horizontal seam has a zero-width or zero-height
      // SVG box. Reserve the stroke and its touch area on either side as well.
      if (kind === 'selection') {
        const edge = root.querySelector('[data-selected-contour-edge]')?.getBoundingClientRect();
        if (edge && (edge.width || edge.height))
          blocked.push(
            new DOMRect(edge.left - 12, edge.top - 12, edge.width + 24, edge.height + 24),
          );
      }
      // In a compound seam the next span can be on a different piece.
      // Try the space just outside the full run, even when zoom has moved
      // the active arrow outside the viewport.
      const besideRun: [number, number][] = [];
      if (kind === 'chain') {
        const run = Array.from(root.querySelectorAll('[data-chain-span],[data-layout-name]'))
          .map((node) => node.getBoundingClientRect())
          .filter((r) => r.right >= frame.left && r.left <= frame.right);
        if (run.length) {
          const left = clamp(x - w / 2, frame.left, frame.right - w);
          besideRun.push(
            [left, Math.max(...run.map((r) => r.bottom)) + 12],
            [left, Math.min(...run.map((r) => r.top)) - h - 12],
          );
        }
      }
      const gap = kind === 'joint' ? 60 : 34;
      const candidates = [
        [x + gap, y - h / 2],
        [x - gap - w, y - h / 2],
        ...besideRun,
        [x - w / 2, y + gap],
        [x - w / 2, y - gap - h],
        [x - w / 2, y + gap + 44],
        [x - w / 2, y - gap - h - 44],
        [x - w / 2, frame.bottom - h],
        [x - w / 2, frame.top],
        [x + gap, y + gap],
        [x - gap - w, y + gap],
        [x + gap, y - gap - h],
        [x - gap - w, y - gap - h],
      ] as const;
      const scores = candidates.map(([left, top], i) => {
        const rect = new DOMRect(
          clamp(left, frame.left, frame.right - w),
          clamp(top, frame.top, frame.bottom - h),
          w,
          h,
        );
        const score =
          blocked.reduce((s, b) => s + overlap(rect, b), 0) +
          overlap(rect, new DOMRect(x - 25, y - 25, 50, 50)) * 30 +
          (Math.abs(rect.x - left) + Math.abs(rect.y - top)) * 3 +
          (i >= 6 ? 1500 : i >= 4 ? 350 : i);
        return { rect, score };
      });
      position(el, scores.sort((a, b) => a.score - b.score)[0]!.rect);
    }
    place();
    const resizer = new ResizeObserver(place);
    resizer.observe(el);
    resizer.observe(root);
    const stack = root.querySelector('[data-session-stack]');
    if (stack) resizer.observe(stack);
    const observer = new MutationObserver(place);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['viewBox', 'transform', 'cx', 'cy'],
    });
    return () => {
      resizer.disconnect();
      observer.disconnect();
    };
  }, [target, avoid, kind]);
  return (
    <div data-at-drawing={kind} ref={ref}>
      {children}
    </div>
  );
}

const saved = new WeakMap<HTMLElement, Point>();
const warningSelector = '[data-contour-tools] > [role="alert"]';

function keypadBounds(root: HTMLElement) {
  const frame = bounds(root);
  const allowance = root.querySelector(
    '[data-contour-panel]:not([data-selection-menu]):has([data-contour-allowance])',
  );
  if (allowance) frame.bottom = Math.min(frame.bottom, allowance.getBoundingClientRect().top - 4);
  const dock = root.querySelector(
    '[data-size-toolbar], [data-fit-board] [data-at-drawing], [data-contour-tools] [data-at-drawing=seam]',
  );
  if (dock && getComputedStyle(dock).position !== 'fixed') {
    const rect = dock.getBoundingClientRect();
    if (rect.height) frame.bottom = Math.min(frame.bottom, rect.top - 4);
  }
  const warning = root.querySelector(warningSelector);
  if (warning && getComputedStyle(warning).visibility === 'visible') {
    frame.top = Math.max(frame.top, warning.getBoundingClientRect().bottom + 6);
  }
  return frame;
}

export function useFloatingPad(open: boolean, right: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.closest<HTMLElement>('[data-contour-focus]');
    if (!open || !el || !root) return;
    const layout = () => {
      const frame = keypadBounds(root);
      const { width: w, height: h } = el.getBoundingClientRect();
      const last = saved.get(root);
      const obstacles = Array.from(
        root.querySelectorAll(
          '[data-at-drawing],[data-fit-grip],[data-joint-guide],[data-input-anchor],[data-contour-point][aria-pressed=true],[data-fit-dimension] text,[data-fit-consequences],[data-paper-actions],[data-pattern-navigation] > div',
        ),
      )
        .map((n) => n.getBoundingClientRect())
        .filter((b) => b.width && b.height);
      const l = frame.left,
        r = Math.max(l, frame.right - w),
        t = frame.top,
        b = Math.max(t, frame.bottom - h);
      const choices = [
        ...(last ? [{ x: clamp(last.x, l, r), y: clamp(last.y, t, b) }] : []),
        ...[right ? r : l, right ? l : r].flatMap((x) => [b, t].map((y) => ({ x, y }))),
      ];
      const cost = (p: Point) =>
        obstacles.reduce((sum, o) => sum + overlap(new DOMRect(p.x, p.y, w, h), o), 0);
      const available = last ? choices.slice(0, 1) : r - l >= w ? choices.slice(0, 2) : choices;
      position(el, available.sort((a, b) => cost(a) - cost(b))[0]!);
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(root);
    observer.observe(el);
    const dock = root.querySelector(
      '[data-size-toolbar], [data-fit-board] [data-at-drawing], [data-contour-tools] > footer',
    );
    if (dock) observer.observe(dock);
    // A warning or a seam result can appear after the first keypress.
    // Follow the two rows without observing changes to the drawing itself.
    const tools = el.closest('[data-contour-tools]');
    const footer = tools?.querySelector(':scope > footer');
    let warning = tools?.querySelector(warningSelector);
    let seam = footer?.querySelector('[data-at-drawing=seam]');
    if (warning) observer.observe(warning);
    if (seam) observer.observe(seam);
    const changes = new MutationObserver(() => {
      const next = tools?.querySelector(warningSelector);
      const nextSeam = footer?.querySelector('[data-at-drawing=seam]');
      if (next === warning && nextSeam === seam) return;
      if (warning) observer.unobserve(warning);
      if (seam) observer.unobserve(seam);
      warning = next;
      seam = nextSeam;
      if (warning) observer.observe(warning);
      if (seam) observer.observe(seam);
      layout();
    });
    if (tools) changes.observe(tools, { childList: true });
    if (footer) changes.observe(footer, { childList: true });
    return () => {
      changes.disconnect();
      observer.disconnect();
      drag.current = undefined;
    };
  }, [open, right]);
  function release() {
    drag.current = undefined;
  }
  return {
    ref,
    reset: () => {
      const root = ref.current?.closest<HTMLElement>('[data-contour-focus]');
      if (root) saved.delete(root);
    },
    handle: {
      onPointerDown(e: PointerEvent<HTMLSpanElement>) {
        if (!e.isPrimary || e.button !== 0 || !ref.current) return;
        const box = ref.current.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, dx: e.clientX - box.x, dy: e.clientY - box.y };
        e.stopPropagation();
      },
      onPointerMove(e: PointerEvent<HTMLSpanElement>) {
        const el = ref.current,
          d = drag.current,
          root = el?.closest<HTMLElement>('[data-contour-focus]');
        if (!el || !root || d?.id !== e.pointerId) return;
        const box = keypadBounds(root);
        const p = {
          x: clamp(e.clientX - d.dx, box.left, box.right - el.offsetWidth),
          y: clamp(e.clientY - d.dy, box.top, box.bottom - el.offsetHeight),
        };
        saved.set(root, p);
        position(el, p);
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
    },
  };
}

export function AlignIcon() {
  return (
    <svg
      aria-hidden='true'
      width='18'
      height='18'
      viewBox='0 0 20 20'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
    >
      <path d='M10 1v18M1 10h6m-3-3 3 3-3 3M19 10h-6m3-3-3 3 3 3' />
    </svg>
  );
}
