import { ProductionError, gateIssue } from './production-issue';
import { gradeEvidence, followsFold } from './native-release';
import { productionLayers } from './production-layers';
import { assertOutputGeometry } from './outline-quality';
import { cardIdentities } from './card-identities';
import { fileSha256Hex } from 'lib/features/sha256';
import { captureSizeRange, type SizeSnapshot } from './grading/size-archive';
import { finishMaterialLabel } from './finish-material';
import { PURPOSE, purposeWord, scopedSpec } from 'lib/pattern-import/fabrics/scope';
import { shirtPatternSlots } from './pattern-slots';
import { drawingFromDxf } from 'components/managers/lekalo/vendor/lib/pattern-export/drawing';
import { writeAndGate } from 'lib/pattern-import/gate';
import { checkProductionLayers, verifiedPatternDxf } from './desk-export-check';
import { applyAffine, areaOf, bboxOf } from 'lib/pattern-import/write/geom';
import type { DraftScopeTarget, PieceSpec, WriteJob } from 'lib/pattern-import/types';
import { cardRules } from 'lib/pattern-import/worker/card-rules';
import { SHIRT_SCOPE, readLekaloShirtCatalog, shirtFixtureFromCatalog, type ShirtFixture, type ShirtPoint } from './fixture';
import { verifyWrittenSize } from './outline-readback';
import { buttonCatalog, buttonFinishDetails, underbuttonLabel } from './button-finishing';
import { fastenerPoint } from './fasteners';
import { zipperInstallationLayout } from './zipper-installation';
import { getShirtArtworkPieces } from './artwork';
import type { ShirtDxfSource, ShirtProjectState } from './export-project';
import { activeColorway } from './active-colorway';
import { markLabel, markPath } from './pattern-marks';
import { drawWaistbandLogo, logoWaistbands } from './waistband-logo';
import { exchangeArtwork, exchangeFeatures, reviewedNotchWarnings } from './grading/exchange-art';
import type { WorkspacePatternGeometry } from './workspace-pieces';

function writeButtonNotes(fixture: ShirtFixture) {
  const notes = new Map<string, { at: ShirtPoint; text: string }[]>();
  const recorded = new Set<string>();
  for (const { id, a, diameterMm, finish } of fixture.authoredFasteners ?? []) {
    const details = buttonFinishDetails(finish);
    if (finish?.underbutton)
      details.push(
        underbuttonLabel(finish.underbutton) + ' · ' + finish.underbutton.diameterMm + ' mm',
      );
    if (!details.length) continue;
    const kind = buttonCatalog.find(([value]) => value === finish?.button)?.[1];
    const text = [kind, ...details].filter(Boolean).join(' / ');
    const key = JSON.stringify([a.pieceId, finish?.groupId ?? id, text]);
    if (recorded.has(key)) continue;
    recorded.add(key);
    const point = fastenerPoint(fixture, a);
    const pieceNotes = notes.get(a.pieceId) ?? [];
    pieceNotes.push({ at: { x: point.x + diameterMm / 2 + 1, y: point.y }, text });
    notes.set(a.pieceId, pieceNotes);
  }
  return notes;
}

