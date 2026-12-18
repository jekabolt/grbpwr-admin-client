import { describe, expect, it } from 'vitest';

import { PATIMPORT, type CheckConfirmation, type PtMm, type WriteJob } from '../types';
import { readManifest } from '../manifest';
import { cardRules } from '../worker/card-rules';
import {
  applyConfirmations,
  confirmableBlocks,
  confirmationCounts,
  confirmationOf,
  itemsLabel,
  piecesToConfirm,
  rowCounts,
  sharedLabel,
  worstFirst,
  worstLabel,
  type PieceToConfirm,
} from './confirm';
import { squareSpec, writeAndGate } from '.';

function job(over: { cut?: PtMm[]; grainB?: PtMm; confirmations?: CheckConfirmation[] } = {}) {
  const piece = squareSpec();
  if (over.cut) piece.sizes[0].cut = over.cut;
  if (over.grainB) piece.sizes[0].grain = { ...piece.sizes[0].grain!, b: over.grainB };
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
    ...(over.confirmations ? { confirmations: over.confirmations } : {}),
  };
  return j;
}

// the square's walls with its top drawn 12 mm lower: G4 (and G3) fail on the top
const lowTop: PtMm[][] = [
  [
    { x: 0, y: 88 },
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 88 },
  ],
  [
    { x: 0, y: 88 },
    { x: 100, y: 88 },
  ],
];

const gate = (j: WriteJob, walls = lowTop) =>
  writeAndGate(j, {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => walls,
    now: () => new Date(0),
    hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
  });

/** The confirmation the operator's one click makes from a report: every check, every block. */
function confirmAll(
  checks: {
    id: CheckConfirmation['checks'][number];
    toConfirm?: { block: string; cut: string }[];
  }[],
): CheckConfirmation {
  const blocks = new Map<string, string>();
  for (const c of checks) for (const b of c.toConfirm ?? []) blocks.set(b.block, b.cut);
  return {
    identity: 'SQ',
    checks: checks.filter((c) => c.toConfirm?.length).map((c) => c.id),
    blocks: [...blocks].map(([block, cut]) => ({ block, cut })),
    places: [],
    blockItems: [],
    at: '2026-12-05T00:00:00.000Z',
  };
}

