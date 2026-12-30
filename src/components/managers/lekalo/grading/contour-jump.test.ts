import { expect, it } from 'vitest';
import { contourRuleLabels, resolveContourPoint } from './contour-jump';
import { pathOf } from 'lib/grade-map/geom';
import { stitchCorner } from './contour-ruler';
import { cornerRange } from './front-ruler';

it('labels the displacement range in the winding of the displayed boundary', () => {
  const run = [
    { pointMm: { x: 1, y: 0 } },
    { pointMm: { x: 2, y: 4 } },
    { pointMm: { x: 5, y: 1 } },
  ];
  const next = run[2]!.pointMm;
  expect(cornerRange('Underarm', 'Armhole', run, 1, next)).toEqual({
    before: 'Side cut',
    after: 'Armhole',
  });
  expect(cornerRange('Underarm', 'Armhole', [...run].reverse(), 1, next)).toEqual({
    before: 'Armhole',
    after: 'Side cut',
  });
  expect(cornerRange('Shoulder tip', 'Armhole', run, 1, next)).toEqual({
    before: 'Shoulder',
    after: 'Armhole',
  });
  expect(cornerRange('Shoulder tip', 'Hem', run, 1, next)).toBeUndefined();
  expect(cornerRange('Underarm', 'Armhole', [run[2]!, run[1]!, run[2]!], 1, next)).toBeUndefined();
  expect(cornerRange('Underarm', 'Armhole', run, 1, { x: 0, y: 0 })).toBeUndefined();
});

it('keeps the named corner on reversed stitching, never guessing an ambiguous or missing station', () => {
  const cut = [{ vertexId: 'shoulder' }, { vertexId: 'underarm' }];
  const shoulder = { vertexId: 'sew:9', pointMm: { x: 1, y: 15 } };
  const underarm = { vertexId: 'sew:4', pointMm: { x: 22, y: 2 } };
  const sewing = [underarm, shoulder];
  const line = {
    start: { name: 'Shoulder tip', vertex: 'shoulder', side: 'after' as const },
    end: { name: 'Underarm', vertex: 'underarm', side: 'before' as const },
    stitch: pathOf([shoulder.pointMm, { x: 10, y: 12 }, underarm.pointMm], false)!,
  };
  expect(stitchCorner(line, 'shoulder', sewing, cut)).toBe(shoulder);
  expect(stitchCorner(line, 'underarm', sewing, cut)).toBe(underarm);
  expect(stitchCorner(line, 'neck', sewing, cut)).toBeUndefined();
  expect(stitchCorner({ ...line, stitch: undefined }, 'shoulder', sewing, cut)).toBeUndefined();
  expect(stitchCorner(line, 'shoulder', [underarm], cut)).toBeUndefined();
  expect(
    stitchCorner(line, 'shoulder', [...sewing, { ...shoulder, vertexId: 'other' }], cut),
  ).toBeUndefined();
  expect(
    stitchCorner(line, 'underarm', [...sewing, { ...underarm, pointMm: { x: 0, y: 0 } }], cut),
  ).toBeUndefined();
  expect(stitchCorner(line, 'underarm', sewing, [...cut, underarm])).toBeUndefined();
});

function drawing() {
  const rings = new Map(
    ['S', 'M', 'L'].map((size, i) => {
      const vertex = size + '-cuff';
      const outline = [
        { x: i + 1, y: 7 },
        { x: i + 1, y: 8 },
      ];
      return [
        size,
        {
          vertices: [size + '-side', vertex],
          outline,
          bindings: new Map([['P481', vertex]]),
          anchors: new Map([['P481', outline[1]]]),
        },
      ];
    }),
  );
  const model = {
    sheet: { pieceId: 'sleeve', base: 'L', projectSize: 'M' },
    rings,
    stale: new Set<string>(),
  };
  const vertices = [
    { vertexId: 'M-cuff', pointMm: { x: 2, y: 8 } },
    { vertexId: 'M-side', pointMm: { x: 2, y: 7 } },
  ];
  return { model, vertices, piece: { pieceId: 'sleeve', contours: [{ vertices }] } };
}

it('round trips a size S selection through the M pattern after rebase to L', () => {
  const { model, piece } = drawing();
  const target = resolveContourPoint(model, piece, 'S', { point: 'P481' });
  expect([...contourRuleLabels(model, piece)!]).toEqual([['M-cuff', 'P481']]);
  expect(target).toEqual({
    pieceId: 'sleeve',
    point: 'P481',
    size: 'S',
    projectSize: 'M',
    vertex: 'M-cuff',
  });
  expect(resolveContourPoint(model, piece, 'S', { vertex: target.vertex })).toEqual(target);
});

it.each(['L', 'M', 'S'])(
  'blocks a stale or unbound %s rather than selecting another point',
  (size) => {
    const { model, piece } = drawing();
    const jump = () => resolveContourPoint(model, piece, 'S', { point: 'P481' });
    model.stale.add(size);
    expect(jump).toThrow('size ' + size);
    model.stale.clear();
    model.rings.get(size)!.bindings.clear();
    expect(jump).toThrow('size ' + size);
  },
);

it('does not use a nearby point, a virtual station or a different piece', () => {
  const { model, piece, vertices } = drawing();
  const jump = () => resolveContourPoint(model, piece, 'S', { point: 'P481' });
  piece.pieceId = 'other';
  expect(jump).toThrow();
  piece.pieceId = 'sleeve';
  vertices[0].pointMm.y += 0.01;
  expect(jump).toThrow();
  vertices[0].pointMm.y = 8;
  vertices[0].vertexId = 'other';
  expect(jump).toThrow();
  expect(() => resolveContourPoint(model, piece, 'S', { vertex: 'other' })).toThrow();
});

it('refuses duplicate physical identities or two rules on the same vertex', () => {
  const { model, piece, vertices } = drawing();
  const jump = () => resolveContourPoint(model, piece, 'S', { vertex: 'M-cuff' });
  vertices.push(vertices[0]);
  expect(jump).toThrow();
  vertices.pop();
  model.rings.get('M')!.bindings.set('P482', 'M-cuff');
  expect(jump).toThrow();
});
