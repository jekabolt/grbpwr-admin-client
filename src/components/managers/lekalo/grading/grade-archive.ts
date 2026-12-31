import { z } from 'zod';
import { wsLocal } from 'lib/workspace/storage';
import {
  gradedSourceDigest,
  readShirtPatternSource,
  type PatternSourceFiles,
} from '../pattern-source';
import { shirtWorkspaceIdentity, type ShirtFixture, type ShirtWorkspaceRef } from '../fixture';
import { shirtDartsKey, shirtDartsSchema } from '../darts';
import { elasticKey, elasticSchema } from '../elastic';
import { fastenersKey, shirtFastenerSchema } from '../fasteners';
import { skippedSeamIdsKey, skippedSeamIdsSchema } from '../fitting-operations';
import { offsetPending } from './offset-storage';
import { contourPending } from '../linked-storage';
import {
  applyShirtPieceEdits,
  isShirtPieceEdit,
  shirtPieceStorageKey,
  type ShirtPieceEdit,
} from '../piece-edits';
import { shirtPomsKey, shirtPomsSchema } from '../points-of-measure';
import { sizeEdits, sizeRangeKey } from '../size-range';
import { patternMarksKey } from '../pattern-marks';
import { readConstructionMarks } from '../shirt-construction-edits';
import { archiveMarksSchema, validateArchiveMarks } from './archive-marks';
import { archivedSeamsSchema } from './archive-seams';
import { applyShirtCustomSeams, shirtSeamStorageKey } from '../sewing';
import {
  applyWorkspacePattern,
  workspacePatternKey,
  workspacePatternSchema,
} from '../workspace-pieces';

// Half chest commits native cut and sewing boundaries, not a rule. Keep the
// exact saved stations and features. Replaying a delta would regenerate IDs.
const size = z.string().trim().min(1);
const savedCut = z.strictObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  geometry: workspacePatternSchema,
  edits: z.record(size, z.custom<ShirtPieceEdit>(isShirtPieceEdit)),
  poms: shirtPomsSchema.optional(),
  darts: shirtDartsSchema.optional(),
  elastic: elasticSchema.optional(),
  fasteners: z.array(shirtFastenerSchema).optional(),
  skippedSeamIds: skippedSeamIdsSchema.optional(),
});

// Keep the same columns as the contour desk's native size archive. Empty arrays
// suppress inherited features, so only a missing storage record can be omitted.
function cutKeys(raw: ShirtWorkspaceRef) {
  const identity = shirtWorkspaceIdentity(raw);
  return {
    geometry: workspacePatternKey(raw),
    edits: shirtPieceStorageKey(raw),
    poms: shirtPomsKey(raw),
    darts: shirtDartsKey(identity),
    elastic: elasticKey(identity),
    fasteners: fastenersKey(raw),
    skippedSeamIds: skippedSeamIdsKey(raw),
  };
}
function captureCut(raw: ShirtWorkspaceRef) {
  const saved = new Map<keyof ReturnType<typeof cutKeys>, string>();
  const keys = cutKeys(raw);
  for (const column of Object.keys(keys) as (keyof typeof keys)[]) {
    const text = wsLocal.getItem(keys[column]);
    if (text !== null) saved.set(column, text);
  }
  return saved;
}
export const sizeRangeArchiveSchema = z
  .strictObject({
    base: size,
    seamEdits: z
      .array(
        z.strictObject({
          size,
          sha256: savedCut.shape.sha256,
          seams: archivedSeamsSchema,
        }),
      )
      .min(1)
      .max(256)
      .optional(),
    construction: z
      .array(
        z.strictObject({
          size,
          sha256: savedCut.shape.sha256,
          marks: archiveMarksSchema,
        }),
      )
      .min(1)
      .max(256)
      .optional(),
    rows: z
      .array(
        z.strictObject({
          size,
          independent: z.boolean(),
          cut: savedCut.optional(),
        }),
      )
      .max(256),
  })
  .refine(
    (value) => value.rows.length || value.construction?.length || value.seamEdits?.length,
    'Missing size range data.',
  );
type SizeRangeArchive = z.infer<typeof sizeRangeArchiveSchema>;

// Run the same checks before replacing a good backup and before installing a ZIP.
function rebuildPeer(raw: ShirtFixture, cut: z.infer<typeof savedCut>) {
  const pattern = applyWorkspacePattern(raw, cut.geometry);
  const edited = applyShirtPieceEdits(pattern, cut.edits);
  const pieces = new Set(edited.pieces.map(({ pieceId }) => pieceId));
  if (
    Object.keys(cut.edits).some((pieceId) => !pieces.has(pieceId)) ||
    cut.darts?.some((d) => !pieces.has(d.pieceId)) ||
    cut.elastic?.some((e) => !pieces.has(e.pieceId)) ||
    cut.fasteners?.some(({ a, b }) => !pieces.has(a.pieceId) || !pieces.has(b.pieceId)) ||
    (cut.fasteners && new Set(cut.fasteners.map((f) => f.id)).size !== cut.fasteners.length)
  )
    throw Error('Review the saved construction in size ' + raw.projection.sizeToken + '.');
  return edited;
}

