export type Delta = { x: number; y: number };
export const zero = { x: 0, y: 0 };
export const clamp = (n: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(n, max)));
// SH–01 left sleeve, in millimetres from the top of the cap.
const anchors = [
  { x: 242, y: 0, name: 'Sleeve cap', tap: [0, -24] },
  { x: 295, y: 11, name: 'Right cap, upper', tap: [10, -16] },
  { x: 352, y: 50, name: 'Right cap, centre', tap: [18, -10] },
  { x: 418, y: 101, name: 'Right cap, lower', tap: [-15, 12] },
  { x: 480, y: 130, name: 'Right underarm', tap: [22, 8] },
  { x: 464, y: 232, name: 'Right seam', tap: [-22, 0] },
  { x: 447, y: 333, name: 'Right hem corner', tap: [-18, -20] },
  { x: 241, y: 333, name: 'Hem centre', tap: [0, 28] },
  { x: 35, y: 333, name: 'Left hem corner', tap: [18, -20] },
  { x: 17, y: 232, name: 'Left seam', tap: [22, 0] },
  { x: 0, y: 130, name: 'Left underarm', tap: [-22, 8] },
  { x: 58, y: 84, name: 'Left cap, lower', tap: [15, 12] },
  { x: 113, y: 39, name: 'Left cap, centre', tap: [-18, -10] },
  { x: 174, y: 10, name: 'Left cap, upper', tap: [-10, -16] },
];
export const handles = anchors.map(({ name, tap }, node) => ({ name, tap, node }));
export type Draft = Partial<Record<string, Delta>>;
export function edit(draft: Draft, node: number, dx: number, dy: number) {
  return { ...draft, [node]: { x: clamp(dx, -22, 22), y: clamp(dy, -32, 32) } };
}

// Separate tangents at each seam retain sharp corners.
const seams = {
  cap: [10, 11, 12, 13, 0, 1, 2, 3, 4],
  right: [4, 5, 6],
  hem: [6, 7, 8],
  left: [8, 9, 10],
};
export type Arm = { key: string; node: number; name: string; point: number[] };
export type Sleeve = ReturnType<typeof makeSleeve>;

const distance = (a: number[], b: number[]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// Demo grade rules in millimetres per size, relative to the traced M.
// Both sides widen at the underarm, tapering to a smaller increment at the hem.
const gradeSteps = [
  [0, -8],
  [3, -8],
  [6, -7],
  [9, -5],
  [12, -3],
  [11, 3],
  [10, 9],
  [0, 9],
  [-10, 9],
  [-11, 3],
  [-12, -3],
  [-9, -5],
  [-6, -7],
  [-3, -8],
];

export function makeSleeve(draft: Draft, grade = 0) {
  const outline = anchors.map(({ x, y }, i) => {
    const delta = draft[i] ?? zero;
    const [dx, dy] = gradeSteps[i];
    return [60 + x + delta.x + dx * grade, 115 + y + delta.y + dy * grade];
  });
  const arms: Arm[] = [];
  const marks: { x: number; y: number; angle: number }[] = [];
  const samples: number[][] = [];
  const lengths = { cap: '', right: '', hem: '', left: '' };
  let d = 'M' + outline[seams.cap[0]];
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
      if (node === 11 || node === 13 || node === 1) {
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
