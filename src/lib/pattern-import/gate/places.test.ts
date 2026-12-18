import { describe, expect, it } from 'vitest';

import { GRAIN_OUTSIDE, PATIMPORT, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { embedManifest, readManifest } from '../manifest';
import { writeDxfDetailed } from '../write';
import { buildCtx, g3g4, g5 } from './checks';
import { readRawDxf } from './reader';
import { roundTrip } from './roundtrip';
import { squareSpec, writeAndGate } from '.';

function job(grainB?: PtMm, cut?: PtMm[]): WriteJob {
  const piece = squareSpec();
  if (grainB) piece.sizes[0].grain = { ...piece.sizes[0].grain!, b: grainB };
  if (cut) piece.sizes[0].cut = cut;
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

  it('G4: a written point with no drawn wall within 20 mm is no print, not a deviation', async () => {
    // the top drawn 30 mm lower: the top of the cut has no wall within 20 mm (no print there);
    // the sides above the drawn top still run past walls that meet it, so G4 fails on them
    const [, c4] = g3g4(await ctxOf(job(), () => lowTop(30)));
    expect(c4.ok).toBe(false);
    expect(c4.note).toMatch(/no print under the cut: \d/);
    expect(c4.places![0].mm).not.toBeNull();
  });

  it('does not measure a wall beyond the search radius even in an indexed cell', async () => {
    const [, c4] = g3g4(await ctxOf(job(), () => lowTop(24)));
    expect(c4.note).toContain('no print under the cut');
    expect(c4.places?.every((p) => p.mm != null && p.mm <= 20)).toBe(true);
  });

  it('keeps the physical length of a densely sampled unsupported edge', async () => {
    const cut = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      ...Array.from({ length: 1001 }, (_, i) => ({ x: 100 - i / 10, y: 100 })),
    ];
    const [, c4] = g3g4(await ctxOf(job(undefined, cut), () => lowTop(30)));
    expect(c4.note).toMatch(/no print under the cut: 119.5 mm/);
  });

  it('preserves written slits that share an origin and reports an actual read-back loss', async () => {
    const j = job();
    const at = { x: 50, y: 0 };
    j.pieces[0].sizes[0].notches = [1.23, 3.69].map((depthMm) => ({
      kind: 'notch',
      origin: 'detected',
      ranges: [],
      confidence: 1,
      at,
      depthMm,
      seg: [at, { x: 50, y: depthMm }],
    }));
    const ctx = await ctxOf(j, () => []);
    const block = ctx.blocks[0].block;
    const cut = ctx.rtByBlock.get(block)!.find((p) => p.layer === '1')!;
    expect(cut.inner!.filter((p) => p.layer === '4')).toHaveLength(2);
    expect(g5(ctx).notchReadbacks).toBeUndefined();
    cut.inner!.splice(
      cut.inner!.findIndex((p) => p.layer === '4'),
      1,
    );
    expect(g5(ctx).notchReadbacks?.[block]).toEqual({
      identity: 'SQ',
      size: 'M',
      expected: 2,
      actual: 1,
    });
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

// a 100 mm square whose top-right corner's walls stop `short` mm before the corner
const shortCorner = (short: number): PtMm[][] => [
  [
    { x: 0, y: 100 },
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 - short },
  ],
  [
    { x: 0, y: 100 },
    { x: 100 - short, y: 100 },
  ],
];
const clipped = (c: number): PtMm[] => [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 - c },
  { x: 100 - c, y: 100 },
  { x: 0, y: 100 },
];

describe('G4 tells a cut off the print from a print that stops', () => {
  it('walls stop 3 mm short of a right corner, the cut runs on to it: G4 passes, ~6 mm bare named', async () => {
    const [, c4] = g3g4(await ctxOf(job(), () => shortCorner(3)));
    expect(c4.ok).toBe(true);
    expect(c4.note).toMatch(/no print under the cut: (5\.[5-9]|6\.0) mm/);
    // the stretch is a place for the eye even though G4 passed: its length and its middle
    expect(c4.noPrint?.length).toBe(1);
    expect(c4.noPrint![0].mm).toBeGreaterThanOrEqual(5.5);
    expect(c4.noPrint![0].what).toBe('no print under the cut');
    expect(c4.toConfirm).toBeUndefined();
  });

  it('keeps the gap marker on its corner when an earlier notch chord is excused', async () => {
    const [, baseline] = g3g4(await ctxOf(job(), () => shortCorner(3)));
    const ctx = await ctxOf(job(), () => [
      [
        { x: 0, y: 100 },
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ],
      [
        { x: 40, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 97 },
      ],
      [
        { x: 0, y: 100 },
        { x: 97, y: 100 },
      ],
    ]);
    const chord: [PtMm, PtMm] = [
      { x: 20, y: 0 },
      { x: 40, y: 0 },
    ];
    ctx.expect.notchChordsByBlock = { [ctx.blocks[0].block]: [{ chord, bump: [] }] };
    const [, measured] = g3g4(ctx);
    expect(measured.noPrint).toEqual(baseline.noPrint);
  });

  it('the same corner cut by a 3 mm chord inside the bare stretch: G4 cannot see it', async () => {
    // the chord lies wholly where there is no print: every point of it is nearest a free end
    const [, c4] = g3g4(await ctxOf(job(undefined, clipped(3)), () => shortCorner(3)));
    expect(c4.ok).toBe(true);
  });

  it('a 6 mm chord leaves the walls where they are drawn: G4 fails', async () => {
    const [, c4] = g3g4(await ctxOf(job(undefined, clipped(6)), () => shortCorner(3)));
    expect(c4.ok).toBe(false);
  });

  it('two walls meeting at the corner are not free there: a 3 mm chord across it fails', async () => {
    const met: PtMm[][] = [
      [
        { x: 0, y: 100 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      [
        { x: 0, y: 100 },
        { x: 100, y: 100 },
      ],
    ];
    const [, c4] = g3g4(await ctxOf(job(undefined, clipped(3)), () => met));
    expect(c4.ok).toBe(false);
  });
});
