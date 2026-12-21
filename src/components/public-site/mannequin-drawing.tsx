import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from 'ui';
import { viewport, type Profile } from './mannequin-profiles';

type Mannequin = Awaited<ReturnType<typeof import('./mannequin-scene').loadMannequin>>;
type Drag = { pointer: number; x: number; y: number; roll: boolean; moved: boolean };

export function MannequinDrawing({
  profile,
  onFailure,
}: {
  profile: Profile;
  onFailure: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<Mannequin['mount']>>(undefined);
  const [model, setModel] = useState<Mannequin>();
  const [active, setActive] = useState('waist');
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
      setModel(loaded);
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

  useLayoutEffect(() => {
    scene.current?.highlight(active);
  }, [model, active]);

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
    if (!start || start.pointer !== event.pointerId) return;
    const { x, y } = position(event);
    const dx = x - start.x,
      dy = y - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 3) return;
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
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < 18
    ) {
      scene.current?.reset();
    } else tap.current = { time: event.timeStamp, x: event.clientX, y: event.clientY };
  }

  return (
    <>
      <canvas
        className='lk-study-model'
        ref={canvas}
        tabIndex={0}
        role='group'
        aria-label='Rotate mannequin. Arrow keys to turn and tilt, Q and E to roll, Home to reset.'
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onKeyDown={(event) => {
          const current = scene.current;
          if (!current || event.metaKey || event.ctrlKey || event.altKey) return;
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
          event.preventDefault();
        }}
      />
      {!model && (
        <span className='lk-study-loading' role='status'>
          Loading model…
        </span>
      )}
      <div className='lk-study-measures'>
        {model?.rings.map(({ label, cm }) => (
          <Button
            type='button'
            key={label}
            aria-pressed={active === label}
            onPointerEnter={(event: PointerEvent<HTMLButtonElement>) => {
              if (event.pointerType === 'mouse') setActive(label);
            }}
            onClick={() => setActive(label)}
            onFocus={() => setActive(label)}
          >
            <span>{label}</span> <span>{cm} cm</span>
          </Button>
        ))}
      </div>
    </>
  );
}
