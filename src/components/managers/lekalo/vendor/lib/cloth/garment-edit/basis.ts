import { sha256Hex } from 'lib/features/sha256';
import { partMapProblem, type GarmentPartMap } from './part-map';

/*
 * The basis of a fit: everything a form is computed from, taken out of ONE `GetTechCard` answer,
 * the same answer that carries the save token (storage contract, round three). The mannequin and
 * the pattern sheets come from that answer only; a separate model or pose read is never a basis.
 * Files are checked against the sha256 the answer names before anything is computed.
 *
 * Draft: the field names follow the storage chat's report until its commit lands; the step from
 * the generated proto answer to `ClothFormAnswer` is written then. The layer itself never goes to
 * the network: files come through the `BasisFetch` the caller passes.
 */

const SHA256 = /^[0-9a-f]{64}$/;
const SAVE_TOKEN_PREFIX = 'cf2.';
const STATE_ID_PREFIX = 'cf1.';

/** A pattern sheet the answer names: a file by link and the sha256 of its bytes. */
export type ClothFormSheet = Readonly<{
  /** The sheet's line key on the card. */
  line: string;
  url: string;
  /** Lowercase hex sha256 of the file; '' on old sheets, which cannot be checked (a known limit). */
  sha256: string;
}>;

/** The fit mannequin as the answer carries it. */
export type ClothFormMannequin = Readonly<{
  model: number;
  /** Empty when the model has none: the default body, and setting it later makes the form stale. */
  sex: string;
  /** Measurement → millimetres. */
  measurementsMm: Readonly<Record<string, number>>;
  /** The pose schema; 0 when the model has no pose (then no pose file and an empty sha256). */
  poseSchema: number;
  /**
   * Where `BasisFetch` reads the pose, and the sha256 its bytes must have. The card answer carries
   * the sha256 only: the pose is the model's stored pose record, read by `GetModelMannequinPose`
   * at `modelPoseAddress(model)` as its canonical bytes (`modelPoseBytes`), trusted only on a match.
   */
  poseUrl: string;
  poseSha256: string;
}>;

/** What the basis reader takes from one `GetTechCard` answer. */
export type ClothFormAnswer = Readonly<{
  /** Save token `cf2.…`: what the form is saved with. Never built from the state id. */
  saveToken: string;
  /** State id `cf1.…`, when the answer has one: for comparing, never for saving. */
  stateId?: string;
  /** The model the answer was asked for; 0 is the default mannequin. */
  model: number;
  map: GarmentPartMap;
  /** Null exactly for the default mannequin (model 0): that body is the client's own constant. */
  mannequin: ClothFormMannequin | null;
  sheets: readonly ClothFormSheet[];
}>;

/** A file the basis needs, with the sha256 its bytes must have ('' for an old sheet). */
export type BasisFile =
  | Readonly<{ kind: 'pose'; url: string; sha256: string }>
  | Readonly<{ kind: 'sheet'; line: string; url: string; sha256: string }>;

/** How the basis reader gets a file: the caller's network, never the layer's own. */
export type BasisFetch = (
  file: BasisFile,
  signal?: AbortSignal,
) => Promise<ArrayBuffer | Uint8Array>;

/** What a fit is computed from: the answer and its files, checked. */
export type GarmentFitBasis = Readonly<{
  answer: ClothFormAnswer;
  /** The pose file, matched against `poseSha256`; null for the default mannequin or a model with no pose. */
  pose: Uint8Array | null;
  /** Each sheet's bytes by line key. */
  sheets: ReadonlyMap<string, Uint8Array>;
  /** Lines of sheets taken without a check because the answer has no sha256 for them. */
  unverifiedSheets: readonly string[];
}>;

export type GarmentFitBasisResult =
  | Readonly<{ ok: true; basis: GarmentFitBasis }>
  | Readonly<{ ok: false; problem: string; file?: BasisFile }>;

export type SheetWithoutSha256Decision = 'mark-unverified' | 'refuse';

/**
 * What a sheet without a sha256 means; the one place to change it. Today (owner of section 4,
 * 10.12) the sheet is taken and marked unverified, and saving is not refused: the server decides
 * what is fresh, and refusing would cut 9 of the 32 sheets on prod.
 */