function checkSkippedSeams(peer: ShirtFixture, skipped: readonly string[]) {
  const ids = new Set(peer.seams.map(({ id }) => id));
  if (skipped.some((id) => !ids.has(id)))
    throw Error('Review the skipped seams in size ' + peer.projection.sizeToken + '.');
}

async function rangeSize(files: PatternSourceFiles, key: string) {
  const { fixture } = await readShirtPatternSource(files, key);
  if (
    !files.rul ||
    !(fixture.canonicalShirt || fixture.gradedShirt) ||
    fixture.projection.sizeToken !== key
  )
    throw Error('Cannot rebuild the saved cut for size ' + key + '.');
  return fixture;
}

export async function collectSizeRange(
  files: PatternSourceFiles,
  current: ShirtFixture,
): Promise<SizeRangeArchive | undefined> {
  const snapshot = await captureSizeRange(files, current);
  return snapshot?.();
}

// Keep the raw sibling cuts together with the open sheet. A competing writer
// may replace a whole range before the user asks for a copy of this tab.
// Only rebuild and validate the other sizes when actually creating a ZIP.
export async function captureSizeRange(files: PatternSourceFiles, current: ShirtFixture) {
  if (!files.rul || (!current.canonicalShirt && !current.gradedShirt)) return;
  if (!current.canonicalShirt && !current.gradeSource)
    throw Error('Missing source for the graded size.');
  const base =
    current.gradedShirt && current.gradeSource
      ? await rangeSize(files, current.gradeSource.projection.sizeToken)
      : current;
  const digest = current.gradedShirt ? current.sha256 : await gradedSourceDigest(files);
  if (!digest) throw Error('Missing expanded grading source.');
  const identity = shirtWorkspaceIdentity(base);
  if (
    wsLocal.getItem('lekalo:grade-range-pending:1:' + identity) !== null ||
    wsLocal.getItem('lekalo:contour-range-pending:1:' + identity) !== null
  )
    throw Error('Finish saving the size range before exporting.');
  const changes = sizeEdits.parse(JSON.parse(wsLocal.getItem(sizeRangeKey(base)) ?? '{}'));
  const others = base.sizeOptions
    .filter((key) => key !== current.projection.sizeToken)
    .map((key) => {
      const owner = key === base.projection.sizeToken;
      const raw = owner
        ? base
        : {
            sha256: digest,
            canonicalShirt: false,
            archiveId: base.archiveId,
            projection: { sizeToken: key },
          };
      // Targets can be saved on an inherited size before any outline edit.
      // Keep the open size in editable.seams, never duplicate it here.
      if (
        wsLocal.getItem(contourPending(shirtWorkspaceIdentity(raw))) !== null ||
        wsLocal.getItem(offsetPending(shirtPieceStorageKey(raw))) !== null
      )
        throw Error('Finish saving size ' + key + ' before exporting.');
      const stored = wsLocal.getItem(patternMarksKey(raw));
      return {
        key,
        sha256: raw.sha256,
        savedSeams: wsLocal.getItem(shirtSeamStorageKey(raw)),
        marks: stored ?? (owner ? JSON.stringify(readConstructionMarks(base)) : null),
        cut: captureCut(raw),
      };
    });
  return async (): Promise<SizeRangeArchive | undefined> => {
    const construction: NonNullable<SizeRangeArchive['construction']> = [];
    const seamEdits: NonNullable<SizeRangeArchive['seamEdits']> = [];
    for (const { key, sha256, savedSeams, marks } of others) {
      if (savedSeams !== null) {
        const seams = archivedSeamsSchema.parse(JSON.parse(savedSeams));
        if (seams.length) seamEdits.push({ size: key, sha256, seams });
      }
      if (marks !== null)
        construction.push({
          size: key,
          sha256,
          marks: archiveMarksSchema.parse(JSON.parse(marks)),
        });
    }
    const rows: SizeRangeArchive['rows'] = [];
    // A dart, button or contour edit need not have a chest adjustment row.
    // Preserve explicit rows first and join other edited sizes as shared.
    const sizes = new Set(Object.keys(changes));
    for (const member of others) if (member.cut.size) sizes.add(member.key);
    for (const key of sizes) {
      const independent = changes[key]?.independent ?? false;
      if (!base.sizeOptions.includes(key)) throw Error('Missing edited size ' + key + '.');
      // The main document already supplies the open size, even if it is independent.
      if (key === current.projection.sizeToken) {
        rows.push({ size: key, independent });
        continue;
      }
      const raw = key === base.projection.sizeToken ? base : await rangeSize(files, key);
      const member = others.find((record) => record.key === key);
      if (
        !member ||
        member.sha256 !== raw.sha256 ||
        (Object.hasOwn(changes, key) && !member.cut.has('geometry'))
      )
        throw Error('Missing saved pattern for size ' + key + '.');
      const result = savedCut.safeParse({
        sha256: raw.sha256,
        geometry: { pieces: [], removed: [] },
        edits: {},
        ...Object.fromEntries(
          Array.from(member.cut, ([column, text]) => [column, JSON.parse(text)]),
        ),
      });
      if (!result.success) {
        if (result.error.issues.some((issue) => issue.code === 'unrecognized_keys'))
          throw Error(
            'Cannot export size ' + key + '. Open the project in the version that saved it.',
          );
        throw result.error;
      }
      const peer = rebuildPeer(raw, result.data);
      if (result.data.skippedSeamIds?.length) {
        const custom = seamEdits.find((s) => s.size === key)?.seams ?? [];
        checkSkippedSeams(applyShirtCustomSeams(peer, custom), result.data.skippedSeamIds);
      }
      rows.push({ size: key, independent, cut: result.data });
    }
    return rows.length || construction.length || seamEdits.length
      ? {
          base: base.projection.sizeToken,
          rows,
          ...(construction.length ? { construction } : {}),
          ...(seamEdits.length ? { seamEdits } : {}),
        }
      : undefined;
  };
}

