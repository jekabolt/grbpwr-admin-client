import { cn } from 'lib/utility';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Glyph } from '../icons/glyph';
import { Button } from './button';

export type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing' | 'done';

interface VoiceRecorderProps {
  phase: VoicePhase;
  seconds: number;
  maxSeconds?: number;
  align?: 'center' | 'end';
  /** Sample the microphone only while visible. Keep audio-rate updates out of the editor. */
  readLevel: () => number;
  onStart: () => void;
  onStop: () => void;
  onCancel: () => void;
  /** Viewport position of the inserted text, after the editor has updated. */
  textTarget?: () => { left: number; top: number } | undefined;
}

const SLIDE = 70;
const TAP_MS = 250;
const BARS = 32;
const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Wave({
  readLevel,
  processing,
}: Pick<VoiceRecorderProps, 'readLevel'> & { processing: boolean }) {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  useEffect(() => {
    if (processing) return;
    const timer = window.setInterval(() => {
      const sample = readLevel();
      setLevels((prev) => [...prev.slice(1), sample]);
    }, 65);
    return () => window.clearInterval(timer);
  }, [readLevel, processing]);

  return (
    <span className='flex h-5 min-w-0 flex-1 items-center justify-between gap-px'>
      {levels.map((level, i) => (
        <span
          key={i}
          className={cn(
            'h-full w-1 bg-current motion-safe:transition-transform motion-safe:duration-100',
            processing && 'motion-safe:animate-[voice-wave_1.2s_ease-in-out_infinite]',
          )}
          style={{
            transform: `scaleY(${Math.max(0.13, level)})`,
            animationDelay: `${i * 34}ms`,
          }}
        />
      ))}
    </span>
  );
}

