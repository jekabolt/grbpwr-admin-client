import { distanceToPolyline, dist } from 'lib/grade-map/geom';
import { PATIMPORT, type NotchFeature } from 'lib/pattern-import/types';
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { readManifestBytes } from 'lib/pattern-import/manifest';
import { patternImportDxfPhaseECadTablePieceKeyV1 as featuresKey } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  readLekaloShirtCatalog,
  shirtFixtureFromCatalog,
  type ShirtFixture,
  type ShirtPoint,
} from './fixture';
import { isPatternSlotKey, patternSlotKeys, type PatternSlotKey } from './pattern-slots';
import {
  cardSchema,
  layerSettings,
  type LayerCard,
  type SheetFabric,
  type SheetLayers,
  type SheetOrigin,
} from './sheet-layers';
import { attachSheetSeams } from './sheet-seams';
import type { GradePanel } from './sheet-pockets';
import { placeSheetPanels } from './sheet-placement';
import { sheetInterfacings } from './sheet-fusing';
import { sheetFasteners } from './sheet-fasteners';

type Catalog = Awaited<ReturnType<typeof readLekaloShirtCatalog>>;
export type SheetOriginal = { file: File; sha256: string };
type Sheet = SheetOriginal & {
  catalog: Catalog;
  slot: PatternSlotKey;
  row?: LayerCard['sheets'][number];
  manifest: ReturnType<typeof readManifestBytes>;
};

const digest = (text: string) => sha256Hex(new TextEncoder().encode(text));

// The local catalogue is populated from unmodified site exports, never from
// example seam coordinates in the application. Only an exact set may bind.
async function localCard(key: string) {
  if (!import.meta.env?.DEV) return;
  const cards = import.meta.glob('../../../.protofit/layer-cards/*.json', {
    query: '?raw',
    import: 'default',
  });
  const load = cards['../../../.protofit/layer-cards/' + key + '.json'];
  if (!load) return;
  const text = (await load()) as string;
  const original = cardSchema.parse({ ...JSON.parse(text), gradeCompleteEdges: true });
  // Owner decisions belong to exactly this card export, not just
  // to a set of sheets that a later revision could share with it.
  const updates = import.meta.glob('../../../.protofit/layer-decisions/*.json', {
    import: 'default',
  });
  const read = updates['../../../.protofit/layer-decisions/' + (await digest(text)) + '.json'];
  if (!read) return original;
  const local = cardSchema
    .pick({ seams: true, operations: true, verifyFoldKeys: true })
    .parse(await read());
  return { ...original, ...local };
}

function sheetSlot(fileName: string) {
  const match =
    /(?:^|[-_. ])(main|lining|pocketing|interfacing|contrast)(?:[-_. ]v\d+)?\.dxf$/i.exec(fileName);
  return match && PURPOSE[match[1].toLowerCase() as keyof typeof PURPOSE];
}

export function withSheetPurpose(
  fixture: ShirtFixture,
  bytes: ArrayBuffer,
  fileName: string,
  catalog: Catalog,
): ShirtFixture {
  if (fixture.exactShirtSource || fixture.gradedShirt) return fixture;
  const manifest = catalog.hasManifest ? readManifestBytes(bytes) : null;
  const slot = catalog.generatedFusing
    ? PURPOSE.interfacing
    : manifest?.scope.fabricPurpose || sheetSlot(fileName);
  if (!isPatternSlotKey(slot)) return fixture;
  return { ...fixture, patternSlots: new Map(fixture.pieces.map((p) => [p.pieceId, slot])) };
}

export async function sheetSetDigest(originals: readonly SheetOriginal[], card?: LayerCard) {
  const hashes = originals.map(({ sha256 }) => sha256).sort();
  if (hashes.some((hash) => !hash) || new Set(hashes).size !== hashes.length)
    throw Error('check duplicate sheets');
  if (
    card &&
    hashes.join() !==
      card.sheets
        .map((s) => s.sha256)
        .sort()
        .join()
  )
    throw Error('check pattern sheets');
  const purposes = card
    ? undefined
    : originals.map((o) => [o.sha256, sheetSlot(o.file.name)]).sort();
  return digest(JSON.stringify([hashes, card, purposes]));
}

