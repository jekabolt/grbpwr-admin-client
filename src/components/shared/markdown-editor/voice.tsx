import { abortableAdminService } from 'api/api';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Close, Text, type VoicePhase } from 'ui';

/** Audio stays in memory. TranscribeVoice accepts a 16 kHz mono PCM WAV, never an attachment. */
export const VOICE_MAX_SECONDS = 300;
const RATE = 16000;

export const voiceSupported = () =>
  typeof window !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  typeof AudioContext !== 'undefined' &&
  typeof OfflineAudioContext !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia;

export function useVoiceInput(insert: (md: string) => void, undoInsert: () => void) {
  const { showMessage } = useSnackBarStore();
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [raw, setRaw] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const session = useRef<AbortController | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const level = useRef<() => number>(() => 0);
  const insertRef = useRef(insert);
  insertRef.current = insert;

  const cancel = useCallback(() => {
    session.current?.abort();
    session.current = null;
    setPhase('idle');
  }, []);

  useEffect(() => () => session.current?.abort(), []);

  const transcribe = async (blob: Blob, signal: AbortSignal) => {
    try {
      const audio = await toBase64(await toWav16k(blob));
      if (signal.aborted) return;
      const res = await abortableAdminService(signal).TranscribeVoice({ audio });
      if (signal.aborted) return;
      const md = res.markdown?.trim() || res.raw?.trim();
      if (!md) throw new Error('nothing was recognised');
      insertRef.current(md);
      setRaw(res.raw?.trim() || md);
      setShowRaw(false);
      setPhase('done');
    } catch (e) {
      if (signal.aborted) return;
      showMessage(voiceError(e), 'error');
      setPhase('idle');
    } finally {
      if (!signal.aborted) session.current = null;
    }
  };

  const stop = () => {
    if (recorder.current?.state !== 'recording') return;
    setPhase('transcribing');
    recorder.current.stop();
  };

  const start = async () => {
    if (session.current) return;
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    setPhase('requesting');
    setSeconds(0);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      if (signal.aborted) return;
      cancel();
      showMessage('microphone blocked', 'error');
      return;
    }

    // Permission may arrive after a discard, an editor close or a newer recording.
    let ctx: AudioContext | undefined;
    let timer: number | undefined;
    const release = () => {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      void ctx?.close().catch(() => {});
    };
    if (signal.aborted) return release();
    const fail = () => {
      if (signal.aborted) return;
      cancel();
      showMessage('recording failed', 'error');
    };
    const cleanup = () => {
      const mr = recorder.current;
      if (mr?.state === 'recording') mr.stop();
      recorder.current = null;
      level.current = () => 0;
      release();
    };
    signal.addEventListener('abort', cleanup, { once: true });
    try {
      ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      level.current = () => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        return Math.min(1, peak / 64);
      };
      const mr = new MediaRecorder(stream);
      recorder.current = mr;
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mr.onerror = fail;
      mr.onstop = () => {
        if (signal.aborted) return;
        signal.removeEventListener('abort', cleanup);
        cleanup();
        setPhase('transcribing');
        void transcribe(new Blob(chunks, { type: mr.mimeType }), signal);
      };
      mr.start();
      const began = performance.now();
      timer = window.setInterval(() => {
        const s = Math.floor((performance.now() - began) / 1000);
        setSeconds(s);
        if (s >= VOICE_MAX_SECONDS) stop();
      }, 250);
      setPhase('recording');
    } catch {
      fail();
    }
  };

  return {
    phase,
    seconds,
    readLevel: useCallback(() => level.current(), []),
    raw,
    showRaw,
    onStart: start,
    onStop: stop,
    onCancel: cancel,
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

export function VoiceBar({
  voice,
  keepFocus,
}: {
  voice: ReturnType<typeof useVoiceInput>;
  keepFocus: object;
}) {
  if (voice.phase !== 'done') return null;
  const cell = 'min-h-11 px-3 text-micro md:min-h-8';
  return (
    <div className='flex flex-col border-t border-hairline'>
      <div className='flex items-center gap-3 pl-3'>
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
      </div>
      {voice.showRaw && (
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
