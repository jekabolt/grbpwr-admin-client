import { WorkBudget } from '../../adapters/budget';
import type { PtMm } from '../../types';
import { dist } from '../grade/vec';

/** Neighbour searches keep the insertion order inside each cell. */
export class PointIndex<T extends PtMm> {
  private budget = new WorkBudget();
  private cells = new Map<number, Map<number, T[]>>();
  constructor(
    private width: number,
    points: readonly T[] = [],
  ) {
    for (const p of points) this.add(p);
  }
  add(p: T) {
    const x = Math.floor(p.x / this.width),
      y = Math.floor(p.y / this.width);
    let col = this.cells.get(x);
    if (!col) this.cells.set(x, (col = new Map()));
    const list = col.get(y);
    if (list) list.push(p);
    else col.set(y, [p]);
  }
  near(p: PtMm, r: number): T[] {
    const result: T[] = [];
    for (let x = Math.floor((p.x - r) / this.width); x <= Math.floor((p.x + r) / this.width); x++) {
      const col = this.cells.get(x);
      if (!col) continue;
      for (
        let y = Math.floor((p.y - r) / this.width);
        y <= Math.floor((p.y + r) / this.width);
        y++
      ) {
        const bucket = col.get(y);
        if (!bucket) continue;
        this.budget.spend(bucket.length, 'printed contour neighbours');
        for (const q of bucket) if (dist(p, q) <= r) result.push(q);
      }
    }
    return result;
  }
}

type Edge = { to: number; cost: number; winding: number; points: PtMm[]; reverse: boolean };
type Entry = { state: number; cost: number };
function less(a: Entry, b: Entry) {
  return a.cost < b.cost || (a.cost === b.cost && a.state < b.state);
}

class Heap {
  entries: Entry[] = [];
  push(e: Entry) {
    let i = this.entries.length;
    this.entries.push(e);
    while (i) {
      const parent = (i - 1) >> 1;
      if (!less(e, this.entries[parent])) break;
      this.entries[i] = this.entries[parent];
      i = parent;
    }
    this.entries[i] = e;
  }
  pop() {
    const first = this.entries[0],
      last = this.entries.pop()!;
    if (!this.entries.length) return first;
    let i = 0;
    while (2 * i + 1 < this.entries.length) {
      let j = 2 * i + 1;
      if (j + 1 < this.entries.length && less(this.entries[j + 1], this.entries[j])) j++;
      if (!less(this.entries[j], last)) break;
      this.entries[i] = this.entries[j];
      i = j;
    }
    this.entries[i] = last;
    return first;
  }
}

/** Shortest cycle winding once around the detail, through entire input edges. */
export class CycleGraph {
  private budget = new WorkBudget();
  private edges: Edge[][] = [];
  constructor(private centre: PtMm) {}
  add(i: number, j: number, cost: number, points: PtMm[]) {
    this.budget.spend(points.length, 'printed contour edges');
    let winding = 0;
    const c = this.centre;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1],
        b = points[k];
      if (a.y > c.y !== b.y > c.y && a.x + ((c.y - a.y) * (b.x - a.x)) / (b.y - a.y) > c.x)
        winding += b.y > a.y ? 1 : -1;
    }
    (this.edges[i] ??= []).push({ to: j, cost, points, winding, reverse: false });
    (this.edges[j] ??= []).push({ to: i, cost, points, winding: -winding, reverse: true });
  }
  ring(check: () => void) {
    let best = Infinity,
      ring: PtMm[] | undefined;
    for (let s = 0; s < this.edges.length; s++) {
      if (!this.edges[s]?.some((e) => e.winding)) continue;
      check();
      const start = 3 * s + 1,
        queue = new Heap(),
        cost = new Float64Array(3 * this.edges.length).fill(Infinity);
      const prev = new Map<number, { from: number; edge: Edge }>();
      cost[start] = 0;
      queue.push({ state: start, cost: 0 });
      while (queue.entries.length) {
        const { state, cost: d } = queue.pop();
        if (d >= best) break;
        if (d !== cost[state]) continue;
        const u = Math.floor(state / 3),
          w = (state % 3) - 1;
        if (u === s && w !== 0) {
          const rev: PtMm[] = [];
          let at = state;
          while (at !== start) {
            const { from, edge } = prev.get(at)!;
            if (edge.reverse) {
              for (let k = 0; k < edge.points.length - 1; k++) rev.push(edge.points[k]);
            } else {
              for (let k = edge.points.length - 1; k > 0; k--) rev.push(edge.points[k]);
            }
            at = from;
          }
          best = d;
          ring = rev.reverse();
          break;
        }
        this.budget.spend(this.edges[u].length, 'printed contour search');
        for (const e of this.edges[u]) {
          const nextW = w + e.winding;
          if (Math.abs(nextW) > 1) continue;
          const v = e.to * 3 + nextW + 1,
            nextCost = d + e.cost;
          if (nextCost >= cost[v] || nextCost >= best) continue;
          prev.set(v, { from: state, edge: e });
          cost[v] = nextCost;
          queue.push({ state: v, cost: nextCost });
        }
      }
      if (best === 0) break;
    }
    return ring;
  }
}