export function sheetWithoutSha256(): SheetWithoutSha256Decision {
  return 'mark-unverified';
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function token(value: unknown, prefix: string): boolean {
  return typeof value === 'string' && value.startsWith(prefix) && value.length > prefix.length;
}

function mannequinProblem(mannequin: ClothFormMannequin, model: number): string | null {
  if (mannequin.model !== model)
    return `the mannequin is model ${mannequin.model}, the answer was asked for model ${model}`;
  // An old model may have no sex: empty means unspecified (default body); it still names the inputs.
  if (typeof mannequin.sex !== 'string') return 'the mannequin sex must be a string';
  const measurements = mannequin.measurementsMm;
  if (!measurements || typeof measurements !== 'object' || Array.isArray(measurements))
    return 'the mannequin measurements must be an object';
  const entries = Object.entries(measurements);
  if (entries.length === 0) return 'the mannequin has no measurements';
  for (const [name, mm] of entries)
    if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0)
      return `measurement ${name} must be a positive number of millimetres`;
  if (!Number.isSafeInteger(mannequin.poseSchema) || mannequin.poseSchema < 0)
    return 'the pose schema must be a whole number, 0 for no pose';
  if (mannequin.poseSchema === 0) {
    if (mannequin.poseSha256 !== '' || mannequin.poseUrl !== '')
      return 'a model with no pose has no pose file or sha256';
    return null;
  }
  if (!text(mannequin.poseUrl)) return 'the mannequin has no pose file';
  if (typeof mannequin.poseSha256 !== 'string' || !SHA256.test(mannequin.poseSha256))
    return 'the pose sha256 must be 64 lowercase hex digits';
  return null;
}

/** Returns the first problem with an answer, or null when a basis can be read from it. */
export function clothFormAnswerProblem(answer: ClothFormAnswer): string | null {
  if (!token(answer.saveToken, SAVE_TOKEN_PREFIX))
    return `the save token must start with ${SAVE_TOKEN_PREFIX}`;
  if (answer.stateId !== undefined && !token(answer.stateId, STATE_ID_PREFIX))
    return `the state id must start with ${STATE_ID_PREFIX}`;
  if (!Number.isSafeInteger(answer.model) || answer.model < 0)
    return 'model must be a whole number, 0 for the default mannequin';
  if (!answer.map || typeof answer.map !== 'object') return 'the answer has no part map';
  const mapProblem = partMapProblem(answer.map);
  if (mapProblem) return `part map: ${mapProblem}`;
  if (answer.model === 0) {
    if (answer.mannequin !== null) return 'the default mannequin comes without a mannequin field';
  } else {
    if (!answer.mannequin) return `the answer has no mannequin for model ${answer.model}`;
    const problem = mannequinProblem(answer.mannequin, answer.model);
    if (problem) return problem;
  }
  if (!Array.isArray(answer.sheets) || answer.sheets.length === 0)
    return 'the answer has no pattern sheets';
  const lines = new Set<string>();
  for (const sheet of answer.sheets) {
    if (!text(sheet.line)) return 'sheet line key must be a non-empty string';
    if (lines.has(sheet.line)) return `sheet ${sheet.line} appears twice`;
    lines.add(sheet.line);
    if (!text(sheet.url)) return `sheet ${sheet.line} has no file`;
    if (typeof sheet.sha256 !== 'string' || (sheet.sha256 !== '' && !SHA256.test(sheet.sha256)))
      return `sheet ${sheet.line} sha256 must be empty or 64 lowercase hex digits`;
  }
  return null;
}

function owned(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes.slice(0));
}

function fileName(file: BasisFile): string {
  return file.kind === 'pose' ? 'the pose file' : `sheet ${file.line}`;
}

export type ReadGarmentFitBasisOptions = Readonly<{
  signal?: AbortSignal;
  /** Lowercase hex sha256; '' when it cannot be computed. Defaults to WebCrypto. */
  digest?: (bytes: Uint8Array) => Promise<string>;
}>;

/**
 * Reads the basis of a fit from one answer: fetches the pose and every sheet through `fetchFile`
 * and checks each against the sha256 the answer names. A mismatch, or a digest that cannot be
 * computed, refuses the basis and nothing is computed. A sheet without a sha256 follows
 * `sheetWithoutSha256`. An abort rejects; any other fetch failure is a refusal naming the file.
 */
