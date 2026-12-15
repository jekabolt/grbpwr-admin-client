import { z } from 'zod';
import { sheetConnections } from './sheet-connections';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ShirtLayerGuide } from './layer-guides';
import type { ShirtInterfacing } from './interfacing';
import type { PatternMark } from './pattern-marks';
import type { PocketMount } from './sheet-pockets';
import type { ShirtFastener } from './fasteners';
import { patternSlotKeys, type PatternSlotKey } from './pattern-slots';

const fabric = z.object({
  stockCode: z.string(),
  weightGsm: z.number().positive(),
  color: z.string().optional(),
  composition: z.array(z.object({ fiber: z.string(), percent: z.number() })),
});
const decimal = z.object({ value: z.string() });
const point = z.object({ x: decimal, y: decimal });
const ring = z
  .object({
    points: z.array(point.extend({ corner: z.boolean().default(false) })),
    gradeMode: z
      .enum([
        'TECH_CARD_PIECE_FUSING_GRADE_MODE_UNKNOWN',
        'TECH_CARD_PIECE_FUSING_GRADE_MODE_FIXED',
        'TECH_CARD_PIECE_FUSING_GRADE_MODE_FOLLOW_LINE',
        'TECH_CARD_PIECE_FUSING_GRADE_MODE_GROW',
      ])
      .optional(),
    anchor: point.optional(),
  })
  .transform(({ points, gradeMode, anchor }) => ({ points, gradeMode, anchor }));
