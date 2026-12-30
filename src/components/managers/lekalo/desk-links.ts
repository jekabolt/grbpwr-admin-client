import { seamWithinTolerance } from './contour-seams';
import { collarLayerPair } from './collar-layers';
import { resolveLandmark, tasks } from './desk-landmarks';
import type { ContourPlan, reviewContour } from './contour-review';
import type { Finding } from './studio-check';
import type { ShirtFixture } from './fixture';

type Link = { ids: string[]; title: string; seam?: string; manual?: boolean };
type Report = ReturnType<typeof reviewContour>;
export type LinkedFinding = Finding & { route?: string[]; manual?: boolean };

// A seam can have several pieces on either side. Index each joint once,
// including tails. Walking the graph must not turn a remote link into a fault.
export function traceLinks(
  plan: ContourPlan,
  roots: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
) {
  const f = plan.candidate;
  const available = new Set(f.pieces.map((p) => p.pieceId));
  const byPiece = new Map<string, Link[]>();
  function join(ids: string[], title: string, seam?: string, manual?: boolean) {
    const members = [...new Set(ids)].filter((id) => available.has(id));
    if (members.length < 2) return;
    const link = { ids: members, title, seam, manual };
    for (const id of members) {
      const rows = byPiece.get(id) ?? [];
      rows.push(link);
      byPiece.set(id, rows);
    }
  }
  for (const s of f.seams) {
    if (skipped.has(s.id)) continue;
    join(seamMembers(s), s.name, s.id);
  }
  const collar = collarLayerPair(f);
  if (collar) join([collar.shellId, collar.facingId], 'Collar layers');
  for (const g of f.layerGuides ?? []) join([g.a.pieceId, g.b.pieceId], 'Layer guide');
  for (const l of f.authoredLayers ?? [])
    join([l.sourceId, l.pieceId], l.side === 'under' ? 'Lining' : 'Overlay', undefined, true);
  for (const p of plan.geometry?.pieces ?? []) {
    const source = p.facing?.pieceId ?? p.facingOf;
    if (source) join([source, p.id], 'Facing', undefined, true);
  }
  for (const l of plan.geometry?.symmetryLinks ?? []) join([l.a, l.b], 'Mirror');
  for (const m of plan.poms ?? [])
    join([...m.parts.map((p) => p.a.pieceId), ...(m.pin ? [m.pin.pieceId] : [])], m.name);
  const queue = [...roots].filter((id) => available.has(id));
  const routes = new Map(queue.map((id) => [id, [id]]));
  const seen = new Set<Link>();
  const result: { link: Link; route: string[]; direct: boolean }[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const link of byPiece.get(id) ?? []) {
      if (seen.has(link)) continue;
      seen.add(link);
      const route = routes.get(id)!;
      const other = link.ids.find((v) => !routes.has(v)) ?? link.ids.find((v) => v !== id)!;
      result.push({ link, route: [...route, other], direct: route.length === 1 });
      for (const member of link.ids)
        if (!routes.has(member)) {
          routes.set(member, [...route, member]);
          queue.push(member);
        }
    }
  }
  return result;
}
function seamMembers(s: ShirtFixture['seams'][number]) {
  return [s.sideA, ...(s.sideATail ?? []), s.sideB, ...(s.sideBTail ?? [])].map((p) => p.pieceId);
}

export function linkWarnings(
  plan: ContourPlan,
  changed: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
) {
  const warnings: LinkedFinding[] = [];
  for (const a of plan.geometry?.fitLandmarks ?? []) {
    if (changed.has(a.pieceId) && !resolveLandmark(plan.candidate, a))
      warnings.push({
        id: a.pieceId,
        title: tasks[a.task],
        level: 'check',
        why: 'Reference lost. Choose the points again in Fit.',
      });
  }
  for (const { link, route, direct } of traceLinks(plan, changed, skipped)) {
    if (!link.manual || !direct) continue;
    warnings.push({
      id: route[1]!,
      peer: route[0],
      route,
      level: 'check',
      title: link.title,
      manual: true,
      why: changed.has(route[1]!)
        ? 'Both outlines changed. Check the matching edges.'
        : 'Check the matching edge. The other outline did not change.',
    });
  }
  return warnings;
}

export function linkedFindings(
  plan: ContourPlan,
  review: Report,
  checks: Finding[],
  skipped: ReadonlySet<string>,
  describe: (s: Report['seams'][number]) => string,
) {
  const roots = review.changedIds;
  const result: LinkedFinding[] = linkWarnings(plan, roots, skipped);
  const seams = new Map(checks.flatMap((v) => (v.seam ? [[v.seam, v] as const] : [])));
  const affected = new Map(review.seams.map((s) => [s.id, s]));
  const visited = new Set<string>();
  for (const { link, route, direct } of traceLinks(plan, roots, skipped)) {
    const id = route.at(-1)!,
      peer = route.at(-2)!;
    if (link.seam) {
      visited.add(link.seam);
      const row = seams.get(link.seam);
      const change = affected.get(link.seam);
      if (!direct && !change && row?.level === 'ok') continue;
      // Grading can have no target at all. The draft must still surface a
      // new length or notch mismatch, just like the final Apply review.
      const mismatch = change && !seamWithinTolerance(change, review.tolerance);
      result.push({
        ...row,
        id: row?.id ?? id,
        peer: row?.peer ?? peer,
        route,
        seam: link.seam,
        title: link.title,
        level: mismatch && row?.level === 'ok' ? 'check' : row?.level ?? 'check',
        why: change
          ? describe(change) + (row?.noTarget && mismatch ? ' · no ease target' : '')
          : row
            ? (direct ? '' : 'Further along this connection · ') + row.why
            : 'Cannot verify this seam.',
      });
    } else if (direct && !link.manual) {
      result.push({
        id,
        peer,
        route,
        level: 'ok',
        title: link.title,
        why: roots.has(id) ? 'Both pieces changed.' : 'Linked piece unchanged.',
      });
    }
  }
  for (const check of checks) {
    if (check.seam && visited.has(check.seam)) continue;
    if (roots.has(check.id) || (check.peer && roots.has(check.peer))) result.push(check);
  }
  for (const n of review.notices) {
    if (n.status !== 'Removed' && n.status !== 'Not measured') continue;
    if (visited.has(n.id)) continue;
    const id = n.pieceIds.find((id) => roots.has(id));
    if (id) result.push({ id, title: n.name, level: 'check', why: n.status });
  }
  for (const effect of plan.effects ?? []) {
    if (!roots.has(effect.pieceId)) continue;
    const m = effect.measurement;
    result.push({
      id: effect.pieceId,
      level: effect.blocked ? 'blocked' : 'ok',
      title: effect.label,
      why: m
        ? Number(m.before.toFixed(2)) + ' mm → ' + Number(m.after.toFixed(2)) + ' mm'
        : effect.label,
      paths: effect.paths?.map((p) => [...p]),
    });
  }
  const priority = { blocked: 0, check: 1, ok: 2 };
  return result.sort(
    (a, b) =>
      priority[a.level] - priority[b.level] || (a.route?.length ?? 1) - (b.route?.length ?? 1),
  );
}