// Resolve all keys from the newly verified sources and fresh archive identity.
// The archive supplies no storage keys. Do not write anything during validation.
export async function restoreSizeRange(
  files: PatternSourceFiles,
  current: string,
  range: SizeRangeArchive,
) {
  if (!files.archiveId || !files.rul)
    throw Error('The saved size range needs its original grading rules.');
  const base = await rangeSize(files, range.base);
  if (!base.canonicalShirt || !base.sizeOptions.includes(current))
    throw Error('Review the base of the saved size range.');
  const saved = new Map<string, { independent: boolean }>();
  const peers = new Map([[range.base, base]]);
  const entries: [string, unknown][] = [];
  for (const { size: key, independent, cut } of range.rows) {
    if (saved.has(key) || !base.sizeOptions.includes(key) || Boolean(cut) !== (key !== current))
      throw Error('Review the saved size range entry for ' + key + '.');
    saved.set(key, { independent });
    if (!cut) continue;
    const raw = await rangeSize(files, key);
    if (raw.sha256 !== cut.sha256) throw Error('The source for size ' + key + ' has changed.');
    peers.set(key, rebuildPeer(raw, cut));
    const keys = cutKeys(raw);
    for (const column of Object.keys(keys) as (keyof typeof keys)[])
      if (cut[column] !== undefined) entries.push([keys[column], cut[column]]);
  }
  const seen = new Set<string>();
  for (const { size: key, sha256, marks } of range.construction ?? []) {
    if (key === current || seen.has(key) || !base.sizeOptions.includes(key))
      throw Error('Review the saved drawing for size ' + key + '.');
    seen.add(key);
    const raw = peers.get(key) ?? (await rangeSize(files, key));
    if (raw.sha256 !== sha256) throw Error('The drawing source for size ' + key + ' has changed.');
    peers.set(key, raw);
    validateArchiveMarks(
      marks,
      raw.pieces.map((p) => p.pieceId),
    );
    entries.push([patternMarksKey(raw), marks]);
  }
  const joined = new Set<string>();
  for (const { size: key, sha256, seams } of range.seamEdits ?? []) {
    if (key === current || joined.has(key) || !base.sizeOptions.includes(key))
      throw Error('Review the saved seams for size ' + key + '.');
    joined.add(key);
    const peer = peers.get(key) ?? (await rangeSize(files, key));
    if (peer.sha256 !== sha256 || new Set(seams.map((s) => s.id)).size !== seams.length)
      throw Error('Review the seam source for size ' + key + '.');
    // Validate spans on the restored geometry, not the current editor's size.
    peers.set(key, applyShirtCustomSeams(peer, seams));
    entries.push([shirtSeamStorageKey(peer), seams]);
  }
  for (const { size: key, cut } of range.rows) {
    if (!cut?.skippedSeamIds?.length) continue;
    const peer = peers.get(key)!;
    checkSkippedSeams(joined.has(key) ? peer : applyShirtCustomSeams(peer, []), cut.skippedSeamIds);
  }
  entries.push([sizeRangeKey(base), Object.fromEntries(saved)]);
  return entries;
}