describe('stage 5: a soft check is confirmed by the operator, not a dead block', () => {
  it('G4 off the print asks to confirm; confirmed on the same cut it passes as a warning', async () => {
    const first = await gate(job());
    const g4 = first.report.checks.find((c) => c.id === 'G4-hausdorff')!;
    expect(g4.ok).toBe(false);
    expect(g4.severity).toBe('block');
    expect(g4.toConfirm?.map((b) => b.block)).toEqual(g4.blocks);
    expect(first.report.passed).toBe(false);

    const c = confirmAll(first.report.checks);
    const second = await gate(job({ confirmations: [c] }));
    const g4b = second.report.checks.find((x) => x.id === 'G4-hausdorff')!;
    expect(g4b.severity).toBe('warn');
    expect(g4b.confirmed).toEqual(g4.blocks);
    expect(g4b.note).toMatch(/confirmed by the operator/);
    // the confirmation reads back from the file and the report is embedded unchanged
    expect(second.detail.manifest.confirmations).toEqual([c]);
    expect(second.report.checks.find((x) => x.id === 'G13-manifest')?.ok).not.toBe(false);
    for (const x of second.report.checks.filter(
      (k) => k.id === 'G3-coverage' || k.id === 'G4-hausdorff',
    ))
      expect(x.severity).toBe('warn');
  });

  it('5a: which places were opened rides in the file; an old record without it reads as before', async () => {
    const first = await gate(job());
    const [row] = piecesToConfirm(first.report.checks, () => 'SQ');
    const opened = row.items.find((x) => x.place)!.place!;
    const c = confirmationOf(row, new Date(0), (p) => p === opened);
    expect(c.places.filter((p) => p.seen)).toHaveLength(1);
    expect(c.places.every((p) => typeof p.seen === 'boolean')).toBe(true);
    const second = await gate(job({ confirmations: [c] }));
    // read back from the written file: the flag is kept, place for place
    expect(second.detail.manifest.confirmations?.[0].places).toEqual(c.places);
    for (const id of ['G1-readback', 'G13-manifest'])
      expect(
        second.report.checks.find((x) => x.id.startsWith(id.split('-')[0] + '-'))?.ok,
      ).not.toBe(false);
    // the flag passes nothing the confirmation did not pass without it
    const bare = { ...c, places: c.places.map(({ seen: _, ...p }) => p) };
    const third = await gate(job({ confirmations: [bare] }));
    expect(third.report.passed).toBe(second.report.passed);
    // a record written before the flag: no field, not false
    expect(third.detail.manifest.confirmations?.[0].places.some((p) => 'seen' in p)).toBe(false);
  });

  it('a changed cut asks again: the confirmation names the cut it was given on', async () => {
    const first = await gate(job());
    const c = confirmAll(first.report.checks);
    const moved: PtMm[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 101 },
      { x: 0, y: 101 },
    ];
    const again = await gate(job({ cut: moved, confirmations: [c] }));
    const g4 = again.report.checks.find((x) => x.id === 'G4-hausdorff')!;
    expect(g4.severity).toBe('block');
    expect(g4.confirmed).toBeUndefined();
    expect(g4.toConfirm?.length).toBeGreaterThan(0);
  });

  it('a grainline outside the cut (G5 feature) is a fact: nothing to confirm', async () => {
    const r = await gate(job({ grainB: { x: 50, y: 130 } }), [
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
        { x: 0, y: 0 },
      ],
    ]);
    const g5 = r.report.checks.find((x) => x.id === 'G5-features' && !x.ok)!;
    expect(g5.severity).toBe('block');
    expect(confirmableBlocks(g5)).toEqual([]);
    expect(g5.toConfirm).toBeUndefined();
  });

  it('a block failing for a fact keeps the check blocking even when the rest is confirmed', () => {
    const c = {
      id: 'G4-hausdorff' as const,
      ok: false,
      severity: 'block' as const,
      value: null,
      threshold: null,
      blocks: ['A_M', 'B_M'],
      note: 'x',
      facts: ['B_M'],
    };
    const [out] = applyConfirmations(
      [c],
      [
        {
          identity: 'A',
          checks: ['G4-hausdorff'],
          blocks: [{ block: 'A_M', cut: 'p' }],
          places: [],
          blockItems: [],
          at: 't',
        },
      ],
      () => 'p',
    );
    expect(out.severity).toBe('block');
    expect(out.confirmed).toEqual(['A_M']);
    expect(out.toConfirm).toBeUndefined();
  });

  it('an unconditional check (G1) is never confirmable', () => {
    const c = {
      id: 'G1-roundtrip' as const,
      ok: false,
      severity: 'block' as const,
      value: null,
      threshold: null,
      blocks: ['A_M'],
      note: 'x',
    };
    expect(confirmableBlocks(c)).toEqual([]);
  });
});

