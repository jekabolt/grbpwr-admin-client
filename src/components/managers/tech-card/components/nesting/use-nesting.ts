// Worker lifecycle + run state for the раскладка modal. The worker spawns on first parse,
// survives re-runs (pieces stay parsed in it), and dies with the modal.
import { fetchMediaBlob } from 'lib/features/media-blob';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NestConfig, NestResult, PieceDTO, Unit } from 'lib/nesting/types';
import { NEST_DEFAULTS } from 'lib/nesting/types';
import { NestingWorkerClient } from 'lib/nesting/worker/client';
import { NO_DXF_DOWNLOADED, sheetDownloadFailed } from './dxf-warnings';

export type NestingFile = { name: string; url: string };

export type ParseState =
  | { phase: 'idle' }
  | { phase: 'loading' } // CDN fetch + worker parse
  | {
      phase: 'ready';
      parseId: number;
      pieces: PieceDTO[];
      detectedUnit: Exclude<Unit, 'auto'>;
      warnings: string[];
      // ПОЛНОТА РАЗБОРА, СТРУКТУРНО, А НЕ ПОДСТРОКОЙ В warnings.
      //
      // `ready` НЕ значит «разобраны все файлы»: не скачавшийся с CDN лист и лист, на котором
      // упал разбор, стоят по одному предупреждению каждый, а набор блоков молча УМЕНЬШАЕТСЯ.
      // Для всех, кто утверждает про то, что В файлах есть (сопоставление, пересчёт × на
      // изделие), это безвредно. Но потребитель, делающий вывод ИЗ ОТСУТСТВИЯ блока, по такому
      // разбору выносит приговор живой детали кроя: модалка «детали кроя из DXF» предлагает
      // удалить её, а сохранение карточки уносит вместе с ней строки рецепта колорвеев и
      // замеренные площади — восстанавливать неоткуда.
      //
      // Поэтому признак структурный: сколько файлов отдали и сколько реально доехало до блоков.
      // Догадка по тексту предупреждения не годится — она ломается на первой же правке формулировки.
      filesTotal: number;
      filesParsed: number;
      // ВТОРОЙ СПОСОБ ПОТЕРЯТЬ БЛОК, тише первого (находка 1 второго адверсарного ревью). Файл
      // прочитался ЦЕЛИКОМ, а отдельные вставки внутри него до геометрии не доехали: INSERT на
      // отсутствующее определение, вложенность глубже предела, исчерпанный бюджет инстансов
      // (lib/nesting/dxf/transform.ts). Снаружи такой разбор неотличим от полного, а деталь
      // пропущенного блока — от исчезнувшей из чертежа. Считается ЧИСЛОМ на всю пачку, ровно как
      // filesParsed: догадываться по тексту предупреждения нельзя ни там, ни здесь.
      blocksSkipped: number;
      // ЧТО ЧЕРТЁЖ ВООБЩЕ СОДЕРЖИТ — имена верхнеуровневых вставок, встреченных разбором, в
      // написании файла (находка 1 третьего адверсарного ревью). Это НЕ то же, что имена блоков в
      // `pieces`: между блоком и деталью лежит геометрия (сшивка цепочек, порог площади, отбор
      // внешнего контура, sanitizeLoop), и она законно возвращает ноль контуров по блоку, который в
      // файле есть. Раскладке нужен `pieces` — ей нечего класть без контура. А вопрос «детали
      // больше нет в чертеже» обязан задаваться ЭТОМУ набору: иначе неудавшаяся геометрия читается
      // как исчезновение и деталь предлагается удалить вместе со строками рецепта и замерами.
      blockNames: string[];
      // filesParsed === filesTotal И blocksSkipped === 0. Вынесено полем, чтобы «набор неполон»
      // проверялся ОДНИМ выражением у всех потребителей, а не сборкой условия в каждом: собранное
      // на месте условие однажды соберут не полностью, и это будет молчаливая потеря данных.
      complete: boolean;
    }
  | { phase: 'error'; message: string };

export type RunState =
  | { phase: 'idle' }
  | {
      phase: 'running';
      jobId: number;
      generation: number;
      best: NestResult | null;
      nfp: { done: number; total: number } | null;
      stopping: boolean;
    }
  | { phase: 'done'; result: NestResult; stopped: boolean };

