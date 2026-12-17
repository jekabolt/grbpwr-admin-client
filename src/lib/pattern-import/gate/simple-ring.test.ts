import { describe, expect, it } from 'vitest';

import { PATIMPORT, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { confirmableBlocks } from './confirm';
import { ringSelfHits } from './simple-ring';
import { squareSpec, writeAndGate } from '.';

const P = (x: number, y: number): PtMm => ({ x, y });
const square = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];

describe('G27: a written cut is one simple closed ring (raw vertices)', () => {
  it('a square is simple; a repeated vertex or a closing duplicate is not a hit', () => {
    expect(ringSelfHits(square)).toEqual([]);
    expect(ringSelfHits([...square.slice(0, 2), P(100, 0), ...square.slice(2), P(0, 0)])).toEqual(
      [],
    );
  });

  it('a 20 mm loop on the top edge (the Oahu case) crosses itself', () => {
    const loop = [
      P(0, 0),
      P(100, 0),
      P(100, 100),
      P(60, 100),
      P(40, 120),
      P(40, 80),
      P(60, 120),
      P(20, 100),
      P(0, 100),
    ];
    const h = ringSelfHits(loop);
    expect(h.length).toBeGreaterThan(0);
    expect(h.some((x) => x.kind === 'cross')).toBe(true);
  });

  it('a ring touching itself at a point is not simple', () => {
    const pinch = [P(0, 0), P(100, 0), P(50, 50), P(100, 100), P(0, 100), P(50, 50)];
    expect(ringSelfHits(pinch).length).toBeGreaterThan(0);
  });

  it('a zero-width out-and-back spike is a fold', () => {
    const spike = [P(0, 0), P(50, 0), P(50, -10), P(50, 0), P(100, 0), P(100, 100), P(0, 100)];
    expect(ringSelfHits(spike).some((x) => x.kind === 'fold')).toBe(true);
  });

  it('a written cut with a loop blocks the export and cannot be confirmed', async () => {
    const piece = squareSpec();
    piece.sizes[0].cut = [
      P(0, 0),
      P(100, 0),
      P(100, 100),
      P(60, 100),
      P(40, 120),
      P(40, 80),
      P(60, 120),
      P(20, 100),
      P(0, 100),
    ];
    const job: WriteJob = {
      techCardId: 0,
      scope: {
        scopeKey: 'probe',
        fabricPurpose: 'probe',
        bomLineKey: '',
        label: 'probe',
        isInterlining: false,
      },
      pieces: [piece],
      sizes: [{ token: 'M', sizeId: 1, name: 'm', sourceLabel: 'M', rank: 0 }],
      source: {
        files: [],
        scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
        sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
        sizeEncoding: 'single',
        variant: null,
      },
      generator: 'test',
      dialect: 'r2000',
    };
    const r = await writeAndGate(job, {
      rules: cardRules,
      sizeTokens: new Set(['M']),
      now: () => new Date(0),
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
    });
    const g27 = r.report.checks.find((c) => c.id === 'G27-simple-cut')!;
    expect(g27.ok).toBe(false);
    expect(g27.severity).toBe('block');
    expect(g27.places?.[0].what).toMatch(/crosses itself/);
    expect(confirmableBlocks(g27)).toEqual([]);
    expect(r.report.passed).toBe(false);
  });

  it.each(['r12', 'r2000'] as const)(
    'checks the exterior and every declared hole in %s',
    async (dialect) => {
      const piece = squareSpec();
      const job: WriteJob = {
        techCardId: 0,
        scope: {
          scopeKey: 'probe',
          fabricPurpose: 'probe',
          bomLineKey: '',
          label: 'probe',
          isInterlining: false,
        },
        pieces: [piece],
        sizes: [{ token: 'M', sizeId: 1, name: 'm', sourceLabel: 'M', rank: 0 }],
        source: {
          files: [],
          scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
          sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
          sizeEncoding: 'single',
          variant: null,
        },
        generator: 'test',
        dialect,
      };
      const check = async () =>
        (
          await writeAndGate(job, {
            rules: cardRules,
            sizeTokens: new Set(['M']),
            now: () => new Date(0),
            hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
          })
        ).report.checks.find((c) => c.id === 'G27-simple-cut')?.ok;
      expect(await check()).toBe(true);
      piece.sizes[0].cutLoops = [[P(10, 10), P(10, 20), P(20, 20), P(20, 10)]];
      expect(await check()).toBe(true);
      piece.sizes[0].cutLoops = [[P(10, 10), P(20, 20), P(10, 20), P(20, 10)]];
      expect(await check()).toBe(false);
    },
  );
});
