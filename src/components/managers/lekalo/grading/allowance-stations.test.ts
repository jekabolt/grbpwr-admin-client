import { expect, it } from 'vitest';
import { registeredCut } from './allowance-registration';
import { transferNotches, allowanceArtwork, allowanceStations } from './allowance-stations';
import { allowanceRule, gradedSewing, resolveAllowance } from './allowance-rule';
import { notchChanges } from './allowance-notches';
import { notchGlyphs, previousStrokes } from './notch-glyphs';

const p = (x: number, y: number) => ({ x, y });
const cut = [p(0, 0), p(100, 0), p(100, 100), p(0, 100)];
const net = [p(10, 10), p(90, 10), p(90, 90), p(10, 90)];

it('uses a chord-length independent normal for smooth vertices in either direction', () => {
  const curved = [p(10, 14), p(50, 10), p(60, 11), p(90, 19), ...net.slice(2)];
  for (const ring of [curved, [...curved].reverse()]) {
    expect(allowanceStations([p(50, 0), p(50.049, 0)], ring, cut)).toEqual([p(50, 10), p(50, 10)]);
    expect(() => allowanceStations([p(50, 0), p(50.051, 0)], ring, cut)).toThrow(/Notch 2/);
  }
});

it('refuses sharp vertices, ambiguous projections and an intervening cut boundary', () => {
  expect(() => allowanceStations([p(10, 0)], net, cut)).toThrow(/Notch 1/);
  const concave = [net[0], p(40, 10), p(50, 30), p(60, 10), ...net.slice(1)];
  expect(() => allowanceStations([p(50, 0)], concave, cut)).toThrow(/Notch 1/);
  const slit = [...cut, p(0, 6), p(60, 6), p(60, 4), p(0, 4)];
  expect(() => allowanceStations([p(50, 0)], net, slit)).toThrow(/Notch 1/);
});

it('rechecks the original marks after subsequent changes of the cut', () => {
  const rule = { master: 'cut' as const, mm: 10, notchCuts: [p(50, 0)] };
  expect(gradedSewing(rule, cut)).toHaveLength(4);
  expect(() =>
    gradedSewing(
      rule,
      cut.map((v) => p(v.x, v.y + 1)),
    ),
  ).toThrow(/Notch 1/);
});

it('accepts a cut normal supported by both sewing chords at a smooth vertex, in either winding', () => {
  const marked = [p(0, 5), p(50, 0), p(100, 5), p(100, 100), p(0, 100)];
  // The left and right chords of the offset have different sampled slopes.
  const inset = [p(10, 14), p(50, 10), p(51, 10.06), p(90, 14), ...net.slice(2)];
  for (const a of [marked, [...marked].reverse()])
    for (const b of [inset, [...inset].reverse()]) {
      expect(allowanceStations([p(50, 0)], b, a)).toEqual([p(50, 10)]);
    }
  // An unrelated near-vertex mark must not inherit that normal.
  expect(() => allowanceStations([p(50.01, 0.001)], inset, marked)).toThrow(/Notch 1/);
  const displaced = inset.map((q) => p(q.x + 0.08, q.y));
  expect(() => allowanceStations([p(50, 0)], displaced, marked)).toThrow(/Notch 1/);
});

it('refuses a cut bisector outside the supporting normals of the sewing corner', () => {
  // The cut normal would return to within 0.05 mm but points outside the sewing normal cone.
  const turned = [p(0, 4.8), p(50, 0), p(100, 5.2), p(100, 100), p(0, 100)];
  const inset = [p(10, 14), p(50, 10), p(51, 10.001), p(90, 14), ...net.slice(2)];
  expect(() => allowanceStations([p(50, 0)], inset, turned)).toThrow(/Notch 1/);
});

it('carries single DXF strokes from the verified sewing point without accumulating offsets', () => {
  const source = sampleStroke();
  const larger = [p(-5, -5), p(105, -5), p(105, 105), p(-5, 105)];
  for (const boundary of [larger, [...larger].reverse()]) {
    const { origins, targets, raw } = transferNotches([source], undefined, net, cut, boundary);
    expect(targets).toEqual([p(50, -5)]);
    const original = {
      features: {
        pieceLabel: 'Collar',
        materialLabel: null,
        quantity: 1,
        grain: null,
        fold: null,
        internal: [],
        drills: [],
        notches: raw,
      },
    };
    const moved = allowanceArtwork(original, net, boundary, targets, [p(50, 10)], origins);
    expect(moved.features!.notches[0]).toMatchObject({
      at: p(50, -5),
      seg: [p(50, -5), p(51, -2)],
      depthMm: source.depthMm,
      seamSourceAt: p(50, 10),
    });
    expect(allowanceArtwork(moved, net, boundary, targets, [p(50, 10)], origins)).toEqual(moved);
    expect(() => allowanceArtwork(original, net, boundary, targets, [p(51, 10)], origins)).toThrow(
      /notches changed/,
    );
    const altered = { features: { ...original.features, notches: [{ ...source, depthMm: 2 }] } };
    expect(() => allowanceArtwork(altered, net, boundary, targets, [p(50, 10)], origins)).toThrow(
      /notches changed/,
    );
  }
});

function sampleStroke(): Parameters<typeof transferNotches>[0][number] {
  return {
    kind: 'notch',
    origin: 'detected',
    ranges: [],
    confidence: 1,
    at: p(50, 0),
    seg: [p(50, 0), p(51, 3)],
    depthMm: Math.sqrt(10),
  };
}

