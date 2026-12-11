import { adminService } from 'api/api';
import { GENERATED_FUSING_NAME_PREFIX, isGenerated } from './generated-pattern';
import { OPERATION_FIELDS_AWARE } from 'lib/tech-card-operation-aware';
import type {
  common_Size,
  common_TechCard,
  common_TechCardBomItem,
  common_TechCardBomPurpose,
  common_TechCardInsert,
  common_TechCardPiece,
  common_TechCardPieceDxfAlias,
  common_TechCardSizePattern,
} from 'api/proto-http/admin';
import {
  aliasIdentity,
  splitPiecesBySize,
} from 'components/managers/tech-card/components/nesting/split-pieces';
import {
  bareToken,
  sizeTokensOf,
} from 'components/managers/tech-card/components/nesting/block-code';
import {
  defaultContourLayer,
  layerOptions,
} from 'components/managers/tech-card/components/nesting/contour-layer';
import {
  pieceNetOutline,
  sewingLineLayer,
} from 'components/managers/tech-card/components/nesting/net-outline';
import {
  defaultGrainLayer,
  grainLayerOptions,
} from 'components/managers/tech-card/components/nesting/grain';
import {
  activeLegacyScopeOf,
  bindingScopes,
  scopeKeyOfBinding,
} from 'components/managers/tech-card/components/bom-purpose';
import { rollGoodsScopes } from 'components/managers/tech-card/components/piece-block-refs';
import { fetchMediaBlob } from 'lib/features/media-blob';
import { sha256Hex } from 'lib/features/sha256';
import type { PieceDTO } from 'lib/nesting/types';
import { NEST_DEFAULTS } from 'lib/nesting/types';
import { NestingWorkerClient } from 'lib/nesting/worker/client';
import { normBlock } from 'lib/pattern-import/fabrics/draft';
import { isInterliningScope, PURPOSE, SECTION } from 'lib/pattern-import/fabrics/scope';
import type { DraftScopeTarget } from 'lib/pattern-import/types';
import { mergeDxfSet } from 'lib/pattern-import/worker/dxf-set';
import {
  MAX_PATTERN_FILENAME,
  MAX_PATTERN_NAME,
  clampUtf8Bytes,
  isDxfUrl,
  patternUploadErrorMessage,
} from 'utils/pattern';
import { ulid } from 'utils/ulid';
import {
  linesHeldByLegacyLinks,
  nextFusingAliases,
  nextGeneratedPatterns,
  planFusingLines,
  sameAliasSet,
} from './aliases';
import { fusingDartPolygons } from './darts';
import { buildFusingSheets } from './dxf';
import { fusingInternalLines } from './internal-lines';
import type {
  BuildFusingSheetsResult,
  FusingBomLine,
  FusingSourcePiece,
  FusingSourceSize,
} from './dxf';
import { attachGradeMaps } from './grade-map-source';
import { fuseSpecFromPiece } from './types';

export { GENERATED_FUSING_NAME_PREFIX, isGenerated } from './generated-pattern';

export type RegenerateFusingSheetsResult = {
  generated: number;
  uploaded: number;
  reused: number;
  removed: number;
  changed: boolean;
  /** The card version this rebuild's own write left (`expected + 1`); absent when it wrote nothing. */
  lockVersion?: number;
  warnings: string[];
  skippedSizes: BuildFusingSheetsResult['skippedSizes'];
  /** Sizes whose zone fell back to inference where the grade map refused a track (no UI yet). */
  approximate?: BuildFusingSheetsResult['approximate'];
};

const unsetPurpose = 'TECH_CARD_BOM_PURPOSE_UNSET' as const;

function scopeOfBom(item: common_TechCardBomItem): DraftScopeTarget {
  const key = item.lineKey?.trim() ?? '';
  const purpose = item.purpose ?? unsetPurpose;
  const isInterlining = item.section === SECTION.interlining;
  return {
    // An interlining line is its own scope whatever its purpose (L11, bom-purpose.fabricScopes).
    scopeKey: !isInterlining && purpose !== unsetPurpose ? purpose : key,
    fabricPurpose: purpose,
    bomLineKey: key,
    label: item.name?.trim() || item.supplierRef?.trim() || key,
    isInterlining,
    sections: item.section ? [item.section] : [],
  };
}

