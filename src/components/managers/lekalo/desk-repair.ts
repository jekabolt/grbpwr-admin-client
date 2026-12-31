import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { dist } from 'lib/grade-map/geom';
import { markKey } from './native-marks';
import { pairOptions } from './production-pair';
import { checkPlacedMark, placedMarkIndex, reviewMarks } from './production-marks';
import { assertPatternLayers } from './outline-quality';
import { productionLayers } from './production-layers';
import { allowanceLayout, initialAllowanceProfile } from './seam-allowance';
import { material } from './desk-fit';
import type { Finding } from './studio-check';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { stageDesk, type DeskState, type ContourOperation } from './contour-session';
import { mm } from './contour-review';

function layers(f: ShirtFixture, id: string) {
  const part = f.tableProjection.pieces.find((v) => v.pieceId === id);
  if (!part) throw Error('Review the piece on the current size.');
  return productionLayers(f, part);
}

export function repairTarget({ plan }: DeskState, row: Finding) {
  const { base, edits = {}, candidate: f } = plan;
  if (!base || !plan.operate || row.seam) return;
  const id = row.id;
  const edit = edits[id];
  const options = pairOptions(base, f, id, edit);
  const { cut, seam, features } = options.layers;
  if (row.mark) {
    const rows = reviewMarks(base, edits);
    const item = rows.find(
      (v) =>
        v.id === id &&
        !v.choice &&
        placedMarkIndex(rows, v) === row.markIndex &&
        markKey(v.mark.n, row.markIndex!) === row.mark,
    );
    if (!item) return;
    return { kind: 'notch' as const, id, item, rows, cut, at: item.mark.n.at };
  }
  if ((row.title === 'Stitch line' || row.title === 'Cut edge') && options.modes.length)
    return { kind: 'pair' as const, id, at: cut[0]!, modes: options.modes };
  if (
    row.title === 'Outline' &&
    row.level === 'blocked' &&
    row.paths?.length &&
    seam &&
    !options.protectedEdges &&
    !edit?.stitchInsetMm &&
    !f.confirmedZero?.has(id)
  ) {
    const { ring, sewing } = material(f, id);
    if (!sewing) return;
    // This repair regenerates the cut only. Never mend a crossing stitch line
    // by moving its vertices, or discard a special corner or construction.
    assertPatternLayers(seam);
    const layout = allowanceLayout(ring, features?.fold ?? undefined);
    const profile =
      f.allowanceProfiles?.get(id) ?? initialAllowanceProfile(layout, options.width, cut);
    return { kind: 'outline' as const, id, at: row.paths[0]![0]!, profile };
  }
}

export type RepairTarget = NonNullable<ReturnType<typeof repairTarget>>;
export type RepairTrial = { next: DeskState; label: string; paths: ShirtPoint[][]; id: string };
export function tryRepair(
  state: DeskState,
  target: RepairTarget,
  op: ContourOperation,
): RepairTrial {
  const { id } = target;
  const next = stageDesk(state, [{ pieceId: id, operation: op }]);
  const f = next.plan.candidate;
  const before = layers(state.plan.candidate, id);
  const after = layers(f, id);
  if (target.kind === 'notch' && op.kind === 'production' && op.repair.action !== 'pair') {
    const { item, rows, at } = target;
    if (op.repair.key !== item.mark.key) throw Error('Select the notch again.');
    if (op.repair.action === 'internal') {
      if (
        after.features?.internal.length !== (before.features?.internal.length ?? 0) + 1 ||
        after.features?.notches.length !== (before.features?.notches.length ?? 0) - 1
      )
        throw Error('The mark could not be converted to an internal line.');
      return { id, next, label: 'Keep as an internal line', paths: [[...item.mark.n.seg]] };
    }
    const n = checkPlacedMark(f, rows, item);
    if (op.repair.at && dist(op.repair.at, n.at) > 0.1)
      throw Error('The cut has moved. Choose the edge again.');
    return {
      id,
      next,
      label: 'Move notch ' + mm(dist(at, n.at)) + ' to cut',
      paths: [[at, n.at], [n.at], [...n.seg]],
    };
  }
  if (!after.seam || after.pendingCut) throw Error('Check both outlines.');
  assertPatternLayers(after.cut, after.seam);
  const inset =
    op.kind === 'production' && op.repair.action === 'pair' && op.repair.mode === 'inside';
  const zero = op.kind === 'production' && op.repair.action === 'pair' && op.repair.mode === 'zero';
  const ring = inset ? after.seam : after.cut;
  return {
    id,
    next,
    label: zero ? 'Cut on stitch line' : inset ? 'New stitch line' : 'New cut outline',
    paths: [[...ring, ring[0]!]],
  };
}

export function placeOnCut(
  target: Extract<RepairTarget, { kind: 'notch' }>,
  p: ShirtPoint,
  unit: number,
): ContourOperation {
  const { q, d } = closestOnPolyline(p, target.cut, true);
  if (d > unit * 18) throw Error('Tap the cutting edge to place this notch.');
  return { kind: 'production', repair: { key: target.item.mark.key, action: 'edge', at: q } };
}
