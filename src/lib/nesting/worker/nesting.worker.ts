/* global __APP_RELEASE__ */
// Worker entry: owns the parsed pieces (keyed by parse job) so re-nesting with new
// settings never re-parses, and the GA runs off the main thread with cooperative yields
// so cancel/progress messages drain mid-run.
import { announceWorkerReady } from 'lib/worker-load';
import type {
  NestConfig,
  ParseOpts,
  ParseSheet,
  PieceDTO,
  WorkerRequest,
  WorkerResponse,
} from '../types';
import { parseSheets, type SheetBytes } from './parse-files';
import { packPieces } from './piece-transfer';
import { IndexedDbParseCacheStorage, ParseCache } from './parse-cache';
import {
  parseCachedSources,
  type CachedParsedSheet,
  type ParseSource,
} from './parse-cached-sources';
import { orientToGrain } from '../geom/grain-orient';
import { applySeamAllowance } from '../geom/seam-allowance';
import { nest } from '../nest';
import { fetchMediaBytes } from 'lib/features/media-blob';
import { rollSearch, type RollSearchJob } from 'lib/pattern-export/roll-search';
import { runGradeMapJobs } from 'lib/fusing-dxf/grade-map-job';

const post = (msg: WorkerResponse, transfer: ArrayBuffer[] = []) => {
  (
    self as unknown as {
      postMessage: (message: WorkerResponse, transfer: ArrayBuffer[]) => void;
    }
  ).postMessage(msg, transfer);
};

const PARSE_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const release = typeof __APP_RELEASE__ === 'string' ? __APP_RELEASE__.trim() : '';
// Production worker filenames are content-hashed. The git release is preferable because it also
// changes when parser inputs outside this chunk's graph change; keeping the hashed URL as well
// protects builds made from a dirty tree or without release metadata. Either changing invalidates
// the entry, while the schema prefix lets transport/cache migrations invalidate explicitly.
const parserVersion = `packed-v1:${release || 'no-release'}:${new URL(self.location.href).pathname}`;
// One worker belongs to a single page. Only the page knows its workspace.
let parseCache: ParseCache<CachedParsedSheet> | undefined;
let cacheName: string | undefined;

// The live parse, keyed by its job id — a nest request must name the parse it was
// configured against, so a job racing a newer parse is rejected instead of silently
// nesting the wrong geometry. parseSeq guards the commit: two overlapping parses (awaits
// interleave) resolve last-started-wins.
let currentParse: { id: number; pieces: PieceDTO[] } | null = null;
let parseSeq = 0;
const cancelled = new Set<number>();

function postParsed(
  id: number,
  seq: number,
  out: Awaited<ReturnType<typeof parseSheets>>,
  expectedFiles: number,
  sourceIndices?: number[],
  downloadFailedIndices?: number[],
): void {
  const {
    pieces,
    detectedUnit,
    warnings,
    failedFiles,
    skippedBlocks,
    blockNames,
    manifests,
    manifestDistrust,
  } = out;

  // Every file that reached parsing failed → that's an error, not a note with an empty piece list.
  // Zero means URL downloads all failed; the main thread owns that localized verdict.
  if (expectedFiles > 0 && failedFiles === expectedFiles) {
    post({ type: 'error', id, message: warnings.join('; ') || "couldn't parse DXF" });
    return;
  }
  if (pieces.length === 0 && warnings.length === 0 && expectedFiles > 0)
    warnings.push('no closed piece contours were found in the files');
  // Commit only when no newer parse started while this one awaited.
  if (seq === parseSeq) currentParse = { id, pieces };

  const packedPieces = packPieces(pieces);
  post(
    {
      type: 'parsed',
      id,
      packedPieces,
      detectedUnit,
      warnings,
      failedFiles,
      skippedBlocks,
      blockNames,
      manifests,
      manifestDistrust,
      ...(sourceIndices ? { sourceIndices } : {}),
      ...(downloadFailedIndices ? { downloadFailedIndices } : {}),
    },
    [packedPieces.coordinates.buffer as ArrayBuffer],
  );
}

async function handleParse(id: number, files: ParseSheet[], opts: ParseOpts): Promise<void> {
  const seq = ++parseSeq;
  // Disk files are read one at a time inside parseSheets' per-sheet error boundary.
  // Already downloaded sheets arrive as buffers so the worker doesn't reopen a synthetic File.
  const sheets: SheetBytes[] = files.map((file) => ({
    name: file.name,
    open: () => ('sheetBuffer' in file ? Promise.resolve(file.sheetBuffer) : file.arrayBuffer()),
  }));

  // Same call the node probe makes (scripts/nest-probe.mjs) — the measurement has to walk
  // the pipeline the operator walks, not a second copy of it.
  const parsed = await parseSheets(sheets, opts);
  // failedFiles едет вместе с блоками: «часть листов не прочиталась» — это разница между
  // «в чертеже такого блока нет» и «мы про него ничего не знаем», и различить их может только
  // главный поток, у которого есть карточка. skippedBlocks — та же разница, но ВНУТРИ листа,
  // который прочитался: пропущенная вставка блока делает набор дырявым, ничем себя не выдавая.
  // blockNames — третья: блок прочитан, но контура из него не вышло, и `pieces` про него молчит,
  // хотя в чертеже он есть. Присутствие спрашивают у него, геометрию — у `pieces`.
  postParsed(id, seq, parsed, files.length);
}