function interliningLines(items: readonly common_TechCardBomItem[]): FusingBomLine[] {
  return items.flatMap((item) => {
    const scope = scopeOfBom(item);
    if (!scope.bomLineKey || !isInterliningScope(scope)) return [];
    return [
      {
        bomLineKey: scope.bomLineKey,
        code: item.supplierRef?.trim() || item.name?.trim() || scope.bomLineKey.slice(0, 10),
        label: scope.label,
      },
    ];
  });
}

function isMainPattern(
  pattern: common_TechCardSizePattern,
  bomByKey: ReadonlyMap<string, common_TechCardBomItem>,
): boolean {
  if (pattern.fabricPurpose === PURPOSE.main) return true;
  const item = bomByKey.get(pattern.bomLineKey?.trim() ?? '');
  if (!item) return false;
  return item.purpose === PURPOSE.main || item.section === SECTION.fabric;
}

function mainPatterns(
  patterns: readonly common_TechCardSizePattern[],
  bomByKey: ReadonlyMap<string, common_TechCardBomItem>,
): common_TechCardSizePattern[] {
  const dxfs = patterns.filter((pattern) => !isGenerated(pattern) && isDxfUrl(pattern.url));
  const explicit = dxfs.filter((pattern) => isMainPattern(pattern, bomByKey));
  if (explicit.length) return explicit;
  // Legacy cards predate pattern scoping. Only use unbound sheets as the main-fabric fallback.
  return dxfs.filter(
    (pattern) =>
      !pattern.bomLineKey?.trim() &&
      (!pattern.fabricPurpose || pattern.fabricPurpose === unsetPurpose),
  );
}

/**
 * T5 (09.11): the generated sheet's header time — the newest upload among the sheets it is built from.
 * It moves only when a source sheet does; the wall clock made every rebuild a new file (new sha256, a
 * new upload, a card write and a version bump on every open that owed one).
 */
export function newestUpload(patterns: readonly common_TechCardSizePattern[]): string | undefined {
  let best: string | undefined;
  let bestAt = -Infinity;
  for (const pattern of patterns) {
    const at = pattern.uploadedAt ? Date.parse(pattern.uploadedAt) : NaN;
    if (!Number.isNaN(at) && at > bestAt) {
      bestAt = at;
      best = pattern.uploadedAt;
    }
  }
  return best;
}

function tokenIndex(sizes: readonly common_Size[], cardSizeIds: readonly number[]) {
  const idRank = new Map(cardSizeIds.map((id, rank) => [id, rank]));
  const byToken = new Map<string, { id: number; rank: number; token: string }>();
  for (const size of sizes) {
    const id = size.id ?? 0;
    if (!id) continue;
    const tokens = sizeTokensOf(size.name);
    for (const token of tokens)
      byToken.set(bareToken(token), {
        id,
        rank: idRank.get(id) ?? Number.MAX_SAFE_INTEGER,
        token,
      });
  }
  return byToken;
}

function sourceGrain(piece: PieceDTO, layer: string): FusingSourceSize['grain'] {
  const candidates = (piece.grain ?? []).filter((candidate) => !layer || candidate.layer === layer);
  const grain = candidates.length === 1 ? candidates[0] : null;
  if (!grain) return null;
  const dx = piece.originX ?? 0;
  const dy = piece.originY ?? 0;
  return {
    a: { x: (grain.a.x - dx) * 10, y: (grain.a.y - dy) * 10 },
    b: { x: (grain.b.x - dx) * 10, y: (grain.b.y - dy) * 10 },
  };
}

function aliasIsMain(
  alias: common_TechCardPieceDxfAlias,
  bomByKey: ReadonlyMap<string, common_TechCardBomItem>,
): boolean {
  if (alias.fabricPurpose === PURPOSE.main) return true;
  const bom = bomByKey.get(alias.bomLineKey?.trim() ?? '');
  return bom?.purpose === PURPOSE.main || bom?.section === SECTION.fabric;
}

const sameNumber = (left: number | undefined, right: number | undefined) =>
  left === right || (left != null && right != null && Math.abs(left - right) <= 1e-9);