export const productionScope = (): DraftScopeTarget => ({
  scopeKey: SHIRT_SCOPE,
  fabricPurpose: SHIRT_SCOPE,
  bomLineKey: '',
  label: 'Main fabric',
  isInterlining: false,
});
export function shirtPatternWriteJob(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  techCardId = 920050,
): WriteJob {
  const size = fixture.projection.sizeToken;
  const logoBands = logoWaistbands(fixture.authoredPatternMarks ?? []);
  const buttonNotes = writeButtonNotes(fixture);
  return {
    techCardId,
    scope: productionScope(),
    pieces: fixture.tableProjection.pieces.map((piece, index) => {
      const { cut, seam, features, allowanceMm, construction, pendingCut } = productionLayers(fixture, piece);
      const logo = logoBands.get(piece.pieceId)?.logo?.text;
      const bounds = bboxOf(cut);
      const textMarks = [...(features?.textMarks ?? []), ...(buttonNotes.get(piece.pieceId) ?? [])];
      const recordedZippers = new Set<string>();
      const zipperMarks = fixture.seams.flatMap((seam) => {
        const zip = seam.zipper;
        if (!zip) return [];
        const layouts = zipperInstallationLayout(fixture, seam, piece.pieceId, zip);
        if (!layouts.length) return [];
        const at = layouts[0]?.lines[0]?.vertices[0]?.at;
        if (at && !recordedZippers.has(zip.group)) {
          recordedZippers.add(zip.group);
          textMarks.push({
            at,
            text: [
              'Zipper',
              zip.settings.installation,
              zip.settings.teeth,
              zip.settings.sliderType,
              zip.settings.puller,
              '#' + zip.settings.size,
              zip.stockMm + ' mm stock',
              zip.settings.tapeMm + ' mm tape',
              zip.settings.article && finishMaterialLabel(zip.settings.article),
            ]
              .filter(Boolean)
              .join(' / '),
          });
        }
        return layouts.flatMap(({ lines }) =>
          lines.map(({ lane, vertices }) => ({
            kind: 'internal' as const,
            pts: vertices.map(({ at }) => at),
            origin: 'operator' as const,
            closed: false,
            confidence: 1,
            ranges: [],
            label:
              lane === 'tape'
                ? 'Zipper tape'
                : lane === 'bartack'
                  ? 'Zipper bartack'
                  : 'Zipper mounting stitches',
          })),
        );
      });
      if (logo)
        textMarks.push({
          at: { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 },
          text: 'Logo: ' + logo,
        });
      return {
        identity: piece.pieceId,
        code: piece.pieceId,
        mods: [],
        seed: index + 1,
        displayName:
          fixture.pieceDisplayNames.get(piece.pieceId) ?? features?.pieceLabel ?? piece.pieceId,
        nameOrigin: 'operator',
        variant: null,
        pairHand: null,
        pairOf: null,
        unfoldedFold: false,
        ...(features?.fold && fixture.nativeHalfFolds?.has(piece.pieceId) &&
          followsFold(features.fold.a, features.fold.b, cut)
          ? { halfFold: { evidence: ['Native cut on fold · mirror edge'] } } : {}),
        piecesPerGarment: features?.quantity ?? 1,
        allowance: {
          meaning: seam ? 'both' : 'cut',
          allowanceMm: allowanceMm ?? 0,
          origin: 'operator',
          evidence: [],
        },
        fabrics: [fixture.patternSlots?.get(piece.pieceId) ?? SHIRT_SCOPE],
        fused: false,
        ungraded: false,
        sizes: [
          {
            rank: 0,
            ...(pendingCut ? {pendingCut:true as const} : {}),
            sizeToken: size,
            sizeId: 1,
            cut,
            seam,
            grain: features?.grain ?? null,
            fold: features?.fold ?? null,
            notches: features?.notches ?? [],
            drills: features?.drills ?? [],
            internal: [
              ...(features?.internal ?? []),
              ...zipperMarks,
              ...construction.folds.map(({ path }) => ({
                kind: 'internal' as const,
                pts: [...path],
                origin: 'operator' as const,
                closed: false,
                confidence: 1,
                ranges: [],
                label: 'Zipper fold',
              })),
            ],
            pointMarks: features?.pointMarks,
            textMarks: textMarks.length ? textMarks : undefined,
            offset: null,
            walls: [],
            bbox: bounds,
            areaMm2: Math.abs(areaOf(cut)),
          },
        ],
      };
    }),
    sizes: [{ token: size, name: size, sizeId: 1, sourceLabel: size, rank: 0 }],
    source: {
      files: [
        {
          name: source.fileName,
          sha256: fixture.sha256,
          bytes: source.bytes instanceof Blob ? source.bytes.size : source.bytes.byteLength,
          kind: 'dxf',
          pages: 1,
        },
      ],
      scale: { method: 'declared', factor: 1, measuredMm: null, declaredMm: null },
      sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
      sizeEncoding: 'dxf-block',
      variant: null,
    },
    generator: 'lekalo/shirt-workbench',
    dialect: 'r12',
  };
}

