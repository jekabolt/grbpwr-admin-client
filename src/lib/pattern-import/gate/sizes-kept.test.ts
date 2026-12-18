import { describe, expect, it } from 'vitest';

import { PATIMPORT, type PieceSpec, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { embedManifest, readManifest } from '../manifest';
import { writeDxfDetailed } from '../write';
import { buildCtx, g8, g25 } from './checks';
import { readRawDxf } from './reader';
import { roundTrip } from './roundtrip';
import { squareSpec } from '.';

// One square piece written in size M, in a file of sizes M and L: L has no cut.
function job(edit?: (piece: PieceSpec, job: WriteJob) => void): WriteJob {
  // graded: one block per size (the probe square is UNI by default)
  const piece: PieceSpec = { ...squareSpec(), ungraded: false };
  piece.sizes[0] = { ...piece.sizes[0], sizeToken: 'M', sizeId: 1, rank: 0 };
  const j: WriteJob = {
    techCardId: 0,
    scope: {
      scopeKey: 'probe',
      fabricPurpose: 'probe',
      bomLineKey: '',
      label: 'probe',
      isInterlining: false,
    },
    pieces: [piece],
    sizes: [
      { token: 'M', sizeId: 1, name: 'm', sourceLabel: 'M', rank: 0 },
      { token: 'L', sizeId: 2, name: 'l', sourceLabel: 'L', rank: 1 },
    ],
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
  edit?.(piece, j);
  return j;
}

async function sizesKept(j: WriteJob) {
  const d = writeDxfDetailed(j, { embed: null, now: () => new Date(0) });
  const text = embedManifest(d.bareText, d.manifest);
  // the manifest the card reads back carries the absent pairs as written
  expect(readManifest(text)?.absentSizes).toEqual(d.manifest.absentSizes);
  const ctx = buildCtx({
    text,
    expect: {
      pieces: j.pieces,
      manifest: d.manifest,
      sizeTokens: new Set(j.sizes.map((s) => s.token)),
      wallsByBlock: {},
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
    },
    rules: cardRules,
    read: readManifest,
    rt: await roundTrip(text),
    rtError: null,
    raw: readRawDxf(text),
    rawError: null,
  });
  return { ctx, check: g25(ctx), manifest: d.manifest };
}

describe('G25: no size leaves the export silently', () => {
  it('blocks a piece with a size of the file that is neither cut nor listed', async () => {
    const { check } = await sizesKept(job());
    expect(check.ok).toBe(false);
    expect(check.severity).toBe('block');
    expect(check.note).toContain('SQ: no cut for size L');
  });

  it('passes when the operator marked the pair, and says so', async () => {
    const { check, manifest } = await sizesKept(
      job((_, j) => (j.absentSizes = [{ identity: 'SQ', token: 'L' }])),
    );
    expect(check.ok).toBe(true);
    expect(manifest.absentSizes).toEqual([{ identity: 'SQ', token: 'L', why: 'operator' }]);
    expect(check.note).toContain('listed as absent (1)');
  });

  it("the operator's reason rides in the manifest and reads back (stage 2)", async () => {
    const { check, manifest } = await sizesKept(
      job((_, j) => (j.absentSizes = [{ identity: 'SQ', token: 'L', reason: 'not-in-piece' }])),
    );
    expect(check.ok).toBe(true);
    expect(manifest.absentSizes).toEqual([
      { identity: 'SQ', token: 'L', why: 'operator', reason: 'not-in-piece' },
    ]);
  });

  it("passes when the size is outside the region's printed range", async () => {
    const { check, manifest } = await sizesKept(job((p) => (p.printedSizeRange = [0, 0])));
    expect(check.ok).toBe(true);
    expect(manifest.absentSizes).toEqual([{ identity: 'SQ', token: 'L', why: 'printed-range' }]);
  });

  it('a piece merged from printed regions: a size outside every region is absent', async () => {
    const { check, manifest } = await sizesKept(
      job((p, j) => {
        // regions M (0) and L (1) merged into one piece; the file also has XL (2)
        p.printedRegions = [
          [0, 0],
          [1, 1],
        ];
        p.sizes.push({ ...p.sizes[0], sizeToken: 'L', sizeId: 2, rank: 1 });
        j.sizes.push({ token: 'XL', sizeId: 3, name: 'xl', sourceLabel: 'XL', rank: 2 });
      }),
    );
    expect(manifest.absentSizes).toEqual([{ identity: 'SQ', token: 'XL', why: 'printed-range' }]);
    expect(check.ok).toBe(true);
  });

  it('blocks a pair that is cut and listed as absent', async () => {
    const { check } = await sizesKept(
      job((_, j) => {
        j.sizes = j.sizes.slice(0, 1);
        j.absentSizes = [{ identity: 'SQ', token: 'M' }];
      }),
    );
    expect(check.ok).toBe(false);
    expect(check.note).toContain('SQ: size M is cut but listed as absent (operator)');
  });

  it('leaves a one-outline (UNI) piece out of the comparison', async () => {
    const { check } = await sizesKept(job((p) => (p.ungraded = true)));
    expect(check.ok).toBe(true);
  });

  it('passes a file whose every size is cut, with no absent list in the manifest', async () => {
    const { check, manifest } = await sizesKept(job((_, j) => (j.sizes = j.sizes.slice(0, 1))));
    expect(check.ok).toBe(true);
    expect(manifest.absentSizes).toBeUndefined();
  });
});

it('G8 accepts a printed area decrease only while both written cuts match their verified size', async () => {
  const { ctx } = await sizesKept(
    job((piece) => {
      piece.allowance.meaning = 'cut';
      const a = piece.sizes[0];
      const b = {
        ...a,
        rank: 1,
        sizeToken: 'L',
        sizeId: 2,
        cut: a.cut.map((p) => ({ x: p.x * 0.99, y: p.y })),
        areaMm2: a.areaMm2 * 0.99,
        printedCutAreaMm2: a.areaMm2 * 0.99,
      };
      a.printedCutAreaMm2 = a.areaMm2;
      piece.sizes.push(b);
    }),
  );
  expect(g8(ctx).ok).toBe(true);
  delete ctx.blocks[1].size!.printedCutAreaMm2;
  expect(g8(ctx).ok).toBe(false);
});
