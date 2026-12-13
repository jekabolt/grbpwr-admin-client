import { z } from 'zod';
import { finishMaterialLabel, finishMaterialSchema } from './finish-material';
import { buildFusingSheets, mapFuseSpecToSize } from 'lib/fusing-dxf/dxf';
import {
  fuseAreaMm2,
  fuseInsetRingMm,
  generateFuseGeometry,
  signedArea,
  zoneRingMm,
  zoneRingsMm,
  ZONE_MAX_HOLES,
  ZONE_MAX_OUTER_RINGS,
} from 'lib/fusing-dxf/geometry';
import {
  blankFuse,
  fuseSpecForPanelMode,
  type FusePolygon,
  type PieceFuseSpec,
} from 'lib/fusing-dxf/types';
import { edgeRunsOf } from 'lib/fusing-dxf/edge-runs';
import { SPLINE_MAX_POINTS } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { fuseArticles, fuseWeights, reinforcementShape } from './reinforcement';
import { markPath } from './pattern-marks';
import type { FuseInternalLine } from 'lib/fusing-dxf/dxf';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const zonePoints = z.array(point).min(3).max(SPLINE_MAX_POINTS);
const spline = z.object({
  points: z
    .array(point.extend({ corner: z.boolean().optional() }))
    .min(3)
    .max(SPLINE_MAX_POINTS),
  gradeMode: z.enum(['follow_line', 'grow']).optional(),
  anchor: point.optional(),
});
const zone = z.union([
  z.object({ rect: z.tuple([z.number(), z.number(), z.number(), z.number()]) }),
  z.object({
    spline,
    holes: z.array(spline).max(ZONE_MAX_HOLES),
    islands: z.array(spline).max(ZONE_MAX_OUTER_RINGS - 1),
  }),
]);
export type ShirtFuseZone = z.infer<typeof zone>;
export const interfacingGrains = ['as_piece', 'lengthwise', 'crosswise', 'bias', 'any'] as const;

export const interfacingSchema = z.object({
  stockArticle: finishMaterialSchema.optional(),
  article: z.string().trim().min(1).max(80),
  insetMm: z.number().min(0).max(100),
  weight: z.enum(fuseWeights).optional(),
  grain: z.enum(interfacingGrains).optional(),
  insetNet: z.boolean().optional(),
  shape: z
    .discriminatedUnion('mode', [
      z.object({ mode: z.literal('allowance') }),
      z.object({
        mode: z.literal('strip'),
        widthMm: z.number().min(1).max(100),
        edges: z.array(z.number().int().nonnegative()).max(128),
        edgeCount: z.number().int().positive().optional(),
      }),
      z
        .object({ mode: z.literal('zone'), zone: zone.optional(), points: zonePoints.optional() })
        .refine((value) => Boolean(value.zone || value.points), 'Draw a fusing zone.'),
    ])
    .optional(),
});
export type ShirtInterfacing = z.infer<typeof interfacingSchema>;

export function shirtFuseZone(shape?: ShirtInterfacing['shape']): ShirtFuseZone | null {
  if (shape?.mode !== 'zone') return null;
  if (shape.zone) return shape.zone;
  return shape.points
    ? {
        spline: { points: shape.points.map((point) => ({ ...point, corner: true })) },
        holes: [],
        islands: [],
      }
    : null;
}
export type ProjectedShirtInterfacing = ShirtInterfacing & {
  materialOutline: readonly ShirtPoint[];
  regions: readonly FusePolygon[];
  spec: PieceFuseSpec;
  source: InterfacingSource;
  areaMm2: number;
  quantity: number;
};

export type InterfacingSource = {
  /** Card artwork is clipped by the sheet writer. Hand-drawn changes must fit. */
  importedShape?: ShirtInterfacing['shape'];
  sewing?: readonly ShirtPoint[];
  holes?: readonly (readonly ShirtPoint[])[];
  grain?: { a: ShirtPoint; b: ShirtPoint } | null;
  internals?: FuseInternalLine[];
  allowanceMm?: number;
};