async function handleParseSources(
  id: number,
  sources: ParseSource[],
  opts: ParseOpts,
  databaseName: string,
  proxyHeaders?: Record<string, string>,
): Promise<void> {
  const seq = ++parseSeq;
  if (!databaseName || (cacheName && cacheName !== databaseName)) {
    throw new Error('unexpected parse cache');
  }
  cacheName = databaseName;
  parseCache ??= new ParseCache<CachedParsedSheet>(
    new IndexedDbParseCacheStorage<CachedParsedSheet>(databaseName),
    PARSE_CACHE_MAX_BYTES,
  );
  const result = await parseCachedSources(sources, opts, parserVersion, parseCache, (source) =>
    fetchMediaBytes(source.url, undefined, proxyHeaders),
  );
  postParsed(
    id,
    seq,
    result.parsed,
    result.sourceIndices.length,
    result.sourceIndices,
    result.downloadFailedIndices,
  );
}

async function handleNest(id: number, parseId: number, config: NestConfig): Promise<void> {
  if (!currentParse || currentParse.id !== parseId) {
    post({ type: 'error', id, message: 'the piece data is stale — re-run the DXF parse' });
    return;
  }
  // Разворот по долевой и ПРИПУСК НА ШОВ делаются ЗДЕСЬ, на той же геометрии, которую увидит
  // движок. Раньше разворот жил на главном потоке и сюда не доезжал: через NestConfig едут
  // только идентификаторы и числа, так что детали укладывались как нарисованы, а экран
  // показывал повёрнутые контуры с чужими размещениями. Обе функции чистые и вызываются с теми
  // же аргументами на главном потоке — значит обе стороны получают побайтово одно и то же.
  //
  // Порядок тот же, что на экране: сначала развернуть по долевой, потом раздуть. Раздуваются
  // ТОЛЬКО детали из задания — в разборе лежит вся градация на всех слоях, и раздувать сотню
  // лишних контуров значило бы платить за них временем на каждом прогоне.
  const wanted = new Set(config.pieces.map((p) => p.pieceId));
  const oriented = orientToGrain(currentParse.pieces, config.grainLayer).pieces;
  const seam = applySeamAllowance(
    oriented.filter((p) => wanted.has(p.id)),
    config.seamAllowanceCm,
  );
  const result = await nest(
    seam.pieces,
    config,
    () => cancelled.has(id),
    (p) =>
      post({
        type: 'progress',
        id,
        phase: p.phase,
        generation: p.generation,
        best: p.best,
        nfpDone: p.nfpDone,
        nfpTotal: p.nfpTotal,
      }),
  );
  // Оболочка вместо детали — В ПРЕДУПРЕЖДЕНИЯ РЕЗУЛЬТАТА, а не только в левую панель.
  //
  // Когда обход внешней грани срывается (после лестницы попыток это стало редкостью, но не
  // невозможностью), контур заменяется выпуклой оболочкой: у полочки это заливает пройму и
  // горловину. Расход при этом завышен — то есть по ткани безопасно, — но плоттерный файл
  // отдаёт оболочку на слое CUT, и резак режет ПО НЕЙ. «Безопасно по расходу» и «безопасно
  // резать» здесь расходятся, и второе важнее.
  //
  // Предупреждения результата едут в сохранённый маркер, поэтому это увидит и тот, кто откроет
  // раскладку завтра, а не только тот, кто смотрел на панель в момент прогона.
  if (seam.hulled.length > 0) {
    result.warnings = [
      ...(result.warnings ?? []),
      `the contour was replaced by a convex hull (the seam allowance didn't work out): ${seam.hulled.join(', ')} — DO NOT CUT FROM THIS FILE, the silhouette of the piece is distorted`,
    ];
  }
  post({ type: 'result', id, result });
  cancelled.delete(id);
}

async function handleRollSearch(id: number, job: RollSearchJob): Promise<void> {
  try {
    const result = await rollSearch(
      job,
      () => cancelled.has(id),
      (seed) => post({ type: 'roll-seed', id, seed }),
    );
    post({ type: 'roll-result', id, result });
  } finally {
    cancelled.delete(id);
  }
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  switch (msg.type) {
    case 'parse':
      void handleParse(msg.id, msg.files, msg.opts).catch((e) =>
        post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) }),
      );
      break;
    case 'parse-sources':
      void handleParseSources(msg.id, msg.sources, msg.opts, msg.cacheName, msg.proxyHeaders).catch(
        (e) =>
          post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) }),
      );
      break;
    case 'nest':
      void handleNest(msg.id, msg.parseId, msg.config).catch((e) =>
        post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) }),
      );
      break;
    case 'roll-search':
      void handleRollSearch(msg.id, msg.job).catch((e) =>
        post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) }),
      );
      break;
    case 'grade-maps':
      try {
        post({ type: 'grade-maps', id: msg.id, maps: runGradeMapJobs(msg.jobs) });
      } catch (e) {
        post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) });
      }
      break;
    case 'cancel':
      cancelled.add(msg.id);
      break;
  }
};

announceWorkerReady();
