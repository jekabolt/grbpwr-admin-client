import { describe, expect, it } from 'vitest';

import { GRAIN_OUTSIDE, PATIMPORT, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { embedManifest, readManifest } from '../manifest';
import { writeDxfDetailed } from '../write';
import { buildCtx, g3g4, g5 } from './checks';
import { readRawDxf } from './reader';
import { roundTrip } from './roundtrip';
import { squareSpec, writeAndGate } from '.';

function job(grainB?: PtMm): WriteJob {
  const piece = squareSpec();
  if (grainB) piece.sizes[0].grain = { ...piece.sizes[0].grain!, b: grainB };
  return {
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
}

async function ctxOf(j: WriteJob, walls: (block: string) => PtMm[][]) {
  const d = writeDxfDetailed(j, { embed: null, now: () => new Date(0) });
  const text = embedManifest(d.bareText, d.manifest);
  const block = d.manifest.blocks[0].block;
  return buildCtx({
    text,
    expect: {
      pieces: j.pieces,
      manifest: d.manifest,
      sizeTokens: new Set(['M']),
      wallsByBlock: { [block]: walls(block) },
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
    },
    rules: cardRules,
    read: readManifest,
    rt: await roundTrip(text),
    rtError: null,
    raw: readRawDxf(text),
    rawError: null,
  });
}

// the drawn walls of the 100 mm square with its top drawn `drop` mm lower
const lowTop = (drop: number): PtMm[][] => [
  [
    { x: 0, y: 100 - drop },
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 - drop },
  ],
  [
    { x: 0, y: 100 - drop },
    { x: 100, y: 100 - drop },
  ],
];

describe('a failed check says where in the piece it fails worst', () => {
  it('G4 and G3 name a point on the top of the piece', async () => {
    const [c3, c4] = g3g4(await ctxOf(job(), () => lowTop(12)));
    expect(c4.ok).toBe(false);
    const p4 = c4.places![0];
    expect(p4.rel[1]).toBeGreaterThan(0.9);
    expect(p4.mm).toBeCloseTo(12, 0);
    expect(c4.note).toMatch(/% across, \d+ % up/);
    expect(c3.ok).toBe(false);
    expect(c3.places![0].rel[1]).toBeGreaterThan(0.6);
  });

  it('G4 ∞: a written point with no drawn wall within 20 mm is named, its distance null', async () => {
    const [, c4] = g3g4(await ctxOf(job(), () => lowTop(30)));
    expect(c4.note).toMatch(/max ∞ mm \(at/);
    expect(c4.places![0].mm).toBeNull();
    expect(c4.places![0].rel[1]).toBeGreaterThan(0.9);
  });

  it('G5 names the grainline end that leaves the cut', async () => {
    const c = g5(await ctxOf(job({ x: 50, y: 130 }), () => lowTop(0)));
    expect(c.ok).toBe(false);
    const p = c.places!.find((q) => q.what === GRAIN_OUTSIDE)!;
    expect(p.rel[1]).toBeGreaterThan(1);
    expect(c.note).toMatch(/outside the cut line .*% up/);
  });

  it('the places stay in the wizard: the embedded report reads back (G13) and the note keeps them', async () => {
    const { report } = await writeAndGate(job(), {
      rules: cardRules,
      sizeTokens: new Set(['M']),
      wallsOf: () => lowTop(12),
      now: () => new Date(0),
    });
    const c4 = report.checks.find((c) => c.id === 'G4-hausdorff')!;
    expect(c4.places?.length).toBeGreaterThan(0);
    expect(report.checks.find((c) => c.id === 'G13-manifest')?.ok).toBe(true);
  });
});
