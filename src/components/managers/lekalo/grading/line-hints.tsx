import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { outlineRuns } from './hint-runs';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import type { ShirtPoint } from '../fixture';

export type HintLine = {
  label: string;
  points: readonly ShirtPoint[];
  // A notch is the hit target for a length measured along the cut.
  target?: readonly ShirtPoint[];
  onStitching?: boolean;
  stroke?: { label: string; lengthMm: number };
  change?: number | 'Unchanged' | 'Reshaped';
  ring?: boolean;
  runNames?: ReadonlyMap<readonly ShirtPoint[], string>;
  priority?: number;
  lengthMm?: number;
  peer?: { points: readonly ShirtPoint[]; mm: number };
};
export type HintComparison = {
  piece: string;
  here: string;
  there: string;
  second: boolean;
  target: RefObject<SVGGElement | null>;
};
type Item = {
  owner: string;
  lines: readonly HintLine[];
  yDown?: boolean;
  comparison?: HintComparison;
};
type PeerHit = {
  screen: string;
  clip?: DOMRect;
  piece: string;
  rows: { name: string; mm: number }[];
};
function patternClip(svg: SVGSVGElement | null) {
  if (svg?.hasAttribute('data-pattern-zoom')) return svg.getBoundingClientRect();
}
function compareHit(
  comparison: HintComparison | undefined,
  peer: HintLine['peer'],
  mm: number,
): PeerHit | undefined {
  if (!comparison || !peer || !Number.isFinite(peer.mm) || peer.mm <= 0) return;
  const group = comparison.target.current;
  const svg = group?.ownerSVGElement;
  const matrix = group?.getScreenCTM();
  if (!svg?.isConnected || !matrix || !svg.clientWidth || !svg.clientHeight) return;
  const rows = [
    { name: comparison.here, mm },
    { name: comparison.there, mm: peer.mm },
  ];
  return {
    piece: comparison.piece,
    clip: patternClip(svg),
    rows: comparison.second ? rows.reverse() : rows,
    screen: peer.points
      .map(({ x, y }) => {
        const point = new DOMPoint(x, -y).matrixTransform(matrix);
        return point.x + ',' + point.y;
      })
      .join(' '),
  };
}
type Hit = {
  clip?: DOMRect;
  owner: string;
  stroke?: HintLine['stroke'];
  change?: HintLine['change'];
  label: string;
  length: number;
  screen: string;
  x: number;
  y: number;
  touch: boolean;
  peer?: PeerHit;
};
type Source = { node: SVGGElement; item: Item; show: (hit?: Hit) => void };
const roots = new WeakMap<SVGSVGElement, Set<Source>>();

