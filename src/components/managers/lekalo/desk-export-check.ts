import { readRawDxf } from 'lib/pattern-import/gate/reader';
import { AUTHORED_POINT_LAYERS } from 'lib/pattern-import/manifest/authored-point';
import { writeDxfDetailed } from 'lib/pattern-import/write';
import { DRAWN_LAYER } from 'lib/pattern-import/write/drawn';
import { txt } from 'lib/pattern-import/write/format';
import { GRAIN_SHAFT_MM, type PlannedBlock } from 'lib/pattern-import/write/plan';
import { drillMark } from 'lib/pattern-import/write/r2000';
import type { PtMm } from 'lib/pattern-import/types';

// Check the actual entities in each exported block. The rendering importer can
// flatten layers, simplify paths or use marks as grain candidates.
export function checkProductionLayers(text: string, blocks: readonly PlannedBlock[], r12 = true) {
  const raw = readRawDxf(text);
  const layers = new Set([
    '1',
    '14',
    '6',
    '8',
    '7',
    '13',
    '4',
    DRAWN_LAYER,
    ...Object.values(AUTHORED_POINT_LAYERS),
  ]);
  for (const b of blocks) {
    const name = txt(b.name);
    const items = raw.blocks.get(name)?.filter((e) => e.type !== 'TEXT' && layers.has(e.layer));
    const fail = (feature: string) =>
      Error(b.displayName + ' · ' + b.sizeToken + ' · check DXF ' + feature);
    if (!items || !raw.inserts.includes(name)) throw fail('piece');
    function take(layer: string, what: string, points: PtMm[], closed = false) {
      const i = items!.findIndex(
        (e) =>
          e.layer === layer &&
          e.closed === closed &&
          e.pts.length === points.length &&
          e.pts.every((p, j) => Math.hypot(p.x - points[j]!.x, p.y - points[j]!.y) < 0.00001),
      );
      if (i < 0) throw fail(what);
      items!.splice(i, 1);
    }
    for (const path of [b.cut, ...b.cutLoops]) take('1', 'cut / allowance', path, true);
    if (b.seam) take('14', 'stitch line', b.seam, true);
    for (const path of b.drawn) take(DRAWN_LAYER, 'drawn edge', path);
    for (const n of b.notches) take('4', 'notch position or depth', [n.a, n.b]);
    b.internal.forEach((v, i) => {
      const mirror = r12
        ? b.foldIsMirror && i >= b.internal.length - b.foldLines
        : b.confirmedHalfFold && i === b.internal.length - 1;
      take(mirror ? '6' : '8', mirror ? 'fold line' : 'internal line', v.pts, v.closed);
    });
    for (const drill of b.drills) {
      take('8', 'drill', drillMark(drill), true);
      if (r12) take('13', 'drill centre', [drill.at]);
    }
    const g = b.grain;
    if (g)
      take(
        '7',
        'grain',
        r12
          ? [g.tail, { x: g.tail.x + GRAIN_SHAFT_MM * g.u.x, y: g.tail.y + GRAIN_SHAFT_MM * g.u.y }]
          : [g.tail, g.tip, g.barb],
      );
    for (const m of b.size.pointMarks ?? [])
      take(AUTHORED_POINT_LAYERS[m.kind], 'construction point', [m.at]);
    if (items.length) throw fail('extra geometry on layer ' + items[0]!.layer);
  }
}
export function verifiedPatternDxf(...args: Parameters<typeof writeDxfDetailed>) {
  const result = writeDxfDetailed(...args);
  checkProductionLayers(result.dxfText, result.plan.blocks, args[0].dialect === 'r12');
  return result;
}
