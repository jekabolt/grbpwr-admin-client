import type { PieceCandidate, PieceEdit, PieceFamily } from '../types';
import { fingerprint } from '../fabrics/draft';
import type { CornerBase } from './ink-contour/corner';
import { simpleOuterRing } from './shared-outline';
import { bboxOf, signedArea } from './geom';
import { hasCut } from './operator-cut';

/** Which held outline the review shows: the assembled base, or the fill when the operator picked it. */
export type AcceptBaseKind = 'fill' | undefined;

/**
 * The closed, held outline the operator sees for one piece and size — the one "Accept current
 * outline" saves. Undefined when there is nothing closed to accept: no held base, an open ring,
 * a derived or confirmed size, a cut through a missing page.
 */
export function acceptableOutline(
  c: PieceCandidate,
  baseKind: AcceptBaseKind,
): CornerBase | undefined {
  if (c.operatorCorner || c.adjacentGrade || c.hole) return undefined;
  const base = shownBase(c, baseKind);
  if (!base || base.guard.status !== 'held') return undefined;
  // a vertex written twice in a row is not a defect of the shape: dropped, no point moves
  const points = base.points.filter((p, i, all) => {
    const q = all[(i + 1) % all.length];
    return all.length < 2 || q === p || p.x !== q.x || p.y !== q.y;
  });
  if (!simpleOuterRing(points)) return undefined;
  return points.length === base.points.length ? base : { points, guard: base.guard };
}

/** A closed fill the guard held: exported only after the operator's decision. */
export function needsOutlineReview(c: PieceCandidate): boolean {
  return (
    c.outcome === 'closed' &&
    c.guard?.status === 'held' &&
    !c.systemDraft &&
    !c.operatorCorner &&
    !c.adjacentGrade &&
    !c.hole
  );
}

/**
 * The size still waits for the operator: it has no cut (an open or tiny fill, a section alone),
 * or its closed fill was held by the guard and nobody decided on it. One answer for every reader —
 * the step's blocker, the autopilot, the piece rows, "use N pieces" — so a size the operator
 * rescued is never counted open in one place and closed in another. A confirmed shared outline
 * is the decision for its whole family.
 */
export function waitsForOperator(
  c: PieceCandidate,
  family?: Pick<PieceFamily, 'sharedOutline'>,
): boolean {
  if (c.operatorAbsent) return false;
  if (!hasCut(c)) return true;
  return needsOutlineReview(c) && !family?.sharedOutline?.confirmed;
}

/** The held outline the review shows: a confirmed section, the fill when picked or when it is
 * the only one, else the assembly from printed marks. */
export function shownBase(c: PieceCandidate, baseKind: AcceptBaseKind): CornerBase | undefined {
  const kind = shownBaseKind(c, baseKind);
  if (kind === 'section') return c.operatorSection;
  if (kind === 'assembly') return c.cornerBase;
  if (kind === 'fill') return { points: c.outer, guard: c.guard! };
  return undefined;
}

/** Which outline `shownBase` shows: the operator's section, the fill, the assembly, or none. */
export function shownBaseKind(
  c: PieceCandidate,
  baseKind: AcceptBaseKind,
): 'section' | 'fill' | 'assembly' | undefined {
  if (c.operatorSection) return 'section';
  const fill = c.outcome === 'closed' && c.guard?.status === 'held';
  if (baseKind === 'fill') return fill ? 'fill' : undefined;
  if (c.cornerBase) return 'assembly';
  return fill ? 'fill' : undefined;
}

/** Why "Accept current outline" is off for this pair; undefined when it can be accepted. */
export function whyNotAcceptable(c: PieceCandidate, baseKind: AcceptBaseKind): string | undefined {
  if (acceptableOutline(c, baseKind)) return undefined;
  if (c.operatorCorner) return 'This size is already confirmed.';
  if (c.adjacentGrade) return 'This size is derived from its neighbours; confirm the neighbours.';
  if (c.hole) return 'This piece runs through a missing page; nothing closed to accept.';
  const base = shownBase(c, baseKind);
  if (!base || base.guard.status !== 'held') return 'No closed outline to accept.';
  return 'Cannot accept: the current outline is not one clean closed line (it crosses or runs back over itself). Fix it with a proposal or by marking the section first.';
}

/**
 * The version of the shown geometry and of every warning on it. A changed vertex, a new or moved
 * warning gives another key, so an earlier acceptance no longer applies.
 */
export function outlineAcceptKey(c: Pick<PieceCandidate, 'seed' | 'rank'>, base: CornerBase) {
  return fingerprint(
    JSON.stringify([
      c.seed,
      c.rank,
      base.points.map((p) => [p.x, p.y]),
      base.guard.issues.map((i) => [i.kind, i.at.x, i.at.y]),
    ]),
  );
}

export type AcceptOutlineEdit = Extract<PieceEdit, { kind: 'accept-outline' }>;

/** The edit that accepts exactly what the review shows, or undefined when nothing closed is shown. */
export function acceptOutlineEdit(
  c: PieceCandidate,
  baseKind: AcceptBaseKind,
): AcceptOutlineEdit | undefined {
  const base = acceptableOutline(c, baseKind);
  if (!base) return undefined;
  return {
    kind: 'accept-outline',
    seed: c.seed,
    rank: c.rank,
    key: outlineAcceptKey(c, base),
    ...(baseKind ? { baseKind } : {}),
  };
}

/**
 * Apply each pair's latest acceptance only while its geometry and warnings still match the key.
 * The accepted ring becomes the operator outline (written on the OPERATOR_CONFIRMED layer); the
 * guard's own verdict is kept beside it.
 */
export function applyOutlineAcceptances(
  families: PieceFamily[],
  edits: PieceEdit[],
): PieceFamily[] {
  const accepts = edits.filter((e): e is AcceptOutlineEdit => e.kind === 'accept-outline');
  if (!accepts.length) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      const edit = accepts.findLast((e) => e.seed === c.seed && e.rank === c.rank);
      if (!edit) return c;
      const base = acceptableOutline(c, edit.baseKind);
      if (!base || outlineAcceptKey(c, base) !== edit.key) return c;
      changed = true;
      // A closed size stays in the cut with the accepted ring (owner, 4 Dec 2026); an open one
      // is written only on the OPERATOR_CONFIRMED layer. Both carry the operator's mark there.
      const cut =
        c.outcome === 'closed'
          ? {
              outer: base.points,
              areaMm2: Math.abs(signedArea(base.points)),
              bbox: bboxOf(base.points),
            }
          : {};
      return {
        ...c,
        ...cut,
        operatorCorner: base.points,
        // the fill taken as shown keeps its evidence; an assembly or a section replaced it
        ringOrigin:
          shownBaseKind(c, edit.baseKind) === 'fill' ? ('fill' as const) : ('ring' as const),
        operatorAccepted: {
          key: edit.key,
          guard: base.guard,
          ...(edit.baseKind ? { baseKind: edit.baseKind } : {}),
        },
      };
    });
    return changed ? { ...f, candidates } : f;
  });
}

/** Adds the acceptance once: a repeated click with the same key leaves the edits as they are. */
export function withOutlineAcceptance(edits: PieceEdit[], edit: AcceptOutlineEdit): PieceEdit[] {
  const last = edits.findLast(
    (e): e is AcceptOutlineEdit =>
      e.kind === 'accept-outline' && e.seed === edit.seed && e.rank === edit.rank,
  );
  return last?.key === edit.key ? edits : [...edits, edit];
}
