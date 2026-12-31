import { placementKey } from '../linked-storage';
import { mannequinKey } from '../mannequin-sizes';
import { wsLocal } from 'lib/workspace/storage';
import type { ArchivedSizeRange, ShirtDxfSource, ShirtProjectDocument } from '../export-project';
import { readShirtPatternSource, type PatternSourceFiles } from '../pattern-source';
import { shirtWorkspaceIdentity, type ShirtFixture } from '../fixture';
import { readShirtSizeState, sizeEdits, sizeRangeKey } from '../size-range';
import { recoverContour } from '../contour-storage';
import {
  applyWorkspacePattern,
  workspacePatternKey,
  readWorkspacePattern,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { projectFittingGrade } from './fitting';
import { fittingIssue } from './comparison';
import { ProductionError } from '../production-issue';
import { applyShirtPieceEdits, shirtPieceStorageKey } from '../piece-edits';
import { applyShirtCustomSeams, shirtSeamStorageKey } from '../sewing';
import {
  applyShirtDrawnMarks,
  filterPatternMarks,
  patternMarksKey,
  type PatternMark,
} from '../pattern-marks';
import { shirtCalloutsKey } from '../callouts';
import { tableLayoutStorageKey } from '../table-layout-storage';
import { shirtReferenceKey } from '../shirt-reference';
import { surfaceMeasurementsKey } from '../surface-measurements';
import { draftSheetsKey } from '../draft-sheets';
import { emptyMeasurementSpec, shirtMeasurementSpecKey, shirtPomsKey } from '../points-of-measure';
import { applyShirtDarts, shirtDartsKey, shirtDartsSchema } from '../darts';
import { elasticKey } from '../elastic';
import { applyShirtFasteners, fastenersKey } from '../fasteners';
import { skippedSeamIdsKey } from '../fitting-operations';

export type SizeSnapshot = {
  peers: ReadonlyMap<string, ShirtFixture>;
  gradingGeometry?: WorkspacePatternGeometry;
  productionPeers?: (geometry?: WorkspacePatternGeometry) => ReadonlyMap<string, ShirtFixture>;
  archive?: ArchivedSizeRange;
  assertCurrent: () => void;
};

export const colorwaysStorageKey = (f: ShirtFixture) =>
  'lekalo:shirt-colorways:1:' + f.sha256 + (f.archiveId ? ':' + f.archiveId : '');

function sizeKeys(raw: ShirtFixture) {
  const identity = shirtWorkspaceIdentity(raw);
  return {
    geometry: workspacePatternKey(raw),
    edits: shirtPieceStorageKey(raw),
    poms: shirtPomsKey(raw),
    measurementSpec: shirtMeasurementSpecKey(raw),
    callouts: shirtCalloutsKey(raw),
    tablePlacements: tableLayoutStorageKey(raw),
    placements: placementKey(identity),
    surfaceMeasurements: surfaceMeasurementsKey(raw),
    shirtReference: shirtReferenceKey(raw),
    draftSheets: draftSheetsKey(identity),
    seamTurns: patternMarksKey(raw) + ':seam-turns',
    darts: shirtDartsKey(identity),
    elastic: elasticKey(identity),
    fasteners: fastenersKey(raw),
    skippedSeamIds: skippedSeamIdsKey(raw),
    marks: patternMarksKey(raw),
    seams: shirtSeamStorageKey(raw),
  };
}

// Read the documents at the file boundary, not the optional measurement-panel cache.
// Both a direct drawing edit and a contour transfer can exist without a chest-size row.
export async function captureSizeRange(
  current: ShirtFixture,
  source: ShirtDxfSource,
  rules?: File,
  probe?: { signal?: AbortSignal },
): Promise<SizeSnapshot | undefined> {
  const stamps = new Map<string, string | null>();
  const stored =
    typeof (globalThis.window?.localStorage ?? globalThis.localStorage)?.getItem === 'function';
  function watch(key: string) {
    if (!stored) return null;
    if (!stamps.has(key)) stamps.set(key, wsLocal.getItem(key));
    return stamps.get(key)!;
  }
  function assertCurrent() {
    for (const [key, value] of stamps)
      if (wsLocal.getItem(key) !== value)
        throw Error('Size data changed during export. Review the size range and retry.');
  }
  function prepare(raw: ShirtFixture) {
    if (!stored) return;
    const id = shirtWorkspaceIdentity(raw);
    if (!probe) return recoverContour(id);
    // A speculative check must never finish or roll back someone else's
    // interrupted write. Recovery belongs to an explicit document open.
    const owner = raw.gradeSource
      ? shirtWorkspaceIdentity({ ...raw.gradeSource, archiveId: raw.archiveId })
      : id;
    for (const key of [
      'lekalo:contour-pending:1:' + id,
      'lekalo:contour-range-pending:1:' + id,
      'lekalo:contour-range-pending:1:' + owner,
      'lekalo:grade-range-pending:1:' + owner,
      'lekalo:grade-offset:1:' + shirtPieceStorageKey(raw),
    ])
      if (watch(key) !== null)
        throw Error('Reopen the project to recover the interrupted edit before checking DXF.');
  }
  prepare(current);
  Object.values(sizeKeys(current)).forEach(watch);
  watch(colorwaysStorageKey(current));
  watch(mannequinKey(current));
  if (source.draft || current.sizeOptions.length < 2) return { peers: new Map(), assertCurrent };
  const active = current.projection.sizeToken;
  const files = source.rangeFiles ?? {
    file: new File([source.uploadedBytes ?? source.bytes], source.fileName),
    rul: rules,
    archiveId: current.archiveId,
    sheets: source.originals?.slice(1).map((o) => o.file),
    card: source.card,
  };
  if (source.uploadedBytes && !files.rul) throw Error('Missing source grading rules.');
  const raw = new Map<string, ShirtFixture>();
  for (const token of current.sizeOptions) {
    probe?.signal?.throwIfAborted();
    const row = token === active ? current : (await readShirtPatternSource(files, token)).fixture;
    if (row.projection.sizeToken !== token || row.archiveId !== current.archiveId)
      throw Error('Wrong source for size ' + token);
    raw.set(token, row);
  }
  const peers = new Map<string, ShirtFixture>();
  const base = [...raw.values()].find((f) => f.canonicalShirt) ?? raw.values().next().value!;
  const baseToken = base.projection.sizeToken;
  function get(key: string) {
    const value = watch(key);
    return value === null ? undefined : JSON.parse(value);
  }
  probe?.signal?.throwIfAborted();
  for (const [token, f] of raw) if (token !== active) prepare(f);
  assertCurrent();
  const tracked = sizeEdits.parse(get(sizeRangeKey(base)) ?? {});
  for (const size of Object.keys(tracked))
    if (!raw.has(size)) throw Error('Missing edited size ' + size);
  const rows: ArchivedSizeRange['rows'] = [];
  const construction: NonNullable<ArchivedSizeRange['construction']> = [];
  const seamEdits: NonNullable<ArchivedSizeRange['seamEdits']> = [];
  for (const [size, f] of raw) {
    const independent = tracked[size]?.independent ?? false;
    if (size === active) {
      if (tracked[size]) rows.push({ size, independent });
      continue;
    }
    const keys = sizeKeys(f);
    const sha256 = f.sha256;
    const { marks, seams, geometry, edits, ...extras } = Object.fromEntries(
      Object.entries(keys).map(([field, key]) => [field, get(key)]),
    );
    const doc = stored ? readShirtSizeState(f) : undefined;
    peers.set(size, doc?.fixture ?? f);
    if (marks !== undefined && (!Array.isArray(marks) || doc?.marks.length !== marks.length))
      throw Error('Review outdated drawings in size ' + size);
    if (edits && Object.keys(edits).some((id) => !Object.hasOwn(doc!.edits, id)))
      throw Error('Review outdated contour edits in size ' + size);
    if (tracked[size] && !geometry) throw Error('Missing saved pattern for size ' + size);
    if ([geometry, edits, ...Object.values(extras)].some((v) => v !== undefined)) {
      rows.push({
        size,
        independent,
        cut: {
          sha256,
          geometry: geometry ?? doc!.geometry,
          edits: edits ?? {},
          ...extras,
        },
      });
    }
    // A project gets a fresh identity, so inherited pre-sewing guides must travel too.
    const drawing = marks ?? doc?.fixture.authoredPatternMarks;
    if (marks !== undefined || drawing?.length) construction.push({ size, sha256, marks: drawing });
    if (seams !== undefined) seamEdits.push({ size, sha256, seams });
  }
  // ZIP keeps each independently saved document. Only the production reader
  // projects the owner's rules, exactly once, before the size's local edits.
  const owner = current.gradingOrigin;
  if (current.gradingOriginKey) watch(current.gradingOriginKey);
  const local = !owner && stored ? readWorkspacePattern(current) : undefined;
  function productionPeers(geometry = local) {
    assertCurrent();
    const origin = owner ?? (geometry ? { base: active, geometry } : undefined);
    const sheets = origin?.geometry.grading?.sheets;
    if (!origin || !sheets?.length) return peers;
    const projected = new Map(peers);
    for (const [size, original] of raw) {
      if (size === origin.base) continue;
      const changes = sheets.filter((sheet) =>
        sheet.rows.some((row) => (row.sourceSize ?? row.size) === size && row.override),
      );
      if (!changes.length) continue;
      let pieceId = changes[0].pieceId;
      try {
        const assembly = size === active ? current : projectFittingGrade(original, origin);
        const document = size !== active && stored ? readShirtSizeState(assembly) : undefined;
        const state = (size === active ? geometry : document?.geometry) ?? {
          pieces: [],
          removed: [],
        };
        const output = document?.fixture ?? assembly;
        const issue = fittingIssue(
          raw.get(origin.base) ?? current,
          origin.geometry,
          size,
          output,
          state,
        );
        if (issue) throw Error(issue);
        for (const change of changes) {
          pieceId = change.pieceId;
          const before = assembly.pieces.find((p) => p.pieceId === pieceId)?.contours[0].vertices;
          const after = output.pieces.find((p) => p.pieceId === pieceId)?.contours[0].vertices;
          if (
            !before ||
            !after ||
            before.length !== after.length ||
            before.some(
              ({ pointMm: p }, i) =>
                Math.hypot(p.x - after[i].pointMm.x, p.y - after[i].pointMm.y) > 0.001,
            )
          )
            throw Error('Review the independent cut on ' + pieceId + '.');
        }
        if (size !== active) projected.set(size, output);
      } catch (error) {
        throw new ProductionError({
          code: 'size',
          size,
          pieceId,
          detail:
            size +
            ' · ' +
            pieceId +
            ' · ' +
            (error instanceof Error ? error.message : 'Review the grading.'),
        });
      }
    }
    assertCurrent();
    return projected;
  }
  const archive =
    rows.length || construction.length || seamEdits.length
      ? {
          base: baseToken,
          rows,
          construction: construction.length ? construction : undefined,
          seamEdits: seamEdits.length ? seamEdits : undefined,
        }
      : undefined;
  return {
    peers,
    gradingGeometry: owner?.geometry ?? local,
    productionPeers,
    archive,
    assertCurrent,
  };
}

type Entry = [string, unknown];

// The top-level v1 record uses legacy field names. Convert it once to the
// same per-size columns as the nested rows, with defaults for old archives.
export function activeSizeEntries(
  f: ShirtFixture,
  snapshot: ShirtProjectDocument,
  edits: import('../piece-edits').ShirtPieceEdits,
): Entry[] {
  if (!snapshot.editable) throw Error('Missing editable project.');
  const keys = sizeKeys(f);
  const values: Record<keyof typeof keys, unknown> = {
    geometry: snapshot.editable.geometry,
    edits,
    seams: snapshot.editable.seams,
    marks: snapshot.patternMarks ?? [],
    seamTurns: snapshot.seamTurns ?? false,
    skippedSeamIds: snapshot.skippedSeamIds ?? [],
    fasteners: snapshot.fasteners ?? [],
    placements: snapshot.placements,
    tablePlacements: snapshot.tablePlacements ?? [],
    draftSheets: snapshot.draftSheets ?? [],
    darts: snapshot.darts ?? [],
    elastic: snapshot.elastic ?? [],
    surfaceMeasurements: snapshot.surfaceMeasurements ?? [],
    shirtReference: snapshot.shirtReference,
    poms: snapshot.pointsOfMeasure ?? [],
    measurementSpec: snapshot.measurementSpec ?? emptyMeasurementSpec,
    callouts: snapshot.callouts,
  };
  return (Object.keys(keys) as (keyof typeof keys)[]).map((name) => [keys[name], values[name]]);
}

// Validate the whole range before touching local storage. Keys are always derived
// from the new archive identity, never from strings supplied by a ZIP.
export async function restoreSizeRange(
  files: PatternSourceFiles,
  active: string,
  range: ArchivedSizeRange,
  validateMarks: (marks: readonly PatternMark[]) => void,
) {
  if (!files.archiveId) throw Error('Missing archive identity.');
  const base = (await readShirtPatternSource(files, range.base)).fixture;
  if (!base.sizeOptions.includes(active) || base.projection.sizeToken !== range.base)
    throw Error('Review the base of the saved size range.');
  const peers = new Map([[range.base, base]]);
  const entries: Entry[] = [];
  async function peer(size: string, digest: string) {
    if (size === active || !base.sizeOptions.includes(size)) throw Error('Unexpected size ' + size);
    const f = peers.get(size) ?? (await readShirtPatternSource(files, size)).fixture;
    if (f.sha256 !== digest || f.projection.sizeToken !== size)
      throw Error('Source changed for size ' + size);
    peers.set(size, f);
    return f;
  }
  const tracked = new Map<string, { independent: boolean }>();
  for (const { size, independent, cut } of range.rows) {
    if (tracked.has(size) || Boolean(cut) !== (size !== active))
      throw Error('Invalid size row ' + size);
    tracked.set(size, { independent });
    if (!cut) continue;
    const f = await peer(size, cut.sha256);
    const keys = sizeKeys(f);
    const pattern = applyWorkspacePattern(f, cut.geometry);
    if (Object.keys(cut.edits).some((id) => !pattern.pieces.some((p) => p.pieceId === id)))
      throw Error('Unknown edited piece in size ' + size);
    peers.set(size, applyShirtPieceEdits(pattern, cut.edits));
    for (const name of Object.keys(keys) as (keyof typeof keys)[]) {
      if (name === 'marks' || name === 'seams') continue;
      if (cut[name] !== undefined) entries.push([keys[name], cut[name]]);
    }
  }
  for (const { size, sha256, marks } of range.construction ?? []) {
    const f = await peer(size, sha256);
    if (
      new Set(marks.map((m) => m.id)).size !== marks.length ||
      filterPatternMarks(f, marks).length !== marks.length
    )
      throw Error('Review the drawing in size ' + size);
    validateMarks(marks);
    entries.push([patternMarksKey(f), marks]);
  }
  for (const { size, sha256, seams } of range.seamEdits ?? []) {
    const f = await peer(size, sha256);
    if (new Set(seams.map((s) => s.id)).size !== seams.length)
      throw Error('Duplicate seam in size ' + size);
    applyShirtCustomSeams(f, seams);
    entries.push([shirtSeamStorageKey(f), seams]);
  }
  // Validate graded darts on the restored layers before a single storage write.
  for (const { size, cut } of range.rows) {
    if (!cut?.darts?.length) continue;
    const darts = shirtDartsSchema.parse(cut.darts);
    const marks = range.construction?.find((r) => r.size === size)?.marks ?? [];
    const seams = range.seamEdits?.find((r) => r.size === size)?.seams ?? [];
    const sewn = applyShirtCustomSeams(peers.get(size)!, seams);
    const marked = applyShirtDrawnMarks(sewn, marks);
    applyShirtDarts(applyShirtFasteners(marked, cut.fasteners ?? []), darts, true);
  }
  if (tracked.size) entries.push([sizeRangeKey(base), Object.fromEntries(tracked)]);
  if (new Set(entries.map(([key]) => key)).size !== entries.length || !entries.length)
    throw Error('Duplicate or empty size range.');
  return entries;
}

export function installArchiveEntries(
  entries: readonly Entry[],
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = wsLocal,
) {
  const before = new Map<string, string | null>();
  try {
    for (const [key, value] of entries) {
      if (value === undefined) continue;
      if (before.has(key)) throw Error('Repeated archive entry.');
      const previous = store.getItem(key);
      store.setItem(key, JSON.stringify(value));
      before.set(key, previous);
    }
  } catch (reason) {
    for (const [key, value] of [...before].reverse()) {
      if (value === null) store.removeItem(key);
      else store.setItem(key, value);
    }
    throw reason;
  }
}