function bindSheet(sheet: Sheet, identity: string, block: string) {
  const aliases = sheet.row?.blocks;
  if (!aliases?.length) return;
  // UNI and BASE drawings can be linked by their full block or their
  // size-independent identity. Do not remove arbitrary prefixes or suffixes.
  for (const key of [block, identity]) {
    const matches = new Set(
      aliases.filter(([name]) => name.toUpperCase() === key.toUpperCase()).map(([, line]) => line),
    );
    if (matches.size > 1) return null;
    if (matches.size) return [...matches][0];
  }
}

// DXF may draw the same notch twice. Use the sewing copy only when the
// imported notch itself links the cut point to a unique point on the stitch.
export function sewingTwin(
  notch: NotchFeature,
  points: ReadonlyMap<number, ShirtPoint>,
  contour: readonly ShirtPoint[],
) {
  if (notch.authoredGroup || notch.graded || notch.ranges.length !== 2) return;
  const [a, b] = notch.ranges.map((r) => points.get(r.path));
  if (!a || !b || dist(a, b) <= PATIMPORT.snapMm) return;
  const atA = dist(notch.at, a) <= PATIMPORT.snapMm,
    atB = dist(notch.at, b) <= PATIMPORT.snapMm;
  if (atA === atB || distanceToPolyline(notch.at, contour, true) <= PATIMPORT.snapMm) return;
  const point = atA ? b : a;
  if (distanceToPolyline(point, contour, true) <= PATIMPORT.snapMm) return point;
}

