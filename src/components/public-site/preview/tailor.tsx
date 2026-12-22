import { dragIntent, type DragIntent } from '../drag-intent';
import { useEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import { useDrape } from './design';
import { TailorPattern } from './tailor-pattern';
import './tailor.css';

const requests = [
  'Make both sleeves 12 cm longer.',
  'Make the shirt black and add a chest pocket.',
];
const second = 5050;
const end = second + 3860 + 790;
const progress = (time: number, start: number, duration: number) => {
  const x = Math.max(0, Math.min(1, (time - start) / duration));
  return x * x * (3 - 2 * x);
};

function usePlayback(ready: boolean) {
  const chat = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false);
  const [paused, pause] = useState(false);
  const [time, seek] = useState(0);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const done = time >= end;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => show(entry.intersectionRatio >= 0.5), {
      threshold: 0.5,
    });
    if (chat.current) observer.observe(chat.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!ready || !visible || done || paused) return;
    let last = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      if (now - last >= 32) {
        const elapsed = Math.min(now - last, 100);
        seek((t) => Math.min(t + elapsed, end));
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [ready, visible, done, paused]);
  function toggle() {
    pause(!paused);
  }
  return { chat, time, paused, reduced, done, toggle };
}

function FlatPreview({ length, dye }: { length: number; dye: number }) {
  const x = 68 * length;
  return (
    <svg viewBox='0 0 540 480' aria-hidden='true'>
      <path
        fill={dye > 0.5 ? 'var(--lk-ink)' : 'var(--shirt-cotton)'}
        d={`M220 42Q270 62 320 42L416 92L${466 + x} ${190 + x}l-76 38L390 189V430H150V189L${150 - x} ${228 + x}l-76-38L124 92Z`}
      />
      <path
        className='lp-grain'
        d='M270 89V430M220 42L208 107L270 89L332 107L320 42M150 189L159 74M390 189L381 74'
      />
      {[123, 177, 231, 285, 339, 393].map((y) => (
        <circle key={y} fill='currentColor' cx='270' cy={y} r='4' />
      ))}
      {dye > 0.8 && (
        <path className='lp-grain' d='M305 154H364V215L358 221H311L305 215ZM305 164H364' />
      )}
    </svg>
  );
}

export function Tailor() {
  const { canvas, view, failed } = useDrape('tailor');
  const { chat, time, paused, reduced, done, toggle } = usePlayback(!!view || failed);
  const [angle, turn] = useState(0);
  const drag = useRef<{ id: number; intent: DragIntent; x: number; angle: number } | null>(null);
  const next = time >= second;
  const request = requests[next ? 1 : 0];
  const elapsed = next ? time - second : time;
  const typed = request.slice(0, Math.max(0, Math.floor((elapsed - 300) / 42)));
  const typing = typed.length < request.length;
  const patternLength = progress(time, 2650, reduced ? 1 : 620);
  const sleeve = progress(time, 3420, reduced ? 1 : 740);
  const pocket = time >= second + 3140;
  const dye = progress(time, second + 3860, 790);
  const busy = !typing && (next ? dye < 1 : sleeve < 1);
  const status =
    !view && !failed
      ? 'Loading shirt…'
      : typing
        ? 'AI Tailor'
        : next
          ? !pocket
            ? 'Drafting pocket…'
            : dye < 1
              ? 'Updating shirt…'
              : 'Black poplin · Chest pocket added'
          : patternLength < 1
            ? 'Extending sleeves…'
            : sleeve < 1
              ? 'Updating shirt…'
              : 'Sleeves · 30 → 42 cm';
  useEffect(() => {
    view?.edit(sleeve, dye);
  }, [view, sleeve, dye]);
  useEffect(() => {
    view?.rotate(angle);
  }, [view, angle]);
  const action = paused ? 'Resume' : 'Pause';

  return (
    <section className='lp-document lp-tailor' id='fitting' aria-labelledby='fit-heading'>
      <div className='lp-tailor-inner'>
        <div className='lp-intro'>
          <h2 id='fit-heading'>Turn fitting notes into pattern edits.</h2>
          <p>
            Tell AI Tailor what to change. Watch the pattern pieces update, then turn the shirt to
            check the result in 3D.
          </p>
        </div>
        <div className='lp-tailor-board' data-paused={paused}>
          <TailorPattern length={patternLength} pocket={pocket} active={time >= 1870 && !next} />
          <div className='lp-tailor-shirt'>
            {failed ? (
              <FlatPreview length={sleeve} dye={dye} />
            ) : (
              <canvas
                ref={canvas}
                aria-label='Rotate the shirt by dragging or using the left and right arrow keys'
                tabIndex={0}
                onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0) return;
                  drag.current = { id: e.pointerId, intent: dragIntent(e), x: e.clientX, angle };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (drag.current?.id === e.pointerId && drag.current.intent(e) === 'drag')
                    turn(
                      drag.current.angle +
                        ((e.clientX - drag.current.x) * 4) / e.currentTarget.clientWidth,
                    );
                }}
                onLostPointerCapture={(e) => {
                  if (drag.current?.id === e.pointerId) drag.current = null;
                }}
                onKeyDown={(e) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
                  e.preventDefault();
                  turn(e.key === 'Home' ? 0 : angle + (e.key === 'ArrowLeft' ? -0.2 : 0.2));
                }}
              />
            )}
          </div>
          <div ref={chat} className='lp-tailor-chat'>
            <div>
              <div role='status' className='lp-tailor-status'>
                {busy && <span className='lp-tailor-spinner' aria-hidden='true' />}
                {status}
              </div>
              <span className='sr-only'>{request}</span>
              <div className='lp-tailor-request' aria-hidden='true' data-typing={typing}>
                {typed}
              </div>
            </div>
            {!done && (
              <Button variant='underline' aria-label={action + ' AI Tailor demo'} onClick={toggle}>
                {action}
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
