import { dist, pathOf, lerp } from 'lib/grade-map/geom';
import { shirtGeneratedCut } from '../sewing';
import { linkedPartner, symmetryMatch } from '../symmetry';
import { targetIndices } from './mirror';
import type { ShirtPoint } from '../fixture';
import { prepareGradePoint, readPieceGrading, type PieceGrading } from './operations';
import { closestSegment, type MeasuredStation } from './stations';
import { uniqueFoot, type walkPoint } from './walk-point';
import { straightSpan } from './stack';
import { savedGradeSheet } from './document';

type Contact = NonNullable<ReturnType<typeof walkPoint>>;

// Locate both ends on the base independently. Assembly can add vertices
// between RUL stations, so a matching edge number is never sufficient.
function locate(
  model: PieceGrading,
  size: string,
  at: ShirtPoint,
): MeasuredStation | 'exception' | 'links' | undefined {
  const { sheet, rings } = model;
  const ring = rings.get(size),
    base = rings.get(sheet.base);
  const row = sheet.rows.find((r) => r.size === size);
  if (
    !ring ||
    !base ||
    model.stale.size ||
    size === sheet.base ||
    sheet.constant ||
    sheet.locked.includes(size) ||
    shirtGeneratedCut(model.fixture, sheet.pieceId) ||
    sheet.rows.some(
      (r) =>
        (r.size === size || r.size === sheet.base) &&
        (r.allowance || r.facing || r.revision || r.derived),
    )
  )
    return;
  const path = pathOf([...ring.outline, ring.outline[0]], false);
  if (!path || uniqueFoot(path, at) === undefined) return;
  const hit = closestSegment(ring.outline, at);
  if (!hit || hit.distance > 1e-5) return;
  const { index, t } = hit;
  const next = (index + 1) % ring.vertices.length;
  if (dist(ring.outline[index], ring.outline[next]) * Math.min(t, 1 - t) < 0.01) return;
  let exception = false;
  const endpoint = (i: number) => {
    const vertex = ring.vertices[i];
    if (row?.lineage) return base.vertices.indexOf(vertex);
    const anchors = sheet.anchors.filter((a) => ring.bindings.get(a.id) === vertex);
    if (anchors.length !== 1) return -1;
    const anchor = anchors[0];
    const a = anchor.links.find((l) => l.size === sheet.base);
    const b = anchor.links.find((l) => l.size === size);
    if (a?.exception || b?.exception) exception = true;
    if (
      !a ||
      !b ||
      a.exception ||
      b.exception ||
      b.index !== i ||
      !(
        (a.source === 'exact' && b.source === 'exact' && a.ruleId && a.ruleId === b.ruleId) ||
        (a.source === 'confirmed' && b.source === 'confirmed')
      )
    )
      return -1;
    const key = base.bindings.get(anchor.id);
    return key ? base.vertices.indexOf(key) : -1;
  };
  const a = endpoint(index),
    b = endpoint(next);
  if (exception) return 'exception';
  if (
    a < 0 ||
    b < 0 ||
    sheet.rows.some(
      (r) => (r.size === size || r.size === sheet.base) && r.override && !r.original && !r.lineage,
    )
  )
    return 'links';
  if (dist(base.outline[a], base.outline[b]) * Math.min(t, 1 - t) < 0.01) return;
  const forward = (a + 1) % base.vertices.length === b;
  if (!forward && (b + 1) % base.vertices.length !== a) return 'links';
  const segment = { index: forward ? a : b, t: forward ? t : 1 - t };
  return { size, index, t, base: segment };
}

// The mirror may start at a different vertex or run the opposite way.
// Reflect the fraction on its own matched edge, then independently verify
// that edge against the mirror's grading base.
function pairedStation(model: PieceGrading, other: string, source: MeasuredStation) {
  const { fixture, workspace, sheet } = model;
  const first = fixture.pieces.find((p) => p.pieceId === sheet.pieceId);
  const second = fixture.pieces.find((p) => p.pieceId === other);
  const match = first && second && symmetryMatch(first, second);
  if (!match || workspace.removed.includes(other)) return;
  const partner = readPieceGrading(fixture, workspace, other);
  if (partner.sheet.base !== sheet.base || partner.sheet.projectSize !== sheet.projectSize) return;
  const ring = model.rings.get(source.size)!.outline;
  const target = partner.rings.get(source.size)?.outline;
  if (!target) return;
  const map = targetIndices(ring, ring, target, match);
  const a = map[source.index],
    b = map[(source.index + 1) % ring.length];
  const point = lerp(target[a], target[b], source.t);
  return locate(partner, source.size, point);
}

export function inspectInsertion(model: PieceGrading, contact: Contact) {
  const p = contact.projection;
  if (!p || model.rings.get(p.size)?.anchors !== contact.anchors) return;
  const primary = locate(model, p.size, p.at);
  if (!primary) return;
  if (typeof primary === 'string') return primary;
  const segment = contact.segment;
  const holds = (size: string, index: number) => {
    const ring = model.rings.get(size);
    return (
      segment &&
      ring &&
      straightSpan(ring, segment.anchor, segment.second) &&
      !straightSpan(ring, segment.anchor, segment.second, index)
    );
  };
  if (holds(p.size, primary.index) || holds(model.sheet.base, primary.base.index))
    return 'held' as const;
  const measured = new Map([[model.sheet.pieceId, primary]]);
  const mirror = linkedPartner(model.workspace.symmetryLinks ?? [], model.sheet.pieceId)?.id;
  if (mirror) {
    try {
      const second = pairedStation(model, mirror, primary);
      if (!second || typeof second === 'string') return 'partner' as const;
      measured.set(mirror, second);
    } catch {
      // A stale or unmatched partner must never leave a one-sided insertion.
      return 'partner' as const;
    }
  }
  return (id: string) => {
    const plan = prepareGradePoint(model, id, { segment: primary.base, measured });
    // Copies can inherit a split. Check their actual saved links too before
    // offering Apply, including a project size that is no longer the base.
    if (segment) {
      const sheet = savedGradeSheet(plan.next, model.sheet.pieceId)!;
      const added = sheet.anchors.find((a) => a.id === id)!;
      if (added.links.some((link) => holds(link.size, link.index - 1)))
        throw Error('Reset Stack before splitting the aligned edge.');
    }
    return { ...plan, projection: p };
  };
}
export function walkInsertion(model: PieceGrading, contact: Contact) {
  const result = inspectInsertion(model, contact);
  return typeof result === 'function' ? result : undefined;
}
export type WalkInsertion = ReturnType<NonNullable<ReturnType<typeof walkInsertion>>>;