export async function readGarmentFitBasis(
  answer: ClothFormAnswer,
  fetchFile: BasisFetch,
  options: ReadGarmentFitBasisOptions = {},
): Promise<GarmentFitBasisResult> {
  const problem = clothFormAnswerProblem(answer);
  if (problem) return { ok: false, problem };
  const { signal } = options;
  const digest = options.digest ?? sha256Hex;
  const files: BasisFile[] = answer.sheets.map((sheet) => ({
    kind: 'sheet',
    line: sheet.line,
    url: sheet.url,
    sha256: sheet.sha256,
  }));
  if (answer.mannequin && answer.mannequin.poseSchema > 0)
    files.unshift({
      kind: 'pose',
      url: answer.mannequin.poseUrl,
      sha256: answer.mannequin.poseSha256,
    });

  const unverifiedSheets: string[] = [];
  for (const file of files)
    if (file.kind === 'sheet' && file.sha256 === '') {
      if (sheetWithoutSha256() === 'refuse')
        return { ok: false, problem: `${fileName(file)} has no sha256 to check against`, file };
      unverifiedSheets.push(file.line);
    }

  signal?.throwIfAborted();
  type Read = Readonly<
    { file: BasisFile; bytes: Uint8Array } | { file: BasisFile; failure: string }
  >;
  const read = await Promise.all(
    files.map(async (file): Promise<Read> => {
      try {
        return { file, bytes: owned(await fetchFile(file, signal)) };
      } catch (error) {
        if (signal?.aborted) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        return { file, failure: `${fileName(file)} could not be read: ${reason}` };
      }
    }),
  );
  signal?.throwIfAborted();

  let pose: Uint8Array | null = null;
  const sheets = new Map<string, Uint8Array>();
  for (const entry of read) {
    const { file } = entry;
    if ('failure' in entry) return { ok: false, problem: entry.failure, file };
    const { bytes } = entry;
    if (bytes.byteLength === 0) return { ok: false, problem: `${fileName(file)} is empty`, file };
    if (file.sha256 !== '') {
      const actual = await digest(bytes);
      if (!SHA256.test(actual))
        return { ok: false, problem: 'sha256 cannot be computed here', file };
      if (actual !== file.sha256)
        return { ok: false, problem: `${fileName(file)} does not match its sha256`, file };
    }
    if (file.kind === 'pose') pose = bytes;
    else sheets.set(file.line, bytes);
  }
  signal?.throwIfAborted();
  return {
    ok: true,
    basis: Object.freeze({
      answer,
      pose,
      sheets,
      unverifiedSheets: Object.freeze(unverifiedSheets),
    }),
  };
}

export type FitBasisMark = 'verified' | 'unverified';

/**
 * The basis mark for the screen, next to the fit's own state: `unverified` when a sheet was taken
 * without a check. A mark only: it refuses nothing, saving included.
 */
export function fitBasisMark(basis: Pick<GarmentFitBasis, 'unverifiedSheets'>): FitBasisMark {
  return basis.unverifiedSheets.length > 0 ? 'unverified' : 'verified';
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right))
    return left.length === right.length && left.every((value, i) => sameValue(value, right[i]));
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  const other = Object.keys(b).filter((key) => b[key] !== undefined);
  return keys.length === other.length && keys.every((key) => sameValue(a[key], b[key]));
}

/** The mannequin without its link: links are signed per answer, the sha256 names the pose. */
function body(mannequin: ClothFormMannequin | null) {
  if (!mannequin) return null;
  const { model, sex, measurementsMm, poseSchema, poseSha256 } = mannequin;
  return { model, sex, measurementsMm, poseSchema, poseSha256 };
}

export type BasisChange = 'same' | 'resend' | 'rebuild';

/**
 * What a fresh answer means for a fit running on an older one, e.g. after a save came back stale:
 * - `rebuild`: another part map or mannequin, so a new scene and a new link (rule 10);
 * - `resend`: same map and mannequin but another save token, so the editor sends the whole garment
 *   on the new basis (rule 20);
 * - `same`: same save token, map and mannequin; nothing to do.
 * Sheets are not compared one by one: their links are signed per answer, and the save token
 * already covers what is in them. Throws for another garment, size or model: that is another fit.
 */
export function basisChange(old: ClothFormAnswer, fresh: ClothFormAnswer): BasisChange {
  if (
    old.map.garment !== fresh.map.garment ||
    old.map.size !== fresh.map.size ||
    old.model !== fresh.model
  )
    throw new TypeError('basisChange compares two answers for one garment, size and model');
  if (!sameValue(old.map, fresh.map) || !sameValue(body(old.mannequin), body(fresh.mannequin)))
    return 'rebuild';
  return old.saveToken === fresh.saveToken ? 'same' : 'resend';
}