describe('stage 5: the confirmation signs exactly what the piece row showed', () => {
  it('places and block items: the count shown equals the count recorded', () => {
    const place = (block: string) => ({
      block,
      at: [1, 2] as [number, number],
      rel: [0.1, 0.2] as [number, number],
      mm: 2.5,
      what: 'x',
    });
    const checks = [
      {
        id: 'G3-coverage' as const,
        ok: false,
        severity: 'block' as const,
        value: null,
        threshold: null,
        blocks: ['BP_6-8', 'BP_14-16'],
        note: 'x',
        places: [place('BP_6-8')],
        toConfirm: [
          { block: 'BP_6-8', cut: 'a' },
          { block: 'BP_14-16', cut: 'b' },
        ],
      },
      {
        id: 'G22-identity' as const,
        ok: false,
        severity: 'block' as const,
        value: null,
        threshold: null,
        blocks: ['BP_2-4'],
        note: 'x',
        toConfirm: [{ block: 'BP_2-4', cut: 'c' }],
      },
    ];
    const [row] = piecesToConfirm(checks, (b) => b.split('_')[0]);
    const c = confirmationOf(row, new Date(0));
    expect(c.places.length + c.blockItems.length).toBe(row.items.length);
    expect(itemsLabel(rowCounts(row))).toBe('1 place, 2 blocks');
    expect(itemsLabel(confirmationCounts(c))).toBe(itemsLabel(rowCounts(row)));
    expect(c.blockItems).toEqual([
      { check: 'G3-coverage', block: 'BP_14-16' },
      { check: 'G22-identity', block: 'BP_2-4' },
    ]);
  });
});

describe('a piece row shows its worst place first', () => {
  const place = (block: string, mm: number | null) => ({
    block,
    at: [0, 0] as [number, number],
    rel: [0, 0] as [number, number],
    mm,
    what: 'farthest point',
  });
  // Oahu pass 16: FP's row hid a 36.1 mm G4 among places of 1–5 mm
  const row: PieceToConfirm = {
    identity: 'FP',
    checks: ['G3-coverage', 'G4-hausdorff'],
    blocks: [],
    items: [
      { check: 'G3-coverage', block: 'FP_6-8', place: place('FP_6-8', 5) },
      { check: 'G3-coverage', block: 'FP_26-28', place: null },
      { check: 'G4-hausdorff', block: 'FP_18-20', place: place('FP_18-20', 1.4) },
      { check: 'G4-hausdorff', block: 'FP_26-28', place: place('FP_26-28', 36.1) },
      { check: 'G4-hausdorff', block: 'FP_2-4', place: place('FP_2-4', 1.9) },
    ],
  };

  it('the largest distance leads, a block item without a place comes last; the row says the worst', () => {
    expect(worstFirst(row.items).map((x) => x.block)).toEqual([
      'FP_26-28',
      'FP_6-8',
      'FP_2-4',
      'FP_18-20',
      'FP_26-28',
    ]);
    expect(worstFirst(row.items).at(-1)!.place).toBe(null);
    expect(worstLabel(row)).toBe('worst 36.1 mm');
  });

  it('nothing within reach is the worst of all; a row of block items alone names no worst', () => {
    const far = {
      ...row,
      items: [...row.items, { ...row.items[0], place: place('FP_6-8', null) }],
    };
    expect(worstFirst(far.items)[0].place?.mm).toBe(null);
    expect(worstLabel(far)).toBe('worst: nothing within reach');
    expect(worstLabel({ ...row, items: [row.items[1]] })).toBe('');
  });

  it('(iii) stretches on a declared shared line: after the other items, worst first, named apart', () => {
    const shared = {
      ...row,
      items: [
        { check: 'G4-shared' as const, block: 'FP_6-8', place: place('FP_6-8', 0.6) },
        ...row.items,
        { check: 'G4-shared' as const, block: 'FP_2-4', place: place('FP_2-4', 1.1) },
      ],
    };
    const order = worstFirst(shared.items);
    expect(order.slice(-2).map((x) => [x.check, x.place?.mm])).toEqual([
      ['G4-shared', 1.1],
      ['G4-shared', 0.6],
    ]);
    // the walls' worst is not taken from the own-print distance, and the other way round
    expect(worstLabel(shared)).toBe('worst 36.1 mm');
    expect(sharedLabel(shared)).toBe('shared line: own print up to 1.1 mm');
    expect(sharedLabel(row)).toBe('');
    const bare = {
      ...shared,
      items: [...shared.items, { ...shared.items[0], place: place('FP_6-8', null) }],
    };
    expect(sharedLabel(bare)).toBe('shared line: no own print');
    expect(worstLabel(bare)).toBe('worst 36.1 mm');
  });

  it('the confirmation still records the items in the order the gate listed them', () => {
    worstFirst(row.items);
    expect(confirmationOf(row, new Date(0)).places.map((p) => p.mm)).toEqual([5, 1.4, 36.1, 1.9]);
  });
});