function combineSheets(
  sheets: Sheet[],
  sha256: string,
  card?: LayerCard,
  size?: string,
): ShirtFixture {
  const cloth = sheets.filter((s) => !s.catalog.generatedFusing);
  if (!cloth.length) throw Error('add fabric sheets');
  const first = cloth[0].catalog;
  const sizes = cloth
    .map(({ catalog }) =>
      catalog.sizeOptions.filter((t) =>
        catalog.segmentation.pieces.some((p) => p.cut && !p.uni && p.size === t),
      ),
    )
    .filter((tokens) => tokens.length);
  const sizeOptions = sizes.length
    ? sizes[0].filter((t) => sizes.every((tokens) => tokens.includes(t)))
    : first.sizeOptions;
  if (!sizeOptions.length || (size && !sizeOptions.includes(size)))
    throw Error('check sheet sizes');
  const sample = cloth
    .flatMap((s) => s.manifest?.sizes ?? [])
    .find((s) => s.sizeId === card?.baseSizeId)?.token;
  const target =
    size ??
    (sample && sizeOptions.includes(sample)
      ? sample
      : sizeOptions.includes('M')
        ? 'M'
        : sizeOptions.find((t) => t === first.segmentation.sampleSize?.token) ?? sizeOptions[0]);
  // The table reconciles pieces only within a source document. The
  // per-file importer uses the same local id for every drawing, which
  // would otherwise carry over the previous garment's viewport and rows.
  const catalog: Catalog = {
    ...first,
    fileId: sha256,
    sha256,
    assemblyDigest: sha256,
    sizeOptions,
    nativeHalves: new Set(),
    stitchOnly: new Set(),
    sourceRanks: new Map(),
    gradeContours: new Map(),
    gradeArtwork: new Map(),
    gradeDimensions: new Map(),
    gradedFusingSources: new Map(),
    authoredPieces: new Map(),
    segmentation: { ...first.segmentation, pieces: [] },
  };
  const slots = new Map<string, PatternSlotKey>();
  const lineByPiece = new Map<string, string>();
  const fabrics = new Map<PatternSlotKey, SheetFabric>();
  const ambiguous = new Set<PatternSlotKey>();
  const originByPiece = new Map<string, SheetOrigin>();
  const fusing: SheetLayers['fusing'][number][] = [];
  const blocks = new Set<string>();
  const names = new Map<string, string>();
  // Look up an existing sewing outline on another sheet size without
  // creating a second project, grading an edge or changing the cut.
  const sourceFor = new Map<string, { sheet: Sheet; identity: string }>();
  for (const [sheetIndex, sheet] of sheets.entries()) {
    const { slot, catalog: source, row } = sheet;
    if (!source.generatedFusing && !ambiguous.has(slot)) {
      const previous = fabrics.get(slot);
      if (
        !row?.fabric ||
        (previous &&
          (previous.stockCode !== row.fabric.stockCode ||
            previous.weightGsm !== row.fabric.weightGsm ||
            previous.color !== row.fabric.color))
      ) {
        ambiguous.add(slot);
        fabrics.delete(slot);
      } else fabrics.set(slot, row.fabric);
    }
    const keys = new Map<string, string>();
    for (const p of source.segmentation.pieces) {
      if (!p.cut || (p.size && p.size !== target && !p.uni)) continue;
      const line = bindSheet(sheet, p.identity, p.block);
      if (line === null) throw Error('check sheet links');
      if (source.generatedFusing) {
        fusing.push({ lineKey: line, outline: p.cut.pts });
        continue;
      }
      if (keys.has(p.identity)) throw Error('duplicate sheet piece');
      // Scope even unique names. A foreign block with the same spelling as
      // a sample piece must never trigger that sample's authored poses.
      const id = 'sheet' + sheetIndex + '_' + p.identity;
      const block = 'sheet' + sheetIndex + '_' + p.block;
      if (slots.has(id) || blocks.has(block)) throw Error('duplicate sheet piece');
      blocks.add(block);
      slots.set(id, slot);
      originByPiece.set(id, {
        slot,
        fabric: row?.fabric,
        source: { identity: p.identity, sheet: sheetIndex + 1 },
      });
      keys.set(p.identity, id);
      if (source.nativeHalves.has(p.block)) catalog.nativeHalves.add(block);
      if (source.stitchOnly.has(p.block)) catalog.stitchOnly.add(block);
      const ranks = source.sourceRanks.get(p.identity);
      if (ranks) catalog.sourceRanks.set(id, ranks);
      if (line) {
        lineByPiece.set(id, line);
        sourceFor.set(line, { sheet, identity: p.identity });
      }
      const native = source.authoredPieces.get(p.block);
      if (native)
        catalog.authoredPieces.set(block, {
          ...native,
          savedDisplayName: native.savedDisplayName ?? p.identity,
        });
      if (id !== p.identity && !native?.savedDisplayName) names.set(id, p.identity);
      catalog.segmentation.pieces.push({ ...p, block, identity: id });
      for (const key of [
        'gradeDimensions',
        'gradeContours',
        'gradedFusingSources',
        'gradeArtwork',
      ] as const) {
        const grades = source[key].get(p.identity);
        if (grades) (catalog[key] as Map<string, typeof grades>).set(id, grades);
      }
    }
    if (!source.generatedFusing && !keys.size) throw Error('check sheet size');
  }
  // UNI belongs to a piece on one sheet. Only carry explicit UNI marks.
  // The unscoped names from the first catalog no longer identify these pieces.
  const ungradedIdentities = new Set(
    catalog.segmentation.pieces.filter((p) => p.cut && p.uni).map((p) => p.identity),
  );
  const fixture = shirtFixtureFromCatalog(
    { ...catalog, ungradedIdentities },
    cloth[0].file.name,
    target,
  );
  const sheetLayers: SheetLayers = {
    card,
    lineByPiece,
    fabrics,
    originByPiece,
    fusing,
    interfacing: card && sheetInterfacings(fixture, card, lineByPiece, sample),
  };
  const byLine = new Map(card?.pieces.map((p) => [p.lineKey, p]));
  for (const { pieceId, pieceLineKey } of fixture.pieces) {
    const line = lineByPiece.get(pieceId);
    const row = line && byLine.get(line);
    const key = featuresKey(pieceId, pieceLineKey);
    const features = fixture.pieceFeatures.get(key);
    if (features && row)
      fixture.pieceFeatures.set(key, { ...features, quantity: row.piecesPerGarment });
    const label = names.get(pieceId);
    if (label) fixture.pieceDisplayNames.set(pieceId, label);
  }
  const settings = layerSettings(fixture.pieces, slots, sheetLayers);
  const gradePanel: GradePanel = (key, size) => {
    const source = sourceFor.get(key);
    if (!source) return;
    const { sheet, identity } = source;
    const matches = sheet.catalog.segmentation.pieces.filter(
      (p) => p.identity === identity && p.cut && (!p.size || p.size === size || p.uni),
    );
    const p = matches[0];
    if (!p || matches.length !== 1 || bindSheet(sheet, identity, p.block) !== key) return;
    const features = sheet.catalog.authoredPieces.get(p.block)?.features ?? [];
    const contour = features.find((f) => f.kind === 'seam')?.pts ?? p.seam?.pts;
    if (!contour) return;
    const notches = features.flatMap((f) => (f.kind === 'notch' ? [f.at] : []));
    const sewingMarks = features.flatMap((f) => {
      const twin = f.kind === 'notch' && sewingTwin(f, sheet.catalog.notchPoints, contour);
      return twin ? [twin] : [];
    });
    const openMarks = features.flatMap((f) => (f.kind === 'internal' && !f.closed ? [f.pts] : []));
    return { key, contour, notches, sewingMarks, openMarks, grain: p.grain?.angleDeg ?? 0 };
  };
  const placed = placeSheetPanels(
    attachSheetSeams({ ...fixture, sheetLayers, patternSlots: slots, ...settings }, gradePanel),
  );
  const fasteners = sheetFasteners(placed);
  return fasteners.length
    ? { ...placed, sheetLayers: { ...placed.sheetLayers!, fasteners } }
    : placed;
}

