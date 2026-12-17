import { adminService } from 'api/api';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useEffect, useRef, useState } from 'react';
import { Button, Close, Glyph, Text } from 'ui';

/**
 * ГОЛОСОВОЙ ВВОД В РЕДАКТОР (лекало L, макет DYcmNdqZCGMJ26dsQnL1A1, вариант 1).
 *
 * mic → запись (таймер, уровень, stop, ×) → «···» → сервер (TranscribeVoice: модель слышит звук,
 * отдаёт сырой текст и тот же текст аккуратным markdown) → markdown встаёт на место курсора;
 * `raw` показывает сырой текст, `undo` снимает вставку.
 *
 * Звук нигде не хранится: запись живёт в памяти вкладки до ответа сервера. На сервер уходит WAV
 * 16 кГц моно 16 бит — его принимают все модели со звуком (webm/opus — нет), 5 минут ≈ 9.6 МБ.
 */

export const VOICE_MAX_SECONDS = 300;
const RATE = 16000;
const BARS = 12;

type Phase = 'idle' | 'rec' | 'proc' | 'done';

interface Rec {
  stream: MediaStream;
  mr: MediaRecorder;
  ctx: AudioContext;
  timer: number;
  cancel: boolean;
}

export interface VoiceInput {
  phase: Phase;
  secs: number;
  levels: number[];
  raw: string;
  showRaw: boolean;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  toggleRaw: () => void;
  undo: () => void;
  close: () => void;
}

export const voiceSupported = () =>
  typeof window !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia;

export function useVoiceInput(insert: (md: string) => void, undoInsert: () => void): VoiceInput {
  const { showMessage } = useSnackBarStore();
  const [phase, setPhase] = useState<Phase>('idle');
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [raw, setRaw] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const rec = useRef<Rec | null>(null);
  const alive = useRef(true);
  const insertRef = useRef(insert);
  insertRef.current = insert;

  const release = (r: Rec) => {
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx.close().catch(() => {});
    if (rec.current === r) rec.current = null;
  };

  useEffect(
    () => () => {
      alive.current = false;
      const r = rec.current;
      if (!r) return;
      r.cancel = true;
      if (r.mr.state !== 'inactive') r.mr.stop();
      release(r);
    },
    [],
  );

  const transcribe = async (blob: Blob) => {
    setPhase('proc');
    try {
      const wav = await toWav16k(blob);
      const res = await adminService.TranscribeVoice({ audio: await toBase64(wav) });
      const md = (res.markdown || res.raw || '').trim();
      if (!md) throw new Error('nothing was recognised');
      if (!alive.current) return;
      insertRef.current(md);
      setRaw((res.raw || md).trim());
      setShowRaw(false);
      setPhase('done');
    } catch (e) {
      if (!alive.current) return;
      showMessage(voiceError(e), 'error');
      setPhase('idle');
    }
  };

  const start = async () => {
    if (rec.current || phase === 'proc') return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      showMessage('microphone blocked', 'error');
      return;
    }
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const mr = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const r: Rec = { stream, mr, ctx, timer: 0, cancel: false };
    mr.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    mr.onstop = () => {
      release(r);
      if (r.cancel) {
        setPhase('idle');
        return;
      }
      void transcribe(new Blob(chunks, { type: mr.mimeType }));
    };
    const began = performance.now();
    r.timer = window.setInterval(() => {
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      setLevels((l) => [...l.slice(1), Math.min(1, peak / 64)]);
      const s = (performance.now() - began) / 1000;
      setSecs(Math.floor(s));
      if (s >= VOICE_MAX_SECONDS && mr.state === 'recording') mr.stop();
    }, 100);
    rec.current = r;
    mr.start();
    setSecs(0);
    setLevels(Array(BARS).fill(0));
    setPhase('rec');
  };

  return {
    phase,
    secs,
    levels,
    raw,
    showRaw,
    start: () => void start(),
    stop: () => {
      const r = rec.current;
      if (r && r.mr.state === 'recording') r.mr.stop();
    },
    cancel: () => {
      const r = rec.current;
      if (!r) return;
      r.cancel = true;
      if (r.mr.state === 'recording') r.mr.stop();
      else release(r);
      setPhase('idle');
    },
    toggleRaw: () => setShowRaw((v) => !v),
    undo: () => {
      undoInsert();
      setPhase('idle');
    },
    close: () => setPhase('idle'),
  };
}

