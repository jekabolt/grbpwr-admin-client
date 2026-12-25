import { dragIntent, type DragIntent } from '../drag-intent';
import { useEffect, useRef, useState } from 'react';
import { Button, ChevronRightIcon, ResetIcon } from 'ui';
import { useDrape } from './design';
import { TailorPattern } from './tailor-pattern';
import './tailor.css';

const typingDelay = 300;
const characterMs = 42;
const second = 5050;
const sleeveStart = 3420;
const sleeveDuration = 740;
const firstDone = sleeveStart + sleeveDuration;
const end = second + 3860 + 790;
const requests = [
  {
    text: 'Make both sleeves 12 cm longer',
    result: 'Sleeves · 30 → 42 cm',
    start: 0,
    finish: firstDone,
  },
  {
    text: 'Make the shirt black and add a chest pocket',
    result: 'Black poplin · Chest pocket added',
    start: second,
    finish: end,
  },
].map((request) => ({
  ...request,
  sent: request.start + typingDelay + request.text.length * characterMs,
}));
const progress = (time: number, start: number, duration: number) => {
  const x = Math.max(0, Math.min(1, (time - start) / duration));
  return x * x * (3 - 2 * x);
};

function usePlayback(ready: boolean) {
  const chat = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false);
  const [paused, pause] = useState(false);
  const [position, seek] = useState(0);
  const [review, setReview] = useState<number | null>(null);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const done = position >= end;
  const latest = done ? 2 : position >= firstDone ? 1 : 0;
  const step = review ?? latest;
  const time = review === 0 ? 0 : review === 1 ? firstDone : position;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => show(entry.intersectionRatio >= 0.5), {
      threshold: 0.5,
    });
    if (chat.current) observer.observe(chat.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!ready || !visible || done || paused || review !== null) return;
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
  }, [ready, visible, done, paused, review]);
  function toggle() {
    pause(!paused);
  }
  function undo() {
    // Discard a partially typed second request while inspecting the first edit.
    if (!done) seek(firstDone);
    setReview(step - 1);
  }
  function redo() {
    setReview(step + 1 === latest ? null : step + 1);
  }
  return {
    chat,
    time,
    paused,
    reduced,
    toggle,
    undo,
    redo,
    canUndo: step > 0,
    canRedo: step < latest,
    original: review === 0,
    showPlayback: !done && review === null,
  };
}

function TailorChat({ time, original }: { time: number; original: boolean }) {
  if (original) {
    return (
      <>
        <div>SH–01 / Short-sleeve shirt</div>
        <div className='lp-tailor-status'>Blue poplin · 30 cm sleeves</div>
      </>
    );
  }
  const active = requests.find(({ sent }) => time < sent);
  const count = active
    ? Math.max(0, Math.floor((time - active.start - typingDelay) / characterMs))
    : 0;
  return (
    <>
      {requests.map(({ text, result, sent, finish }) =>
        time < sent ? null : (
          <div className='lp-tailor-turn' key={text}>
            <div>{`> ${text}`}</div>
            <div className='lp-tailor-status' role='status'>
              {time < finish ? (
                'thinking...'
              ) : (
                <details>
                  <summary>
                    Worked for {Math.round((finish - sent) / 1000)}s
                    <ChevronRightIcon width={14} height={14} aria-hidden />
                  </summary>
                  {result}
                </details>
              )}
            </div>
          </div>
        ),
      )}
      <div className='lp-tailor-request' aria-hidden='true'>
        {`> ${active?.text.slice(0, count) ?? ''}`}
      </div>
    </>
  );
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
  const {
    chat,
    time,
    paused,
    reduced,
    showPlayback,
    toggle,
    undo,
    redo,
    canUndo,
    canRedo,
    original,
  } = usePlayback(!!view || failed);
  const [angle, turn] = useState(0);
  const drag = useRef<{ id: number; intent: DragIntent; x: number; angle: number } | null>(null);
  const next = time >= second;
  const patternLength = progress(time, 2650, reduced ? 1 : 620);
  const sleeve = progress(time, sleeveStart, reduced ? 1 : sleeveDuration);
  const pocket = time >= second + 3140;
  const dye = progress(time, second + 3860, 790);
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
            {view || failed ? (
              <TailorChat time={time} original={original} />
            ) : (
              <div role='status'>Loading shirt…</div>
            )}
          </div>
          <div className='lp-tailor-history' role='group' aria-label='AI Tailor edits'>
            <Button disabled={!canUndo} onClick={undo}>
              <ResetIcon aria-hidden /> Undo
            </Button>
            <Button disabled={!canRedo} onClick={redo}>
              <ResetIcon aria-hidden /> Redo
            </Button>
            {showPlayback && (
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
