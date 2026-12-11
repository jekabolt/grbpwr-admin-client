import { clipFill, convexQuad } from '../../adapters/pdf/clip-fill';
import { describe, it, expect } from 'vitest';
import type { IRPage, PtMm, PieceCandidate, PieceEdit, Sheet } from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { symbolicRectangle } from './symbolic-rectangle';
import { selectPrintedContours } from './select';

const pt = (x: number, y: number) => ({ x, y });
const ring = [pt(10, 10), pt(30, 10), pt(30, 30), pt(10, 30)];
const polygon = [pt(-0.2, -0.12), pt(0.22, -0.1), pt(0.16, 0.18), pt(-0.2, -0.12)];
function document() {
  const base = {
    id: 0,
    fill: true,
    clip: null,
    layer: null,
    strokeRgb: [0, 0, 0] as [number, number, number],
    dash: null,
    widthMm: 0,
  };
  const page: IRPage = {
    file: 'test',
    page: 0,
    widthMm: 40,
    heightMm: 40,
    paths: [],
    texts: [],
    styles: [base],
    rasters: [],
    layers: [],
    glyphClips: {},
  };
  function mark(points: PtMm[], style: number) {
    const id = page.paths.length;
    page.paths.push({
      id,
      style,
      closed: true,
      visibleMotif: true,
      pts: points,
      src: { file: 'test', page: 0, op: id, sub: 0 },
    });
  }
  function at(origin: PtMm, axis: PtMm, x: number, y: number) {
    return pt(origin.x + x * axis.x - y * axis.y, origin.y + x * axis.y + y * axis.x);
  }
  for (let i = 0; i < 4; i++) {
    const a = ring[i],
      b = ring[(i + 1) % 4],
      axis = pt((b.x - a.x) / 20, (b.y - a.y) / 20);
    for (let j = 1; j < 20; j += 2)
      mark(
        polygon.map((p) => at(a, axis, j + p.x, p.y)),
        0,
      );
  }
  for (let i = 0; i < 4; i++) {
    const c = ring[i],
      dx = c.x === 10 ? 1 : -1,
      dy = c.y === 10 ? 1 : -1;
    const move = (x: number, y: number) => pt(c.x + x * dx, c.y + y * dy);
    for (const horizontal of [true, false]) {
      const id = page.styles.length,
        clip = String(id);
      const mask = [
        move(-0.08, -0.08),
        move(0.08, 0.08),
        horizontal ? move(2, 0.08) : move(0.08, 2),
        horizontal ? move(2, -0.08) : move(-0.08, 2),
      ];
      page.styles.push({ ...base, id, clip });
      page.glyphClips![clip] = { box: { minX: 0, minY: 0, maxX: 40, maxY: 40 }, masks: [mask] };
      const axis = horizontal ? pt(dy, 0) : pt(0, -dx);
      mark(
        polygon.map((p) => at(c, axis, p.x, p.y)),
        id,
      );
      const glyph = page.paths.at(-1)!;
      glyph.visibleFill = clipFill(glyph.pts, [convexQuad(mask)!]);
    }
  }
  const tile = {
    size: 'sample',
    period: 2,
    slots: [{ type: 'f' as const, area: 0.1, per: 1, dx: 0, dy: 0 }],
    template: [{ type: 'f' as const, anchors: 4, closed: true, points: polygon }],
  };
  const guard: GuardPage = {
    pose: {
      file: 'test',
      page: 0,
      widthMm: 40,
      heightMm: 40,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    styles: page.styles,
    strokes: [],
    symbolic: { page, tiles: [tile] },
  };
  return { page, guard, tile };
}
describe('rectangular cut with sized corner and side symbols', () => {
  it('uses the print in sheet coordinates, including a rotated tile', () => {
    const { guard } = document();
    expect(symbolicRectangle(ring, [guard], 'sample')).toEqual(ring);
    const a = Math.cos(0.4),
      b = Math.sin(0.4);
    guard.pose = { ...guard.pose, toSheet: { a, b, c: -b, d: a, e: 10, f: 5 } };
    const rotated = ring.map((p) => pt(10 + a * p.x - b * p.y, 5 + b * p.x + a * p.y));
    const result = symbolicRectangle(rotated, [guard], 'sample');
    expect(result).toHaveLength(4);
    for (const p of rotated)
      expect(result!.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-8)).toBe(true);
  });
  it('accepts a normally clipped intact motif and rejects either lost source or lost visible ink at the same clip', () => {
    const sample = document(),
      last = sample.page.paths.at(-1)!;
    expect(last.visibleFill?.length).toBeGreaterThan(2);
    expect(last.visibleFill).not.toEqual(last.pts);
    expect(symbolicRectangle(ring, [sample.guard], 'sample')).toEqual(ring);
    for (const missing of ['source', 'visible']) {
      const { page, guard } = document(),
        glyph = page.paths.at(-1)!;
      if (missing === 'source') glyph.pts = glyph.pts.slice(1);
      else glyph.visibleFill = [];
      expect(symbolicRectangle(ring, [guard], 'sample')).toBeUndefined();
    }
  });
  it('holds a second visible turn even when its hidden source does not complete the legend motif', () => {
    const { guard, page } = document(),
      last = page.paths.at(-1)!;
    const style = page.styles[last.style],
      clip = 'alternative';
    page.styles.push({ ...style, id: page.styles.length, clip });
    page.glyphClips![clip] = structuredClone(page.glyphClips![style.clip!]);
    page.paths.push({
      ...last,
      id: page.paths.length,
      src: { ...last.src, op: last.src.op + 1 },
      style: page.styles.length - 1,
      pts: last.pts.slice(1),
    });
    expect(symbolicRectangle(ring, [guard], 'sample')).toBeUndefined();
    const long = page.paths.at(-1)!;
    long.pts = [pt(-80, 10), pt(80, 10)];
    expect(symbolicRectangle(ring, [{ ...guard }], 'sample')).toBeUndefined();
  });
  it('keeps a sub-millimetre notch in the guide when a separate source stroke draws it', () => {
    const { guard, page } = document(),
      id = page.paths.length,
      style = page.styles.length;
    page.styles.push({ ...page.styles[0], id: style, fill: false, widthMm: 0.2 });
    const notch = [pt(18, 10), pt(18.2, 10.4), pt(18.4, 10)];
    page.paths.push({
      id,
      style,
      closed: false,
      pts: notch,
      src: { file: 'test', page: 0, op: id, sub: 0 },
    });
    expect(
      symbolicRectangle([ring[0], ...notch, ...ring.slice(1)], [guard], 'sample'),
    ).toBeUndefined();
  });
  it('requires the corner pen to continue the transverse position of its own side', () => {
    const { guard, page } = document(),
      glyph = page.paths.at(-1)!;
    const mask = page.glyphClips![page.styles[glyph.style].clip!]!.masks![0];
    glyph.pts = glyph.pts.map((p) => pt(p.x + 0.035, p.y));
    glyph.visibleFill = clipFill(glyph.pts, [convexQuad(mask)!]);
    expect(symbolicRectangle(ring, [guard], 'sample')).toBeUndefined();
  });
  it('uses paint order independently of the PDF operator numbers', () => {
    const { guard, page } = document();
    for (const path of page.paths) path.src.op = 1000 * path.src.op + 50;
    expect(symbolicRectangle(ring, [guard], 'sample')).toEqual(ring);
  });
  it('requires an unambiguous legend, every mark, and ink on both halves', () => {
    for (const change of ['missing', 'ambiguous', 'invisible', 'damaged', 'lost-fragment']) {
      const { guard, page, tile } = document();
      if (change === 'missing') page.paths.splice(4, 1);
      if (change === 'ambiguous') guard.symbolic!.tiles.push({ ...tile, size: 'another' });
      if (change === 'invisible') page.paths.at(-1)!.unknownPaint = true;
      if (change === 'lost-fragment') page.paths.at(-1)!.visibleFill = [];
      if (change === 'damaged') page.paths.at(-1)!.pts[1].y += 0.25;
      expect(symbolicRectangle(ring, [guard], 'sample'), change).toBeUndefined();
    }
  });
  it('refuses an extra side, an intervening stroke and an outline notch', () => {
    const { page, guard } = document();
    page.paths.push(
      ...page.paths.slice(0, 10).map((p) => ({
        ...p,
        pts: p.pts.map((q) => pt(q.x, q.y + 0.15)),
        src: { ...p.src, op: p.src.op + 100 },
      })),
    );
    expect(symbolicRectangle(ring, [guard], 'sample')).toBeUndefined();
    const second = document();
    const original = second.page.paths[5];
    second.page.paths.splice(6, 0, {
      ...original,
      pts: [pt(21, 10), pt(21, 10.4)],
      src: { ...original.src, op: 5, sub: 1 },
    });
    expect(symbolicRectangle(ring, [second.guard], 'sample')).toBeUndefined();
    expect(
      symbolicRectangle(
        [ring[0], pt(18, 10), pt(18.5, 12), pt(19, 10), ...ring.slice(1)],
        [document().guard],
        'sample',
      ),
    ).toBeUndefined();
  });
  it('preserves independent notch features and an existing manual edit', () => {
    const { guard } = document();
    const bbox = { minX: 10, minY: 10, maxX: 30, maxY: 30 };
    const sheet: Sheet = {
      id: 0,
      poses: [guard.pose],
      pairs: [],
      bbox,
      missing: [],
      paths: [],
      texts: [],
      rasters: [],
      styles: guard.styles,
      warnings: [],
    };
    const fill: PieceCandidate = {
      seed: 1,
      rank: 0,
      outcome: 'closed',
      outer: ring,
      areaMm2: 400,
      bbox,
      walls: [],
      inside: [],
      textsInside: [],
      sourceCoverage: 0,
      p95Mm: 0,
      guard: { status: 'not-judged', issues: [] },
      features: [
        {
          kind: 'notch',
          at: pt(15, 10),
          seg: [pt(15, 10), pt(15, 12)],
          origin: 'detected',
          ranges: [],
          confidence: 1,
          depthMm: 2,
        },
      ],
      notchMarks: [7],
    };
    const select = (edits: PieceEdit[], current = fill) =>
      selectPrintedContours(
        [{ seed: 1, monotone: true, candidates: [current] }],
        sheet,
        {
          chains: [],
          classes: [],
          bundles: [],
          orphans: [],
          warnings: [],
          printedInk: [{ classId: 0, lines: [] }],
        },
        {
          encoding: 'declared-dash',
          evidence: [],
          sizes: [{ rank: 0, classId: 0, file: 'test', label: 'sample' }],
        },
        [guard],
        edits,
        0.3,
        () => {},
      )[0].candidates[0];
    const result = select([]);
    expect(result.contourSource).toBe('symbolic-rectangle');
    expect(result.features).toEqual(fill.features);
    expect(result.notchMarks).toEqual([7]);
    expect(
      select([{ kind: 'corner', seed: 1, rank: 0, issue: ring[0], pin: ring[0], handles: ring }]),
    ).toBe(fill);
    expect(select([{ kind: 'reseed', seed: 1, at: pt(16, 16) }])).toBe(fill);
    const legacy = { ...fill, operatorCorner: ring };
    expect(select([], legacy)).toBe(legacy);
    expect(select([{ kind: 'set-wall', chain: 7, rank: null }])).toBe(fill);
    expect(select([{ kind: 'set-wall', chain: 7, rank: 1 }]).contourSource).toBe(
      'symbolic-rectangle',
    );
    expect(
      select([{ kind: 'bridge', seed: null, rank: 0, from: pt(32, 15), to: pt(33, 15) }])
        .contourSource,
    ).toBe('symbolic-rectangle');
    expect(select([{ kind: 'bridge', seed: 1, rank: 0, from: pt(20, 10), to: pt(21, 10) }])).toBe(
      fill,
    );
    const ready: PieceCandidate = { ...fill, guard: { status: 'ready', issues: [] } };
    expect(select([], ready)).toBe(ready);
  });
});
