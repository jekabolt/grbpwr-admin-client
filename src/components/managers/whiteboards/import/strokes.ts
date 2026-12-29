import type { Point } from '../model/camera';

// A FigJam pen line is a "vector network": three counts, vertices (style, x, y), then segments
// (style, start vertex, its tangent, end vertex, its tangent). Little-endian, 4 bytes a field.

const VERTEX = 12;
const SEGMENT = 28;
const STEP = 12;

type Segment = { a: number; b: number; ta: Point; tb: Point };

function sample(from: Point, to: Point, { ta, tb }: Segment): Point[] {
  const straight = !ta.x && !ta.y && !tb.x && !tb.y;
  const n = straight
    ? 1
    : Math.min(8, Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP)));
  const c1 = { x: from.x + ta.x, y: from.y + ta.y };
  const c2 = { x: to.x + tb.x, y: to.y + tb.y };
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n;
    const s = 1 - t;
    const at = (k: 'x' | 'y') =>
      s * s * s * from[k] + 3 * s * s * t * c1[k] + 3 * s * t * t * c2[k] + t * t * t * to[k];
    return { x: at('x'), y: at('y') };
  });
}

/** The lines of a network, each as points along it. A branched drawing gives several. */
export function strokesOf(blob: Uint8Array): Point[][] {
  if (blob.length < 12) return [];
  const data = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const vertexCount = data.getUint32(0, true);
  const segmentCount = data.getUint32(4, true);
  const first = 12 + vertexCount * VERTEX;
  if (first + segmentCount * SEGMENT > blob.length) return [];
  const point = (at: number) => ({
    x: data.getFloat32(at, true),
    y: data.getFloat32(at + 4, true),
  });
  const vertices = Array.from({ length: vertexCount }, (_, i) => point(12 + i * VERTEX + 4));
  const segments: Segment[] = [];
  const touching = vertices.map(() => [] as number[]);
  for (let i = 0; i < segmentCount; i++) {
    const at = first + i * SEGMENT;
    const a = data.getUint32(at + 4, true);
    const b = data.getUint32(at + 16, true);
    if (a >= vertexCount || b >= vertexCount) return [];
    segments.push({ a, b, ta: point(at + 8), tb: point(at + 20) });
    touching[a].push(i);
    touching[b].push(i);
  }
  const used = new Set<number>();
  const lines: Point[][] = [];
  const follow = (start: number) => {
    const line = [vertices[start]];
    for (let v = start; ; ) {
      const next = touching[v].find((i) => !used.has(i));
      if (next === undefined) break;
      used.add(next);
      const s = segments[next];
      const forward = s.a === v ? s : { a: s.b, b: s.a, ta: s.tb, tb: s.ta };
      line.push(...sample(vertices[v], vertices[forward.b], forward));
      v = forward.b;
    }
    if (line.length > 1) lines.push(line);
  };
  // Loose ends first, so an open line is walked whole; what remains are closed loops.
  vertices.forEach((_, v) => touching[v].length === 1 && follow(v));
  vertices.forEach((_, v) => {
    while (touching[v].some((i) => !used.has(i))) follow(v);
  });
  return lines;
}