export function fusingZoneRings(
  interfacing: ShirtInterfacing,
  cut: readonly ShirtPoint[],
  source: InterfacingSource,
): readonly (readonly ShirtPoint[])[] {
  const net = interfacing.insetNet && source.sewing;
  const outer = fuseInsetRingMm(
    net || cut,
    {
      ...blankFuse('whole'),
      insetMm: net ? 0 : interfacing.insetMm,
      insetNet: Boolean(interfacing.insetNet && !net),
    },
    source.allowanceMm,
  );
  return [outer, ...(source.holes ?? [])];
}

export function projectShirtInterfacing(
  interfacing: ShirtInterfacing,
  materialOutline: readonly ShirtPoint[],
  quantity: number,
  source: InterfacingSource = {},
): ProjectedShirtInterfacing {
  const shape = interfacing.shape;
  const mode = shape?.mode ?? 'whole';
  const drawnZone = shirtFuseZone(shape);
  const base = fuseSpecForPanelMode(blankFuse(), mode);
  if ((mode === 'allowance' || interfacing.insetNet) && !source.sewing && !source.allowanceMm)
    throw new Error('This piece needs a sewing contour or an allowance first.');
  const inset = interfacing.insetNet && source.sewing && mode !== 'allowance';
  const spec: PieceFuseSpec = {
    ...base,
    grain: interfacing.grain ?? base.grain,
    insetMm: inset ? 0 : interfacing.insetMm,
    insetNet: Boolean(interfacing.insetNet && !inset),
    ...(shape?.mode === 'strip' && {
      widthMm: shape.widthMm,
      edges: shape.edges.map((edge) => ({ edge, startMm: 0, endMm: 0 })),
    }),
    ...(drawnZone && { zone: drawnZone }),
  };
  if (
    shape?.mode === 'strip' &&
    shape.edges.length &&
    edgeRunsOf(inset ? source.sewing! : materialOutline).length !== shape.edgeCount
  )
    throw new Error('The contour changed. Pick the strip edges again.');
  const geometry = {
    outline: [...(inset ? source.sewing! : materialOutline)],
    netOutline: source.sewing && [...source.sewing],
    seamAllowanceMm: source.allowanceMm,
    darts: source.holes?.map((hole) => [...hole]),
    spec,
  };
  if (drawnZone && JSON.stringify(source.importedShape) !== JSON.stringify(shape)) {
    const [boundary] = fusingZoneRings(interfacing, materialOutline, source);
    const rings =
      'spline' in drawnZone
        ? zoneRingsMm(drawnZone, boundary)
        : { outers: [zoneRingMm(drawnZone, boundary)], holes: [] };
    const sumArea = (items: readonly ShirtPoint[][]) =>
      items.reduce((area, ring) => area + Math.abs(signedArea(ring)), 0);
    const drawnArea = sumArea(rings.outers) - sumArea(rings.holes);
    const clippedArea = fuseAreaMm2(generateFuseGeometry({ ...geometry, darts: undefined }));
    if (Math.abs(drawnArea - clippedArea) > Math.max(0.5, drawnArea * 0.00005))
      throw new Error('Keep the whole fusing zone inside the highlighted area.');
  }
  const regions = generateFuseGeometry(geometry);
  return {
    ...interfacing,
    materialOutline,
    regions,
    spec,
    source,
    areaMm2: fuseAreaMm2(regions),
    quantity,
  };
}

export function previewShirtFusingGrade(
  base: ProjectedShirtInterfacing,
  outline: readonly ShirtPoint[],
  target?: InterfacingSource,
) {
  const net = Boolean(base.insetNet && base.source.sewing);
  const baseOutline = net ? base.source.sewing! : base.materialOutline;
  if (net && !target?.sewing)
    throw new Error('This size has no sewing contour for the net fusing preview.');
  const targetOutline = net ? target!.sewing! : outline;
  const guesses = new Set<string>();
  const spec = mapFuseSpecToSize(
    base.spec,
    baseOutline,
    targetOutline,
    base.source.allowanceMm,
    {
      base: base.source.internals ?? [],
      target: target?.internals ?? [],
    },
    (what) => guesses.add(what),
  );
  const regions = generateFuseGeometry({
    outline: [...targetOutline],
    netOutline: target?.sewing && [...target.sewing],
    seamAllowanceMm: base.source.allowanceMm,
    darts: target?.holes?.map((hole) => [...hole]),
    spec,
  });
  return { regions, areaMm2: fuseAreaMm2(regions), guessedLine: guesses.has('line') };
}

