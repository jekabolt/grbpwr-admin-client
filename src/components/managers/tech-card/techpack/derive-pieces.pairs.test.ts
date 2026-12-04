import type { common_TechCard } from 'api/proto-http/admin';
import type { FoundPiece } from 'components/managers/tech-card/components/nesting/dxf-geometry';
import { describe, expect, it } from 'vitest';
import { derivePieces, pieceSide } from './derive-pieces';

// a w×h rectangle, cm: area w·h, perimeter 2(w+h)
const rect = (block: string, w: number, h: number) =>
  ({
    block,
    piece: {
      poly: [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ],
      bboxW: w,
      bboxH: h,
      areaCm2: w * h,
    },
  }) as unknown as FoundPiece;

const card = (names: string[]) =>
  ({
    techCard: {
      pieces: names.map((name, index) => ({
        lineKey: `01M5J6VRN9${String(index).padStart(16, '0')}`,
        name,
        piecesPerGarment: 1,
        cutSymmetry: 'TECH_CARD_PIECE_CUT_SYMMETRY_IDENTICAL',
      })),
    },
  }) as unknown as common_TechCard;

const geometry = (tc: common_TechCard, shapes: Record<string, FoundPiece>) => ({
  grainLayer: '',
  shapeByKey: new Map(
    (tc.techCard?.pieces ?? []).map((p) => [p.lineKey!.toLowerCase(), shapes[p.name!] ?? null]),
  ),
});

const tilesOf = (tc: common_TechCard, shapes?: Record<string, FoundPiece>) =>
  derivePieces(tc, shapes ? geometry(tc, shapes) : undefined).groups.flatMap((g) =>
    g.tiles.map((t) => ({ name: t.name, codes: t.codes, qty: t.qty, paired: t.paired })),
  );

describe('pieces page pairs left and right sides', () => {
  it('reads the side from the pattern code', () => {
    expect(pieceSide('SLV_L')).toMatchObject({ left: true, label: 'SLV' });
    expect(pieceSide('P_R_MAIN')).toMatchObject({ left: false, label: 'P_MAIN' });
    expect(pieceSide('left flap')).toMatchObject({ left: true, label: 'flap' });
    expect(pieceSide('nck_2')).toBeNull();
    expect(pieceSide('BP_MAIN')).toBeNull();
  });

  it('prints SLV_L + SLV_R of one shape as one sleeve tile, 2 pcs L+R', () => {
    const tc = card(['SLV_L', 'SLV_R', 'P_L_MAIN', 'P_R_MAIN']);
    const tiles = tilesOf(tc, {
      SLV_L: rect('SLV_L', 60, 39.5),
      SLV_R: rect('SLV_R', 60, 39.5),
      P_L_MAIN: rect('P_L_MAIN', 30, 20),
      P_R_MAIN: rect('P_R_MAIN', 30, 20),
    });
    expect(tiles).toEqual([
      { name: 'SLV', codes: 'SLV_L · SLV_R', qty: 2, paired: true },
      { name: 'P_MAIN', codes: 'P_L_MAIN · P_R_MAIN', qty: 2, paired: true },
    ]);
  });

  it('keeps PLCK_L and PLCK_R apart when they are drawn as different shapes', () => {
    const tc = card(['PLCK_L', 'PLCK_R']);
    const tiles = tilesOf(tc, {
      PLCK_L: rect('PLCK_L', 80, 4),
      PLCK_R: rect('PLCK_R', 75, 4),
    });
    expect(tiles.map((t) => t.paired)).toEqual([false, false]);
  });

  it('never merges numbered twins (nck + nck_2): they are separate blocks', () => {
    const tc = card(['nck', 'nck_2']);
    const tiles = tilesOf(tc, { nck: rect('nck', 40, 10), nck_2: rect('nck_2', 40, 10) });
    expect(tiles).toHaveLength(2);
  });

  it('still pairs by name when the card has no drawing', () => {
    expect(tilesOf(card(['left flap', 'right flap']))).toEqual([
      { name: 'flap', codes: 'left flap · right flap', qty: 2, paired: true },
    ]);
  });
});
