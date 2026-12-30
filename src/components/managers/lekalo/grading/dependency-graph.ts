import { z } from 'zod';
import type { GradeSheet } from './document';

const id = z.string().min(1);
const end = z.object({ pieceId: id, point: id, size: id });
export const dependencySchema = z.object({
  lead: end,
  follow: end,
  transform: z.enum(['xy', 'x', 'y', 'flip x', 'flip y']),
  offset: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  local: z.literal(true).optional(),
  copied: z.literal(true).optional(),
});
export type Dependency = z.infer<typeof dependencySchema>;
export type BindingEnd = Dependency['lead'];
export const endKey = (s: BindingEnd) => JSON.stringify([s.pieceId, s.point, s.size]);
type Mirror = Readonly<{ a: string; b: string }>;

// Mirror pairs form a single node. Physical layering is used to detect
// reverse links, never as evidence of a grade point correspondence.
export function dependencyOrder(
  edges: readonly Dependency[],
  mirrors: readonly Mirror[] = [],
  layers: readonly { id: string; layer?: { sourceId: string } }[] = [],
  sheets: readonly GradeSheet[] = [],
) {
  const aliases = new Map(mirrors.map((p) => [p.b, p.a]));
  const key = (id: string) => aliases.get(id) ?? id;
  const graph = new Map<string, Set<string>>();
  const incoming = new Map<string, Dependency[]>();
  const indegree = new Map<string, number>();
  const targets = new Set<string>();
  const connect = (parent: string, target: string) => {
    const from = key(parent),
      to = key(target);
    if (from === to) throw new Error('Cycle through ' + parent + ' and ' + target + '.');
    const children = graph.get(from) ?? new Set();
    if (children.has(to)) return;
    if (!indegree.has(from)) indegree.set(from, 0);
    indegree.set(to, (indegree.get(to) ?? 0) + 1);
    children.add(to);
    graph.set(from, children);
  };
  for (const d of edges) {
    const target = endKey(d.follow);
    if (targets.has(target))
      throw new Error('This point already has a source on ' + d.follow.size + '.');
    targets.add(target);
    connect(d.lead.pieceId, d.follow.pieceId);
    const child = key(d.follow.pieceId);
    const list = incoming.get(child) ?? [];
    if (list.length && list[0].follow.pieceId !== d.follow.pieceId)
      throw new Error('Assign rules to one side of the mirrored pair.');
    list.push(d);
    incoming.set(child, list);
  }
  for (const p of layers) if (p.layer) connect(p.layer.sourceId, p.id);
  for (const s of sheets)
    for (const r of s.rows)
      if (r.facing && r.facing.state !== 'detached') {
        connect(r.facing.sourceId, s.pieceId);
        if (edges.some((d) => d.follow.pieceId === s.pieceId && d.follow.size === r.size))
          throw new Error(
            'Unlink the facing before assigning point rules to ' + s.pieceId + ' / ' + r.size + '.',
          );
      }
  const queue = [...indegree.keys()].filter((k) => !indegree.get(k));
  for (let i = 0; i < queue.length; i++) {
    for (const child of graph.get(queue[i]) ?? []) {
      const n = indegree.get(child)! - 1;
      indegree.set(child, n);
      if (!n) queue.push(child);
    }
  }
  if (queue.length !== indegree.size)
    throw new Error(
      'Dependency cycle. Check ' +
        [...indegree.keys()].filter((k) => indegree.get(k)).join(', ') +
        '.',
    );
  return queue.flatMap((id) => (incoming.has(id) ? [incoming.get(id)!] : []));
}

export function checkDependencyMembers(
  sheets: readonly GradeSheet[],
  rules: readonly Dependency[],
) {
  const byId = new Map(sheets.map((s) => [s.pieceId, s]));
  for (const rule of rules) {
    for (const end of [rule.lead, rule.follow]) {
      const sheet = byId.get(end.pieceId);
      const physical = sheet?.projectSize ?? sheet?.base;
      const links = sheet?.anchors.find((a) => a.id === end.point)?.links;
      if (
        !sheet ||
        sheet.constant ||
        physical === end.size ||
        !links?.some((l) => l.size === physical) ||
        !links.some((l) => l.size === end.size)
      )
        throw new Error(
          'Match ' +
            end.pieceId +
            ' / ' +
            end.point +
            ' on both the working size and ' +
            end.size +
            '.',
        );
    }
  }
}
