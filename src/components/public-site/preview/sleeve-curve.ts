import trace from './trace.json';

const points = trace.poly.slice(0, -1);
export type Delta = { x: number; y: number };
export const zero = { x: 0, y: 0 };
export const clamp = (n: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(n, max)));
export const handles = [
  { node: 1, name: 'Sleeve cap', tap: [-28, 0] },
  { node: 4, name: 'Upper cap, inner curve', tap: [-18, -10] },
  { node: 6, name: 'Upper cap, outer curve', tap: [18, 12] },
  { node: 8, name: 'Upper arm, top', tap: [0, -32] },
  { node: 9, name: 'Upper seam, top', tap: [0, -30] },
  { node: 10, name: 'Forearm, top', tap: [0, 30] },
  { node: 11, name: 'Cuff, top', tap: [-48, 16] },
  { node: 12, name: 'Cuff, centre', tap: [-48, 0] },
  { node: 13, name: 'Cuff, bottom', tap: [-48, -16] },
  { node: 14, name: 'Forearm, bottom', tap: [0, -30] },
  { node: 15, name: 'Upper seam, bottom', tap: [0, 30] },
  { node: 16, name: 'Upper arm, bottom', tap: [0, 32] },
  { node: 18, name: 'Lower cap, outer curve', tap: [18, -12] },
  { node: 20, name: 'Lower cap, inner curve', tap: [-18, 10] },
];
export type Draft = Partial<Record<string, Delta>>;

export function edit(draft: Draft, node: number, dx: number, dy: number) {
  const next = { ...draft };
  if (node >= 11 && node <= 13) {
    // All three cuff handles move together along the grain.
    const x = clamp(dx, -96, 48);
    for (const i of [11, 12, 13]) {
      next[i] = { x, y: i === node && i !== 12 ? clamp(dy, -48, 48) : draft[i]?.y ?? 0 };
    }
  } else if (node === 1) {
    next[node] = { x: clamp(dx, -42, 16), y: 0 };
  } else if (node < 8 || node > 16) {
    next[node] = { x: clamp(dx, -20, 20), y: clamp(dy, -17, 17) };
  } else {
    const limit = node === 8 || node === 16 ? 32 : 48;
    next[node] = { x: clamp(dx, -32, 32), y: clamp(dy, -limit, limit) };
  }
  return next;
}

// Each seam has its own end tangents, so corners stay sharp while interior
// anchors follow the slope of their neighbours. Node IDs refer to the PDF trace.
const seams = {
  top: [8, 9, 10, 11],
  cuff: [11, 12, 13],
  bottom: [13, 14, 15, 16],
  cap: [16, 18, 20, 1, 4, 6, 8],
};
export type Arm = { key: string; node: number; name: string; point: number[] };
export type Sleeve = ReturnType<typeof makeSleeve>;

const distance = (a: number[], b: number[]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function makeSleeve(draft: Draft) {
  const outline = points.map(([x, y], i) => {
    const delta = draft[i] ?? zero;
    const dy = i === 12 ? ((draft[11]?.y ?? 0) + (draft[13]?.y ?? 0)) / 2 : delta.y;
    return [x + delta.x, y + dy];
  });
  const arms: Arm[] = [];
  const marks: { x: number; y: number; angle: number }[] = [];
  const samples: number[][] = [];
  const lengths = { top: '', cuff: '', bottom: '', cap: '' };
  let d = 'M' + outline[8];
  for (const seam of Object.keys(seams) as (keyof typeof seams)[]) {
    const nodes = seams[seam];
    let mm = 0;
    function arm(index: number, side: 1 | -1) {
      const node = nodes[index];
      const origin = outline[node];
      const prev = outline[nodes[index - 1]] ?? origin;
      const next = outline[nodes[index + 1]] ?? origin;
      const chord = distance(origin, side === 1 ? next : prev);
      const scale = (side * chord) / (3 * distance(prev, next));
      const key = node + (side === 1 ? '-out' : '-in');
      const delta = draft[key] ?? zero;
      const point = [
        origin[0] + (next[0] - prev[0]) * scale + delta.x,
        origin[1] + (next[1] - prev[1]) * scale + delta.y,
      ];
      arms.push({
        key,
        node,
        point,
        name: side === 1 ? 'Outgoing Bézier handle' : 'Incoming Bézier handle',
      });
      return point;
    }
    for (let i = 0; i < nodes.length - 1; i++) {
      const node = nodes[i];
      const a = outline[node],
        b = arm(i, 1),
        c = arm(i + 1, -1),
        end = outline[nodes[i + 1]];
      d += `C${b} ${c} ${end}`;
      // Use the rendered cubic for notch normals, bounds and millimetre lengths.
      const at = (t: number) => {
        const u = 1 - t;
        return [0, 1].map(
          (k) =>
            u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * end[k],
        );
      };
      let previous = a;
      for (let j = 1; j <= 32; j++) {
        const point = at(j / 32);
        samples.push(point);
        mm += distance(previous, point);
        previous = point;
      }
      if (node === 18 || node === 1 || node === 4) {
        const [x, y] = at(0.5);
        const before = at(0.49),
          after = at(0.51);
        const angle = (Math.atan2(after[1] - before[1], after[0] - before[0]) * 180) / Math.PI;
        marks.push({ x, y, angle });
      }
    }
    lengths[seam] = (mm / 10).toFixed(1) + ' cm';
  }
  const xs = samples.map(([x]) => x),
    ys = samples.map(([, y]) => y);
  const bounds = {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
  return { d: d + 'Z', outline, arms, marks, bounds, lengths };
}
