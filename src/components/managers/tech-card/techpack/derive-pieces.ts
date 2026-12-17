import type { common_TechCard } from 'api/proto-http/admin';
import { formatCompositionCell } from 'components/managers/materials/components/material-code';
import {
  cutSymmetryPrintCaption,
  grainlineText,
} from 'components/managers/tech-card/components/piece-codes';
import type { PieceClothState } from 'components/managers/tech-card/components/piece-cloth';
import { pieceRefKey } from 'components/managers/tech-card/components/piece-block-refs';
import type { FoundPiece } from 'components/managers/tech-card/components/nesting/dxf-geometry';
import {
  alphaKey,
  bomRefs,
  clean,
  materialColour,
  materialForPiece,
  materialRole,
  pieceKey,
  rollGoods,
} from './derive-shared';
import type { Gap, GapSink } from './gaps';
import { englishT, type PdfT } from './i18n';
import { materialRoleText } from './i18n/vocabulary';

export type TechpackPieceGeometry = {
  shapeByKey: ReadonlyMap<string, FoundPiece | null> | null;
  grainLayer: string;
};

const clothState = (purpose?: string): PieceClothState => {
  const value = clean(purpose).replace('TECH_CARD_BOM_PURPOSE_', '').toLowerCase();
  if (value === 'interfacing') return 'interfacing';
  if (
    value === 'main' ||
    value === 'contrast' ||
    value === 'lining' ||
    value === 'pocketing' ||
    value === 'mesh' ||
    value === 'insulation' ||
    value === 'other'
  ) {
    return value;
  }
  return value ? 'other' : 'unsorted';
};

const hatchOf = (state: PieceClothState): PieceClothState | undefined =>
  state === 'main' ? undefined : state;

const perimeterCm = (found: FoundPiece | null): number | null => {
  const poly = found?.piece.poly;
  if (!poly?.length) return null;
  return poly.reduce((sum, point, index) => {
    const next = poly[(index + 1) % poly.length];
    return sum + Math.hypot(next.x - point.x, next.y - point.y);
  }, 0);
};

/** The box PieceShape draws a piece in (its bbox plus 6 % of the long side each way), cm. */
const drawBox = (found: FoundPiece | null): { w: number; h: number } | null => {
  if (!found) return null;
  const { bboxW, bboxH } = found.piece;
  const pad = Math.max(bboxW, bboxH, 1) * 0.06;
  return { w: bboxW + 2 * pad, h: bboxH + 2 * pad };
};

const INTERNAL_PIECE_ID =
  /^(?:[0-9A-HJKMNP-TV-Z]{26}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;

/** A line key is useful as identity, but only a human-authored key is useful as a printed code. */
export const pieceCode = (lineKey?: string, name?: string): string => {
  const value = clean(lineKey);
  return INTERNAL_PIECE_ID.test(value) ? clean(name) : value.toUpperCase();
};

const SIDE_TOKEN = /^(left|right|l|r)$/i;

/**
 * The side a piece name carries and the name without it: «left flap» → left · flap, the
 * pattern-maker's code «SLV_L» → left · SLV, «P_R_MAIN» → right · P_MAIN. A name with no side
 * token, or with more than one, has no side.
 */
export function pieceSide(name: string): { left: boolean; base: string; label: string } | null {
  const tokens = name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean);
  const sides = tokens.flatMap((token, index) => (SIDE_TOKEN.test(token) ? [index] : []));
  if (sides.length !== 1 || tokens.length < 2) return null;
  const at = sides[0];
  const rest = tokens.filter((_, index) => index !== at);
  const glue = /\s/.test(name.trim()) ? ' ' : '_';
  return {
    left: tokens[at].toLowerCase().startsWith('l'),
    base: tokens.map((token, index) => (index === at ? '*' : token.toLowerCase())).join(' '),
    label: rest.join(glue),
  };
}

type PairablePiece = {
  key: string;
  name: string;
  perimeterCm: number | null;
  shape: FoundPiece | null;
};

