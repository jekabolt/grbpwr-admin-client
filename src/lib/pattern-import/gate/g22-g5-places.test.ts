// Fix 2 (b9, 5 Dec): G22 and G5's one-shape hold said what was wrong but not where, so the piece
// to confirm had nothing to open (Harrington r3: 15 G22 blocks, 12 G5). The same places mechanism
// as G3/G4 now names them: G22 the worst bend off the size's own line (length × offset, the one the
// note names), G5-form the point of the turn one size has and the others do not.
import { describe, expect, it } from 'vitest';

import { PATIMPORT, type PieceSpec, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { squareSpec, writeAndGate } from '.';

const pt = (x: number, y: number): PtMm => ({ x, y });
const square = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
// a 3 mm step out on the bottom edge, 10 mm long: a bend the drawing does not make
const bent = [
  pt(0, 0),
  pt(45, 0),
  pt(46, -3),
  pt(54, -3),
  pt(55, 0),
  pt(100, 0),
  pt(100, 100),
  pt(0, 100),
];

const job = (pieces: PieceSpec[], tokens: string[]): WriteJob => ({
  techCardId: 0,
  scope: {
    scopeKey: 'probe',
    fabricPurpose: 'probe',
    bomLineKey: '',
    label: 'probe',
    isInterlining: false,
  },
  pieces,
  sizes: tokens.map((t, i) => ({
    token: t,
    sizeId: i + 1,
    name: t.toLowerCase(),
    sourceLabel: t,
    rank: i,
  })),
  source: {
    files: [],
    scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
    sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
    sizeEncoding: 'single',
    variant: null,
  },
  generator: 'test',
  dialect: 'r2000',
});

describe('G22 and G5-form name their place', () => {
  it('G22: the worst bend off the own line, with its offset', async () => {
    const piece = squareSpec();
    piece.sizes[0] = { ...piece.sizes[0], cut: bent };
    const r = await writeAndGate(job([piece], ['M']), {
      rules: cardRules,
      sizeTokens: new Set(['M']),
      now: () => new Date(0),
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
      identityOf: () => ({ pen: 'dash', own: [[...square, square[0]]], excused: [], keyed: true }),
    });
    const g22 = r.report.checks.find((c) => c.id === 'G22-identity')!;
    expect(g22.ok).toBe(false);
    expect(g22.note).toMatch(/bend off its own line/);
    expect(g22.places).toHaveLength(1);
    expect(g22.places![0].what).toBe('worst bend off its own line');
    expect(g22.places![0].mm).toBeCloseTo(3, 0);
  });

  it('G22 with no bend: no place', async () => {
    const r = await writeAndGate(job([squareSpec()], ['M']), {
      rules: cardRules,
      sizeTokens: new Set(['M']),
      now: () => new Date(0),
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
      identityOf: () => ({ pen: 'dash', own: [[...square, square[0]]], excused: [], keyed: true }),
    });
    expect(r.report.checks.find((c) => c.id === 'G22-identity')!.places).toBeUndefined();
  });

  it('G5-form: the held size is named at its extra turn', async () => {
    const base = squareSpec();
    const scaled = (k: number, pts: PtMm[]) => pts.map((p) => pt(p.x * k, p.y * k));
    const sizes = [0.9, 1, 1.1].map((k, rank) => ({
      ...base.sizes[0],
      rank,
      sizeToken: ['S', 'M', 'L'][rank],
      sizeId: rank + 1,
      cut: scaled(k, rank === 1 ? bent : square),
      seam: scaled(k, base.sizes[0].seam ?? []),
      bbox: { minX: 0, minY: -3, maxX: 100 * k, maxY: 100 * k },
      areaMm2: 10000 * k * k,
    }));
    const piece: PieceSpec = { ...base, ungraded: false, sizes };
    const r = await writeAndGate(job([piece], ['S', 'M', 'L']), {
      rules: cardRules,
      sizeTokens: new Set(['S', 'M', 'L']),
      now: () => new Date(0),
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
    });
    const g5 = r.report.checks.find((c) => c.id === 'G5-features' && c.shapeIssues?.length)!;
    expect(g5.shapeIssues!.map((i) => i.size)).toEqual(['M']);
    expect(g5.places).toHaveLength(1);
    const [place] = g5.places!;
    expect(place.block).toMatch(/_M$/);
    expect(place.what).toBe('the extra turn');
    // on the bent stretch of the bottom edge
    expect(place.at[0]).toBeGreaterThan(40);
    expect(place.at[0]).toBeLessThan(60);
  });
});
