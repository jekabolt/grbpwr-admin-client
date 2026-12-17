import { cn } from 'lib/utility';
import { useRef } from 'react';
import {
  arrowHead,
  CAPTION_FONT,
  type Caption,
  type Edit,
  type Rect,
  type Stroke,
} from '../utils/intake-edits';

// THE PICTURE AS IT WILL BE SENT: turned, mirrored, with its strokes and captions drawn on top and
// the crop frame over it. The screen draws strokes as SVG in the same fractions the bake paints on
// canvas, so what is seen here is what lands in the bucket.

const VB = 1000;

export function Ink({
  strokes,
  texts,
  aspect,
  className,
}: {
  strokes: Stroke[];
  texts: Caption[];
  aspect: number;
  className?: string;
}) {
  const W = VB;
  const H = VB / (aspect || 1);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio='none'
      className={cn('pointer-events-none absolute inset-0 size-full', className)}
      aria-hidden='true'
    >
      {strokes.map((s, i) => {
        const sw = Math.max(1, s.width * W);
        if (s.kind === 'arrow' && s.points.length) {
          const a = s.points[0];
          const b = s.points[s.points.length - 1];
          const [l, tip, r] = arrowHead(s, W, H);
          return (
            <g key={i} stroke={s.color} strokeWidth={sw} strokeLinecap='round' fill='none'>
              <line x1={a[0] * W} y1={a[1] * H} x2={b[0] * W} y2={b[1] * H} />
              <polyline
                points={`${l[0]},${l[1]} ${tip[0]},${tip[1]} ${r[0]},${r[1]}`}
                strokeLinejoin='round'
              />
            </g>
          );
        }
        return (
          <polyline
            key={i}
            points={s.points.map(([x, y]) => `${x * W},${y * H}`).join(' ')}
            stroke={s.color}
            strokeWidth={sw}
            strokeLinecap='round'
            strokeLinejoin='round'
            fill='none'
          />
        );
      })}
      {texts.map((t, i) =>
        t.text.trim() ? (
          <text
            key={i}
            x={t.x * W + t.size * W * 0.25}
            y={t.y * H}
            fill={t.color}
            dominantBaseline='middle'
            style={{ font: CAPTION_FONT.replace('{px}', String(t.size * W)) }}
          >
            {t.text}
          </text>
        ) : null,
      )}
    </svg>
  );
}

type Grip = 'move' | 'nw' | 'ne' | 'sw' | 'se';
const MIN = 0.06;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The crop frame: drag inside to move, a corner to resize. `ratio` locks width/height in pixels. */
export function CropFrame({
  rect,
  picAspect,
  ratio,
  onChange,
}: {
  rect: Rect;
  picAspect: number;
  ratio?: number;
  onChange: (next: Rect) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ grip: Grip; x: number; y: number; start: Rect } | null>(null);

  const down = (grip: Grip) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const host = box.current?.parentElement?.getBoundingClientRect();
    if (!host) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = {
      grip,
      x: (e.clientX - host.left) / host.width,
      y: (e.clientY - host.top) / host.height,
      start: rect,
    };
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const host = box.current?.parentElement?.getBoundingClientRect();
    if (!d || !host) return;
    const dx = (e.clientX - host.left) / host.width - d.x;
    const dy = (e.clientY - host.top) / host.height - d.y;
    const s = d.start;
    if (d.grip === 'move') {
      onChange({ ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) });
      return;
    }
    const west = d.grip === 'nw' || d.grip === 'sw';
    const north = d.grip === 'nw' || d.grip === 'ne';
    const right = s.x + s.w;
    const bottom = s.y + s.h;
    let w = clamp(west ? s.w - dx : s.w + dx, MIN, west ? right : 1 - s.x);
    let h = clamp(north ? s.h - dy : s.h + dy, MIN, north ? bottom : 1 - s.y);
    if (ratio) {
      // Width leads; height follows the ratio in pixels and both shrink to stay inside.
      const hFor = (ww: number) => (ww * picAspect) / ratio;
      const maxH = north ? bottom : 1 - s.y;
      h = hFor(w);
      if (h > maxH) {
        h = maxH;
        w = (h * ratio) / picAspect;
      }
    }
    onChange({ x: west ? right - w : s.x, y: north ? bottom - h : s.y, w, h });
  };

  const up = () => {
    drag.current = null;
  };

  const corner = (grip: Exclude<Grip, 'move'>, cls: string) => (
    <span
      onPointerDown={down(grip)}
      className={cn('absolute size-3.5 border-bgColor', cls)}
      style={{ touchAction: 'none' }}
    />
  );

  const dim = 'pointer-events-none absolute bg-overlay';
  return (
    <>
      <div className={dim} style={{ left: 0, top: 0, right: 0, height: `${rect.y * 100}%` }} />
      <div
        className={dim}
        style={{ left: 0, right: 0, bottom: 0, height: `${(1 - rect.y - rect.h) * 100}%` }}
      />
      <div
        className={dim}
        style={{
          left: 0,
          top: `${rect.y * 100}%`,
          width: `${rect.x * 100}%`,
          height: `${rect.h * 100}%`,
        }}
      />
      <div
        className={dim}
        style={{
          right: 0,
          top: `${rect.y * 100}%`,
          width: `${(1 - rect.x - rect.w) * 100}%`,
          height: `${rect.h * 100}%`,
        }}
      />
      <div
        ref={box}
        onPointerDown={down('move')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className='absolute cursor-move border border-bgColor'
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.w * 100}%`,
          height: `${rect.h * 100}%`,
          touchAction: 'none',
        }}
      >
        {corner('nw', '-left-0.5 -top-0.5 cursor-nwse-resize border-l-2 border-t-2')}
        {corner('ne', '-right-0.5 -top-0.5 cursor-nesw-resize border-r-2 border-t-2')}
        {corner('sw', '-bottom-0.5 -left-0.5 cursor-nesw-resize border-b-2 border-l-2')}
        {corner('se', '-bottom-0.5 -right-0.5 cursor-nwse-resize border-b-2 border-r-2')}
      </div>
    </>
  );
}

/** The picture box: fits the space by its own aspect, never scrolls. */
export function Stage({
  src,
  video,
  aspect,
  edit,
  frame,
  ratio,
  onCrop,
  maxHeight,
  children,
}: {
  src: string;
  video?: boolean;
  aspect: number;
  edit?: Edit;
  frame?: boolean;
  ratio?: number;
  onCrop?: (r: Rect) => void;
  maxHeight: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className='relative mx-auto overflow-hidden bg-textColor'
      style={{
        aspectRatio: String(aspect || 1),
        width: `min(100%, calc(${maxHeight} * ${aspect || 1}))`,
      }}
    >
      {video ? (
        <video src={src} className='size-full object-contain' controls muted />
      ) : (
        <img src={src} alt='' draggable={false} className='size-full select-none object-fill' />
      )}
      {edit && <Ink strokes={edit.strokes} texts={edit.texts} aspect={aspect} />}
      {edit && frame && onCrop && (
        <CropFrame rect={edit.crop} picAspect={aspect} ratio={ratio} onChange={onCrop} />
      )}
      {children}
    </div>
  );
}