export function makeShirtSlotDxfs(fixture: ShirtFixture, source: ShirtDxfSource) {
  if (!fixture.patternSlots?.size) return [];
  const job = shirtPatternWriteJob(fixture, source);
  return Object.values(shirtPatternSlots).flatMap((scope) => {
    const specs = job.pieces.filter(
      (piece) => (fixture.patternSlots?.get(piece.identity) ?? PURPOSE.main) === scope.scopeKey,
    );
    if (!specs.length) return [];
    const result = verifiedPatternDxf({
      ...job,
      scope,
      pieces: specs.map((piece) => scopedSpec(piece, scope)),
    });
    return [{ name: purposeWord(scope), dxfText: result.dxfText }];
  });
}

export function makeShirtPatternDxf(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  techCardId?: number,
  purpose: 'export' | 'draft' = 'export',
) {
  const job = shirtPatternWriteJob(fixture, source, techCardId);
  if (purpose === 'export') assertOutputGeometry(job);
  return {
    blob: new Blob([verifiedPatternDxf(job).dxfText], {
      type: 'application/dxf',
    }),
    fileName: `lekalo-shirt-${fixture.projection.sizeToken}-pattern.dxf`,
  };
}

export type ShirtCardPatternDxfOptions = Readonly<{
  explainIncomplete?: boolean;
  sizeSnapshot?: SizeSnapshot;
  geometry?: WorkspacePatternGeometry;
  techCardId: number;
  scope: DraftScopeTarget;
  fileName: string;
}>;

function inCardScope(piece: PieceSpec, scope: DraftScopeTarget): PieceSpec {
  return {
    ...piece,
    fabrics: [...new Set([scope.scopeKey, scope.fabricPurpose, scope.bomLineKey].filter(Boolean))],
  };
}