const samePoints = (
  left: readonly { x: number; y: number }[],
  right: readonly { x: number; y: number }[],
) =>
  left.length === right.length &&
  left.every(
    (point, index) => sameNumber(point.x, right[index].x) && sameNumber(point.y, right[index].y),
  );

/** Parser-expanded `Quantity: N` copies are count, not additional source contours. */
function sameContourCopy(left: PieceDTO, right: PieceDTO): boolean {
  const sameFile =
    left.fileIndex != null || right.fileIndex != null
      ? left.fileIndex === right.fileIndex
      : left.source === right.source;
  if (
    !sameFile ||
    (left.blockName ?? '').trim().toLowerCase() !== (right.blockName ?? '').trim().toLowerCase() ||
    left.layer !== right.layer ||
    !sameNumber(left.originX, right.originX) ||
    !sameNumber(left.originY, right.originY) ||
    !samePoints(left.poly, right.poly)
  )
    return false;

  const leftInner = left.inner ?? [];
  const rightInner = right.inner ?? [];
  if (
    leftInner.length !== rightInner.length ||
    !leftInner.every(
      (path, index) =>
        path.layer === rightInner[index].layer &&
        path.closed === rightInner[index].closed &&
        samePoints(path.pts, rightInner[index].pts),
    )
  )
    return false;

  const leftGrain = left.grain ?? [];
  const rightGrain = right.grain ?? [];
  return (
    leftGrain.length === rightGrain.length &&
    leftGrain.every((grain, index) => {
      const other = rightGrain[index];
      return (
        grain.layer === other.layer &&
        sameNumber(grain.angleDeg, other.angleDeg) &&
        sameNumber(grain.lengthCm, other.lengthCm) &&
        samePoints([grain.a, grain.b], [other.a, other.b])
      );
    })
  );
}

