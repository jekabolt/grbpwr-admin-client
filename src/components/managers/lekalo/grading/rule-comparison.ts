import type { RulTable } from 'lib/pattern-import/adapters/rul';
import { dist } from 'lib/grade-map/geom';
import type { GradeSheet } from './document';
import type { RuleCatalog } from './rule-catalog';
import { ruleKey } from './rule-catalog';

export type RuleDifference = {
  label: string;
  before: string;
  after: string;
  moves?: { size: string; mm: number }[];
};
const list = (items: readonly string[]) => items.join(', ') || 'None';
const ids = (values: Iterable<string | number>) => list([...values].map((id) => '#' + id));
const unit = (table: RulTable) => (table.units === 'metric' ? 'mm' : 'in');
const breaks = (t: RulTable) => list(t.breaks.map((i) => t.sizes[i]));

// Only compare like-numbered DELTAs when receiving a supplier revision.
// The regenerated package gets new numbers, so correspondence there must
// come from the physical points, not from equality of numeric rule IDs.
export function compareRuleTables(before: RulTable, after: RulTable, regenerated = false) {
  const changes: RuleDifference[] = [];
  function compare(label: string, a: string, b: string) {
    if (a !== b) changes.push({ label, before: a || 'Unnamed', after: b || 'Unnamed' });
  }
  compare('Table name', before.name, after.name);
  compare('Units', unit(before), unit(after));
  compare('Sample', before.sample, after.sample);
  compare(
    'Size list',
    (before.declaredSizes ?? before.sizes).join(' → '),
    (after.declaredSizes ?? after.sizes).join(' → '),
  );
  compare('Break sizes', breaks(before), breaks(after));
  const unknown = (t: RulTable) =>
    list(t.warnings.filter((w) => w.startsWith('Unknown BREAK size ')));
  compare('Unverified breaks', unknown(before), unknown(after));
  const removed = [...before.rules.keys()].filter((id) => !after.rules.has(id));
  const added = [...after.rules.keys()].filter((id) => !before.rules.has(id));
  if (removed.length || added.length)
    changes.push({ label: 'Removed / added IDs', before: ids(removed), after: ids(added) });
  if (!regenerated) {
    const columns = new Map(after.sizes.map((s, i) => [s, i]));
    const shared = before.sizes.flatMap((s, i) => {
      const j = columns.get(s);
      return j === undefined ? [] : [{ s, i, j }];
    });
    const value = (x: number, y: number) =>
      [x, y].map((n) => Number(n.toFixed(5))).join(' / ') + ' mm';
    for (const [id, a] of before.rules) {
      const b = after.rules.get(id);
      if (!b) continue;
      const moves: { size: string; mm: number }[] = [];
      const prior: string[] = [],
        next: string[] = [];
      for (const { s, i, j } of shared) {
        const x = a[i].dx * before.mmPerUnit,
          y = a[i].dy * before.mmPerUnit;
        const u = b[j].dx * after.mmPerUnit,
          v = b[j].dy * after.mmPerUnit;
        const mm = Math.hypot(x - u, y - v);
        if (mm > 1e-5) {
          moves.push({ size: s, mm });
          prior.push(s + ' · ' + value(x, y));
          next.push(s + ' · ' + value(u, v));
        }
      }
      if (prior.length)
        changes.push({
          label: 'Rule #' + id,
          moves,
          before: prior.join('\n'),
          after: next.join('\n'),
        });
    }
  }
  return changes;
}

type Anchor = GradeSheet['anchors'][number];
type Link = Anchor['links'][number];
export type CheckedPoint = {
  piece: string;
  id: string;
  size: string;
  before: string;
  after?: string;
  status: string;
};
export const pointSummary = (p: CheckedPoint) =>
  p.before + (p.after ? ' → ' + p.after : '') + ' · ' + p.status;
export type AssignmentAudit = {
  points: CheckedPoint[];
  changes: RuleDifference[];
  checked: number;
  uncertain: number;
};