const close = (a: number, b: number) => Math.abs(a - b) <= 0.03 * Math.max(a, b, 1e-9);

/** Two drawn sides pair only when they are one shape (a mirror keeps area and perimeter). */
const sameShape = (a: PairablePiece, b: PairablePiece) => {
  if (!a.shape || !b.shape) return true;
  return (
    close(a.shape.piece.areaCm2, b.shape.piece.areaCm2) &&
    close(a.perimeterCm ?? 0, b.perimeterCm ?? 0)
  );
};

/**
 * «Left flap» + «Right flap» (or the codes SLV_L + SLV_R) of one fabric print as one tile
 * «flap · 2 pcs · L+R»: the workshop cuts them as a mirrored pair. A side without its partner,
 * or whose partner is drawn as a different shape, stays a tile of its own.
 */
function pairTiles<T extends PairablePiece>(pieces: readonly T[]) {
  const used = new Set<number>();
  const tiles: { key: string; name: string; pieces: T[] }[] = [];
  pieces.forEach((piece, index) => {
    if (used.has(index)) return;
    used.add(index);
    const side = pieceSide(piece.name);
    if (side) {
      const at = pieces.findIndex((other, i) => {
        if (used.has(i)) return false;
        const theirs = pieceSide(other.name);
        return (
          theirs !== null &&
          theirs.left !== side.left &&
          theirs.base === side.base &&
          sameShape(piece, other)
        );
      });
      if (at >= 0) {
        used.add(at);
        const pair = side.left ? [piece, pieces[at]] : [pieces[at], piece];
        tiles.push({ key: pair.map((p) => p.key).join('+'), name: side.label, pieces: pair });
        return;
      }
    }
    tiles.push({ key: piece.key, name: piece.name, pieces: [piece] });
  });
  return tiles;
}

export type PiecesModel = ReturnType<typeof derivePieces>;

