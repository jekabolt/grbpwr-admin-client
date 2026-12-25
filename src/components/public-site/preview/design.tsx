import { useCanvasGrab } from '../use-canvas-grab';
import { dragIntent, type DragIntent } from '../drag-intent';
import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { Button, ZoomInIcon, ZoomOutIcon } from 'ui';
import { StudyGrid } from '../pattern-study';
import type { ShirtSpec } from './first-pack';
import block from './block.svg';
import cut from './front.json';
import embroidery from './embroidery.png';
import sample from './sample-01.webp';

type Placement = { x: number; y: number; left: boolean };
export type Print = Placement & { width: number; mark: number };
export const artworkFor = (mark: number) => (mark ? embroidery : block);
type Props = { print: Print; spec: ShirtSpec; onChange: (p: Placement) => void };
type Drape = ReturnType<Awaited<ReturnType<typeof import('./shirt-scene').prepareDrape>>['mount']>;
// Match stations on the right front, mirrored for the left front.
const notches = [
  [135.27, 30.56],
  [95.6, 189.06],
  [13.38, 458.15],
  [31.54, 723.27],
  [319.5, 712.4],
  [266.28, 60.57],
];
export const initialPrint = { x: 182, y: 295, left: false };
const limit = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));

function Shirt({ print }: { print: Print }) {
  const scale = 0.073;
  const side = print.left ? 1 : -1;
  const x = print.left ? print.x : cut.width - print.x;
  return (
    <div className='lp-shirt'>
      <img
        width={1122}
        height={1402}
        loading='lazy'
        src={sample}
        alt='Short-sleeve poplin shirt with the selected artwork'
      />
      <div
        className='lp-stamp'
        style={{
          clipPath: print.left
            ? 'polygon(52% 17%,72% 17%,74% 89%,52% 89%)'
            : 'polygon(28% 17%,48% 17%,48% 89%,26% 89%)',
        }}
      >
        <img
          src={artworkFor(print.mark)}
          alt=''
          style={{
            left: 50 + side * (1 + x * scale) + '%',
            width: print.width * scale + '%',
            top: 7 + print.y * 0.104 + '%',
          }}
        />
      </div>
    </div>
  );
}

export function useDrape(mode: 'placement' | 'tailor') {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<Drape>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let closed = false;
    let mounted: Drape | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || closed) return;
        observer.disconnect();
        import('./shirt-scene')
          .then((m) => m.prepareDrape())
          .then((model) => {
            if (closed || !canvas.current) {
              model.disposeModel();
              return;
            }
            mounted = model.mount(canvas.current, mode);
            setView(mounted);
          })
          .catch(() => {
            if (!closed) fail(true);
          });
      },
      { rootMargin: '500px' },
    );
    if (canvas.current) observer.observe(canvas.current);
    return () => {
      observer.disconnect();
      closed = true;
      mounted?.dispose();
    };
  }, [mode]);
  return { canvas, view, failed };
}