it('records automatic contour review in the DXF as a warning without an operator confirmation', async () => {
  const source = job();
  const a = { x: 25, y: 3 },
    b = { x: 25, y: 7 };
  source.pieces[0].sizes[0].notches.push({
    kind: 'notch',
    at: a,
    seg: [a, b],
    depthMm: 4,
    origin: 'operator',
    ranges: [],
    confidence: 1,
  });
  const ordinary = await gate(source);
  const draft = await writeAndGate(source, {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => lowTop,
    automaticDraft: true,
    now: () => new Date(0),
  });
  const strict = ordinary.report.checks.find((c) => c.id === 'G4-hausdorff')!;
  const automatic = draft.report.checks.find((c) => c.id === 'G4-hausdorff')!;
  // The writer projects the misplaced notch onto the written cut before the gate reads it.
  expect(draft.report.checks.find((c) => c.id === 'G5-features')?.ok).toBe(true);
  expect(draft.detail.manifest.blocks.some((b) => b.notches === 1)).toBe(true);
  expect(strict.severity).toBe('block');
  expect(automatic).toMatchObject({ ok: false, severity: 'warn' });
  expect(automatic.toConfirm).toBeUndefined();
  expect(draft.detail.manifest.confirmations?.length ?? 0).toBe(0);
  expect(draft.report.checks.find((c) => c.id === 'G13-manifest')?.ok).toBe(true);
  expect(draft.report.passed).toBe(true);
  expect(readManifest(draft.dxfText)?.automaticDraft).toBe(true);
});

it('offers only a marked local draft for residual export findings and preserves strict blockers', async () => {
  const { draftDownloadAllowed, canDownloadUnresolvedDraft } = await import('./draft-download');
  const first = await writeAndGate(job(), {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => lowTop,
    automaticDraft: true,
  });
  const clean = first.report;
  const blocked = (id: (typeof clean.checks)[number]['id']) => ({
    ...clean,
    passed: false,
    checks: [
      ...clean.checks,
      { ...clean.checks[0], id, ok: false, severity: 'block' as const, blocks: ['SQ_M'] },
    ],
  });
  const download = { filename: 'test.dxf', dxfText: first.dxfText };
  const draft = {
    techCardId: 0,
    scopes: [
      {
        ...download,
        target: job().scope,
        manifest: first.detail.manifest,
        identities: ['SQ'],
        name: '',
      },
    ],
    downloads: [download],
    pieces: [],
    aliases: [],
    pieceUpdates: [],
  };
  const session = { draft, gate: { probe: blocked('G16-glyphs') } };
  expect(canDownloadUnresolvedDraft(session)).toBe(true);
  expect(
    canDownloadUnresolvedDraft({
      ...session,
      draft: { ...draft, downloads: [{ ...download, dxfText: 'other' }] },
    }),
  ).toBe(false);
  expect(canDownloadUnresolvedDraft({ ...session, gate: {} })).toBe(false);
  expect(draftDownloadAllowed([clean])).toBe(false);
  const { draftReviewChecks } = await import('.');
  const line = blocked('G22-identity').checks.at(-1)!;
  const grade = blocked('G8-monotone').checks.at(-1)!;
  const paired = draftReviewChecks([grade, line]);
  expect(paired.map((c) => c.severity)).toEqual(['warn', 'block']);
  expect(
    draftDownloadAllowed([{ ...clean, passed: false, checks: [...clean.checks, ...paired] }]),
  ).toBe(true);
  expect(draftDownloadAllowed([blocked('G22-identity')])).toBe(false);
  expect(draftReviewChecks([{ ...grade, blocks: ['Other_M'] }, line])[1].severity).toBe('warn');
  for (const id of ['G15-derived', 'G16-glyphs', 'G18-grain-source', 'G19-chrome'] as const) {
    const residual = blocked(id);
    expect(draftDownloadAllowed([clean, residual])).toBe(true);
    expect(residual.passed).toBe(false);
    expect(draftDownloadAllowed([residual, undefined])).toBe(false);
    for (const hard of [
      'G1-roundtrip',
      'G2-square',
      'G25-sizes-kept',
      'G27-simple-cut',
      'G6-offset',
    ] as const)
      expect(draftDownloadAllowed([residual, blocked(hard)])).toBe(false);
  }
});