// «стоп» is a soft cancel first (the GA returns best-so-far); if the worker stays silent
// this long, it gets terminated — and since the parsed pieces died with it, parse reruns.
const HARD_STOP_MS = 1500;
// Progress frames closer than this are dropped — every frame re-renders a full SVG.
const PROGRESS_MIN_MS = 250;

export function useNesting(files: NestingFile[] | null) {
  const clientRef = useRef<NestingWorkerClient | null>(null);
  const [parse, setParse] = useState<ParseState>({ phase: 'idle' });
  const [run, setRun] = useState<RunState>({ phase: 'idle' });
  const [unitOverride, setUnitOverride] = useState<Unit>('auto');
  // Bumped when a hard stop kills the worker (the parse lived in it) — reruns the effect.
  const [parseNonce, setParseNonce] = useState(0);
  const jobRef = useRef<number | null>(null);
  const hardStopTimer = useRef<number | null>(null);
  const lastFrameTs = useRef(0);

  const client = useCallback((): NestingWorkerClient => {
    if (!clientRef.current) clientRef.current = new NestingWorkerClient();
    return clientRef.current;
  }, []);

  // Parse whenever the modal opens with files or the unit override changes. Files are
  // fetched from the CDN (direct → media-proxy) and read before posting to avoid WebKit worker File I/O failures.
  useEffect(() => {
    if (!files || files.length === 0) {
      setParse({ phase: 'idle' });
      setRun({ phase: 'idle' });
      return;
    }
    let dead = false;
    setParse({ phase: 'loading' });
    setRun({ phase: 'idle' });
    (async () => {
      try {
        // allSettled: one unreachable CDN object must not discard the files that fetched.
        const settled = await Promise.allSettled(
          files.map(async (f) => ({
            name: f.name,
            sheetBuffer: await (await fetchMediaBlob(f.url)).arrayBuffer(),
          })),
        );
        if (dead) return;
        const fetched: { name: string; sheetBuffer: ArrayBuffer }[] = [];
        const fetchWarnings: string[] = [];
        settled.forEach((s, i) => {
          if (s.status === 'fulfilled') fetched.push(s.value);
          else fetchWarnings.push(sheetDownloadFailed(files[i].name));
        });
        if (fetched.length === 0) {
          setParse({ phase: 'error', message: NO_DXF_DOWNLOADED });
          return;
        }
        const out = await client().parse(fetched, {
          unit: unitOverride,
          tol: NEST_DEFAULTS.tol,
          tolChain: NEST_DEFAULTS.tolChain,
        });
        if (dead) return;
        // Неполнота копится в ТРЁХ местах и обязана считаться в одном: лист мог не скачаться с CDN
        // (allSettled выше), мог упасть на разборе уже скачанным (failedFiles из воркера) — и мог
        // прочитаться целиком, недосчитавшись отдельных блоков внутри (skippedBlocks). Третий случай
        // не виден ни по одному из первых двух: файлов «разобрано столько же, сколько отдали».
        const filesParsed = fetched.length - out.failedFiles;
        setParse({
          phase: 'ready',
          parseId: out.parseId,
          pieces: out.pieces,
          detectedUnit: out.detectedUnit,
          warnings: [...fetchWarnings, ...out.warnings],
          filesTotal: files.length,
          filesParsed,
          blocksSkipped: out.skippedBlocks,
          blockNames: out.blockNames,
          complete: filesParsed === files.length && out.skippedBlocks === 0,
        });
      } catch (e) {
        if (!dead) setParse({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      dead = true;
    };
  }, [files, unitOverride, client, parseNonce]);

  // The worker dies with the component — no orphaned GA burning CPU after close.
  useEffect(() => {
    return () => {
      if (hardStopTimer.current != null) window.clearTimeout(hardStopTimer.current);
      if (probeStopTimer.current != null) window.clearTimeout(probeStopTimer.current);
      clientRef.current?.terminate();
      clientRef.current = null;
    };
  }, []);

  const start = useCallback(
    (parseId: number, config: NestConfig) => {
      lastFrameTs.current = 0;
      const { id, done } = client().nest(parseId, config, (p) => {
        // Coalesce frames — but never drop the first one or NFP-phase ticks (cheap).
        const now = Date.now();
        if (p.phase === 'ga' && now - lastFrameTs.current < PROGRESS_MIN_MS) return;
        lastFrameTs.current = now;
        setRun((prev) => {
          if (prev.phase !== 'running' || prev.jobId !== id) return prev;
          if (p.phase === 'nfp') {
            return { ...prev, nfp: { done: p.nfpDone ?? 0, total: p.nfpTotal ?? 0 } };
          }
          return { ...prev, nfp: null, generation: p.generation ?? prev.generation, best: p.best ?? prev.best };
        });
      });
      jobRef.current = id;
      setRun({ phase: 'running', jobId: id, generation: 0, best: null, nfp: null, stopping: false });
      done
        .then((result) => {
          if (jobRef.current === id) jobRef.current = null;
          if (hardStopTimer.current != null) {
            window.clearTimeout(hardStopTimer.current);
            hardStopTimer.current = null;
          }
          setRun((prev) =>
            prev.phase === 'running' && prev.jobId === id
              ? { phase: 'done', result, stopped: prev.stopping }
              : prev,
          );
        })
        .catch(() => {
          // Terminated (modal closed / hard stop) or crashed — run state resolves elsewhere.
          if (jobRef.current === id) jobRef.current = null;
          setRun((prev) => (prev.phase === 'running' && prev.jobId === id ? { phase: 'idle' } : prev));
        });
    },
    [client],
  );

  const stop = useCallback(() => {
    const id = jobRef.current;
    if (id == null) return;
    setRun((prev) => (prev.phase === 'running' && prev.jobId === id ? { ...prev, stopping: true } : prev));
    client().cancel(id);
    // Hard fallback: a worker stuck inside uninterruptible geometry gets terminated. The
    // parsed pieces die with it, so the parse effect reruns via the nonce.
    if (hardStopTimer.current != null) window.clearTimeout(hardStopTimer.current);
    hardStopTimer.current = window.setTimeout(() => {
      hardStopTimer.current = null;
      if (jobRef.current !== id) return; // soft cancel delivered in time
      jobRef.current = null;
      client().terminate();
      setRun((prev) => {
        if (prev.phase !== 'running' || prev.jobId !== id) return prev;
        return prev.best ? { phase: 'done', result: prev.best, stopped: true } : { phase: 'idle' };
      });
      setParseNonce((n) => n + 1);
    }, HARD_STOP_MS);
  }, [client]);

  const resetRun = useCallback(() => {
    setRun((prev) => (prev.phase === 'done' ? { phase: 'idle' } : prev));
  }, []);

  // Read the files again (a warning's «retry» after a failed download).
  const reparse = useCallback(() => setParseNonce((n) => n + 1), []);

  // ПРОБНЫЙ ПРОГОН («fit to the table»): тот же воркер, но без run-состояния — ни холст, ни
  // кнопки не видят пробу. Один пробный за раз; cancelProbe просит воркер вернуть лучшее.
  const probeRef = useRef<number | null>(null);
  const probeStopTimer = useRef<number | null>(null);
  const probe = useCallback(
    async (parseId: number, config: NestConfig): Promise<NestResult> => {
      const { id, done } = client().nest(parseId, config, () => {});
      probeRef.current = id;
      try {
        return await done;
      } finally {
        if (probeRef.current === id) probeRef.current = null;
      }
    },
    [client],
  );
  // Отмена пробы — как stop(): сперва мягкая (воркер возвращает лучшее), а если воркер застрял в
  // непрерываемой геометрии и молчит HARD_STOP_MS — terminate(). Он отклоняет обещание пробы
  // («nesting worker terminated»), так что fitToTable выходит через catch и снимает «fitting…»;
  // разобранные детали умерли вместе с воркером — разбор перезапускается через nonce.
  const cancelProbe = useCallback(() => {
    const id = probeRef.current;
    if (id == null) return;
    client().cancel(id);
    if (probeStopTimer.current != null) window.clearTimeout(probeStopTimer.current);
    probeStopTimer.current = window.setTimeout(() => {
      probeStopTimer.current = null;
      if (probeRef.current !== id) return; // мягкая отмена дошла вовремя
      probeRef.current = null;
      client().terminate();
      setParseNonce((n) => n + 1);
    }, HARD_STOP_MS);
  }, [client]);

  return {
    parse,
    run,
    start,
    stop,
    resetRun,
    reparse,
    unitOverride,
    setUnitOverride,
    probe,
    cancelProbe,
  };
}