it('rejects duplicate projections, broken groups, changed sewing links and altered strokes', () => {
  const n = sampleStroke();
  expect(() => transferNotches([n, n], undefined, net, cut, cut)).toThrow(/Notch 2/);
  expect(() =>
    transferNotches([{ ...n, seamSourceAt: p(51, 10) }], undefined, net, cut, cut),
  ).toThrow(/Notch 1/);
  expect(() =>
    transferNotches(
      [{ ...n, authoredGroup: { groupId: 'g', shape: 'double', index: 0 } }],
      undefined,
      net,
      cut,
      cut,
    ),
  ).toThrow(/changed/);
  expect(() =>
    transferNotches([{ ...n, seg: [p(50, 0), p(50, -3)] }], undefined, net, cut, cut),
  ).toThrow(/Notch 1/);
});

function grouped(shape: 'double' | 'triple' | 'v') {
  return (shape === 'triple' ? [47, 50, 53] : [48, 52]).map((x, index) => {
    const tip = p(shape === 'v' ? 50 : x, 4);
    return {
      ...sampleStroke(),
      at: p(x, 0),
      seg: [p(x, 0), tip] as [typeof tip, typeof tip],
      depthMm: Math.hypot(x - tip.x, 4),
      authoredGroup: { shape, index, groupId: 'original-42' },
    };
  });
}
const wide = [p(-5, -5), p(105, -5), p(105, 105), p(-5, 105)];

it.each(['double', 'triple', 'v'] as const)(
  'transfers an imported %s as a single mark and restores all its strokes',
  (shape) => {
    const original = grouped(shape);
    const { origins, targets, raw } = transferNotches(original, undefined, net, cut, wide);
    const saved = allowanceRule.parse(
      JSON.parse(
        JSON.stringify({
          master: 'independent',
          sewing: net,
          notchOrigins: origins,
          notchCuts: targets,
        }),
      ),
    );
    const result = resolveAllowance(saved, wide);
    const features = {
      notches: raw,
      pieceLabel: 'Pocket',
      materialLabel: null,
      quantity: 1,
      grain: null,
      fold: null,
      drills: [],
      internal: [],
    };
    const render = () =>
      allowanceArtwork({ features }, net, wide, targets, result.stations, saved.notchOrigins);
    const moved = render().features!.notches;
    expect(result.stations).toEqual(original.map((n) => p(n.at.x, 10)));
    for (const [i, n] of moved.entries()) {
      expect(n.authoredGroup).toEqual(original[i].authoredGroup);
      expect(n.depthMm).toEqual(original[i].depthMm);
      expect(n.seg).toEqual([p(original[i].at.x, -5), p(original[i].seg[1].x, -1)]);
    }
    const restored = transferNotches(moved, saved, net, wide, cut);
    expect(restored.targets).toEqual(original.map((n) => n.at));
    expect(notchChanges(moved, targets)).toEqual({ kept: 1, shifted: [] });
    const { shifted } = notchChanges(original, targets);
    expect(shifted).toMatchObject([
      { at: p(50, 0), after: p(50, -5), strokes: original.map((n) => n.seg) },
    ]);
    for (const unit of [0.1, 1, 3]) {
      const glyphs = notchGlyphs(original, unit);
      if (unit === 0.1) expect(glyphs.map((g) => g.points)).toEqual(original.map((n) => n.seg));
      expect(previousStrokes(shifted[0].strokes, p(50, 0), unit)).toEqual(
        glyphs.map((g) => g.points),
      );
      if (shape === 'v') expect(glyphs[0].points[1]).toEqual(glyphs[1].points[1]);
      expect(glyphs[0].lengthMm).toBe(original[0].depthMm);
    }
    saved.notchOrigins![0].group!.groupId = 'swapped';
    expect(render).toThrow(/changed/);
    expect(() => resolveAllowance(saved, wide)).toThrow(/changed/);
  },
);

it('blocks partial group movement, swapped strokes, repeated identifiers and a split V tip', () => {
  const shape = grouped('v');
  const across = grouped('double');
  across[1] = { ...across[1], at: p(100, 50), seg: [p(100, 50), p(96, 50)] };
  expect(() => transferNotches(across, undefined, net, cut, cut)).toThrow(/crosses a corner/);
  const slanted = [p(-5, -5), p(105, -7), ...wide.slice(2)];
  expect(() => transferNotches(shape, undefined, net, cut, slanted)).toThrow(/split the V-notch/);
  expect(() => transferNotches(grouped('triple'), undefined, net, cut, slanted)).toThrow(/spacing/);
  expect(() => transferNotches([...shape].reverse(), undefined, net, cut, wide)).toThrow(/changed/);
  const more = grouped('double').map((n) => ({
    ...n,
    at: p(n.at.x + 20, 0),
    seg: [p(n.at.x + 20, 0), p(n.at.x + 20, 4)] as typeof n.seg,
  }));
  expect(() => transferNotches([...shape, ...more], undefined, net, cut, wide)).toThrow(/changed/);
  shape[1].seg[1].x++;
  expect(() => transferNotches(shape, undefined, net, cut, wide)).toThrow(/changed/);
});

it('subdivides only the new chords and keeps dense bindings cyclic', () => {
  const original = [cut[0], p(30, 0), p(60, 0), ...cut.slice(1)];
  const larger = [p(105, 105), p(-5, 105), p(-5, -5), p(105, -5)];
  const { outline, indices } = registeredCut(original, larger, 5);
  expect(outline).toEqual([...larger.slice(0, 3), p(30, -5), p(60, -5), larger[3]]);
  expect(indices).toEqual([2, 3, 4, 5, 0, 1]);
  expect(() => registeredCut(original, [...larger].reverse(), 5)).toThrow(/grading points/);
  expect(() => registeredCut(original, larger, 6)).toThrow(/grading points/);
});