export function sourcePieces(
  parsed: readonly PieceDTO[],
  cardPieces: readonly common_TechCardPiece[],
  aliases: readonly common_TechCardPieceDxfAlias[],
  bomByKey: ReadonlyMap<string, common_TechCardBomItem>,
  dictionarySizes: readonly common_Size[],
  cardSizeIds: readonly number[],
  baseSizeId: number | null | undefined,
  seamAllowanceMm: number | null,
): {
  pieces: FusingSourcePiece[];
  warnings: string[];
  unmatchedFused: string[];
  /** source identity (lower case) → the card piece it was matched to. */
  pieceLineKeyByIdentity: Map<string, string>;
} {
  const warnings: string[] = [];
  const tokens = tokenIndex(dictionarySizes, cardSizeIds);
  const dictSet = new Set(tokens.keys());
  const split = splitPiecesBySize(parsed, dictSet);
  const contourLayer = defaultContourLayer(layerOptions(parsed, split.codeById));
  const seamLayer = sewingLineLayer(parsed, split.codeById);
  const chosen = contourLayer
    ? parsed.filter((piece) => piece.layer === contourLayer)
    : [...parsed];
  const grainLayer = defaultGrainLayer(grainLayerOptions(chosen));
  const cardByKey = new Map(
    cardPieces.map((piece) => [(piece.lineKey ?? '').trim().toLowerCase(), piece]),
  );
  const pieceForIdentity = new Map<string, common_TechCardPiece>();
  for (const alias of aliases) {
    if (!aliasIsMain(alias, bomByKey)) continue;
    const cardPiece = cardByKey.get((alias.pieceLineKey ?? '').trim().toLowerCase());
    if (!cardPiece) continue;
    const identity = aliasIdentity(alias.blockName ?? '', split).toLowerCase();
    if (identity) pieceForIdentity.set(identity, cardPiece);
  }
  // Exact names are a safe fallback for an old card that predates the alias table.
  for (const cardPiece of cardPieces) {
    const identity = normBlock(cardPiece.name ?? '').toLowerCase();
    if (identity && !pieceForIdentity.has(identity)) pieceForIdentity.set(identity, cardPiece);
  }

  const byIdentity = new Map<string, { spelling: string; rows: PieceDTO[] }>();
  for (const piece of chosen) {
    const code = split.codeById.get(piece.id);
    const identity = normBlock(code?.identity ?? piece.blockName ?? '');
    if (!identity) continue;
    const key = identity.toLowerCase();
    const group = byIdentity.get(key) ?? { spelling: identity, rows: [] };
    group.rows.push(piece);
    byIdentity.set(key, group);
  }

  const out: FusingSourcePiece[] = [];
  const matchedFused = new Set<common_TechCardPiece>();
  const pieceLineKeyByIdentity = new Map<string, string>();
  for (const [identityKey, group] of byIdentity) {
    const cardPiece = pieceForIdentity.get(identityKey);
    if (cardPiece?.fused) matchedFused.add(cardPiece);
    const pieceLineKey = cardPiece?.lineKey?.trim();
    if (pieceLineKey) pieceLineKeyByIdentity.set(identityKey, pieceLineKey);
    const bySize = new Map<string, PieceDTO>();
    for (const row of group.rows) {
      const code = split.codeById.get(row.id);
      const rawSize = row.manifest?.size || code?.size || '';
      const sizeKey = bareToken(rawSize);
      const previous = bySize.get(sizeKey);
      if (previous) {
        if (sameContourCopy(previous, row)) continue;
        warnings.push(`${group.spelling}_${rawSize || 'UNI'}: duplicate contour ignored`);
        continue;
      }
      bySize.set(sizeKey, row);
    }
    const sizes: FusingSourceSize[] = [];
    for (const [sizeKey, row] of bySize) {
      const code = split.codeById.get(row.id);
      const rawToken = row.manifest?.size || code?.size || '';
      const known = tokens.get(sizeKey);
      const ungraded = cardPiece?.ungraded ?? !rawToken;
      const sizeId = row.manifest?.sizeId || known?.id || (ungraded ? baseSizeId ?? 0 : 0);
      const sizeToken = rawToken || known?.token || 'BASE';
      const rank =
        known?.rank !== undefined && known.rank !== Number.MAX_SAFE_INTEGER
          ? known.rank
          : split.orderOfSize.get(rawToken) ?? sizes.length;
      sizes.push({
        sizeToken,
        sizeId,
        rank,
        outline: row.poly.map((point) => ({ x: point.x * 10, y: point.y * 10 })),
        netOutline:
          pieceNetOutline(row, parsed, seamLayer)?.map((point) => ({
            x: point.x * 10,
            y: point.y * 10,
          })) ?? undefined,
        darts: fusingDartPolygons(row),
        grain: sourceGrain(row, grainLayer),
        internals: fusingInternalLines(row, seamLayer),
      });
    }
    if (!sizes.length) continue;
    out.push({
      identity: group.spelling,
      displayName: cardPiece?.name?.trim() || group.spelling,
      piecesPerGarment: Math.max(1, cardPiece?.piecesPerGarment ?? 1),
      ungraded: cardPiece?.ungraded ?? !sizes.some((size) => size.sizeToken !== 'BASE'),
      fuse: cardPiece ? fuseSpecFromPiece(cardPiece) : null,
      seamAllowanceMm,
      sizes,
    });
  }
  return {
    pieces: out,
    warnings,
    unmatchedFused: cardPieces
      .filter((piece) => piece.fused && !matchedFused.has(piece))
      .map((piece) => piece.name?.trim() || piece.lineKey?.trim() || 'unnamed piece'),
    pieceLineKeyByIdentity,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 3 * 0x2000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk)
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function samePatterns(
  left: readonly common_TechCardSizePattern[],
  right: readonly common_TechCardSizePattern[],
) {
  const material = (rows: readonly common_TechCardSizePattern[]) =>
    rows.map((row) => ({
      lineKey: row.lineKey,
      url: row.url,
      filename: row.filename,
      sizeId: row.sizeId,
      name: row.name,
      bomLineKey: row.bomLineKey,
      fabricPurpose: row.fabricPurpose,
      sha256: row.sha256,
    }));
  return JSON.stringify(material(left)) === JSON.stringify(material(right));
}

export const ECHO_AWARE = {
  // The stored operations ride verbatim, every gated field included.
  ...OPERATION_FIELDS_AWARE,
  bomQtyAware: true,
  labelsAware: true,
  packagingPicksAware: true,
} satisfies Partial<common_TechCardInsert>;

/** T5: how many times the rebuild's write goes out in all while only the card's version moves. */
export const REBUILD_WRITE_TRIES = 5;

const pauseBeforeTry = (attempt: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, 400 * attempt));