it('rechecks a grainline borrowed from a clean size without changing the original job or a manual line', async () => {
  const { writeDraftWithRepair } = await import('./draft-repair');
  const j = job();
  j.source.files = [
    { name: 'example.pdf', kind: 'pdf', pages: 1, bytes: 100, sha256: '0'.repeat(64) },
  ];
  const piece = j.pieces[0];
  piece.ungraded = false;
  const size = piece.sizes[0];
  size.grain = {
    ...size.grain!,
    origin: 'detected',
    evidence: ['word', 'arrowheads'],
    a: { x: 10, y: 10 },
    b: { x: 10, y: 90 },
  };
  const other = structuredClone(size);
  other.sizeId = 2;
  other.sizeToken = 'L';
  other.rank = 1;
  other.grain = { ...size.grain, a: { x: 90, y: 10 }, b: { x: 90, y: 90 } };
  piece.sizes.push(other);
  j.sizes.push({ token: 'L', name: 'l', sourceLabel: 'L', rank: 1, sizeId: 2 });
  size.internal = Array.from({ length: 12 }, (_, i) => ({
    kind: 'internal',
    origin: 'detected',
    confidence: 1,
    ranges: [],
    closed: false,
    pts: [
      { x: 10 + i, y: 10 },
      { x: 11 + i, y: 11 + i / 4 },
    ],
  }));
  const ctx = {
    rules: cardRules,
    sizeTokens: new Set(['M', 'L']),
    automaticDraft: true,
    now: () => new Date(0),
  };
  const before = await writeAndGate(j, ctx);
  expect(before.report.checks.find((c) => c.id === 'G18-grain-source')?.ok).toBe(false);
  const result = await writeDraftWithRepair(j, ctx);
  expect(result.report.checks.find((c) => c.id === 'G18-grain-source')?.ok).toBe(true);
  expect(result.job.pieces[0].sizes[0].grain?.evidence).toContain('borrowed');
  expect(size.grain.a.x).toBe(10);
  expect(result.job.pieces[0].sizes[0].internal).toEqual(size.internal);
  expect((await writeDraftWithRepair(j, { ...ctx, automaticDraft: false })).job).toBe(j);
  other.grain.origin = 'operator';
  expect((await writeDraftWithRepair(j, ctx)).job).toBe(j);
  other.grain.origin = 'detected';
  size.grain.origin = 'operator';
  expect((await writeDraftWithRepair(j, ctx)).job).toBe(j);
});

it('blocks normal release of a partial pattern even when all written sizes pass', async () => {
  const { draftDownloadAllowed } = await import('./draft-download');
  const result = await writeAndGate(job(), {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => lowTop,
    automaticDraft: true,
    pieceShortfall: { expected: 2, exported: 1 },
  });
  expect(result.report.passed).toBe(false);
  expect(result.report.checks.find((c) => c.id === 'G29-piece-list')).toMatchObject({
    ok: false,
    blocks: ['*'],
    severity: 'block',
  });
  expect(draftDownloadAllowed([result.report])).toBe(true);
});