function PlacementBoard({ print, spec, onChange }: Props) {
  const { canvas, view, failed } = useDrape('placement');
  const [detail, setDetail] = useState(true);
  const [angle, turn] = useState(print.left ? -0.22 : 0.22);
  const [image, loaded] = useState<HTMLImageElement>();
  useEffect(() => {
    const img = new Image();
    img.onload = () => loaded(img);
    img.src = artworkFor(print.mark);
    return () => {
      img.onload = null;
    };
  }, [print.mark]);
  useEffect(() => {
    view?.zoom(detail);
  }, [detail, view]);
  useEffect(() => {
    view?.rotate(angle);
  }, [angle, view]);
  useEffect(() => {
    if (image) view?.paint(print, image);
  }, [print, image, view]);
  useEffect(() => {
    view?.setTrims(spec);
  }, [spec, view]);
  const drag = useRef<{
    intent: DragIntent;
    id: number;
    dx: number;
    dy: number;
    turning: boolean;
  } | null>(null);
  useCanvasGrab(canvas, drag);
  const flat = useRef<SVGSVGElement>(null);
  useCanvasGrab(flat, drag);
  function change({ x, y, left }: Placement) {
    // Keep the centre inside the cut edge, including the curved armhole.
    const inset = y < 245 ? 90 : 36;
    const u = limit(left ? cut.width - x : x, inset, 303);
    onChange({ left, x: left ? Math.round(cut.width - u) : u, y: limit(y, 96, 717) });
  }
  function locate(e: PointerEvent<Element>) {
    if (e.currentTarget instanceof SVGSVGElement) {
      const matrix = e.currentTarget.getScreenCTM();
      if (!matrix) return null;
      const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
      return { x, y, left: print.left };
    }
    return view?.pick(e.clientX, e.clientY);
  }
  function start(e: PointerEvent<Element>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    if (e.pointerType !== 'touch') e.preventDefault();
    const p = locate(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    const inside =
      p &&
      p.left === print.left &&
      Math.max(Math.abs(p.x - print.x), Math.abs(p.y - print.y)) < print.width / 2;
    const turning = e.currentTarget instanceof HTMLCanvasElement && !inside;
    drag.current = {
      intent: dragIntent(e, !turning),
      id: e.pointerId,
      turning,
      dx: turning ? e.clientX : p && inside ? p.x - print.x : 0,
      dy: p && inside ? p.y - print.y : 0,
    };
    if (p && !inside && !turning && e.pointerType !== 'touch') change(p);
  }
  function move(e: PointerEvent<Element>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || d.intent(e) !== 'drag') return;
    if (d.turning) {
      const delta = e.clientX - d.dx;
      d.dx = e.clientX;
      turn((a) => a + delta * 0.011);
    } else {
      const p = locate(e);
      if (p) change({ ...p, x: p.x - d.dx, y: p.y - d.dy });
    }
  }
  function arrows(e: KeyboardEvent<Element>) {
    if (e.currentTarget instanceof HTMLCanvasElement) {
      if (e.key === 'Home') turn(0);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        turn((a) => a + (e.key === 'ArrowLeft' ? -0.2 : 0.2));
      else return;
      e.preventDefault();
      return;
    }
    const steps: Record<string, number[]> = {
      ArrowLeft: [-5, 0],
      ArrowRight: [5, 0],
      ArrowUp: [0, -5],
      ArrowDown: [0, 5],
    };
    const delta = steps[e.key];
    if (!delta) return;
    e.preventDefault();
    change({ ...print, x: print.x + delta[0], y: print.y + delta[1] });
  }
  function release(e: PointerEvent<Element>) {
    if (drag.current?.id === e.pointerId) drag.current = null;
  }
  const pointer = {
    onPointerDown: start,
    onPointerMove: move,
    onPointerUp: (e: PointerEvent<Element>) => {
      const d = drag.current;
      release(e);
      if (
        d?.id !== e.pointerId ||
        d.turning ||
        d.intent(e) !== 'pending' ||
        !(e.currentTarget instanceof SVGSVGElement)
      )
        return;
      const p = locate(e);
      if (p && Math.max(Math.abs(p.x - print.x), Math.abs(p.y - print.y)) >= print.width / 2)
        change(p);
    },
    onPointerCancel: release,
    onLostPointerCapture: release,
    onKeyDown: arrows,
    tabIndex: 0,
  };
  const path = print.left ? cut.FP_L : cut.FP_R;
  const ZoomIcon = detail ? ZoomOutIcon : ZoomInIcon;
  const zoomLabel = detail ? 'Show full shirt' : 'Zoom in on fabric';
  return (
    <div className='lp-placement lk-study-stage'>
      <svg className='lp-grid' viewBox='0 0 540 384' preserveAspectRatio='none' aria-hidden='true'>
        <StudyGrid />
      </svg>
      <div className='lp-piece'>
        <strong>{print.left ? 'Left' : 'Right'} front</strong>
        <svg
          ref={flat}
          viewBox={`-20 -20 ${cut.width + 40} ${cut.height + 40}`}
          {...pointer}
          aria-label='Move artwork on flat pattern using pointer or arrow keys'
        >
          <defs>
            <clipPath id='shirt-cut'>
              <path d={path} />
            </clipPath>
          </defs>
          <path className='lk-cut-shadow' d={path} />
          <path className='lk-cut-outline' d={path} />
          <g clipPath='url(#shirt-cut)'>
            <image
              href={artworkFor(print.mark)}
              x={print.x - print.width / 2}
              y={print.y - print.width / 2}
              width={print.width}
              height={print.width}
            />
          </g>
          {notches.map(([x, y]) => (
            <circle
              key={y}
              className='lk-cut-notch'
              cx={print.left ? cut.width - x : x}
              cy={y}
              r={5.5}
            />
          ))}
        </svg>
        <small>
          {print.x} × {print.y} mm
        </small>
      </div>
      <div className='lp-drape'>
        {failed ? (
          <Shirt print={print} />
        ) : (
          <canvas
            ref={canvas}
            {...pointer}
            aria-label='Drag the artwork to move it. Drag the fabric or use the left and right arrow keys to rotate. Home faces forward.'
          />
        )}
        {!view && !failed && <span>Loading 3D…</span>}
        {failed ? (
          <small>3D unavailable · Flat preview</small>
        ) : (
          <Button
            className='lp-zoom'
            aria-label={zoomLabel}
            title={zoomLabel}
            onClick={() => setDetail(!detail)}
          >
            <ZoomIcon width={22} height={22} aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

export function PrintPlacement(props: Props) {
  return (
    <section className='lp-chapter lp-design' id='design' aria-labelledby='design-heading'>
      <div className='lp-copy'>
        <h2 id='design-heading'>Place your {props.print.mark ? 'embroidery' : 'print'} in 3D.</h2>
        <p>
          Move the artwork on the shirt and see its position on the flat pattern. Drag the fabric to
          turn the mannequin and check how the artwork wraps around the body.
        </p>
      </div>
      <PlacementBoard {...props} />
    </section>
  );
}
