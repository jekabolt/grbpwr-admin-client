import { cn } from 'lib/utility';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowTopRightIcon,
  Button,
  EraserIcon,
  Input,
  Pencil1Icon,
  ResetIcon,
  ViewSwitch,
} from 'ui';
import {
  CAPTION_FAMILY,
  type Caption,
  type Edit,
  type Point,
  type Stroke,
} from '../utils/intake-edits';
import { Ink } from './intake-stage';

// DRAW AND TEXT OVER ONE PICTURE. Works on a copy: «done» hands the strokes back, «cancel» drops
// them. Points are fractions of the turned picture, the same frame the bake paints in.

export type PaintMode = 'draw' | 'text';
type Tool = 'pen' | 'arrow' | 'eraser';
type InkSet = Pick<Edit, 'strokes' | 'texts'>;

// Brand tokens only; the stroke keeps the resolved colour, because the bake paints on canvas.
const COLORS = ['bgColor', 'textColor', 'error', 'highlightColor', 'success', 'labelColor'];
const resolve = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`).trim() ||
  'currentColor';
const MODES = [
  { value: 'draw' as const, label: 'draw' },
  { value: 'text' as const, label: 'text' },
];

/** Distance from a point to a segment, in fractions of the picture width. */
function near(p: Point, s: Stroke, aspect: number, reach: number): boolean {
  const pts = s.kind === 'arrow' ? [s.points[0], s.points[s.points.length - 1]] : s.points;
  const sy = 1 / aspect;
  const d2 = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + ((a[1] - b[1]) * sy) ** 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[Math.min(i + 1, pts.length - 1)];
    const len = d2(a, b);
    let t = len
      ? ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) * sy * sy) / len
      : 0;
    t = Math.max(0, Math.min(1, t));
    const q: Point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    if (d2(p, q) <= (reach + s.width / 2) ** 2) return true;
  }
  return false;
}

export function IntakePaint({
  src,
  aspect,
  edit,
  mode: firstMode,
  onDone,
  onCancel,
}: {
  src: string;
  aspect: number;
  edit: Edit;
  mode: PaintMode;
  onDone: (ink: InkSet) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<PaintMode>(firstMode);
  const [tool, setTool] = useState<Tool>('pen');
  const [token, setToken] = useState(COLORS[2]);
  const color = resolve(token);
  const [thick, setThick] = useState(4);
  const [ink, setInk] = useState<InkSet>({ strokes: edit.strokes, texts: edit.texts });
  const [hist, setHist] = useState<InkSet[]>([]);
  const [typing, setTyping] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<Stroke | null>(null);
  const [, redraw] = useState(0);
  // The picture fits the dark field whatever its shape; the strokes sit on the same box.
  const area = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setFit(Math.floor(Math.min(el.clientWidth, el.clientHeight * (aspect || 1)))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  const width = thick / 400;
  const at = (e: React.PointerEvent): Point => {
    const r = box.current!.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  };
  const commit = (next: InkSet) => {
    setHist((h) => [...h, ink]);
    setInk(next);
  };

  const erase = (p: Point) => {
    const kept = ink.strokes.filter((s) => !near(p, s, aspect, 0.015));
    if (kept.length !== ink.strokes.length) commit({ ...ink, strokes: kept });
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = at(e);
    if (mode === 'text') {
      // A click on the picture opens a new caption there; the empty one left behind is dropped.
      const texts = ink.texts.filter((t, i) => i !== typing || t.text.trim());
      const caption: Caption = { x: p[0], y: p[1], text: '', color, size: 0.03 + thick / 600 };
      commit({ ...ink, texts: [...texts, caption] });
      setTyping(texts.length);
      e.preventDefault();
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    if (tool === 'eraser') {
      erase(p);
      live.current = { kind: 'pen', color: '', width: 0, points: [] };
      return;
    }
    live.current = { kind: tool, color, width, points: [p] };
    redraw((n) => n + 1);
  };

  const move = (e: React.PointerEvent) => {
    const s = live.current;
    if (!s) return;
    const p = at(e);
    if (tool === 'eraser') {
      erase(p);
      return;
    }
    s.points = s.kind === 'arrow' ? [s.points[0], p] : [...s.points, p];
    redraw((n) => n + 1);
  };

  const up = () => {
    const s = live.current;
    live.current = null;
    if (!s || tool === 'eraser' || !s.points.length) return;
    commit({ ...ink, strokes: [...ink.strokes, s] });
  };

  const undo = () => {
    if (!hist.length) return;
    setInk(hist[hist.length - 1]);
    setHist((h) => h.slice(0, -1));
    setTyping(null);
  };

  const type = (i: number, text: string) =>
    setInk((cur) => ({ ...cur, texts: cur.texts.map((t, j) => (j === i ? { ...t, text } : t)) }));

  const shown =
    live.current && live.current.points.length ? [...ink.strokes, live.current] : ink.strokes;
  const tools: { id: Tool; icon: React.ReactNode; label: string }[] = [
    { id: 'pen', icon: <Pencil1Icon />, label: 'pen' },
    { id: 'arrow', icon: <ArrowTopRightIcon />, label: 'arrow' },
    { id: 'eraser', icon: <EraserIcon />, label: 'eraser' },
  ];

  return (
    <div className='absolute inset-0 z-10 flex flex-col overflow-y-auto bg-textColor pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-bgColor'>
      <div className='flex flex-shrink-0 items-center justify-between px-2.5 py-2'>
        <Button
          size='sm'
          variant='simple'
          className='min-h-8 min-w-8 text-bgColor [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11'
          aria-label='undo'
          disabled={!hist.length}
          onClick={undo}
        >
          <ResetIcon />
        </Button>
        <Button
          size='sm'
          variant='simple'
          className='min-h-8 min-w-8 text-bgColor [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11'
          disabled={!ink.strokes.length && !ink.texts.length}
          onClick={() => {
            commit({ strokes: [], texts: [] });
            setTyping(null);
          }}
        >
          clear
        </Button>
      </div>

      <div className='relative flex min-h-32 flex-1 items-center gap-2.5 px-2.5'>
        <Input
          type='range'
          min={1}
          max={16}
          value={thick}
          aria-label='thickness'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setThick(Number(e.target.value))}
          className='h-40 max-h-full w-8 min-h-0 [@media(pointer:coarse)]:w-11 flex-shrink-0 appearance-auto border-0 bg-transparent p-0 accent-bgColor [direction:rtl] [writing-mode:vertical-lr]'
        />
        <div ref={area} className='flex min-w-0 flex-1 items-center justify-center self-stretch'>
          <div
            ref={box}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            className={cn('relative', mode === 'text' ? 'cursor-text' : 'cursor-crosshair')}
            style={{
              aspectRatio: String(aspect || 1),
              width: fit,
              touchAction: 'none',
            }}
          >
            <img src={src} alt='' draggable={false} className='size-full select-none object-fill' />
            <Ink strokes={shown} texts={ink.texts.filter((_, i) => i !== typing)} aspect={aspect} />
            {typing !== null && ink.texts[typing] && (
              <Input
                autoFocus
                aria-label='caption'
                value={ink.texts[typing].text}
                onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => type(typing, e.target.value)}
                onKeyDown={(e: React.KeyboardEvent) => e.key === 'Enter' && setTyping(null)}
                className='absolute min-h-0 w-auto min-w-16 -translate-y-1/2 border-0 bg-transparent p-0 font-medium outline-none'
                style={{
                  left: `${ink.texts[typing].x * 100}%`,
                  top: `${ink.texts[typing].y * 100}%`,
                  color: ink.texts[typing].color,
                  fontFamily: CAPTION_FAMILY,
                  fontSize: `calc(${ink.texts[typing].size} * ${box.current?.clientWidth ?? 600}px)`,
                  paddingLeft: `calc(${ink.texts[typing].size * 0.25} * ${box.current?.clientWidth ?? 600}px)`,
                }}
              />
            )}
          </div>
        </div>
      </div>

      <div className='flex flex-shrink-0 flex-wrap items-center gap-2.5 px-2.5 py-2'>
        {mode === 'draw' &&
          tools.map((t) => (
            <Button
              key={t.id}
              size='sm'
              variant='simple'
              aria-label={t.label}
              aria-pressed={tool === t.id}
              className={cn(
                'flex size-8 items-center justify-center p-0 text-bgColor [@media(pointer:coarse)]:size-11',
                tool === t.id ? 'opacity-100' : 'opacity-50',
              )}
              onClick={() => setTool(t.id)}
            >
              {t.icon}
            </Button>
          ))}
        <div className='flex min-w-0 items-center gap-1 overflow-x-auto'>
          {COLORS.map((c) => (
            <Button
              key={c}
              aria-label={`colour ${c}`}
              aria-pressed={token === c}
              onClick={() => {
                setToken(c);
                if (tool === 'eraser') setTool('pen');
              }}
              className={cn(
                'flex size-8 shrink-0 items-center justify-center border p-0 [@media(pointer:coarse)]:size-11',
                token === c ? 'border-bgColor' : 'border-transparent',
              )}
            >
              <span
                className='size-4 border border-labelColor'
                style={{ background: `var(--color-${c})` }}
              />
              <span className='sr-only'>{c}</span>
            </Button>
          ))}
        </div>
      </div>

      <div className='flex flex-shrink-0 flex-wrap items-center gap-2 border-t border-labelColor px-2.5 py-2'>
        <span className='inline-flex bg-bgColor p-0.5 text-textColor'>
          <ViewSwitch
            label='mode'
            value={mode}
            options={MODES}
            onChange={(m) => {
              setMode(m);
              setTyping(null);
            }}
          />
        </span>
        <div className='ml-auto flex items-center gap-2 [&>button]:min-h-8 [@media(pointer:coarse)]:[&>button]:min-h-11'>
          <Button size='sm' variant='simple' className='uppercase text-bgColor' onClick={onCancel}>
            cancel
          </Button>
          <Button
            size='sm'
            variant='simpleReverse'
            className='uppercase'
            onClick={() =>
              onDone({ strokes: ink.strokes, texts: ink.texts.filter((t) => t.text.trim()) })
            }
          >
            done
          </Button>
        </div>
      </div>
    </div>
  );
}