function sameStrings(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

function shirtCardPatternWriteJob(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  options: ShirtCardPatternDxfOptions,
): WriteJob | null {
  const base = shirtPatternWriteJob(fixture, source, options.techCardId);
  const pieces = base.pieces.map((piece) => inCardScope(piece, options.scope));
  const sourceTokens = [...new Set(fixture.sourceSizeTokens)];
  // A native one-size drawing starts with an empty import catalogue. Its
  // authored pieces are the source set. Never infer this for an imported
  // document, a graded drawing or an incomplete projection.
  const nativeSize =
    source.draft &&
    !source.rangeFiles &&
    !source.originals?.length &&
    !source.appliedRul &&
    !fixture.gradeContours.size &&
    sourceTokens.length === 1 &&
    sourceTokens[0] === fixture.projection.sizeToken &&
    fixture.sizeOptions.length === 1 &&
    fixture.sizeOptions[0] === sourceTokens[0] &&
    fixture.pieces.length === pieces.length &&
    sameStrings(
      new Set(fixture.pieces.map((p) => p.pieceId)),
      new Set(pieces.map((p) => p.identity)),
    );
  if (!sourceTokens.length || nativeSize) {
    return {
      ...base,
      scope: options.scope,
      pieces: pieces.map((piece) => ({
        ...piece,
        ungraded: fixture.ungradedIdentities.has(piece.identity),
      })),
    };
  }

  const sourceIdentities = new Set<string>();
  for (const [identity, contours] of fixture.gradeContours) {
    if (
      fixture.ungradedIdentities.has(identity) ||
      sourceTokens.some((token) => contours.has(token))
    )
      sourceIdentities.add(identity);
  }
  const currentIdentities = new Set(pieces.map(({ identity }) => identity));
  function incomplete(size: string, piece: string, layer: string, pieceId = piece) {
    if (options.explainIncomplete)
      throw new ProductionError({
        code: 'size',
        size,
        pieceId,
        detail: [size, piece, layer, 'Check the piece and its size mapping before export.'].join(
          ' · ',
        ),
      });
    return null;
  }
  if (!sameStrings(sourceIdentities, currentIdentities))
    return incomplete(
      fixture.projection.sizeToken,
      [...sourceIdentities].find((id) => !currentIdentities.has(id)) ??
        [...currentIdentities].find((id) => !sourceIdentities.has(id))!,
      'Piece set changed',
    );

  const sizes = sourceTokens.map((token, rank) => ({
    token,
    name: token,
    sizeId: rank + 1,
    sourceLabel: token,
    rank,
  }));
  const currentToken = fixture.projection.sizeToken;
  const peers = new Map<string, Map<string, PieceSpec>>();
  const snapshot = options.sizeSnapshot;
  for (const [token, grade] of snapshot?.productionPeers?.(options.geometry) ??
    snapshot?.peers ??
    []) {
    const specs = shirtPatternWriteJob(grade, source, options.techCardId).pieces;
    const byId = new Map(specs.map((p) => [p.identity, p]));
    if (byId.size !== specs.length || specs.some((p) => !currentIdentities.has(p.identity)))
      return incomplete(
        token,
        specs.find(
          (p, i) =>
            !currentIdentities.has(p.identity) ||
            specs.findIndex((q) => q.identity === p.identity) !== i,
        )?.identity ?? 'Unknown piece',
        'Duplicate or unmatched piece',
      );
    peers.set(token, byId);
  }
  let complete = true;
  const gradedPieces = pieces.map((piece) => {
    const sample = piece.sizes[0];
    const contours = fixture.gradeContours.get(piece.identity);
    if (!sample || !contours) {
      incomplete(currentToken, piece.displayName || piece.identity, 'Missing cut outline',piece.identity);
      complete = false;
      return piece;
    }
    if (fixture.ungradedIdentities.has(piece.identity)) {
      const size = sizes.find(({ token }) => token === currentToken) ?? sizes[0];
      if (!size) {
        complete = false;
        return piece;
      }
      return {
        ...piece,
        ungraded: true,
        sizes: [{ ...sample, rank: size.rank, sizeToken: size.token, sizeId: size.sizeId }],
      };
    }
    const pieceSizes = sizes.flatMap(({ token, sizeId, rank }) => {
      const sourceCut = contours.get(token);
      if (!sourceCut || sourceCut.length < 3) return [];
      if (token === currentToken) return [{ ...sample, rank, sizeToken: token, sizeId }];
      const peer = peers.get(token)?.get(piece.identity)?.sizes[0];
      if (!peer || peer.sizeToken !== token || (!!sample.seam && !peer.seam)) {
        incomplete(
          token,
          piece.displayName || piece.identity,
          peer && peer.sizeToken === token ? 'Missing stitch line' : 'Missing cut outline',piece.identity,
        );
        complete = false;
        return [];
      }
      return [{ ...peer, rank, sizeToken: token, sizeId }];
    });
    // A block label belongs to the identity across the nest. A raw code in
    // the open size must not erase a name authored on a different size.
    const displayName =
      piece.displayName !== piece.identity
        ? piece.displayName
        : sourceTokens
            .map((token) => peers.get(token)?.get(piece.identity)?.displayName)
            .find((name) => name && name !== piece.identity) ?? piece.displayName;
    return { ...piece, displayName, ungraded: false, sizes: pieceSizes };
  });

  const expectedBySize = new Map(
    sourceTokens.map((token) => [
      token,
      new Set(
        [...fixture.gradeContours]
          .filter(
            ([identity, contours]) =>
              fixture.ungradedIdentities.has(identity) || contours.has(token),
          )
          .map(([identity]) => identity),
      ),
    ]),
  );
  for (const token of sourceTokens) {
    const written = new Set(
      gradedPieces
        .filter(
          (piece) => piece.ungraded || piece.sizes.some(({ sizeToken }) => sizeToken === token),
        )
        .map(({ identity }) => identity),
    );
    const expected = expectedBySize.get(token) ?? new Set<string>();
    if (!sameStrings(expected, written)) {
      incomplete(
        token,
        [...expected].find((id) => !written.has(id)) ??
          [...written].find((id) => !expected.has(id))!,
        'Invalid cut outline',
      );
      complete = false;
    }
  }
  if (!complete) return null;
  return { ...base, scope: options.scope, sizes, pieces: gradedPieces };
}

/** A card completion is lossless by size or refused before a file can be staged for upload. */
export async function makeShirtCardPatternDxf(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  options: ShirtCardPatternDxfOptions,
): Promise<{ blob: Blob; fileName: string } | null> {
  const prepared = await prepareCardDxf(fixture, source, options);
  if (!prepared) return null;
  const output = await verifyCardDxf(prepared.input);
  prepared.assertCurrent();
  return cardDownload(output);
}

export function cardDownload({ bytes, fileName }: Awaited<ReturnType<typeof verifyCardDxf>>) {
  return { blob: new Blob([bytes], { type: 'application/dxf' }), fileName };
}

export type CardDxfInput = {
  job: WriteJob;
  ranks: ShirtFixture['sourceRanks'];
  confirmations?: import('./grading/shared-cut').SharedCut[];
  fileName: string;
  otherFabric?: string;
};
export async function prepareCardDxf(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  options: ShirtCardPatternDxfOptions,
) {
  const sizeSnapshot = options.sizeSnapshot ?? (await captureSizeRange(fixture, source));
  const job = shirtCardPatternWriteJob(fixture, source, { ...options, sizeSnapshot });
  if (!job) return null;
  // The RUL table is a source of the run (same convention as the import worker).
  // Do not list a supplied but skipped RUL on an already-sized DXF.
  const rul = source.appliedRul;
  if (rul && source.rangeFiles) {
    const { file } = source.rangeFiles;
    job.source.files = [
      {
        name: file.name,
        sha256: await fileSha256Hex(file),
        bytes: file.size,
        kind: 'dxf',
        pages: 1,
      },
      { name: rul.name, sha256: await fileSha256Hex(rul), bytes: rul.size, kind: 'dxf', pages: 0 },
    ];
  }
  // Native projects may keep several material assignments in one drawing.
  // Validate their geometry, but never offer the card's single-fabric DXF
  // when that would relabel e.g. a pocketing piece as main fabric.
  const otherFabric = source.draft
    ? job.pieces.find(
        (p) => (fixture.patternSlots?.get(p.identity) ?? PURPOSE.main) !== options.scope.fabricPurpose,
      )?.identity
    : undefined;
  const input: CardDxfInput = {
    job,
    ranks: fixture.sourceRanks,
    confirmations: (
      fixture.gradingOrigin?.geometry ??
      options.geometry ??
      sizeSnapshot?.gradingGeometry
    )?.grading?.sheets.flatMap((s) =>
      (s.sharedCuts ?? []).map((pair) => ({ ...pair, pieceId: s.pieceId })),
    ),
    fileName: options.fileName,
    otherFabric,
  };
  const assertCurrent = () => sizeSnapshot?.assertCurrent();
  assertCurrent();
  return { input, assertCurrent };
}

// Run exactly the same writer, gate and editor re-import for a check and a download.
// Only the serialisable job crosses the worker boundary. No access to live storage.
export async function verifyCardDxf({
  job,
  ranks,
  confirmations,
  fileName,
  otherFabric,
}: CardDxfInput) {
  assertOutputGeometry(job);
  const written = cardIdentities(job);
  const { dxfText, report, detail } = await writeAndGate(written, {
    gradeOf: gradeEvidence(written, ranks, confirmations),
    rules: cardRules,
    sizeTokens: new Set(job.sizes.map(({ token }) => token)),
  });
  if (!report.passed) throw new ProductionError(gateIssue(written, detail.plan, report.checks));
  checkProductionLayers(dxfText, detail.plan.blocks, written.dialect === 'r12');
  // The writer's gate validates native blocks. Also verify the actual editor
  // interpretation, including restored keys and notch bindings, before upload.
  const bytes = new TextEncoder().encode(dxfText).buffer;
  const catalog = await readLekaloShirtCatalog(bytes, fileName);
  for (const { token } of job.sizes) {
    const read = shirtFixtureFromCatalog(catalog, fileName, token);
    verifyWrittenSize(job, shirtPatternWriteJob(read, { fileName, bytes }), token);
  }
  if (otherFabric)
    throw new ProductionError({
      code: 'fabric',
      pieceId: otherFabric,
      size: job.sizes[0]?.token,
      detail: 'The single-fabric DXF would change this piece’s material. Keep the project ZIP.',
    });
  return { bytes, fileName: /\.dxf$/i.test(fileName) ? fileName : fileName + '.dxf' };
}
export function makeShirtGradedCutsDxf(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  preferredOrder: readonly string[] = [],
) {
  return makeShirtGradedDxf(fixture, source, preferredOrder);
}

export function makeShirtGradedDxf(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  preferredOrder: readonly string[],
  construction?: WorkspacePatternGeometry,
) {
  const job = shirtPatternWriteJob(fixture, source);
  const present = new Set(
    job.pieces.flatMap(({ identity, sizes }) => [
      sizes[0]!.sizeToken,
      ...(fixture.gradeContours.get(identity)?.keys() ?? []),
    ]),
  );
  const tokens = [...new Set([...preferredOrder.filter((s) => present.has(s)), ...present])];
  if (tokens.length < 2) return undefined;
  const sizes = tokens.map((token, rank) => ({
    token,
    name: token,
    sizeId: rank + 1,
    sourceLabel: token,
    rank,
  }));
  const graded: WriteJob = {
    ...job,
    pieces: job.pieces.map((piece) => {
      const sample = piece.sizes[0]!;
      const outlines = fixture.gradeContours.get(piece.identity);
      const artwork = construction && exchangeArtwork(fixture, construction, piece.identity);
      const hasSeam =
        !!artwork && (!!sample.seam || [...artwork.values()].some((a) => a.sewing?.length));
      return {
        ...piece,
        allowance: hasSeam
          ? { ...piece.allowance, meaning: 'both' }
          : { ...piece.allowance, meaning: 'cut', allowanceMm: 0 },
        sizes: sizes.flatMap(({ token, sizeId, rank }) => {
          const cut = token === sample.sizeToken ? sample.cut : outlines?.get(token);
          if (!cut) return [];
          if (artwork && token === sample.sizeToken) return [{ ...sample, sizeId, rank }];
          return [
            {
              ...sample,
              rank,
              sizeToken: token,
              sizeId,
              cut: [...cut],
              ...exchangeFeatures(artwork?.get(token)),
              bbox: bboxOf(cut),
              areaMm2: Math.abs(areaOf(cut)),
            },
          ];
        }),
      };
    }),
    sizes,
  };
  const { dxfText, plan } = verifiedPatternDxf(graded, {
    retainCutVertices: true,
    retainSewingVertices: construction ? true : undefined,
    retainNotchDirection: construction ? true : undefined,
  });
  return {
    blob: new Blob([dxfText], { type: 'application/dxf' }),
    pieces: graded.pieces,
    offsets: plan.offsets,
    warnings: [...plan.warnings, ...reviewedNotchWarnings(graded.pieces, construction)],
    construction: !!construction,
    fileName: construction ? 'lekalo-graded-pattern.dxf' : 'lekalo-graded-cut-outlines.dxf',
    tokens,
  };
}

export async function makeShirtPatternImage(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  format: 'png' | 'jpg',
  options: Pick<ShirtProjectState, 'artwork' | 'patternMarks' | 'color' | 'colorways'> & {
    includeArtwork?: boolean;
  } = {},
) {
  const { plan, dxfText } = verifiedPatternDxf(shirtPatternWriteJob(fixture, source));
  const fileName = `lekalo-shirt-${fixture.projection.sizeToken}-pattern.${format}`;
  const model = drawingFromDxf(new TextEncoder().encode(dxfText).buffer, fileName, 'mm');
  const scale = 2160 / Math.max(model.w, model.h);
  const margin = 30;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(model.w * scale + 2 * margin);
  canvas.height = Math.ceil(model.h * scale + 2 * margin);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The browser could not draw the pattern.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(margin, margin);
  ctx.scale(scale, scale);
  const logoBands = logoWaistbands(
    options.includeArtwork === false ? [] : fixture.authoredPatternMarks ?? [],
  );
  const colors = options.colorways && activeColorway(options.colorways)?.design;
  const logoCaptions = new Map<string, { text: string; x: number; top: number }>();
  if (options.artwork?.size || logoBands.size) {
    const pieces = new Map(getShirtArtworkPieces(fixture).map((piece) => [piece.pieceId, piece]));
    for (const { identity, name, displayName, transform } of plan.blocks) {
      const piece = pieces.get(identity);
      const print = options.artwork?.get(identity);
      const band = logoBands.get(identity);
      if (!piece || (!print && !band)) continue;
      const cloth =
        colors?.pieceColors[identity] ??
        band?.fabricColor ??
        colors?.color ??
        options.color ??
        '#e7d9c8';
      const image = print ? new Image() : drawWaistbandLogo(piece.boundsMm, band!, cloth);
      if (!image) continue;
      const objectUrl = print && !print.chartUrl ? URL.createObjectURL(print.bytes) : undefined;
      try {
        if (image instanceof HTMLImageElement && print) {
          image.src = print.chartUrl ?? objectUrl!;
          await image.decode();
        }
        const [x, y] = model.mapSourceMm(transform.e, transform.f);
        const { minX, minY, maxX, maxY } = piece.boundsMm;
        ctx.save();
        try {
          ctx.transform(transform.a, -transform.b, -transform.c, transform.d, x, y);
          ctx.clip(new Path2D(piece.cutPath), 'evenodd');
          if (!print && band) {
            ctx.fillStyle = cloth;
            ctx.fillRect(minX, -maxY, maxX - minX, maxY - minY);
          }
          ctx.drawImage(image, minX, -maxY, maxX - minX, maxY - minY);
        } finally {
          ctx.restore();
        }
        if (band && !print) {
          const corners = [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
          ]
            .map((point) => applyAffine(transform, point))
            .map(({ x, y }) => model.mapSourceMm(x, y));
          logoCaptions.set(name, {
            text: displayName,
            x: corners.reduce((sum, [x]) => sum + x, 0) / corners.length,
            top: Math.min(...corners.map(([, y]) => y)),
          });
        }
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    }
  }
  for (const stroke of model.strokes) {
    ctx.beginPath();
    for (const [index, [x, y]] of stroke.pts.entries()) {
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    if (stroke.closed) ctx.closePath();
    ctx.strokeStyle = stroke.kind === 'cut' ? '#161616' : '#666';
    ctx.lineWidth = (stroke.kind === 'cut' ? 1.5 : 1) / scale;
    ctx.stroke();
    if (stroke.fill) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
  }
  ctx.fillStyle = '#161616';
  ctx.font = `${12 / scale}px sans-serif`;
  ctx.textAlign = 'center';
  for (const { x, y, s } of model.labels) {
    if (!logoCaptions.has(s)) ctx.fillText(s, x, y);
  }
  ctx.save();
  ctx.textAlign = 'center';
  for (const { text, x, top } of logoCaptions.values()) ctx.fillText(text, x, top - 5 / scale);
  ctx.restore();
  if (options.patternMarks?.length) {
    const transforms = new Map(plan.blocks.map(({ identity, transform }) => [identity, transform]));
    ctx.fillStyle = '#181842';
    ctx.strokeStyle = ctx.fillStyle;
    ctx.textAlign = 'left';
    ctx.lineWidth = 1.4 / scale;
    for (const mark of options.patternMarks) {
      const transform = transforms.get(mark.pieceId);
      if (!transform) continue;
      const points = markPath(fixture, mark);
      const label = markLabel(mark, points);
      if (!label || !points.length) continue;
      const mapped = points.map((point) => {
        const written = applyAffine(transform, point);
        return model.mapSourceMm(written.x, written.y);
      });
      ctx.beginPath();
      mapped.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      const [x, y] = mapped[0]!;
      ctx.beginPath();
      ctx.arc(x, y, 2 / scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(label, x + 5 / scale, y - 4 / scale);
    }
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (file) =>
        file ? resolve(file) : reject(new Error('The pattern image could not be exported.')),
      format === 'jpg' ? 'image/jpeg' : 'image/png',
      0.94,
    ),
  );
  return { blob, fileName };
}