// The recording ends at the caret. These transient strokes never become editor content.
function TextArrival({ textTarget }: Pick<VoiceRecorderProps, 'textTarget'>) {
  const row = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!row.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = textTarget?.();
    if (!target || target.top < 0 || target.top > window.innerHeight) return;
    const bars = Array.from(row.current.children);
    const positions = bars.map((bar) => bar.getBoundingClientRect());
    const animations = bars.map((bar, i) => {
      const x = target.left - positions[i].left;
      const y = target.top - positions[i].top;
      return bar.animate(
        [
          { opacity: 1, transform: 'translate(0,0) rotate(0deg)', easing: 'ease-in' },
          {
            offset: 0.5,
            transform: `translate(${x / 2 - 34}px, ${y * 0.32}px) rotate(-38deg)`,
            easing: 'ease-out',
          },
          { offset: 0.88, opacity: 1 },
          { opacity: 0, transform: `translate(${x}px, ${y}px) rotate(0deg) scaleY(0.35)` },
        ],
        { duration: 460, delay: i * 42 },
      );
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, []);
  return (
    <span
      aria-hidden
      ref={row}
      className='absolute inset-x-0 bottom-full flex items-center justify-center gap-1'
    >
      {[4, 8, 14, 7, 11, 6, 12, 8, 4].map((height, i) => (
        <span key={i} className='w-0.5 bg-textColor opacity-0' style={{ height }} />
      ))}
    </span>
  );
}

/** Controlled recorder. The host owns permission, capture, timeout and transcription. */
export function VoiceRecorder({
  phase,
  seconds,
  maxSeconds,
  align = 'center',
  readLevel,
  onStart,
  onStop,
  onCancel,
  textTarget,
}: VoiceRecorderProps) {
  const active = phase !== 'idle' && phase !== 'done';
  const processing = phase === 'transcribing';
  const [locked, setLocked] = useState(false);
  const [pull, setPull] = useState(0);
  const held = useRef<{ id: number | string; x: number; y: number; at: number } | null>(null);
  const discard = pull <= -1;

  useEffect(() => {
    if (!active || processing) {
      held.current = null;
      setLocked(false);
      setPull(0);
    }
    if (!active) return;
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [active, processing, onCancel]);

  const lock = () => {
    held.current = null;
    setPull(0);
    setLocked(true);
  };
  const begin = (id: number | string, x: number, y = 0) => {
    if (held.current || active) return;
    held.current = { id, x, y, at: performance.now() };
    onStart();
  };
  const release = (id: number | string) => {
    const press = held.current;
    if (!press || press.id !== id) return;
    held.current = null;
    if (discard) onCancel();
    else if (performance.now() - press.at < TAP_MS) lock();
    else if (phase === 'requesting') onCancel();
    else onStop();
  };
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault(); // Preserve the text selection and the mobile keyboard.
    if (locked && phase === 'recording') return onStop();
    if (active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    begin(e.pointerId, e.clientX, e.clientY);
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const press = held.current;
    if (press?.id !== e.pointerId) return;
    // Near the screen edge a full rightward swipe is impossible. Up also locks.
    const dx = e.clientX - press.x;
    const right = Math.min(SLIDE, Math.max(14, (window.innerWidth - press.x) * 0.7));
    const delta = dx < 0 ? dx / SLIDE : dx / right;
    if (press.y - e.clientY >= SLIDE && Math.abs(dx) < SLIDE) return lock();
    if (delta >= 1) lock();
    else setPull(Math.max(-1, delta));
  };
  const lost = (e: PointerEvent<HTMLButtonElement>) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    onCancel();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' && held.current) {
      e.preventDefault();
      lock();
    }
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat) return;
    if (locked && phase === 'recording') onStop();
    else begin(e.key, 0);
  };

  const status = processing
    ? 'transcribing'
    : phase === 'requesting'
      ? 'waiting for microphone'
      : locked
        ? 'recording locked, tap to finish'
        : discard
          ? 'release to cancel'
          : 'release to transcribe';
  return (
    <div
      className={cn(
        'pointer-events-none relative h-11 w-full max-w-72 md:h-8',
        align === 'end' ? 'ml-auto' : 'mx-auto',
      )}
    >
      <span className='sr-only' role='status'>
        {active ? status : phase === 'done' ? 'text inserted' : ''}
      </span>
      {phase === 'done' && <TextArrival textTarget={textTarget} />}
      {phase === 'recording' && (
        <span
          aria-hidden
          style={{ transform: `translateX(${pull * 6}px)` }}
          className='absolute inset-x-0 bottom-full flex justify-between bg-bgColor px-2 py-1 text-micro text-labelColor motion-safe:animate-[voice-in_200ms_ease-out] motion-safe:transition-transform motion-safe:duration-100'
        >
          {locked ? (
            <span className='mx-auto'>tap to finish</span>
          ) : (
            <>
              <span className={cn(discard && 'font-bold text-error')}>
                {discard ? 'release to cancel' : '‹ cancel'}
              </span>
              <span className={cn(pull > 0 && 'font-bold text-textColor')}>
                {align === 'end' ? 'lock ↑' : 'lock ›'}
              </span>
            </>
          )}
        </span>
      )}
      <Button
        aria-label={
          !active ? 'dictate' : locked && phase === 'recording' ? 'stop dictation' : status
        }
        title={active ? undefined : 'Hold to dictate or tap for hands-free recording'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e: PointerEvent<HTMLButtonElement>) => release(e.pointerId)}
        onPointerCancel={lost}
        onLostPointerCapture={lost}
        onContextMenu={(e: React.MouseEvent) => e.preventDefault()}
        onKeyDown={onKeyDown}
        onKeyUp={(e: KeyboardEvent<HTMLButtonElement>) => release(e.key)}
        onBlur={() => {
          if (typeof held.current?.id === 'string') onCancel();
        }}
        onClick={(e: React.MouseEvent) => {
          // Native assistive activation has no pointer or key sequence.
          if (e.detail !== 0) return;
          if (!active) {
            lock();
            onStart();
          } else if (locked && phase === 'recording') onStop();
        }}
        className={cn(
          'pointer-events-auto absolute inset-y-0 right-0 touch-none select-none overflow-hidden bg-textColor text-bgColor focus-visible:outline-bgColor! focus-visible:-outline-offset-2! [-webkit-touch-callout:none]',
          'motion-safe:transition-[width,scale] motion-safe:duration-[320ms,100ms] motion-safe:ease-[cubic-bezier(.2,.8,.2,1)] motion-safe:active:scale-[.97]',
          align === 'center' && 'left-0 mx-auto',
          active ? 'w-full' : 'w-11 hover:bg-labelColor md:w-8',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'absolute inset-0 m-auto grid size-8 place-items-center motion-safe:transition-[scale,opacity,filter] motion-safe:duration-200',
            active && 'scale-75 opacity-0 blur-[3px]',
          )}
        >
          <Glyph name='mic' />
        </span>
        {active && (
          <span
            aria-hidden
            className='flex h-full items-center gap-3 whitespace-nowrap px-3 motion-safe:animate-[voice-in_200ms_ease-out]'
          >
            {phase === 'requesting' ? (
              <span className='flex-1 text-control'>waiting for microphone</span>
            ) : (
              <>
                <span
                  className={cn(
                    'flex shrink-0 items-center gap-2 tabular-nums',
                    (locked || processing) && 'pl-8',
                  )}
                >
                  {!processing &&
                    (locked ? (
                      <Glyph name='lock' className='size-4' />
                    ) : (
                      <span className='size-2 bg-error' />
                    ))}
                  {time(seconds)}
                  {!processing && maxSeconds && (
                    <span className='-ml-1 text-micro opacity-75'>/ {time(maxSeconds)}</span>
                  )}
                </span>
                {processing && <span className='text-control'>transcribing</span>}
                <Wave readLevel={readLevel} processing={processing} />
                {locked ? (
                  <span className='size-3 bg-current' />
                ) : (
                  pull !== 0 && (
                    <Glyph
                      name={pull < 0 ? 'close' : 'lock'}
                      className={cn('size-4', discard && 'text-error')}
                      style={{
                        opacity: Math.abs(pull),
                        transform: `scale(${0.7 + Math.abs(pull) * 0.5})`,
                      }}
                    />
                  )
                )}
              </>
            )}
          </span>
        )}
      </Button>
      {active && (locked || processing || phase === 'requesting') && (
        <Button
          aria-label='cancel dictation'
          onPointerDown={(e: PointerEvent) => e.preventDefault()}
          onClick={onCancel}
          className='pointer-events-auto absolute inset-y-0 left-0 motion-safe:animate-[voice-in_200ms_120ms_both] grid w-11 place-items-center text-bgColor hover:bg-labelColor focus-visible:outline-bgColor! focus-visible:-outline-offset-2!'
        >
          <Glyph name='close' />
        </Button>
      )}
    </div>
  );
}