const drawnZone = z.object({
  rect: z.object({ x0: decimal, y0: decimal, x1: decimal, y1: decimal }).optional(),
  spline: ring.optional(),
  holes: z.array(ring).default([]),
  islands: z.array(ring).default([]),
  dxfPieceKey: z.string().optional(),
});
const uv = z.object({ u: z.number().default(0), v: z.number().default(0) });
const fold = z.object({
  foldKey: z.string(),
  pieceLineKey: z.string(),
  seq: z.number().int().default(1),
  kind: z.enum([
    'TECH_CARD_PIECE_FOLD_KIND_UNKNOWN',
    'TECH_CARD_PIECE_FOLD_KIND_INWARD',
    'TECH_CARD_PIECE_FOLD_KIND_OUTWARD',
    'TECH_CARD_PIECE_FOLD_KIND_PLEAT',
    'TECH_CARD_PIECE_FOLD_KIND_PLEAT_LEFT',
    'TECH_CARD_PIECE_FOLD_KIND_PLEAT_RIGHT',
  ]),
  source: z.enum([
    'TECH_CARD_PIECE_FOLD_SOURCE_UNKNOWN',
    'TECH_CARD_PIECE_FOLD_SOURCE_DXF',
    'TECH_CARD_PIECE_FOLD_SOURCE_OWNER',
    'TECH_CARD_PIECE_FOLD_SOURCE_ACCEPTED_HINT',
  ]),
  line: z.array(uv).length(2),
  flipAt: uv,
  edgeHint: z.string().default(''),
  edgeSamples: z.array(uv).default([]),
  offsetMm: z.number().default(0),
  contourSig: z.string().default(''),
  anchoredSize: z.string().default(''),
  stale: z.boolean().optional(),
});
const anchor = z.object({
  piece_line_key: z.string(),
  samples: z.array(z.object({ u: z.number(), v: z.number() })),
  len_mm: z.number(),
  range_from: z.number(),
  range_to: z.number(),
  edge_hint: z.string(),
  notches: z.number(),
  contour_sig: z.string(),
  perim_share: z.number(),
  turn_deg: z.number(),
  layer: z.enum(['under', 'over']).optional(),
  placement: z
    .object({ x_mm: z.number(), y_mm: z.number(), rot_deg: z.number(), flip: z.boolean() })
    .optional(),
});
export const cardSchema = z.object({
  baseSizeId: z.number().int().positive().optional(),
  labelKeys: z.array(z.string().min(1)).optional(),
  mounts: z
    .array(
      z.object({
        lineKey: z.string(),
        x: z.number(),
        height: z.number(),
        angle: z.number(),
        back: z.boolean(),
        arm: z.enum(['left', 'right']).optional(),
        depth: z.number().positive(),
      }),
    )
    .optional(),
  sheets: z.array(
    z.object({
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      purpose: z.enum(patternSlotKeys).optional(),
      fabric: fabric.optional(),
      blocks: z.array(z.tuple([z.string(), z.string()])),
    }),
  ),
  pieces: z.array(
    z.object({
      lineKey: z.string(),
      piecesPerGarment: z.number().int().positive(),
      grainline: z.string().optional(),
      fused: z.boolean().optional(),
      article: z.string().optional(),
      fusingMode: z.string().optional(),
      fusingZone: drawnZone.optional(),
      fusingGrain: z.string().optional(),
      fusingDarts: z.string().optional(),
      fusingInsetNet: z.boolean().optional(),
      fusingInsetMm: decimal.optional(),
      fusingBase: z.object({ contourSignature: z.string() }).optional(),
    }),
  ),
  operations: z.array(
    z.object({
      operationNumber: z.number().int(),
      operationType: z.string(),
      zone: z.string().optional(),
      seamKeys: z.array(z.string()).optional(),
      foldKeys: z.array(z.string()).optional(),
      pieceLineKeys: z.array(z.string()).optional(),
      inputKeys: z.array(z.string()).optional(),
      outputUnitKey: z.string().optional(),
      pressAction: z.string().optional(),
      bridgeTurns: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
      elastic: z
        .object({
          pieceLineKey: z.string(),
          seamKey: z.string(),
          widthMm: z.number().positive(),
          takeUpMm: z.number().nonnegative(),
          trimStartMm: z.number().nonnegative(),
          trimEndMm: z.number().nonnegative(),
        })
        .optional()
        .catch(undefined),
      layerOrder: z.array(z.string()).optional().catch(undefined),
      fastening: z
        .discriminatedUnion('role', [
          z.object({
            role: z.literal('hole'),
            count: z.number().int().positive(),
            size: z.number().positive(),
          }),
          z.object({
            role: z.literal('button'),
            count: z.number().int().positive(),
            size: z.number().positive(),
            style: z.enum(['two-hole', 'three-hole', 'four-hole']),
            color: z.string().regex(/^#[0-9a-f]{6}$/i),
            sewing: z.enum(['Square']).optional(),
          }),
        ])
        .optional(),
    }),
  ),
  seams: z.array(
    z.object({
      seam_key: z.string(),
      status: z.string(),
      kind: z.string(),
      direction: z.string(),
      side_a: z.array(anchor),
      side_b: z.array(anchor),
      anchored_size: z.string().optional(),
      stale: z.boolean().optional(),
      // Explicit, local decisions on a particular set of uploaded sheets.
      fitting: z.enum(['verify', 'join']).optional(),
      review: z.boolean().optional(),
      weltEdge: z.enum(['lower', 'upper']).optional(),
      throughFold: z.string().min(1).optional(),
      preserveSectionOn: z.string().min(1).optional(),
      // The other seam in this operation supplies the corners at which
      // the two side panels can continue together to their next corners.
      afterPocket: z.string().min(1).optional(),
      registerJoin: z.literal(true).optional(),
      // Two separate seams between the opening and the wall corner.
      closeBelow: z.object({ shell: z.string().min(1), walls: z.string().min(1) }).optional(),
      // The owner confirmed turning the paired strip to the inside at this join.
      turnUnderAt: z.string().min(1).optional(),
      catchAt: z
        .object({
          waist: z.string().min(1),
          walls: z.string().min(1),
          alignMark: z.literal(true).optional(),
        })
        .optional(),
      catchCoverAt: z.string().min(1).optional(),
      catchCoverEndAt: z.string().min(1).optional(),
      catchEndFacing: z.literal(true).optional(),
      stitchAcross: z
        .array(
          z.union([
            z.string().min(1),
            z.object({
              seamKey: z.string().min(1),
              pieceLineKey: z.string().min(1),
            }),
          ]),
        )
        .min(1)
        .optional(),
      finishAt: z.string().min(1).optional(),
      markReferences: z.array(z.enum(['line', 'join', 'corner', 'opening'])).optional(),
      gradeNotchEnds: z.literal(true).optional(),
    }),
  ),
  pieceFolds: z.array(fold).optional(),
  // Local recheck requests. The original fold and its stale flag are kept.
  verifyFoldKeys: z.array(z.string().min(1)).optional().catch(undefined),
  // Keep old projects on their original set of grade-specific stitches.
  gradeCompleteEdges: z.literal(true).optional(),
});
export type LayerCard = z.infer<typeof cardSchema>;
export type SheetFabric = z.infer<typeof fabric> & { preset?: string };
// Key by the sewing samples themselves. Replacing an imported path
// must not carry the old offsets into a manual edit.
export type SheetEdgeSection = { run: string; length: number; from: number; to: number };

export type SheetOrigin = {
  slot: PatternSlotKey;
  fabric?: SheetFabric;
  source?: { identity: string; sheet: number };
};
export type FrontCorner = { pieceId: string; tip: ShirtPoint; top: ShirtPoint; foot: ShirtPoint };
export type SheetLayers = Readonly<{
  card?: LayerCard;
  verified?: ReadonlySet<string>;
  notchPlans?: ReturnType<typeof import('./sheet-plies').sheetNotchPlans>;
  edgeSections?: ReadonlyMap<readonly ShirtPoint[], SheetEdgeSection>;
  lineByPiece: ReadonlyMap<string, string>;
  fabrics: ReadonlyMap<PatternSlotKey, SheetFabric>;
  originByPiece?: ReadonlyMap<string, SheetOrigin>;
  fusing: readonly { lineKey?: string; outline: readonly ShirtPoint[] }[];
  interfacing?: ReadonlyMap<string, ShirtInterfacing>;
  guides?: ShirtLayerGuide[];
  turnStitches?: readonly ShirtLayerGuide[];
  folds?: readonly PatternMark[];
  irons?: readonly PatternMark[];
  pocketMounts?: readonly PocketMount[];
  rearJunction?: {
    units: ReadonlyMap<string, readonly string[]>;
    sides?: readonly (readonly [string, string, string])[];
    fronts: readonly FrontCorner[];
    pocketOffsets?: ReadonlyMap<string, ShirtPoint>;
    seams: ShirtFixture['seams'];
  };
  sleeves?: ReadonlyMap<string, { side: 'left' | 'right'; back: boolean; inner: boolean }>;
  fasteners?: readonly ShirtFastener[];
  foldedEdges?: readonly { seamId: string; secondId: string; pieceId: string }[];
  splitBridge?: {
    key: string;
    pieceId: string;
    cx: number;
    cy: number;
    depth: number;
    guides: ShirtLayerGuide[];
  };
  finishing?: ReadonlySet<string>;
  stackedEdges?: readonly { seamId: string; upper: string; lower: string; pressed: boolean }[];
  unresolved?: {
    skipped: string[];
    stale: string[];
    missing: string[];
    stillFits: string[];
    surfaces: string[];
  };
}>;

// Count each unavailable card seam once, even if a compound walk
// reaches the selected panel twice. Owner skips are a separate list.
export function unresolvedSheetSeams(sheets: SheetLayers | undefined, pieceId: string) {
  const line = sheets?.lineByPiece.get(pieceId);
  const issues = sheets?.unresolved;
  if (!line || !issues || !sheets?.card) return 0;
  const pending = new Set([
    ...issues.stale,
    ...issues.missing,
    ...issues.surfaces,
    ...issues.skipped,
  ]);
  if (!pending.size) return 0;
  const affected = new Set<string>();
  for (const seam of sheets.card.seams) {
    if (!pending.has(seam.seam_key)) continue;
    if ([...seam.side_a, ...seam.side_b].some((a) => a.piece_line_key === line))
      affected.add(seam.seam_key);
  }
  return affected.size;
}

// A confirmed placement can describe a whole subassembly, even if
// only one of its pieces is placed on the host. A placement by itself
// does not stitch the two units together.
export function sheetAttachment(fixture: ShirtFixture, pieceId: string) {
  const sheets = fixture.sheetLayers;
  if (!sheets?.card || fixture.pieces.length < 2) return;
  const active = new Set(fixture.pieces.map((p) => p.pieceId));
  if (!active.has(pieceId)) return;
  const { closed, unchecked } = sheetConnections(fixture);
  if (unchecked.length) return;
  const unit = new Set(closed.find((group) => group.includes(pieceId)));
  if (unit.size === 1) return 'no joining seam';
  if (unit.size === active.size || !sheets.card.seams.some((s) => s.kind === 'pose')) return;
  const here = new Set<string>(),
    elsewhere = new Set<string>();
  for (const id of active) {
    const key = sheets.lineByPiece.get(id);
    if (key) (unit.has(id) ? here : elsewhere).add(key);
  }
  const loose = sheets.card.seams.some(
    (s) =>
      s.kind === 'pose' &&
      s.status === 'confirmed' &&
      !s.stale &&
      s.side_a.some(
        (a) => a.placement && here.has(a.piece_line_key) && !elsewhere.has(a.piece_line_key),
      ) &&
      s.side_b.some((b) => elsewhere.has(b.piece_line_key) && !here.has(b.piece_line_key)),
  );
  if (loose) return 'unattached group';
}

// Interfacing shapes can be inspected with their garment, but cannot
// replace every piece of cloth in the running fitting.
export function supportOnly(
  fixture: Pick<ShirtFixture, 'pieces' | 'patternSlots'>,
  change?: { pieceId: string; slot: PatternSlotKey },
) {
  return (
    fixture.pieces.length > 0 &&
    fixture.pieces.every(
      ({ pieceId }) =>
        (pieceId === change?.pieceId ? change.slot : fixture.patternSlots?.get(pieceId)) ===
        PURPOSE.interfacing,
    )
  );
}

export function hasMixedSheetFabrics(fixture: Pick<ShirtFixture, 'pieces' | 'fabricByPiece'>) {
  if (!fixture.fabricByPiece?.size) return false;
  const stocks = new Set<string>();
  for (const { pieceId } of fixture.pieces) {
    const code = fixture.fabricByPiece.get(pieceId)?.stockCode.trim();
    if (code) stocks.add(code);
    if (stocks.size > 1) return true;
  }
  return false;
}

// The card's over/under belongs to one operation. Only the editor can set
// a global simulation order for the entire panel.
export function layerSettings(
  pieces: ShirtFixture['pieces'],
  slots: ReadonlyMap<string, PatternSlotKey>,
  sheets?: SheetLayers,
  edits?: Readonly<Record<string, { layerOrder?: number }>>,
) {
  const layerByPiece = new Map<string, number>();
  const fabricByPiece = new Map<string, SheetFabric & { grainDegrees: number }>();
  for (const { pieceId, grainDegrees } of pieces) {
    const slot = slots.get(pieceId) ?? PURPOSE.main;
    const level = edits?.[pieceId]?.layerOrder;
    if (level !== undefined) layerByPiece.set(pieceId, level);
    // Two sheets can have the same purpose but use different cloth.
    // A reassignment may borrow stock only when the target is unambiguous.
    const origin = sheets?.originByPiece?.get(pieceId);
    const stock = origin?.slot === slot ? origin.fabric : sheets?.fabrics.get(slot);
    if (stock) fabricByPiece.set(pieceId, { ...stock, grainDegrees });
  }
  return {
    layerByPiece: layerByPiece.size ? layerByPiece : undefined,
    fabricByPiece: fabricByPiece.size ? fabricByPiece : undefined,
  };
}
