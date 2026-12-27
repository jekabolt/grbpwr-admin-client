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
import { Arrow } from '../icons/arrow';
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
}

const SLIDE = 70;
const TAP_MS = 250;
const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// A single hairline. Smooth the mic level, with a quick attack and a softer
// falloff. The outer ends stay still even on loud syllables.
function Wave({ readLevel }: Pick<VoiceRecorderProps, 'readLevel'>) {
  const path = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const line = path.current!;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last = performance.now();
    let level = 0;
    const draw = (now: number) => {
      const dt = Math.max(0, now - last);
      last = now;
      const sample = readLevel();
      level += (sample - level) * (1 - Math.exp(-dt / (sample > level ? 35 : 160)));
      const t = now / 1000;
      const amplitude = motion.matches ? 0 : 11 * Math.sqrt(level);
      let d = 'M0 12.5';
      for (let x = 2; x < 400; x += 2) {
        const envelope = Math.sin((Math.PI * x) / 400) ** 2;
        const wave =
          0.65 * Math.sin(x * 0.14 + t * 9) +
          0.25 * Math.sin(x * 0.21 + t * 5) +
          0.1 * Math.sin(x * 0.32 + t * 12);
        d += ` L${x} ${(12.5 + amplitude * envelope * wave).toFixed(2)}`;
      }
      line.setAttribute('d', d + ' L400 12.5');
      if (!motion.matches) frame = requestAnimationFrame(draw);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      draw(performance.now());
    };
    start();
    motion.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener('change', start);
    };
  }, [readLevel]);

  return (
    <svg
      viewBox='0 0 400 24'
      preserveAspectRatio='none'
      className='h-6 w-full [mask-image:linear-gradient(90deg,transparent,black_18%,black_82%,transparent)]'
      fill='none'
      stroke='currentColor'
    >
      <path ref={path} strokeWidth='1' vectorEffect='non-scaling-stroke' />
    </svg>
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
    const dy = press.y - e.clientY;
    const delta = dy > Math.abs(dx) ? dy / SLIDE : dx < 0 ? dx / SLIDE : dx / right;
    if (delta >= 1) lock();
    else setPull(Math.max(-1, delta));
  };
  const lost = (e: PointerEvent<HTMLButtonElement>) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    onCancel();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === 'ArrowRight' || e.key === 'ArrowUp') && held.current) {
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
  const recording = phase === 'recording';
  const nearLimit = maxSeconds !== undefined && seconds >= maxSeconds - 30;
  return (
    <div
      className={cn(
        'pointer-events-none relative h-8 w-full [@media(pointer:coarse)]:h-11',
        'bg-textColor',
        !active &&
          'motion-safe:transition-[clip-path] motion-safe:duration-[260ms] motion-safe:ease-[cubic-bezier(.2,0,0,1)]',
        active
          ? '[clip-path:inset(0)]'
          : align === 'end'
            ? '[clip-path:inset(0_0_0_calc(100%_-_32px))] [@media(pointer:coarse)]:[clip-path:inset(0_0_0_calc(100%_-_44px))]'
            : '[clip-path:inset(0_calc(50%_-_16px))] [@media(pointer:coarse)]:[clip-path:inset(0_calc(50%_-_22px))]',
        align === 'center' && 'mx-auto max-w-96',
      )}
    >
      <span className='sr-only' role='status'>
        {active ? status : phase === 'done' ? 'text inserted' : ''}
      </span>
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
          'pointer-events-auto absolute inset-y-0 right-0 touch-none select-none text-bgColor focus-visible:outline-bgColor! focus-visible:-outline-offset-2! [-webkit-touch-callout:none] press:translate-y-0! press:bg-transparent!',
          align === 'center' && 'left-0 mx-auto',
          active ? 'w-full' : 'w-8 hover:bg-bgColor/10 [@media(pointer:coarse)]:w-11',
        )}
      >
        {!active ? (
          <span className='grid h-full place-items-center motion-safe:animate-[voice-in_160ms_ease-out]'>
            <Glyph name='mic' />
          </span>
        ) : (
          <span
            aria-hidden
            className='flex h-full items-center gap-3 whitespace-nowrap pl-14 md:gap-4 md:pl-15 motion-safe:animate-[voice-in_180ms_70ms_both]'
          >
            {recording && (
              <span className='flex items-center gap-2.5 tabular-nums'>
                <span
                  data-voice-rec
                  className='size-2 shrink-0 rounded-full bg-error motion-safe:animate-pulse'
                />
                {time(seconds)}
                {nearLimit && (
                  <span className='-ml-1 text-control opacity-75'>/ {time(maxSeconds)}</span>
                )}
              </span>
            )}
            {processing || phase === 'requesting' ? (
              <span className='flex-1 pr-14 text-control md:pr-15'>{status}</span>
            ) : (
              <span className='relative flex min-w-0 flex-1 items-center'>
                {discard ? (
                  <span className='w-full text-center text-control'>release to cancel</span>
                ) : (
                  <Wave readLevel={readLevel} />
                )}
              </span>
            )}
            {recording && (
              <span className='relative flex h-full w-12 shrink-0 items-center justify-center before:absolute before:left-0 before:h-5 before:w-px before:bg-bgColor/25'>
                <span
                  className='absolute inset-0 bg-bgColor motion-safe:transition-opacity motion-safe:duration-100'
                  style={{ opacity: Math.max(pull, 0) * 0.3 }}
                />
                {locked ? (
                  <span className='size-3 bg-current motion-safe:animate-[voice-in_160ms_ease-out]' />
                ) : (
                  <>
                    <Arrow className={cn('size-3', align === 'center' && 'rotate-90')} />
                    <Glyph name='lock' className='size-5' />
                  </>
                )}
              </span>
            )}
          </span>
        )}
      </Button>
      {active && (
        <Button
          aria-label='cancel dictation'
          title='Cancel dictation'
          onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
          onClick={onCancel}
          style={{
            backgroundColor:
              pull < 0
                ? `color-mix(in srgb, var(--color-error) ${-pull * 100}%, transparent)`
                : undefined,
          }}
          className={cn(
            'pointer-events-auto absolute inset-y-0 left-0 grid w-8 place-items-center [@media(pointer:coarse)]:w-11 text-bgColor before:absolute before:right-0 before:h-5 before:w-px before:bg-bgColor/25 hover:bg-bgColor/15 focus-visible:outline-bgColor! focus-visible:-outline-offset-2!',
            discard && 'text-textColor!',
          )}
        >
          <Glyph name='close' />
        </Button>
      )}
    </div>
  );
}
