import { dist, signedArea } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { EDGE_CORNER_TURN_DEG, outlineTurnDeg } from 'lib/fusing-dxf/edge-runs';
import { firstAllowanceHit } from '../seam-allowance';
import type { ShirtPoint } from '../fixture';
import type { PieceGrading } from './operations';
import { offsetRegisteredEdges, VaryingWidth } from './allowance-edge-offset';
import type { AllowanceRule } from './allowance-rule';

type Ring = readonly ShirtPoint[];
const error =
  'The grading points would overlap or change order. Keep the cut fixed or try another width.';
const eps = 1e-6;
function normal(a: ShirtPoint, b: ShirtPoint, hand: number) {
  const length = dist(a, b);
  if (length <= eps) throw Error(error);
  return { x: (hand * (b.y - a.y)) / length, y: (hand * (a.x - b.x)) / length };
}

// Rebuild from the imported ring each time. The offset may add hundreds of
// vertices. Insert exact subdivisions of its chords, never move its vertices.
export function registeredCut(source: Ring, cut: Ring, delta: number) {
  const hand = Math.sign(signedArea(source));
  if (delta <= 0.05 || hand !== Math.sign(signedArea(cut))) throw Error(error);
  const slots = source.map((p, i) => {
    const a = normal(source.at(i - 1)!, p, hand),
      b = normal(p, source[(i + 1) % source.length], hand);
    const direction = { x: a.x + b.x, y: a.y + b.y };
    const expected = (2 * delta) / Math.hypot(direction.x, direction.y);
    const hit = firstAllowanceHit(p, direction, cut);
    if (!hit || Math.abs(dist(hit, p) - expected) > 0.05) throw Error(error);
    const { seg, q, d } = closestOnPolyline(hit, cut, true);
    if (d > eps) throw Error(error);
    const end = (seg + 1) % cut.length;
    const sharp = outlineTurnDeg(source, i) > EDGE_CORNER_TURN_DEG;
    const candidates = [seg, end].filter((k) => dist(cut[k], q) <= (sharp ? 0.01 : eps));
    if (sharp) {
      const corners = candidates.filter((k) => outlineTurnDeg(cut, k) > EDGE_CORNER_TURN_DEG);
      if (corners.length !== 1) throw Error(error);
      return { key: corners[0], i };
    }
    if (candidates.length) return { key: candidates[0], i };
    return { key: seg + dist(cut[seg], q) / dist(cut[seg], cut[end]), q, i };
  });
  if (slots.filter(({ key }, i) => key <= slots.at(i - 1)!.key).length !== 1) throw Error(error);
  slots.sort((a, b) => a.key - b.key);
  const outline: ShirtPoint[] = [],
    indices: number[] = [];
  let j = 0;
  for (const [k, p] of cut.entries()) {
    outline.push(p);
    while (j < slots.length && slots[j].key < k + 1) {
      const s = slots[j++];
      if (j > 1 && s.key === slots[j - 2].key) throw Error(error);
      if (s.q) {
        if (dist(outline.at(-1)!, s.q) <= eps) throw Error(error);
        outline.push(s.q);
      }
      indices[s.i] = outline.length - 1;
    }
  }
  return { outline, indices };
}

export function registeredAllowanceSource(model: PieceGrading, size: string) {
  const { sheet, fixture } = model;
  const previous = sheet.rows.find((r) => r.size === size)?.allowance;
  const ring = model.rings.get(size)!;
  if (!previous || previous.master === 'independent') return;
  const source =
    previous.master === 'cut' ? { cut: [...ring.outline], mm: previous.mm } : previous.registration;
  const imported = fixture.importedGrading?.get(sheet.pieceId);
  if (
    !source ||
    !imported ||
    source.cut.length !== ring.bindings.size ||
    source.cut.length !== imported.anchors.length
  )
    return;
  // An added height has no RUL entries. Use its explicit grid parent only
  // as a witness for the original cut. Never give the copy the parent's IDs.
  const cell = sheet.heightGrid?.cells.find((c) => c.key === size);
  const token = cell ? sheet.rows.find((r) => r.size === cell.size)?.sourceSize ?? cell.size : size;
  const links = new Map(imported.anchors.map((a) => [a.id, a.links.find((l) => l.size === token)]));
  // A uniform rebuild can insert subdivisions. Re-identify every station
  // on the current cut before accepting a copied or previously moved link.
  const priorIndices =
    cell && previous.master === 'sewing' && !previous.registration?.native
      ? registeredCut(source.cut, ring.outline, previous.profile.defaultMm - source.mm).indices
      : undefined;
  const used = new Set<number>();
  for (const anchor of sheet.anchors) {
    const link = anchor.links.find((l) => l.size === size);
    if (!link) continue;
    const saved = links.get(anchor.id);
    if (
      !saved?.ruleId ||
      !source.cut[saved.index] ||
      dist(source.cut[saved.index], saved.at) > eps ||
      used.has(saved.index)
    )
      return;
    if (cell) {
      const index = priorIndices?.[saved.index] ?? saved.index;
      if (
        link.ruleId ||
        (link.source !== 'created' &&
          !(previous.master === 'sewing' && link.source === 'derived' && link.exception)) ||
        link.index !== index ||
        ring.vertices[index] !== ring.bindings.get(anchor.id)
      )
        return;
    } else if (
      saved.ruleId !== link.ruleId ||
      (previous.master === 'cut'
        ? link.source !== 'exact' || link.index !== saved.index
        : link.source === 'exact'
          ? link.index !== saved.index || dist(link.at, saved.at) > eps
          : link.source !== 'derived' || !link.exception)
    )
      return;
    used.add(saved.index);
  }
  if (used.size !== source.cut.length) return;
  return { source, links, cell, imported };
}

export function importedRegistration(
  model: PieceGrading,
  size: string,
  rule: AllowanceRule,
  build: () => ShirtPoint[],
) {
  if (rule.master !== 'sewing' || rule.profile.corners.length || rule.profile.foldEdges?.length)
    return;
  const verified = registeredAllowanceSource(model, size);
  if (!verified) return;
  const { source, links, cell } = verified;
  const { sheet } = model;

  const mapEdges = () => {
    try {
      return {
        outline: offsetRegisteredEdges(source.cut, rule.sewing, source.mm, rule.profile),
        indices: source.cut.map((_, i) => i),
        native: true as const,
      };
    } catch (error) {
      // A real DXF may have a tapered corner even at a nominally uniform
      // width. Only the complete uniform rebuild can verify that case.
      if (
        !(error instanceof VaryingWidth) ||
        rule.profile.edges.length ||
        rule.profile.defaultMm <= source.mm
      )
        throw error;
      return {
        ...registeredCut(source.cut, build(), rule.profile.defaultMm - source.mm),
        native: undefined,
      };
    }
  };
  const { outline, indices, native } = mapEdges();
  const anchors = sheet.anchors.map((a) => ({
    ...a,
    links: a.links.map((link) => {
      if (link.size !== size) return link;
      const index = indices[links.get(a.id)!.index];
      if (dist(links.get(a.id)!.at, outline[index]) <= eps)
        return cell
          ? { size, index, at: outline[index], source: 'created' as const }
          : { ...links.get(a.id)!, index, at: outline[index] };
      return {
        ...link,
        index,
        at: outline[index],
        vertexId: undefined,
        source: 'derived' as const,
        exception: true,
      };
    }),
  }));
  return { source: { ...source, native }, outline, sheet: { ...sheet, anchors } };
}
