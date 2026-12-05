import { describe, expect, it } from 'vitest';

import strap from '../semantics/__fixtures__/fold-run-strap-outline.json';
import { foldEdges, matchFoldEdge, unfold } from '../semantics/fold';
import { ccw } from '../semantics/geom';
import { PATIMPORT, type PieceSpec, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { embedManifest, readManifest } from '../manifest';
import { writeDxfDetailed } from '../write';
import { buildCtx, g6 } from './checks';
import { readRawDxf } from './reader';
import { roundTrip } from './roundtrip';
import { squareSpec } from '.';

const pts = (a: readonly (readonly number[])[]): PtMm[] => a.map(([x, y]) => ({ x, y }));

// The swimsuit back: its unfold across the picked edge is simple, only the 'run' check refuses it
// (the strap runs along the fold line past its end).
function unfolded() {
  const fold = {
    a: { x: strap.fold[0][0], y: strap.fold[0][1] },
    b: { x: strap.fold[1][0], y: strap.fold[1][1] },
  };
  const half = ccw(pts(strap.outlines['0']));
  const u = unfold(half, matchFoldEdge(foldEdges(half), fold)!)!;
  // at the origin, as the layout writes it: the gate reads the spec's fold against the block
  const x0 = Math.min(...u.pts.map((p) => p.x));
  const y0 = Math.min(...u.pts.map((p) => p.y));
  const at = (p: PtMm) => ({ x: p.x - x0, y: p.y - y0 });
  return { pts: u.pts.map(at), edge: [at(u.edge[0]), at(u.edge[1])] as const };
}

function job(edit: (piece: PieceSpec) => void): WriteJob {
  const u = unfolded();
  const base = squareSpec();
  const xs = u.pts.map((p) => p.x);
  const ys = u.pts.map((p) => p.y);
  const piece: PieceSpec = {
    ...base,
    unfoldedFold: true,
    sizes: [
      {
        ...base.sizes[0],
        cut: u.pts,
        seam: u.pts,
        grain: { ...base.sizes[0].grain!, a: u.edge[0], b: u.edge[1] },
        fold: {
          kind: 'fold',
          a: u.edge[0],
          b: u.edge[1],
          origin: 'operator',
          ranges: [],
          confidence: 1,
        },
        bbox: {
          minX: Math.min(...xs),
          minY: Math.min(...ys),
          maxX: Math.max(...xs),
          maxY: Math.max(...ys),
        },
      },
    ],
  };
  edit(piece);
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

async function g6Of(j: WriteJob) {
  const d = writeDxfDetailed(j, { embed: null, now: () => new Date(0) });
  const text = embedManifest(d.bareText, d.manifest);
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
  return { checks: g6(ctx), manifest: readManifest(text) };
}

const overrule = (p: PieceSpec) => (p.foldOverrule = { kind: 'run', sizes: ['M'] });

describe("G6: the operator's «unfold anyway» against the 'run' check", () => {
  it('without the operator the run along the fold blocks', async () => {
    const { checks } = await g6Of(job(() => {}));
    const block = checks.find((c) => c.severity === 'block')!;
    expect(block.ok).toBe(false);
    expect(block.note).toMatch(/runs \d+ mm along the fold line past its end/);
    expect(checks.some((c) => c.severity === 'warn')).toBe(false);
  });

  it('with it the same piece warns, says who confirmed it, and the manifest carries it', async () => {
    const { checks, manifest } = await g6Of(job(overrule));
    expect(checks.find((c) => c.severity === 'block')!.ok).toBe(true);
    const warn = checks.find((c) => c.severity === 'warn')!;
    expect(warn.ok).toBe(false);
    expect(warn.note).toMatch(/confirmed by the operator/);
    expect(manifest?.pieces[0].foldOverrule).toEqual({ kind: 'run', sizes: ['M'] });
  });

  it('the operator lifts only the run: an unfold that is not symmetric still blocks', async () => {
    const { checks } = await g6Of(
      job((p) => {
        overrule(p);
        // one side of the fold widened by a third: no longer a half mirrored
        const fx = p.sizes[0].fold!.a.x;
        const c = p.sizes[0].cut.map((q) => (q.x > fx ? { x: fx + 1.33 * (q.x - fx), y: q.y } : q));
        const xs = c.map((q) => q.x);
        p.sizes[0] = {
          ...p.sizes[0],
          cut: c,
          seam: c,
          bbox: { ...p.sizes[0].bbox, maxX: Math.max(...xs) },
        };
      }),
    );
    const block = checks.find((c) => c.severity === 'block')!;
    expect(block.ok).toBe(false);
    expect(block.note).toMatch(/not symmetric about the fold/);
    expect(checks.some((c) => c.severity === 'warn')).toBe(false);
  });
});