export function auditAssignments(
  originals: ReadonlyMap<string, GradeSheet>,
  output: ReadonlyMap<string, GradeSheet>,
  offsets: Readonly<Record<string, { dx: number; dy: number }>>,
  base: string,
  library?: RuleCatalog,
): AssignmentAudit {
  const points: CheckedPoint[] = [];
  const changes: RuleDifference[] = [];
  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, a: string, b: string) => {
    if (!map.has(a)) map.set(a, new Set());
    map.get(a)!.add(b);
  };
  let checked = 0,
    uncertain = 0;
  for (const [piece, old] of originals) {
    const target = output.get(piece);
    const offset = offsets[piece];
    const location = (a: Anchor) => piece + ' / ' + a.id;
    const focus = (a: Anchor, issue?: string) => ({
      piece,
      id: a.id,
      size: issue ?? a.links.find((l) => l.exception)?.size ?? old.base,
    });
    const projectOnly = (label: string, before: string, after = 'Project only') =>
      changes.push({ label: piece + ' · ' + label, before, after });
    const exceptions = old.anchors.flatMap((a) =>
      a.links.filter((l) => l.exception).map((l) => a.id + '/' + l.size),
    );
    if (exceptions.length) projectOnly('Exceptions', list(exceptions), 'Values only');
    if (old.locked.length) projectOnly('Locks', list(old.locked));
    if (old.breaksBefore?.length) projectOnly('Step breaks', list(old.breaksBefore));
    if (old.heightBreaksBefore?.length) projectOnly('Height breaks', list(old.heightBreaksBefore));
    if (!target || !offset) {
      uncertain += old.anchors.length;
      for (const a of old.anchors)
        points.push({ ...focus(a), before: location(a), status: 'missing output piece' });
      projectOnly('No correspondence', list(old.anchors.map((a) => a.id)), 'Unverified');
      continue;
    }
    const atBase = (a: Anchor) => a.links.find((l) => l.size === base);
    const near = (l: Link, q: Link, tolerance = 0.1) =>
      dist({ x: l.at.x + offset.dx, y: l.at.y + offset.dy }, q.at) <= tolerance;
    const destinations = target.anchors.map((anchor) => ({ anchor, link: atBase(anchor) }));
    const owners = new Map<Anchor, number>();
    const candidates = old.anchors.map((a) => {
      const from = atBase(a);
      let matches = from ? destinations.filter((t) => t.link && near(from, t.link)) : [];
      // Several dense samples can share the 0.1 mm geometric tolerance.
      // Resolve only one distinct base position at file precision, witnessed
      // by the same assignment in EVERY size. Still enforce unique ownership.
      if (from?.ruleId && matches.length > 1) {
        const precise = matches.filter((t) => t.link && near(from, t.link, 0.0002));
        if (
          precise.length === 1 &&
          precise[0].link?.ruleId &&
          old.sizes.every((size) => {
            const before = a.links.find((l) => l.size === size);
            const after = precise[0].anchor.links.find((l) => l.size === size);
            return (
              before &&
              after &&
              before.ruleId === from.ruleId &&
              after.ruleId === precise[0].link!.ruleId &&
              near(before, after, 0.0002)
            );
          })
        )
          matches = precise;
      }
      for (const m of matches) owners.set(m.anchor, (owners.get(m.anchor) ?? 0) + 1);
      return { a, from, matches };
    });
    const used = new Set<Anchor>();
    for (const { a, from, matches } of candidates) {
      const label = location(a) + (from?.ruleId ? ' #' + from.ruleId : '');
      if (!from || matches.length !== 1 || owners.get(matches[0].anchor) !== 1) {
        const reason = !from
          ? 'no base witness'
          : matches.length
            ? 'ambiguous output anchor'
            : 'missing output anchor';
        points.push({ ...focus(a), before: label, status: reason });
        changes.push({ label: 'Check point', before: label, after: reason });
        uncertain++;
        continue;
      }
      const { anchor, link } = matches[0];
      const to = link!;
      used.add(anchor);
      const unverified = old.sizes.filter((size) => {
        const l = a.links.find((x) => x.size === size);
        const q = anchor.links.find((x) => x.size === size);
        return !l || !q || !near(l, q) || q.ruleId !== to.ruleId || l.ruleId !== from.ruleId;
      });
      const outputLabel = anchor.id + ' #' + to.ruleId;
      points.push({
        ...focus(a, unverified[0]),
        before: label,
        after: outputLabel,
        status: unverified.length ? 'check ' + list(unverified) : 'positions verified',
      });
      if (unverified.length) {
        changes.push({ label: 'Check ' + list(unverified), before: label, after: outputLabel });
        uncertain++;
        continue;
      }
      checked++;
      if (from.ruleId && to.ruleId) {
        add(forward, from.ruleId, to.ruleId);
        add(reverse, to.ruleId, from.ruleId);
      }
    }
    const extra = target.anchors.filter((a) => !used.has(a) && !owners.has(a));
    if (extra.length)
      changes.push({
        label: piece + ' · New points',
        before: 'None',
        after: list(extra.map((a) => a.id)),
      });
  }
  for (const [id, targets] of forward) {
    if (targets.size > 1 || !targets.has(id))
      changes.push({
        label: targets.size > 1 ? 'Rule split' : 'Renumbered',
        before: '#' + id,
        after: ids(targets),
      });
  }
  for (const [id, sources] of reverse)
    if (sources.size > 1)
      changes.push({ label: 'Rules merged', before: ids(sources), after: '#' + id });
  if (library) {
    const assignments = new Map<string, string[]>();
    for (const a of library.assignments) {
      const locations = assignments.get(a.rule) ?? [];
      locations.push(a.pieceId + ' / ' + a.point + ' · ' + a.mode + ' v' + a.version);
      assignments.set(a.rule, locations);
    }
    for (const r of library.rules) {
      const targets = assignments.get(ruleKey(r));
      changes.push({
        label: r.garment + ' · ' + r.name,
        before: targets ? list(targets) : 'Not assigned',
        after: targets ? 'Values only' : 'Project only',
      });
    }
  }
  return { points, changes, checked, uncertain };
}