/**
 * T3 (09.11): a write built on `read`. On 409 the card is read again; when only its version moved
 * (`onlyVersionMoved`, the page's rule), the same write goes once more under the fresh version.
 * Otherwise — a body edit by someone else, a failed re-read — the error stands.
 *
 * T5 (09.11, beta card 124): not once — up to REBUILD_WRITE_TRIES writes in all. The page measures the
 * piece areas of each sheet after an import (one SaveTechCardPieceAreas per scope, each bumping
 * tech_card.lock_version, one after another), so a second bump landing between the re-read and the
 * re-send was common, and the single retry turned the page's own measurement into «"fusing DXF" was
 * changed by someone else meanwhile». Every re-read is still judged against the FIRST read: a body
 * that moved since the rebuild read it is a conflict, whichever try sees it.
 * Returns the version the write went out under.
 */
export async function writeOverOnlyVersionMoved(
  read: common_TechCard,
  put: (expectedLockVersion: number) => Promise<unknown>,
  onlyVersionMoved: ((read: common_TechCard, fresh: common_TechCard) => boolean) | undefined,
  reread: () => Promise<common_TechCard | undefined>,
  opts: { tries?: number; pause?: (attempt: number) => Promise<void> } = {},
): Promise<number> {
  const tries = Math.max(1, opts.tries ?? REBUILD_WRITE_TRIES);
  const pause = opts.pause ?? pauseBeforeTry;
  let version = read.lockVersion ?? 0;
  for (let attempt = 1; ; attempt++) {
    try {
      await put(version);
      return version;
    } catch (error) {
      if ((error as { status?: number })?.status !== 409 || !onlyVersionMoved || attempt >= tries)
        throw error;
      if (attempt > 1) await pause(attempt - 1);
      let fresh: common_TechCard | undefined;
      try {
        fresh = await reread();
      } catch {
        throw error;
      }
      if (!fresh || !onlyVersionMoved(read, fresh)) throw error;
      version = fresh.lockVersion ?? 0;
    }
  }
}

/**
 * Rebuilds and atomically reattaches generated fusing DXFs. Files upload first; one UpdateTechCard
 * then replaces current generated rows and removes generated rows for no-longer-used lines.
 */
