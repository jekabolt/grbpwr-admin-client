export type PlaneLayers = {
  a: readonly string[];
  b: readonly string[];
  normal: readonly [number, number, number];
};
type Panel = { id: string; vertexStart: number; vertexCount: number };

// Linear projection takes its extrema at vertices, including after
// refinement. A common origin and any scaling of the normal cancel.
// A separating plane certifies a gap in either direction, without
// deciding which side should be visible or assigning layer levels.
export function planeContacts(
  positions: ArrayLike<number>,
  panels: readonly Panel[],
  groups: readonly PlaneLayers[],
) {
  const byId = new Map(panels.map((p) => [p.id, p]));
  return groups.filter(({ a, b, normal }) => {
    const [x, y, z] = normal;
    const length = Math.hypot(x, y, z);
    if (!Number.isFinite(length) || !length) throw Error('missing layer plane normal');
    function bounds(ids: readonly string[]) {
      if (!ids.length) throw Error('missing plane layer');
      let low = Infinity,
        high = -Infinity;
      for (const id of ids) {
        const panel = byId.get(id);
        if (!panel) throw Error('missing plane panel ' + id);
        if (!panel.vertexCount) throw Error('missing plane vertices for ' + id);
        for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
          const t = 4 * i;
          const dot = x * positions[t]! + y * positions[t + 1]! + z * positions[t + 2]!;
          if (!Number.isFinite(dot)) throw Error('missing plane coordinates for ' + id);
          low = Math.min(low, dot);
          high = Math.max(high, dot);
        }
      }
      return { low, high };
    }
    const first = bounds(a),
      second = bounds(b);
    return first.high < second.low || second.high < first.low;
  });
}
