// (iii) A line the operator declared shared by sizes of a piece: G4 holds the cut to it as to a
// wall, and every stretch held to it is shown with its distance to the size's own print — that row
// is what keeps a real departure onto another size's line visible once G4 no longer sees it.
import { describe, expect, it } from 'vitest';

import { PATIMPORT, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { embedManifest, readManifest } from '../manifest';
import { writeDxfDetailed } from '../write';
import { heldToShared } from '../pieces/shared-line';
import { buildCtx, g3g4, g4Shared } from './checks';
import { confirmationOf, piecesToConfirm } from './confirm';
import { readRawDxf } from './reader';
import { roundTrip } from './roundtrip';
import { squareSpec } from '.';

function job(): WriteJob {
  return {
    techCardId: 0,
    scope: {
      scopeKey: 'probe',
      fabricPurpose: 'probe',
      bomLineKey: '',
      label: 'probe',
      isInterlining: false,
    },
    pieces: [squareSpec()],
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

type Lines = PtMm[][];
async function ctxOf(walls: Lines, shared?: Lines, ownInk?: Lines) {
  const j = job();
  const d = writeDxfDetailed(j, { embed: null, now: () => new Date(0) });
  const text = embedManifest(d.bareText, d.manifest);
  const block = d.manifest.blocks[0].block;
  return buildCtx({
    text,
    expect: {
      pieces: j.pieces,
      manifest: d.manifest,
      sizeTokens: new Set(['M']),
      wallsByBlock: { [block]: walls },
      ...(shared ? { sharedWallsByBlock: { [block]: shared } } : {}),
      ...(ownInk ? { sharedOwnInkByBlock: { [block]: ownInk } } : {}),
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

const top = (y: number): PtMm[] => [
  { x: 0, y },
  { x: 100, y },
];
// the 100 mm square's own walls: its sides and bottom, and a line of the size's own 12 mm below
// the top — the cut's top runs on a stroke the classes gave to another size
const walls: Lines = [
  [
    { x: 0, y: 100 },
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ],
  top(88),
];

describe('a line declared shared by the sizes of a piece', () => {
  it('a shared stroke: G4 blocks without the answer, passes with it, and the stretch is shown', async () => {
    const [, before] = g3g4(await ctxOf(walls));
    expect(before.ok).toBe(false);
    expect(g4Shared(await ctxOf(walls)).places ?? []).toEqual([]);

    const ctx = await ctxOf(walls, [top(100)], [top(100)]);
    const [c3, c4] = g3g4(ctx);
    expect(c4.ok).toBe(true);
    // G3 is untouched: the declared line is not a wall the piece must cover
    expect(c3.blocks).toEqual(g3g4(await ctxOf(walls))[0].blocks);
    const row = g4Shared(ctx);
    expect(row.severity).toBe('warn');
    expect(row.places).toHaveLength(1);
    const pl = row.places![0];
    expect(pl.mm).toBe(0);
    expect(pl.rel[1]).toBeGreaterThan(0.9);
    expect(pl.what).toMatch(/^declared shared line, (9\d|100)\.\d mm: own print up to 0\.0 mm$/);
  });

  it('a real departure declared shared: G4 is silent, the row shows the distance to the own print', async () => {
    // the size's own print runs 12 mm lower; the operator declared the line above it shared
    const ctx = await ctxOf(walls, [top(100)], [top(88)]);
    expect(g3g4(ctx)[1].ok).toBe(true);
    const pl = g4Shared(ctx).places![0];
    expect(pl.mm).toBe(12);
    expect(pl.what).toMatch(/own print up to 12\.0 mm/);
  });

  it('a glyph pen: own print of lone points is measured, not taken for no print', async () => {
    const dots: Lines = Array.from({ length: 21 }, (_, i) => [{ x: i * 5, y: 99 }]);
    const pl = g4Shared(await ctxOf(walls, [top(100)], dots)).places![0];
    // bounded by the glyph spacing: midway between two dots 5 mm apart, 1 mm off → √(2.5² + 1²)
    expect(pl.mm).toBeCloseTo(Math.hypot(2.5, 1), 1);
    expect(pl.what).toMatch(/own print up to 2\.7 mm; dotted print$/);
  });

  it('the answer adds no place: a declared line longer than the own wall leaves G4 as without it', async () => {
    // own walls stop 10 mm short of the top corners (free ends): there G4 has «no print»; the
    // declared line runs the full width 2.9 mm above the top — further than G4's max from it
    const short: Lines = [
      [
        { x: 0, y: 90 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 90 },
      ],
      [
        { x: 10, y: 100 },
        { x: 90, y: 100 },
      ],
    ];
    const [, a4] = g3g4(await ctxOf(short));
    expect(a4.noPrint?.length).toBeGreaterThan(0);
    const ctx = await ctxOf(
      short,
      [
        [
          { x: -20, y: 102.9 },
          { x: 120, y: 102.9 },
        ],
      ],
      [top(100)],
    );
    const [, b4, row] = g3g4(ctx);
    expect({ ...b4 }).toEqual({ ...a4 });
    expect(row.id).toBe('G4-shared');
    expect(row.places ?? []).toEqual([]);
  });

  it('the answer excuses no departure: a cut 1.8 mm off the declared line keeps its G4 place', async () => {
    const [, a4] = g3g4(await ctxOf(walls));
    const ctx = await ctxOf(walls, [top(101.8)], [top(88)]);
    const [, b4, row] = g3g4(ctx);
    expect(b4.ok).toBe(false);
    expect(b4.places).toEqual(a4.places);
    expect(row.places ?? []).toEqual([]);
  });

  it('a gap in the own print at a corner is no print, not a distance (the belt end, b9 6 Dec)', async () => {
    // the size's own print runs on the declared line but stops 10 mm short of the top-left corner,
    // and its side stops 10 mm below it: the nearest own ink there is a stroke's free end
    const ink: Lines = [
      [
        { x: 10, y: 100 },
        { x: 100, y: 100 },
      ],
      [
        { x: 0, y: 0 },
        { x: 0, y: 90 },
      ],
    ];
    const pl = g4Shared(await ctxOf(walls, [top(100)], ink)).places![0];
    expect(pl.mm).toBe(0);
    expect(pl.what).toMatch(/own print up to 0\.0 mm; no own print for (9\.\d|10\.\d) mm$/);
  });

  it('a real departure 2 mm off the body of the own stroke keeps its distance', async () => {
    const pl = g4Shared(await ctxOf(walls, [top(100)], [top(98)])).places![0];
    expect(pl.mm).toBe(2);
    expect(pl.what).toMatch(/own print up to 2\.0 mm/);
  });

  it('no own print under the stretch is said so', async () => {
    const ctx = await ctxOf(walls, [top(100)]);
    const pl = g4Shared(ctx).places![0];
    expect(pl.mm).toBeNull();
    expect(pl.what).toMatch(/no own print under this stretch$/);
  });

  it('a piece confirmed for another check confirms the shown stretches too', async () => {
    const ctx = await ctxOf(walls, [top(100)], [top(88)]);
    const row = g4Shared(ctx);
    const block = row.places![0].block;
    const other = {
      id: 'G3-coverage' as const,
      ok: false,
      severity: 'block' as const,
      value: null,
      threshold: null,
      blocks: [block],
      note: '',
      toConfirm: [{ block, cut: 'x' }],
    };
    const [p] = piecesToConfirm([other, row], () => 'SQ');
    expect(p.checks).toEqual(['G3-coverage', 'G4-shared']);
    const c = confirmationOf(p, new Date(0));
    // 5a: each place also says whether it was opened; none was here
    expect(c.places).toEqual(row.places!.map((p) => ({ ...p, seen: false })));
    // never asked on its own: no other check to confirm, no row
    expect(piecesToConfirm([row], () => 'SQ')).toEqual([]);
  });

  it('the source-frame count: the ring length held to the line, off its own walls', () => {
    const ring: PtMm[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const mm = heldToShared(ring, [top(100)], walls);
    expect(mm).toBeGreaterThan(95);
    expect(mm).toBeLessThanOrEqual(100);
    expect(heldToShared(ring, [top(100)], [...walls, top(100)])).toBe(0);
  });
});

describe('the manifest keeps the shared lines', () => {
  it('key, sizes and mm per size survive the file', async () => {
    const j = job();
    j.sharedLines = [
      {
        identity: 'SQ',
        sheet: 0,
        keys: ['L1|00000000|o|100|0,0|0,100'],
        sizes: [{ token: 'M', mm: 98.5 }],
      },
    ];
    const d = writeDxfDetailed(j, { embed: null, now: () => new Date(0) });
    const back = readManifest(embedManifest(d.bareText, d.manifest));
    expect(back?.sharedLines).toEqual(j.sharedLines);
  });
});