export function derivePieces(
  techCard: common_TechCard,
  geometry?: TechpackPieceGeometry,
  sink?: GapSink,
  t: PdfT = englishT,
) {
  const card = techCard.techCard;
  const refs = bomRefs(techCard);
  const primary = techCard.colorways?.[0];
  const sourcePieces = card?.pieces ?? [];
  const rollRefs = refs.filter(rollGoods);
  const add = (code: string, label: string, field: string, piece?: string): Gap => {
    const gap: Gap = {
      code,
      refs: [piece ? `piece:${piece}` : '', `field:${field}`].filter(Boolean),
      label,
      section: '02',
      target: { tab: 'pieces', piece, field },
    };
    return sink?.add(gap) ?? gap;
  };
  const resolvedPieces = sourcePieces.map((piece, index) => ({
    piece,
    index,
    ref: materialForPiece(refs, primary, piece, index, techCard),
    code: pieceCode(piece.lineKey, piece.name),
    pieceRef: clean(piece.lineKey) || `piece-${index + 1}`,
  }));
  const unassigned = resolvedPieces.filter(({ ref }) => !ref);
  const unresolvedMaterialGap: Gap | undefined = unassigned.length
    ? {
        code: 'pdf_piece_material_missing',
        refs: [...unassigned.map(({ pieceRef }) => `piece:${pieceRef}`), 'field:material'],
        label: t('pieces.noMaterialLine', {
          count: unassigned.length,
          codes: unassigned
            .map(({ code, piece }) => code || clean(piece.name))
            .filter(Boolean)
            .join(', '),
        }),
        section: '02',
        target: { tab: 'pieces', field: 'material' },
      }
    : undefined;
  const materialGap = unresolvedMaterialGap
    ? sink?.add(unresolvedMaterialGap) ?? unresolvedMaterialGap
    : undefined;
  const groups = [
    ...rollRefs.map((ref, index) => ({ ref, key: ref.key, label: alphaKey(index) })),
    { ref: null, key: 'unassigned', label: '!' },
  ]
    .map((group) => {
      const pieces = resolvedPieces.flatMap(({ piece, index, ref, code, pieceRef }) => {
        if ((ref?.key ?? 'unassigned') !== group.key) return [];
        const shape = geometry?.shapeByKey?.get(pieceRefKey(clean(piece.lineKey))) ?? null;
        const qty = piece.piecesPerGarment ?? null;
        return [
          {
            key: pieceKey(piece, index),
            name: clean(piece.name),
            code,
            qty,
            grainline: grainlineText(piece.grainline),
            symmetry: cutSymmetryPrintCaption(piece.cutSymmetry, piece.piecesPerGarment),
            shape,
            perimeterCm: perimeterCm(shape),
            box: drawBox(shape),
            areaM2: shape && qty != null ? (shape.piece.areaCm2 * qty) / 10_000 : null,
            missing: [
              !clean(piece.name) && add('pdf_piece_name_missing', t('gaps.name'), 'name', pieceRef),
              !code && add('asm_piece_no_code', t('gaps.code'), 'code', pieceRef),
              qty == null && add('pdf_piece_qty_missing', t('gaps.quantity'), 'qty', pieceRef),
              !ref && materialGap,
              geometry?.shapeByKey &&
                !shape &&
                add('pdf_piece_dxf_missing', t('gaps.dxf'), 'dxf', pieceRef),
            ].filter((value): value is Gap => Boolean(value)),
          },
        ];
      });
      const colour = group.ref ? materialColour(group.ref, primary) : { name: '', swatch: '' };
      const tiles = pairTiles(pieces).map((tile) => {
        const qty = tile.pieces.every((piece) => piece.qty != null)
          ? tile.pieces.reduce((sum, piece) => sum + (piece.qty ?? 0), 0)
          : null;
        const drawn = tile.pieces.find((piece) => piece.shape) ?? tile.pieces[0];
        return {
          key: tile.key,
          name: tile.name,
          codes: tile.pieces
            .map((piece) => piece.code)
            .filter(Boolean)
            .join(' · '),
          qty,
          paired: tile.pieces.length === 2,
          symmetry: tile.pieces.length === 1 ? tile.pieces[0].symmetry : '',
          shape: drawn.shape,
          box: drawn.box,
          perimeterCm: drawn.perimeterCm,
          missing: Array.from(new Set(tile.pieces.flatMap((piece) => piece.missing))),
        };
      });
      return {
        key: group.key,
        label: group.label,
        name: group.ref
          ? clean(group.ref.item.name) ||
            materialRoleText(group.ref.item, materialRole(group.ref), t)
          : t('pieces.materialMissing'),
        role: group.ref
          ? materialRoleText(group.ref.item, materialRole(group.ref), t)
          : t('pieces.unassigned'),
        composition: formatCompositionCell(group.ref?.item.composition),
        colour: colour.name,
        swatch: colour.swatch,
        // the main cloth reads plain; every other cloth carries its hatch
        hatchRole: hatchOf(group.ref ? clothState(group.ref.item.purpose) : 'unbound'),
        pieces,
        tiles,
        netAreaM2: pieces.reduce((sum, piece) => sum + (piece.areaM2 ?? 0), 0),
        panelCount: pieces.reduce((sum, piece) => sum + (piece.qty ?? 0), 0),
      };
    })
    .filter((group) => group.pieces.length);

  // one scale for every tile, so a flap reads small next to the back
  const boxes = groups.flatMap((group) => group.tiles.map((tile) => tile.box)).filter(Boolean);
  const scaleCm = Math.max(1, ...boxes.map((box) => Math.max(box!.w, box!.h)));

  return {
    groups,
    scaleCm,
    paired: groups.some((group) => group.tiles.some((tile) => tile.paired)),
    grainLayer: geometry?.grainLayer ?? '',
    pieceCount: sourcePieces.length,
    panelCount: sourcePieces.reduce((sum, piece) => sum + (piece.piecesPerGarment ?? 0), 0),
    hasGeometry: Boolean(geometry?.shapeByKey),
    emptyGap: !sourcePieces.length
      ? add('pdf_pieces_missing', t('gaps.pieces'), 'pieces')
      : undefined,
  };
}