export function hasShirtInterfacing(fixture: ShirtFixture) {
  return Boolean(
    fixture.authoredInterfacings?.size ||
      fixture.authoredPatternMarks?.some(
        ({ reinforcement }) => reinforcement?.kind === 'Interfacing band',
      ),
  );
}

export function shirtInterfacingSheets(fixture: ShirtFixture) {
  const bands = (fixture.authoredPatternMarks ?? []).flatMap((mark) => {
    const { reinforcement } = mark;
    if (reinforcement?.kind !== 'Interfacing band') return [];
    try {
      const outline = reinforcementShape(
        fixture,
        mark.pieceId,
        reinforcement,
        markPath(fixture, mark),
      );
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
      const features =
        piece &&
        fixture.pieceFeatures.get(
          patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey),
        );
      const spec = projectShirtInterfacing(
        {
          article: fuseArticles[reinforcement.weight ?? 'Medium'],
          insetMm: 0,
          stockArticle: reinforcement.article,
        },
        outline,
        features?.quantity ?? 1,
      );
      return [[mark.id, { ...spec, parent: mark.pieceId }] as const];
    } catch {
      return [];
    }
  });
  const choices = [
    ...[...(fixture.authoredInterfacings ?? [])].map(
      ([id, spec]) => [id, { ...spec, parent: undefined as string | undefined }] as const,
    ),
    ...bands,
  ];
  if (!choices.length) return [];
  const keyOf = ({ stockArticle, article }: ShirtInterfacing) =>
    stockArticle ? 'stock:' + stockArticle.id : 'preset:' + article;
  const articles = new Map(
    choices.map(([, spec]) => [
      keyOf(spec),
      spec.stockArticle ? finishMaterialLabel(spec.stockArticle) : spec.article,
    ]),
  );
  const sizeToken = fixture.projection.sizeToken;
  const lines = new Map(
    Array.from(
      articles,
      ([key, label], index) =>
        [
          key,
          {
            bomLineKey: 'Interfacing ' + (index + 1),
            code: 'I' + (index + 1),
            label,
          },
        ] as const,
    ),
  );
  const built = buildFusingSheets({
    techCardId: 920050,
    style: 'Lekalo ' + sizeToken,
    baseSizeId: 1,
    bomLines: [...lines.values()],
    pieces: choices.map(([pieceId, spec]) => ({
      identity: pieceId,
      displayName: spec.parent
        ? (fixture.pieceDisplayNames.get(spec.parent) ?? spec.parent) + ' interfacing band'
        : fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
      piecesPerGarment: spec.quantity,
      ungraded: false,
      fuse: { ...spec.spec, bomLineKey: lines.get(keyOf(spec))!.bomLineKey },
      seamAllowanceMm: spec.source.allowanceMm,
      sizes: [
        {
          sizeToken,
          sizeId: 1,
          rank: 0,
          outline: [
            ...(spec.insetNet && spec.source.sewing && spec.shape?.mode !== 'allowance'
              ? spec.source.sewing
              : spec.materialOutline),
          ],
          netOutline: spec.source.sewing && [...spec.source.sewing],
          darts: spec.source.holes?.map((hole) => [...hole]),
          grain: spec.source.grain,
          internals: spec.source.internals,
        },
      ],
    })),
  });
  if (built.skippedSizes.length || built.sheets.length !== lines.size)
    throw new Error(
      [...built.skippedSizes.map(({ reason }) => reason), ...built.warnings].join(' ') ||
        'The interfacing DXF could not be generated.',
    );
  return built.sheets.map((sheet) => ({
    ...sheet,
    article: [...lines.values()].find(({ bomLineKey }) => bomLineKey === sheet.bomLineKey)!.label,
  }));
}
