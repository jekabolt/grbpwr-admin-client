import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { viewport, type Profile } from './mannequin-profiles';

type Mannequin = Awaited<ReturnType<typeof import('./mannequin-scene').loadMannequin>>;
type Scene = ReturnType<Mannequin['mount']>;
type Drag = { pointer: number; x: number; y: number; roll: boolean; moved: boolean };

export function MannequinDrawing({
  profile,
  onFailure,
}: {
  profile: Profile;
  onFailure: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene>(undefined);
  const [ready, setReady] = useState(false);
  const active = useRef(-1);
  const [reading, setReading] = useState<ReturnType<Scene['highlight']>>();
  const drag = useRef<Drag>(undefined);
  const tap = useRef<{ time: number; x: number; y: number }>(undefined);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      const { loadMannequin } = await import('./mannequin-scene');
      if (cancelled) return;
      const loaded = await loadMannequin(profile);
      if (cancelled || !canvas.current) return;
      scene.current = loaded.mount(canvas.current);
      setReady(true);
    }
    start().catch(() => {
      if (!cancelled) onFailure();
    });
    return () => {
      cancelled = true;
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [profile, onFailure]);

  function show(index = -1) {
    if (!scene.current || active.current === index) return;
    active.current = index;
    setReading(scene.current.highlight(index));
  }

  function position(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) * viewport.width) / bounds.width - viewport.centreX,
      y: ((event.clientY - bounds.top) * viewport.height) / bounds.height - viewport.centreY,
    };
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const { x, y } = position(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x, y, roll: Math.hypot(x, y) > 158, moved: false };
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    const { x, y } = position(event);
    if (!start) {
      if (event.pointerType === 'mouse') show(scene.current?.pick(x, y));
      return;
    }
    if (start.pointer !== event.pointerId) return;
    const dx = x - start.x,
      dy = y - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 3) return;
    show();
    if (start.roll) {
      // Signed angle between successive rays, continuous across the -π / π boundary.
      scene.current?.rotate(0, 0, Math.atan2(start.y * x - start.x * y, start.x * x + start.y * y));
    } else {
      scene.current?.rotate(dy * 0.012, dx * 0.012, 0);
    }
    drag.current = { ...start, x, y, moved: true };
  }
  function stop(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    drag.current = undefined;
    const last = tap.current;
    tap.current = undefined;
    if (start.moved || event.type !== 'pointerup') return;
    if (
      last &&
      event.timeStamp - last.time < 350 &&
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < 12
    ) {
      show();
      scene.current?.reset();
    } else {
      tap.current = { time: event.timeStamp, x: event.clientX, y: event.clientY };
      show(scene.current?.pick(start.x, start.y));
    }
  }

  return (
    <>
      <canvas
        className='lk-study-model'
        ref={canvas}
        tabIndex={0}
        role='group'
        aria-label='Rotate mannequin. Arrow keys to turn and tilt, Q and E to roll, Home to reset. Press 1, 2 or 3 for chest, waist or hip.'
        onPointerDown={begin}
        onPointerMove={move}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') show();
        }}
        onBlur={() => show()}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onKeyDown={(event) => {
          const current = scene.current;
          if (!current || event.metaKey || event.ctrlKey || event.altKey) return;
          if (['1', '2', '3'].includes(event.key)) {
            show(Number(event.key) - 1);
            return;
          }
          if (event.key === 'Escape') {
            show();
            return;
          }
          const step = Math.PI / 18;
          switch (event.key.toLowerCase()) {
            case 'arrowleft':
              current.rotate(0, -step, 0);
              break;
            case 'arrowright':
              current.rotate(0, step, 0);
              break;
            case 'arrowup':
              current.rotate(-step, 0, 0);
              break;
            case 'arrowdown':
              current.rotate(step, 0, 0);
              break;
            case 'q':
              current.rotate(0, 0, step);
              break;
            case 'e':
              current.rotate(0, 0, -step);
              break;
            case 'home':
              current.reset();
              break;
            default:
              return;
          }
          show();
          event.preventDefault();
        }}
      />
      {!ready && (
        <span className='lk-study-loading' role='status'>
          Loading model…
        </span>
      )}
      {reading && (
        <output
          className='lk-study-reading'
          style={{
            left: `${(reading.x / viewport.width) * 100}%`,
            top: `${(reading.y / 384) * 100}%`,
          }}
        >
          <span className='sr-only'>{reading.label} </span>
          {reading.cm} cm
        </output>
      )}
    </>
  );
}