export async function readPatternSheets(
  files: readonly File[],
  size?: string,
  snapshot?: LayerCard,
) {
  const inputs = await Promise.all(
    files.map(async (file) => {
      const bytes = await file.arrayBuffer();
      const catalog = await readLekaloShirtCatalog(bytes, file.name);
      const manifest = catalog.hasManifest ? readManifestBytes(bytes) : null;
      return { file, bytes, catalog, manifest, sha256: catalog.sha256 };
    }),
  );
  const keys = new Set(
    inputs.flatMap((i) => (i.manifest?.techCardId ? [i.manifest.techCardId] : [])),
  );
  if (keys.size > 1) throw Error('choose one garment');
  const card =
    snapshot ??
    (await localCard(
      await digest(
        inputs
          .map((i) => i.sha256)
          .sort()
          .join(''),
      ),
    ));
  const sheets = inputs
    .map((input) => {
      const row = card?.sheets.find((s) => s.sha256 === input.sha256);
      const slot = input.catalog.generatedFusing
        ? PURPOSE.interfacing
        : row?.purpose ?? input.manifest?.scope.fabricPurpose ?? sheetSlot(input.file.name);
      if (!isPatternSlotKey(slot)) throw Error('check sheet purpose');
      return { ...input, row, slot };
    })
    .sort(
      (a, b) =>
        Number(a.catalog.generatedFusing) - Number(b.catalog.generatedFusing) ||
        patternSlotKeys.indexOf(a.slot) - patternSlotKeys.indexOf(b.slot) ||
        a.sha256.localeCompare(b.sha256),
    );
  const originals = sheets.map(({ file, sha256 }) => ({ file, sha256 }));
  const sha256 = await sheetSetDigest(originals, card);
  const fixture = combineSheets(sheets, sha256, card, size);
  const primary = sheets[0];
  return {
    fixture,
    source: { bytes: primary.bytes, fileName: primary.file.name, originals, card },
  };
}