export async function regenerateFusingSheets(
  techCardId: number,
  saveSessionId?: string,
  opts: {
    /**
     * T3 (09.11): the rebuild's write heard 409 — is the card read again `fresh` the one it read
     * (`read`) but for its version? (The automatic piece-area measurement bumps tech_card.lock_version
     * while the sheets upload.) Then the same write goes once more under `fresh`'s version; without
     * it, or when the body moved (another editor), the 409 stands.
     */
    onlyVersionMoved?: (read: common_TechCard, fresh: common_TechCard) => boolean;
  } = {},
): Promise<RegenerateFusingSheetsResult> {
  if (!Number.isInteger(techCardId) || techCardId <= 0)
    throw new Error('techCardId must be positive');
  const response = await adminService.GetTechCard({
    id: techCardId,
    vatCountryCode: undefined,
    clothFormSizeId: undefined,
    clothFormModelId: undefined,
  });
  const stored = response.techCard;
  const card = stored?.techCard;
  if (!stored || !card) throw new Error(`tech card ${techCardId} was not found`);
  const bom = card.bomItems ?? [];
  const cardPieces = card.pieces ?? [];
  const oldPatterns = card.patterns ?? [];
  const bomByKey = new Map(bom.map((item) => [item.lineKey?.trim() ?? '', item]));
  const lines = interliningLines(bom);
  const fused = cardPieces.some((piece) => piece.fused);
  const warnings: string[] = [];
  let built: BuildFusingSheetsResult = { sheets: [], warnings: [], skippedSizes: [] };
  let pieceLineKeyByIdentity = new Map<string, string>();

  if (fused && lines.length) {
    const patterns = mainPatterns(oldPatterns, bomByKey);
    // Nothing to build from is not a failed rebuild: the card keeps what it has, and the toast says so.
    if (!patterns.length)
      return {
        generated: 0,
        uploaded: 0,
        reused: 0,
        removed: 0,
        changed: false,
        warnings: ['no main-fabric DXF sheet is attached to the tech card'],
        skippedSizes: [],
      };
    const blobs = await Promise.all(
      patterns.map(async (pattern) => ({
        name: pattern.filename?.trim() || `pattern-${pattern.lineKey ?? 'sheet'}.dxf`,
        blob: await fetchMediaBlob(pattern.url!),
      })),
    );
    let files: File[];
    const filedSizes = patterns.map((pattern) => pattern.sizeId ?? 0);
    const perSizeSet =
      patterns.length > 1 &&
      filedSizes.every((sizeId) => sizeId > 0) &&
      new Set(filedSizes).size === filedSizes.length;
    if (perSizeSet) {
      const merged = await mergeDxfSet(
        await Promise.all(
          blobs.map(async ({ name, blob }, index) => ({
            id: String(index),
            name,
            bytes: await blob.arrayBuffer(),
          })),
        ),
        { checkCancel: () => undefined },
      );
      warnings.push(...merged.notes);
      files = [
        new File([new Uint8Array(merged.bytes)], merged.name, {
          type: 'image/vnd.dxf',
        }),
      ];
    } else {
      files = blobs.map(({ name, blob }) => new File([blob], name, { type: 'image/vnd.dxf' }));
    }
    const worker = new NestingWorkerClient();
    try {
      const parsed = await worker.parse(files, {
        unit: 'auto',
        tol: NEST_DEFAULTS.tol,
        tolChain: NEST_DEFAULTS.tolChain,
      });
      warnings.push(...parsed.warnings);
      if (parsed.failedFiles || parsed.skippedBlocks)
        throw new Error(
          `main-fabric DXF parse is incomplete (${parsed.failedFiles} failed file(s), ${parsed.skippedBlocks} skipped block(s))`,
        );
      const dictionary = (await adminService.GetDictionary({})).dictionary;
      const prepared = sourcePieces(
        parsed.pieces,
        cardPieces,
        card.pieceDxfAliases?.items ?? [],
        bomByKey,
        dictionary?.sizes ?? [],
        card.sizeIds ?? [],
        card.baseSampleSizeId,
        Number(card.requiredSeamAllowanceMm?.value ?? NaN),
      );
      warnings.push(...prepared.warnings);
      pieceLineKeyByIdentity = prepared.pieceLineKeyByIdentity;
      // A piece without a block has nothing to build from: a warning, the other sheets still build.
      if (prepared.unmatchedFused.length)
        warnings.push(
          `fused card pieces are not linked to the main DXF: ${prepared.unmatchedFused.join(', ')}`,
        );
      // Drawn zones ride the piece's grade map between sizes; it is built in the worker, once per
      // file and piece. A piece the map cannot be built for is carried as before.
      const mapped = await attachGradeMaps(
        prepared.pieces,
        card.baseSampleSizeId,
        (jobs) => worker.gradeMaps(jobs),
        patterns.map((pattern) => pattern.sha256 || pattern.url || '').join(','),
      );
      built = buildFusingSheets({
        techCardId,
        createdAt: newestUpload(patterns),
        style: card.styleNumber?.trim() || card.name?.trim() || `style-${techCardId}`,
        baseSizeId: card.baseSampleSizeId,
        bomLines: lines,
        pieces: mapped.pieces,
      });
      warnings.push(...built.warnings);
    } finally {
      worker.terminate();
    }
  } else if (fused && !lines.length) {
    warnings.push('fused pieces exist, but the BOM has no interlining line');
  }

  const oldGenerated = oldPatterns.filter(isGenerated);
  const oldByLine = new Map(
    oldGenerated.map((pattern) => [pattern.bomLineKey?.trim() ?? '', pattern]),
  );
  const replacements = new Map<string, common_TechCardSizePattern>();
  let uploaded = 0;
  let reused = 0;
  const uploadedSheets = oldPatterns.filter((pattern) => !isGenerated(pattern));
  const scopes = rollGoodsScopes(bom);
  // Resolved against the WHOLE sheet set, generated included (L11 set rule): a legacy
  // purpose-only upload is that interlining line's sheet only while the line has no sheet bound
  // to it — once a generated one is there, the legacy file is not read for it and blocks nothing.
  const sheetSet = bindingScopes(scopes, oldPatterns);
  const { bindings, blocked } = planFusingLines({
    lines: lines.map((line) => ({
      bomLineKey: line.bomLineKey,
      effectiveScope:
        scopes.find((candidate) =>
          candidate.lines.some((l) => l.lineKey.trim() === line.bomLineKey),
        )?.key ?? line.bomLineKey,
    })),
    uploadedScopes: uploadedSheets.map((sheet) =>
      scopeKeyOfBinding(sheet.fabricPurpose, sheet.bomLineKey, sheetSet),
    ),
  });
  const oldAliases = card.pieceDxfAliases?.items ?? [];
  // A line whose LINKS are the owner's legacy purpose-first set (no link bound to the line yet, and
  // not a generated sheet's): its first line-bound link would hide them all (L11 set rule), and the
  // rebuild never rebinds an owner's rows. The line is left exactly as it is — nothing generated,
  // its generated sheet (if any) kept, its links untouched — and a warning says so.
  const linkSet = bindingScopes(scopes, oldAliases);
  const heldByLinks = linesHeldByLegacyLinks({
    current: oldAliases,
    legacyScopeOf: (alias) => activeLegacyScopeOf(alias.fabricPurpose, alias.bomLineKey, linkSet),
    previousGenerated: oldGenerated.filter((p) => !blocked.has(p.bomLineKey?.trim() ?? '')),
    otherSheets: [
      ...uploadedSheets,
      ...oldGenerated.filter((p) => blocked.has(p.bomLineKey?.trim() ?? '')),
    ],
  });
  const held = new Set(
    lines.map((line) => line.bomLineKey).filter((k) => !blocked.has(k) && heldByLinks.has(k)),
  );
  const keptHeld: common_TechCardSizePattern[] = [];
  for (const key of held) {
    const old = oldByLine.get(key);
    if (old) {
      replacements.set(key, old);
      keptHeld.push(old);
    }
    const label = lines.find((line) => line.bomLineKey === key)?.label ?? key;
    warnings.push(`${label}: legacy piece links hold this interlining, not regenerated`);
  }
  // A line whose effective scope an uploaded sheet holds: the uploaded sheet wins fully. Nothing is
  // generated and a generated sheet it already has is REMOVED (nextGeneratedPatterns). Its links
  // cannot be told from the owner's, so they stay as they are and a warning says so.
  const removedBlocked: common_TechCardSizePattern[] = [];
  for (const key of blocked) {
    const old = oldByLine.get(key);
    if (old) removedBlocked.push(old);
    const label = lines.find((line) => line.bomLineKey === key)?.label ?? key;
    if (old)
      warnings.push(
        `${label}: an uploaded sheet holds this interlining, generated sheet removed, its piece links left as they are`,
      );
    else if (built.sheets.some((sheet) => sheet.bomLineKey === key))
      warnings.push(`${label}: an uploaded sheet holds this interlining, not generated`);
  }
  const activeSheets = built.sheets.filter(
    (sheet) => !blocked.has(sheet.bomLineKey) && !held.has(sheet.bomLineKey),
  );
  for (const sheet of activeSheets) {
    const binding = bindings.get(sheet.bomLineKey)!;
    const fabricPurpose = binding.fabricPurpose as common_TechCardBomPurpose;
    const bytes = new TextEncoder().encode(sheet.dxfText);
    const digest = await sha256Hex(bytes);
    const old = oldByLine.get(sheet.bomLineKey);
    if (old && digest && old.sha256 === digest) {
      replacements.set(sheet.bomLineKey, { ...old, fabricPurpose, bomLineKey: binding.bomLineKey });
      reused++;
      continue;
    }
    const filename = clampUtf8Bytes(sheet.filename, MAX_PATTERN_FILENAME);
    let uploadedFile;
    try {
      uploadedFile = await adminService.UploadPattern({ raw: bytesToBase64(bytes), filename });
    } catch (error) {
      throw new Error(patternUploadErrorMessage(error));
    }
    uploaded++;
    replacements.set(sheet.bomLineKey, {
      sizeId: 0,
      url: uploadedFile.url ?? '',
      filename: uploadedFile.filename ?? filename,
      sizeBytes: Number(uploadedFile.sizeBytes ?? bytes.byteLength) || bytes.byteLength,
      version: 0,
      // Server advances the saved-row ABA clock after the card write.
      savedRowRevision: 0,
      uploadedAt: undefined,
      name: clampUtf8Bytes(
        `${GENERATED_FUSING_NAME_PREFIX}${
          lines.find((line) => line.bomLineKey === sheet.bomLineKey)?.code ?? sheet.bomLineKey
        }`,
        MAX_PATTERN_NAME,
      ),
      viewUrl: undefined,
      downloadUrl: undefined,
      lineKey: old?.lineKey?.trim() || ulid(),
      bomLineKey: binding.bomLineKey,
      // Always the line, never the purpose (planFusingLines): each interlining is its own scope.
      fabricPurpose,
      sha256: digest,
      history: undefined,
    });
  }

  const nextPatterns = nextGeneratedPatterns(oldPatterns, isGenerated, replacements);
  const aliasPlan = nextFusingAliases({
    current: oldAliases,
    // Ours to clean: every old generated sheet of a line that is not blocked — also a legacy one
    // bound to a purpose, whose purpose scope stays untouched while an uploaded sheet shares it.
    previousGenerated: oldGenerated.filter((pattern) => {
      const key = pattern.bomLineKey?.trim() ?? '';
      return !blocked.has(key) && !held.has(key);
    }),
    // A removed blocked sheet (and a held line's kept one) occupies its scope like an uploaded one:
    // its links are not touched.
    otherSheets: [...uploadedSheets, ...removedBlocked, ...keptHeld],
    sheets: activeSheets.map((sheet) => ({
      binding: bindings.get(sheet.bomLineKey)!,
      links: sheet.aliases.flatMap((alias) => {
        const pieceLineKey = pieceLineKeyByIdentity.get(normBlock(alias.identity).toLowerCase());
        return pieceLineKey ? [{ blockName: alias.blockName, pieceLineKey }] : [];
      }),
    })),
  });
  for (const key of aliasPlan.shared)
    warnings.push(`piece links of scope ${key} left as they are: an uploaded sheet shares it`);
  const nextAliases = aliasPlan.rows.map(
    (row): common_TechCardPieceDxfAlias => ({
      bomLineKey: row.bomLineKey,
      blockName: row.blockName,
      pieceLineKey: row.pieceLineKey,
      fabricPurpose: row.fabricPurpose as common_TechCardBomPurpose | undefined,
    }),
  );
  const aliasesChanged = !sameAliasSet(oldAliases, nextAliases);
  const changed = !samePatterns(oldPatterns, nextPatterns) || aliasesChanged;
  let wroteOver = stored.lockVersion ?? 0;
  if (changed) {
    const put = (expectedLockVersion: number) =>
      adminService.UpdateTechCard({
        id: techCardId,
        // The body is the stored card echoed back, so it does carry every gated field it holds —
        // without the flags the server refuses it as an outdated client (machine/press steps etc.).
        techCard: {
          ...card,
          ...ECHO_AWARE,
          patterns: nextPatterns,
          // The links of the generated sheets' blocks to their pieces ride in the same write; every
          // other row is echoed as read.
          pieceDxfAliases: { items: nextAliases },
        },
        expectedLockVersion,
        snapshotReason: 'Regenerate generated fusing DXF sheets',
        guardedPieceRename: undefined,
        guardedPieceJoin: undefined,
        guardedAssemblyPatternUpdate: undefined,
        saveSessionId,
      });
    wroteOver = await writeOverOnlyVersionMoved(
      stored,
      put,
      opts.onlyVersionMoved,
      async () =>
        (
          await adminService.GetTechCard({
            id: techCardId,
            vatCountryCode: undefined,
            clothFormSizeId: undefined,
            clothFormModelId: undefined,
          })
        ).techCard,
    );
  }
  return {
    generated: activeSheets.length,
    uploaded,
    reused,
    removed: oldGenerated.filter((pattern) => !replacements.has(pattern.bomLineKey?.trim() ?? ''))
      .length,
    changed,
    ...(changed ? { lockVersion: wroteOver + 1 } : {}),
    warnings,
    skippedSizes: built.skippedSizes,
    ...(built.approximate?.length ? { approximate: built.approximate } : {}),
  };
}