// Pick in screen pixels, measure in the original piece's millimetres. This also
// works for reflected, rotated and stacked pieces and for the magnified lens.
function nearest(sources: Set<Source>, x: number, y: number, touch: boolean) {
  let best: { source: Source; hit: Hit; distance: number; priority: number } | undefined;
  for (const source of sources) {
    const { node, item } = source;
    const m = node.getScreenCTM();
    if (!m || !node.isConnected) continue;
    const sy = item.yDown ? 1 : -1;
    const sx = (p: ShirtPoint) => m.a * p.x + m.c * p.y * sy + m.e;
    const screenY = (p: ShirtPoint) => m.b * p.x + m.d * p.y * sy + m.f;
    for (const {
      points,
      label,
      ring,
      lengthMm,
      peer,
      target,
      onStitching,
      runNames,
      stroke,
      change,
      priority = 0,
    } of item.lines) {
      for (const run of ring ? outlineRuns(points) : [{ points }]) {
        const pts = run.points;
        const path = target ?? pts;
        let distance = Infinity;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          const dx = sx(b) - sx(a),
            dy = screenY(b) - screenY(a);
          const u = x - sx(a),
            v = y - screenY(a);
          const len = dx * dx + dy * dy;
          if (!len) continue;
          const t = Math.max(0, Math.min(1, (dx * u + dy * v) / len));
          distance = Math.min(distance, Math.hypot(u - t * dx, v - t * dy));
        }
        if (distance > (touch ? 14 : 6)) continue;
        // The red notch crosses the black outline. Give its visible stroke
        // precedence even when the browser rounds the pointer to whole pixels.
        // Keep the search radius and the actual measured arc unchanged.
        if (target) distance -= 1.5;
        const tie = touch ? 1 : 0.2;
        if (
          best &&
          (distance > best.distance + tie ||
            (Math.abs(best.distance - distance) <= tie && best.priority >= priority))
        )
          continue;
        const length = lengthMm ?? polylineLength(pts);
        if (!(length > 0 && Number.isFinite(length))) continue;
        const paired = compareHit(item.comparison, peer, length);
        const name = runNames?.get(pts);
        best = {
          source,
          priority,
          distance,
          hit: {
            clip: patternClip(node.ownerSVGElement),
            owner: target ? item.owner + (onStitching ? ' · Stitching' : ' · Cut') : item.owner,
            stroke,
            change,
            peer: paired,
            label: name
              ? label + ' · ' + name
              : paired && target
                ? (onStitching ? 'Stitching · ' : 'Cut · ') + label
                : label,
            length,
            x,
            y,
            touch,
            screen: pts.map((p) => sx(p) + ',' + screenY(p)).join(' '),
          },
        };
      }
    }
  }
  return best;
}
// A short tap can select an edge or a point. A stationary long press
// only reads geometry, including where several grade point targets overlap.
type Hold = { x: number; y: number; id: number; tap?: () => void; intent?: 'tap' | 'drag' };
const contacts = new WeakMap<PointerEvent, Hold>();
// On draggable seams, wait for the same decision as the measurement hint.
// Leaving intent unset on inspection or cancellation keeps the mark untouched.
export function linePress(e: { nativeEvent: PointerEvent }): Readonly<Hold> | undefined {
  return contacts.get(e.nativeEvent);
}
export function tapOrInspect(e: { nativeEvent: PointerEvent }, tap: () => void) {
  const hold = contacts.get(e.nativeEvent);
  if (hold) hold.tap = tap;
  else tap();
}
const dispose = new WeakMap<SVGSVGElement, () => void>();
function observe(svg: SVGSVGElement, sources: Set<Source>) {
  let active: Source | undefined;
  let frame = 0,
    timer = 0;
  let hold: Hold | undefined;
  function clear() {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    active?.show();
    active = undefined;
    hold = undefined;
  }
  function draw(x: number, y: number, touch: boolean) {
    const next = nearest(sources, x, y, touch);
    if (active !== next?.source) active?.show();
    active = next?.source;
    if (next) next.source.show(next.hit);
  }
  function move(e: Event) {
    if (!(e instanceof PointerEvent)) return;
    if (hold) {
      if (e.pointerId !== hold.id || Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6) {
        if (!active && e.pointerId === hold.id) hold.intent = 'drag';
        clear();
      }
      return;
    }
    if (e.buttons || e.pointerType === 'touch' || !e.isPrimary) return clear();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw(e.clientX, e.clientY, false));
  }
  function down(e: Event) {
    if (!(e instanceof PointerEvent)) return;
    consume = false;
    clear();
    if (!e.isPrimary || e.pointerType === 'mouse' || e.button !== 0) return;
    hold = { x: e.clientX, y: e.clientY, id: e.pointerId };
    contacts.set(e, hold);
    timer = window.setTimeout(() => draw(e.clientX, e.clientY, true), 400);
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') clear();
  }
  function click(e: Event) {
    if (consume) {
      consume = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }
  let consume = false;
  function up(e: PointerEvent) {
    if (hold && e.pointerId !== hold.id) return;
    consume = !!(hold && active);
    if (hold && !consume) hold.intent = 'tap';
    const tap = !consume && hold?.tap;
    clear();
    if (tap) tap();
    if (consume)
      window.setTimeout(() => {
        consume = false;
      }, 400);
  }
  // The seam editor uses a transparent selection button over the SVG.
  // Listen on their shared surface so a hold can inspect without selecting.
  const surface = svg.closest<HTMLElement>('[data-seam-inspect]') ?? svg;
  surface.addEventListener('pointermove', move, true);
  const camera = svg.hasAttribute('data-pattern-zoom') ? new MutationObserver(clear) : undefined;
  camera?.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
  surface.addEventListener('pointerdown', down, true);
  surface.addEventListener('pointerleave', clear);
  surface.addEventListener('click', click, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', clear, true);
  window.addEventListener('keydown', escape, true);
  window.addEventListener('scroll', clear, true);
  window.addEventListener('resize', clear);
  window.addEventListener('blur', clear);
  return () => {
    clear();
    surface.removeEventListener('pointermove', move, true);
    camera?.disconnect();
    surface.removeEventListener('pointerdown', down, true);
    surface.removeEventListener('pointerleave', clear);
    surface.removeEventListener('click', click, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', clear, true);
    window.removeEventListener('keydown', escape, true);
    window.removeEventListener('scroll', clear, true);
    window.removeEventListener('resize', clear);
    window.removeEventListener('blur', clear);
  };
}

// When zoomed, the piece can fill its entire pane. Keep the reading in
// that pane and clear of the measured path, even if its ends are clipped.
function placeZoomReading(tip: HTMLDivElement, hit: Hit) {
  const clip = hit.clip;
  const path = tip.parentElement?.querySelector('[data-hint-path]')?.getBoundingClientRect();
  if (!clip || !path) return false;
  const gap = hit.touch ? 32 : 14;
  const w = tip.offsetWidth,
    h = tip.offsetHeight;
  const left = Math.max(0, clip.left) + 8,
    right = Math.min(innerWidth, clip.right) - 8 - w;
  const top = Math.max(0, clip.top) + 8,
    bottom = Math.min(innerHeight, clip.bottom) - 8 - h;
  if (left > right || top > bottom) return false;
  const cx = Math.max(left, Math.min(right, hit.x - w / 2));
  const cy = Math.max(top, Math.min(bottom, hit.y - h / 2));
  const dist = ([x, y]: number[]) => Math.hypot(x + w / 2 - hit.x, y + h / 2 - hit.y);
  const pos = [
    [cx, Math.min(path.top, hit.y) - gap - h],
    [cx, Math.max(path.bottom, hit.y) + gap],
    [Math.max(path.right, hit.x) + gap, cy],
    [Math.min(path.left, hit.x) - gap - w, cy],
  ]
    .filter(([x, y]) => x >= left && x <= right && y >= top && y <= bottom)
    .sort((a, b) => dist(a) - dist(b))[0];
  if (!pos) return false;
  tip.style.left = pos[0] + 'px';
  tip.style.top = pos[1] + 'px';
  return true;
}

// Keep both patterns visible. Use the whitespace next to the active piece
// or, when the two columns are narrow, the space above/below the drawings.
function placeComparison(
  tip: HTMLDivElement,
  source: SVGSVGElement,
  target: SVGSVGElement,
  hit: Hit,
) {
  function bounds(svg: SVGSVGElement) {
    const box = svg.getBBox();
    const matrix = svg.getScreenCTM()!;
    const start = new DOMPoint(box.x, box.y).matrixTransform(matrix);
    const end = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(matrix);
    const clip = patternClip(svg);
    return clip
      ? {
          left: Math.max(start.x, clip.left),
          right: Math.min(end.x, clip.right),
          top: Math.max(start.y, clip.top),
          bottom: Math.min(end.y, clip.bottom),
        }
      : { left: start.x, right: end.x, top: start.y, bottom: end.y };
  }
  const a = bounds(source);
  const b = bounds(target);
  const gap = hit.touch ? 32 : 14;
  const { offsetWidth: w, offsetHeight: h } = tip;
  const fitX = (x: number) => Math.max(8, Math.min(x, window.innerWidth - w - 8));
  const fitY = (y: number) => Math.max(8, Math.min(y, window.innerHeight - h - 8));
  const side = [a.right + gap, a.left - gap - w]
    .filter(
      (x) => x >= 8 && x + w <= window.innerWidth - 8 && (x + w + 8 <= b.left || x >= b.right + 8),
    )
    .sort((x, y) => Math.abs(x + w / 2 - hit.x) - Math.abs(y + w / 2 - hit.x))[0];
  const above = Math.min(a.top, b.top) - h - gap;
  const below = Math.max(a.bottom, b.bottom) + gap;
  const vertical = [above, below]
    .filter((y) => y >= 8 && y + h <= window.innerHeight - 8)
    .sort((x, y) => Math.abs(x + h / 2 - hit.y) - Math.abs(y + h / 2 - hit.y))[0];
  tip.style.left = fitX(side ?? hit.x - w / 2) + 'px';
  tip.style.top =
    fitY(
      side !== undefined
        ? hit.y - h / 2
        : vertical ?? (hit.y > h + gap + 8 ? hit.y - h - gap : hit.y + gap),
    ) + 'px';
}

function PairReading({ peer, label }: { peer: PeerHit; label: string }) {
  const [a, b] = peer.rows;
  const gap = Math.abs(b.mm - a.mm);
  return (
    <>
      <span className='text-labelColor'>
        {peer.piece} · {label}
      </span>
      {peer.rows.map(({ name, mm }, i) => (
        <div key={i} className='flex justify-between gap-3'>
          <span>{name}</span>
          <strong>{Number(mm.toFixed(2))} mm</strong>
        </div>
      ))}
      <strong className='text-highlightColor'>
        {gap < 0.005
          ? 'Same length'
          : Number(gap.toFixed(2)) +
            (label === 'Chest width' ? ' mm wider in ' : ' mm longer in ') +
            (a.mm > b.mm ? a.name : b.name)}
      </strong>
    </>
  );
}

export function LineHints(item: Item) {
  const clipId = useId();
  const ref = useRef<SVGGElement>(null);
  const [hit, show] = useState<Hit>();
  const tooltip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current?.ownerSVGElement;
    const target = item.comparison?.target.current?.ownerSVGElement;
    if (!hit || !tooltip.current || !svg) return;
    if (svg.closest('[data-seam-inspect]')) {
      const tip = tooltip.current;
      const box = svg.querySelector('[data-outline]')?.getBoundingClientRect();
      const pane = svg.getBoundingClientRect();
      const gap = hit.touch ? 30 : 12;
      if (box) {
        const left = [box.left - tip.offsetWidth - gap, box.right + gap]
          .filter((x) => x >= pane.left + 4 && x + tip.offsetWidth <= pane.right - 4)
          .sort(
            (a, b) =>
              Math.abs(a + tip.offsetWidth / 2 - hit.x) - Math.abs(b + tip.offsetWidth / 2 - hit.x),
          )[0];
        if (left !== undefined) {
          tip.style.left = left + 'px';
          tip.style.top =
            Math.max(
              pane.top + 4,
              Math.min(hit.y - tip.offsetHeight / 2, pane.bottom - tip.offsetHeight - 4),
            ) + 'px';
        } else {
          const fit = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
          // On narrow tablets anchor to the inspected edge, even if the
          // entire piece has room for a label far above it.
          let minY = hit.y;
          let maxY = hit.y;
          for (const point of hit.screen.split(' ')) {
            const py = Number(point.slice(point.indexOf(',') + 1));
            minY = Math.min(minY, py);
            maxY = Math.max(maxY, py);
          }
          const above = minY - gap - tip.offsetHeight;
          const below = maxY + gap;
          const y = [above, below, box.top - 6 - tip.offsetHeight, box.bottom + 6].find(
            (v) => v >= pane.top + 4 && v + tip.offsetHeight <= pane.bottom - 4,
          );
          tip.style.left =
            fit(hit.x - tip.offsetWidth / 2, pane.left + 6, pane.right - tip.offsetWidth - 6) +
            'px';
          tip.style.top =
            fit(
              y ??
                (hit.y > pane.top + tip.offsetHeight + gap + 8
                  ? hit.y - tip.offsetHeight - gap
                  : hit.y + gap),
              pane.top + 4,
              pane.bottom - tip.offsetHeight - 4,
            ) + 'px';
        }
      }
    }
    if (Number(svg.dataset.patternZoom) > 1 && placeZoomReading(tooltip.current, hit)) return;
    if (hit.peer && target) placeComparison(tooltip.current, svg, target, hit);
  }, [hit, item.comparison]);
  const source = useRef<Source | undefined>(undefined);
  useLayoutEffect(() => {
    const node = ref.current;
    // The translated inner SVG in Lens paints outside its viewport. Pointer
    // events on those strokes land on the outer frame, especially on touch.
    const svg =
      node?.closest<SVGSVGElement>('svg[data-grade-lens-viewport]') ?? node?.ownerSVGElement;
    if (!node || !svg || svg.hasAttribute('data-picking-notch')) return;
    let group = roots.get(svg);
    if (!group) {
      group = new Set();
      roots.set(svg, group);
      dispose.set(svg, observe(svg, group));
    }
    const row = { node, item, show };
    source.current = row;
    group.add(row);
    return () => {
      group.delete(row);
      if (!group.size) {
        dispose.get(svg)?.();
        dispose.delete(svg);
        roots.delete(svg);
      }
    };
  }, []);
  useLayoutEffect(() => {
    if (source.current) source.current.item = item;
  }, [item]);
  useLayoutEffect(() => {
    show(undefined);
  }, [item.owner, item.comparison?.there, item.comparison?.here]);
  return (
    <g ref={ref} pointerEvents='none' aria-hidden='true'>
      {hit &&
        createPortal(
          <div className='pointer-events-none fixed inset-0 z-[var(--z-popover)]' data-line-hint=''>
            <svg className='absolute inset-0 h-full w-full' aria-hidden='true'>
              {[hit.clip, hit.peer?.clip].map(
                (rect, i) =>
                  rect && (
                    <clipPath key={i} id={clipId + '-' + i}>
                      <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} />
                    </clipPath>
                  ),
              )}
              {hit.peer && (
                <polyline
                  clipPath={hit.peer.clip ? 'url(#' + clipId + '-1)' : undefined}
                  points={hit.peer.screen}
                  fill='none'
                  strokeWidth={3}
                  className='stroke-highlightColor'
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  data-hint-peer=''
                />
              )}
              <polyline
                data-hint-path=''
                clipPath={hit.clip ? 'url(#' + clipId + '-0)' : undefined}
                points={hit.screen}
                fill='none'
                strokeWidth={3}
                className='stroke-highlightColor'
                strokeLinecap='round'
                strokeLinejoin='round'
              />
            </svg>
            <div
              ref={tooltip}
              role='tooltip'
              className='absolute grid w-max max-w-64 gap-1 border border-borderColor bg-bgColor px-2 py-1 text-control text-textColor tabular-nums'
              style={{
                left: Math.max(8, Math.min(hit.x + 14, window.innerWidth - 264)),
                top:
                  hit.y > 124 ? hit.y - (hit.touch ? 100 : 72) - (hit.stroke ? 20 : 0) : hit.y + 20,
              }}
            >
              {hit.peer ? (
                <PairReading peer={hit.peer} label={hit.label} />
              ) : (
                <>
                  <span className='text-labelColor truncate'>{hit.owner}</span>
                  <div className='flex items-center justify-between gap-3'>
                    <span className='min-w-0 break-words text-balance'>{hit.label}</span>
                    <strong className='whitespace-nowrap'>
                      {Number(hit.length.toFixed(2))} mm
                    </strong>
                  </div>
                  {hit.change !== undefined &&
                    (typeof hit.change === 'number' ? (
                      <div className='flex items-center justify-between gap-3'>
                        <span>Moved</span>
                        <strong>{Number(hit.change.toFixed(2))} mm</strong>
                      </div>
                    ) : (
                      <span>{hit.change}</span>
                    ))}
                  {hit.stroke && (
                    <div className='flex items-center justify-between gap-3 text-labelColor'>
                      <span>{hit.stroke.label}</span>
                      <span className='whitespace-nowrap'>
                        {Number(hit.stroke.lengthMm.toFixed(2))} mm
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>,
          ref.current?.closest('dialog[open]') ?? document.body,
        )}
    </g>
  );
}
