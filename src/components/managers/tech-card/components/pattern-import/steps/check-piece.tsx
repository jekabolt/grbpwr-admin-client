// Check by size (b9, 7 Dec — check-built-outlines-mockup.html): the whole piece in the middle — every
// line of the sheet grey, the selected size's cut coloured by where each stretch came from — and the
// right panel's list of those stretches. Display only.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PtMm } from 'lib/pattern-import/types';
import { Button, Text } from 'ui';
import { cn } from 'lib/utility';
import { SHEET_INK } from '../sheet-viewport';
import { fmt, type Stretch, type StretchKind } from './check-piece-model';

/** The stroke of each kind (DESIGN.md has no colour for the operator's hand: dotted ink). */
export const KIND_STROKE: Record<StretchKind, { color: string; dash?: string }> = {
  print: { color: SHEET_INK.ink },
  size: { color: SHEET_INK.blue },
  hand: { color: SHEET_INK.ink, dash: '1 3' },
  drawn: { color: SHEET_INK.red, dash: '6 4' },
};
export const KIND_WORD: Record<StretchKind, string> = {
  print: 'on the print of this size',
  size: 'shape of a neighbour size',
  hand: 'drawn by you',
  drawn: 'as drawn — not checked',
};

type Box = { x0: number; y0: number; x1: number; y1: number };
/** An svg viewBox (y down: the sheet's y negated). */
type Vb = { x: number; y: number; w: number; h: number };
const boxOf = (pts: readonly PtMm[]): Box => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of pts) {
    b.x0 = Math.min(b.x0, p.x);
    b.x1 = Math.max(b.x1, p.x);
    b.y0 = Math.min(b.y0, p.y);
    b.y1 = Math.max(b.y1, p.y);
  }
  return b;
};
const pad = (b: Box, k: number, min: number): Box => {
  const m = Math.max((b.x1 - b.x0) * k, (b.y1 - b.y0) * k, min);
  return { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m };
};
const d = (pts: readonly PtMm[]) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`).join('');

/** Per chain preview its box, once per array. */
const boxes = new WeakMap<Float32Array[], Box[]>();
function chainBoxes(pv: Float32Array[]): Box[] {
  let got = boxes.get(pv);
  if (!got) {
    got = pv.map((a) => {
      const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (let i = 0; i + 1 < a.length; i += 2) {
        b.x0 = Math.min(b.x0, a[i]);
        b.x1 = Math.max(b.x1, a[i]);
        b.y0 = Math.min(b.y0, a[i + 1]);
        b.y1 = Math.max(b.y1, a[i + 1]);
      }
      return b;
    });
    boxes.set(pv, got);
  }
  return got;
}

/**
 * The whole piece: grey sheet lines round every size of it, the selected size's stretches on top.
 * `pick` frames one stretch (the others dimmed).
 */
export function WholePiece({
  previews,
  rings,
  stretches,
  pick,
  focus,
  markers = [],
}: {
  previews: Float32Array[] | undefined;
  /** Every size's written ring of the piece: the frame. */
  rings: readonly (readonly PtMm[])[];
  stretches: readonly Stretch[];
  pick: number;
  /** A point to frame and ring (a turn of the shape hold), sheet frame. */
  focus?: PtMm;
  markers?: readonly {
    key: string;
    at: PtMm;
    number: number;
    label: string;
    selected: boolean;
    onPick: () => void;
  }[];
}) {
  const frame = useMemo(() => {
    const points = rings.flat();
    for (const marker of markers) points.push(marker.at);
    return pad(boxOf(points.length ? points : [{ x: 0, y: 0 }]), 0.04, 5);
  }, [rings, markers]);
  const grey = useMemo(() => {
    if (!previews) return '';
    const bx = chainBoxes(previews);
    let out = '';
    previews.forEach((a, i) => {
      const b = bx[i];
      if (b.x1 < frame.x0 || b.x0 > frame.x1 || b.y1 < frame.y0 || b.y0 > frame.y1) return;
      for (let k = 0; k + 1 < a.length; k += 2)
        out += `${k ? 'L' : 'M'}${a[k].toFixed(1)} ${(-a[k + 1]).toFixed(1)}`;
    });
    return out;
  }, [previews, frame]);
  const base = useMemo<Vb>(() => {
    const b = focus
      ? pad(boxOf([focus]), 0, 30)
      : pick >= 0 && stretches[pick]
        ? pad(boxOf(stretches[pick].pts), 0.25, 25)
        : frame;
    return { x: b.x0, y: -b.y1, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  }, [pick, stretches, frame, focus]);
  // owner, 7 Dec: zoom and pan as on the Pieces sheet; a new size or a picked stretch reframes
  const [cam, setCam] = useState<Vb | null>(null);
  const selectedMarker = markers.find((marker) => marker.selected);
  useEffect(() => setCam(null), [base.x, base.y, base.w, base.h, pick, selectedMarker?.key]);
  const vb = cam ?? base;
  const svg = useRef<SVGSVGElement>(null);
  const [viewport, setViewport] = useState({ width: 640, height: 480 });
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setViewport({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const unit = Math.max(vb.w / viewport.width, vb.h / viewport.height);
  // Keep nearby pin labels readable at any zoom. A displaced pin points back to its sheet coordinate.
  const pins: { x: number; y: number }[] = [];
  for (const { at } of markers) {
    const x = at.x;
    const origin = -at.y;
    const direction = origin < vb.y + vb.h / 2 ? 1 : -1;
    let y = origin;
    while (unit > 0 && pins.some((p) => Math.hypot(p.x - x, p.y - y) < 25 * unit)) {
      y += direction * 26 * unit;
    }
    pins.push({ x, y });
  }
  const vbRef = useRef(vb);
  vbRef.current = vb;
  const at = (cx: number, cy: number) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  };
  const zoom = (k: number, p?: { x: number; y: number } | null) => {
    const v = vbRef.current;
    const w = Math.min(Math.max(v.w * k, base.w / 200), base.w * 4);
    const f = w / v.w;
    const c = p ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    setCam({ x: c.x - (c.x - v.x) * f, y: c.y - (c.y - v.y) * f, w, h: v.h * f });
  };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      // a trackpad pinch arrives as a wheel with ctrlKey: finer steps
      const step = e.ctrlKey ? Math.exp(e.deltaY * 0.01) : e.deltaY > 0 ? 1.2 : 1 / 1.2;
      zoomRef.current(step, at(e.clientX, e.clientY));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  return (
    <span className='relative block h-full w-full'>
      <span className='absolute right-1 top-1 z-10 flex gap-1'>
        {selectedMarker && (
          <Button
            variant='secondary'
            size='xs'
            onClick={() => {
              const point = selectedMarker.at;
              const width = Math.min(60, base.w),
                height = Math.min(60, base.h);
              setCam({ x: point.x - width / 2, y: -point.y - height / 2, w: width, h: height });
            }}
          >
            Zoom to place {selectedMarker.number}
          </Button>
        )}
        <Button variant='secondary' size='xs' aria-label='Zoom in' onClick={() => zoom(1 / 1.5)}>
          +
        </Button>
        <Button variant='secondary' size='xs' aria-label='Zoom out' onClick={() => zoom(1.5)}>
          −
        </Button>
        <Button
          variant='secondary'
          size='xs'
          disabled={!cam}
          data-testid='check-reset-view'
          onClick={() => setCam(null)}
        >
          Reset view
        </Button>
      </span>
      <svg
        ref={svg}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className='h-full max-h-[70vh] min-h-64 w-full touch-none select-none bg-bgColor cursor-grab'
        data-testid='check-whole-piece'
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const was = ptrs.current.get(e.pointerId);
          if (!was) return;
          const now = { x: e.clientX, y: e.clientY };
          ptrs.current.set(e.pointerId, now);
          const all = [...ptrs.current.values()];
          if (all.length >= 2) {
            const dist = Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y);
            if (pinch.current)
              zoom(pinch.current / dist, at((all[0].x + all[1].x) / 2, (all[0].y + all[1].y) / 2));
            pinch.current = dist;
            return;
          }
          const m = svg.current?.getScreenCTM();
          if (!m) return;
          const v = vbRef.current;
          setCam({ ...v, x: v.x - (now.x - was.x) / m.a, y: v.y - (now.y - was.y) / m.d });
        }}
        onPointerUp={(e) => {
          ptrs.current.delete(e.pointerId);
          if (ptrs.current.size < 2) pinch.current = null;
        }}
        onPointerCancel={(e) => {
          ptrs.current.delete(e.pointerId);
          pinch.current = null;
        }}
      >
        <path
          d={grey}
          fill='none'
          stroke={SHEET_INK.source}
          strokeWidth={1}
          vectorEffect='non-scaling-stroke'
        />
        {stretches.map((s, i) => {
          const k = KIND_STROKE[s.kind];
          return (
            <path
              key={i}
              d={d(s.pts)}
              fill='none'
              stroke={k.color}
              strokeDasharray={k.dash}
              strokeOpacity={pick >= 0 && pick !== i ? 0.25 : 1}
              strokeWidth={pick === i ? 4 : 2.2}
              strokeLinejoin='round'
              vectorEffect='non-scaling-stroke'
              data-stretch={s.kind}
            />
          );
        })}
        {markers.map((marker, index) => (
          <g
            key={marker.key}
            transform={`translate(${pins[index].x},${pins[index].y})`}
            role='button'
            tabIndex={0}
            aria-label={`Place ${marker.number}: ${marker.label}`}
            aria-pressed={marker.selected}
            data-testid='check-place-marker'
            className='cursor-pointer'
            onPointerDown={(e) => e.stopPropagation()}
            onClick={marker.onPick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                marker.onPick();
              }
            }}
          >
            {pins[index].y !== -marker.at.y && (
              <line
                pointerEvents='none'
                x1={0}
                x2={0}
                y1={0}
                y2={-marker.at.y - pins[index].y}
                stroke={SHEET_INK.ink}
                strokeWidth={unit}
              />
            )}
            <circle
              r={12 * unit}
              fill={marker.selected ? SHEET_INK.blue : 'white'}
              stroke={SHEET_INK.ink}
              strokeWidth={unit}
            />
            <text
              textAnchor='middle'
              dominantBaseline='central'
              fontSize={13 * unit}
              fontWeight='bold'
              fill={marker.selected ? 'white' : SHEET_INK.ink}
            >
              {marker.number}
            </text>
          </g>
        ))}
        {focus && (
          <circle
            cx={focus.x}
            cy={-focus.y}
            r={vb.w / 40}
            fill='none'
            stroke={SHEET_INK.red}
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
            data-testid='check-turn-ring'
          />
        )}
      </svg>
    </span>
  );
}

/** The legend under the picture. */
export function KindLegend() {
  return (
    <span className='flex flex-wrap gap-x-4 gap-y-1'>
      {(Object.keys(KIND_STROKE) as StretchKind[]).map((k) => (
        <Text key={k} size='micro' variant='label' component='span' className='flex items-center'>
          <Swatch kind={k} />
          {KIND_WORD[k]}
        </Text>
      ))}
      <Text size='micro' variant='label' component='span' className='flex items-center'>
        <svg width={22} height={6} aria-hidden className='mr-1.5'>
          <line x1={0} y1={3} x2={22} y2={3} stroke={SHEET_INK.source} strokeWidth={1} />
        </svg>
        every line printed on the sheet
      </Text>
    </span>
  );
}

function Swatch({ kind }: { kind: StretchKind }) {
  const k = KIND_STROKE[kind];
  return (
    <svg width={22} height={6} aria-hidden className='mr-1.5 shrink-0'>
      <line
        x1={0}
        y1={3}
        x2={22}
        y2={3}
        stroke={k.color}
        strokeWidth={3}
        strokeDasharray={k.dash}
      />
    </svg>
  );
}

/** The right panel's list: one row per stretch, a click frames it. */
export function StretchList({
  stretches,
  size,
  pick,
  onPick,
}: {
  stretches: readonly Stretch[];
  size: string;
  pick: number;
  onPick: (i: number) => void;
}) {
  return (
    <span className='flex flex-col' data-testid='check-stretches'>
      {stretches.map((s, i) => (
        <Button
          key={i}
          variant='simpleReverse'
          className={cn(
            'flex h-auto w-full items-center gap-2 whitespace-normal border-b border-hairline px-0 py-2 text-left',
            pick === i && 'bg-pageBg',
          )}
          onClick={() => onPick(pick === i ? -1 : i)}
          data-testid='check-stretch'
        >
          <Swatch kind={s.kind} />
          <span className='flex flex-1 flex-col'>
            <Text size='micro' component='span'>
              {s.kind === 'print' ? `on the print of size ${size}` : KIND_WORD[s.kind]}
            </Text>
            {s.note && (
              <Text size='micro' variant='label' component='span'>
                {s.note}
              </Text>
            )}
          </span>
          <Text size='micro' component='span'>
            {fmt(s.mm)}
          </Text>
        </Button>
      ))}
    </span>
  );
}
