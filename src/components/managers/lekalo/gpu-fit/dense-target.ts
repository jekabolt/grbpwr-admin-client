// The 5k preset is a minimum. Synchronizing two sewn contours can add one
// counterpart per boundary station. Reserve that room even on a large cut.
// The solver caps dense-build-clean at 20,000 vertices.
export const denseLimit = 20000;

export function detailedTarget(scene: {
  vertices: { length: number };
  triangles: readonly (readonly [number, number, number])[];
}) {
  const count = scene.vertices.length;
  if (count > denseLimit) throw new Error('detailed mesh exceeds 20,000 vertices');
  const boundary = new Set<number>();
  function visit(a: number, b: number) {
    const key = Math.min(a, b) * count + Math.max(a, b);
    if (!boundary.delete(key)) boundary.add(key);
  }
  for (const [a, b, c] of scene.triangles) {
    visit(a, b);
    visit(b, c);
    visit(c, a);
  }
  return Math.min(denseLimit, Math.max(5000, count + boundary.size));
}