function voiceError(e: unknown): string {
  const msg = e instanceof Error ? e.message : '';
  const status = (e as { status?: number })?.status;
  if (/not configured|misconfigured/.test(msg)) return 'voice not connected';
  if (/nothing was recognised/.test(msg)) return 'nothing heard';
  if (/too short/.test(msg)) return 'too short';
  if (/longer than/.test(msg)) return 'too long';
  if (status === 429 || /busy|in the last hour/.test(msg)) return 'voice busy, try later';
  return 'voice failed';
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Кнопка в полосе инструментов: mic, во время записи — красная точка. */
export function VoiceTool({
  voice,
  className,
  keepFocus,
}: {
  voice: VoiceInput;
  className: string;
  keepFocus: object;
}) {
  const on = voice.phase === 'rec';
  return (
    <Button
      type='button'
      variant='default'
      aria-label={on ? 'stop dictation' : 'dictate'}
      aria-pressed={on}
      disabled={voice.phase === 'proc'}
      {...keepFocus}
      onClick={on ? voice.stop : voice.start}
      className={className}
    >
      <Glyph name='mic' className={on ? 'text-error' : undefined} />
    </Button>
  );
}

/** Полоса под инструментами: запись / ··· / raw + undo. */
export function VoiceBar({ voice, keepFocus }: { voice: VoiceInput; keepFocus: object }) {
  if (voice.phase === 'idle') return null;
  const cell = 'min-h-11 px-3 text-micro md:min-h-8';
  return (
    <div className='flex flex-col border-t border-hairline'>
      <div className='flex items-center gap-3 pl-3'>
        {voice.phase === 'rec' && (
          <>
            <span className='text-error' aria-hidden>
              ●
            </span>
            <Text size='small' component='span' className='tabular-nums'>
              {clock(voice.secs)} / {clock(VOICE_MAX_SECONDS)}
            </Text>
            <span className='flex h-4 flex-1 items-center gap-0.5' aria-hidden>
              {voice.levels.map((l, i) => (
                <span
                  key={i}
                  className='w-0.5 bg-textColor'
                  style={{ height: `${Math.max(2, Math.round(l * 16))}px` }}
                />
              ))}
            </span>
            <Button
              type='button'
              variant='default'
              {...keepFocus}
              onClick={voice.stop}
              className={cell}
            >
              stop
            </Button>
            <Close aria-label='cancel dictation' {...keepFocus} onClick={voice.cancel} />
          </>
        )}
        {voice.phase === 'proc' && (
          <Text size='small' component='span' variant='label' className='flex-1 py-2'>
            ···
          </Text>
        )}
        {voice.phase === 'done' && (
          <>
            <span className='flex-1' />
            <Button
              type='button'
              variant='default'
              aria-pressed={voice.showRaw}
              {...keepFocus}
              onClick={voice.toggleRaw}
              className={cn(cell, voice.showRaw && 'bg-pageBg')}
            >
              raw
            </Button>
            <Button
              type='button'
              variant='default'
              {...keepFocus}
              onClick={voice.undo}
              className={cell}
            >
              undo
            </Button>
            <Close {...keepFocus} onClick={voice.close} />
          </>
        )}
      </div>
      {voice.phase === 'done' && voice.showRaw && (
        <Text
          size='small'
          component='p'
          className='whitespace-pre-wrap border-t border-hairline px-3 py-2'
        >
          {voice.raw}
        </Text>
      )}
    </div>
  );
}

async function toWav16k(blob: Blob): Promise<Uint8Array> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void ctx.close().catch(() => {});
  }
  const len = Math.max(1, Math.ceil(decoded.duration * RATE));
  const off = new OfflineAudioContext(1, len, RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  tag(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return out;
}

function toBase64(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',', 2)[1] ?? '');
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(new Blob([bytes as BlobPart]));
  });
}
