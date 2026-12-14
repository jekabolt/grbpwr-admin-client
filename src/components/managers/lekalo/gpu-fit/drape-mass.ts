// Only the original single-card, unweighted sheet. Any new source of
// mass (laminate, load, separate fabric, etc.) stays with the WASM packer.
const sceneFields = new Set([
  'version',
  'vertices',
  'triangles',
  'panels',
  'seams',
  'closures',
  'facingTacks',
  'layerTacks',
  'body',
  'meshAudit',
  'options',
  'zipperRails',
]);
const panelFields = new Set(['id', 'vertexStart', 'vertexCount', 'material', 'meshDetail']);
const optionFields = new Set([
  'drapeFabric',
  'closureAfterOperation',
  'drapeFrames',
  'frameEvery',
  'holdPanelsUntilFirstSeam',
  'iterations',
  'maxSubsteps',
  'pressSeams',
  'sewingFramesByOperation',
  'sewingFramesPerOperation',
  'stagePanelsUntilFirstSeam',
]);

type Vertex = { flat: readonly number[] };
type Sheet = {
  version: number;
  panels: readonly { id: string }[];
  vertices: readonly Vertex[];
  options?: { drapeFabric?: string };
};

export function plainSheet(input: Sheet): boolean {
  return (
    input.version === 1 &&
    !!input.options?.drapeFabric &&
    Object.keys(input).every((key) => sceneFields.has(key)) &&
    Object.keys(input.options).every((key) => optionFields.has(key)) &&
    input.panels.every((panel) => Object.keys(panel).every((key) => panelFields.has(key)))
  );
}

// Match mesh_from_input in the solver. Use the packed order and winding
// but the original double precision coordinates. Scaling masses.bin or
// taking UVs from uv.bin would round before changing the density.
export function drapeMasses(
  input: Sheet,
  files: Readonly<Record<string, ArrayBuffer>>,
  density: number,
): ArrayBuffer | undefined {
  const { vertices } = input;
  const triangles = files['triangles.bin'];
  const original = files['masses.bin'];
  if (
    !plainSheet(input) ||
    !vertices.length ||
    !Number.isFinite(density) ||
    density <= 0 ||
    !triangles?.byteLength ||
    triangles.byteLength % 12 ||
    original?.byteLength !== vertices.length * 4
  )
    return;

  const faces = new Uint32Array(triangles);
  const mass = new Float32Array(original);
  const area = new Float64Array(vertices.length);
  for (let t = 0; t < faces.length; t += 3) {
    const i = faces[t]!;
    const j = faces[t + 1]!;
    const k = faces[t + 2]!;
    if (i >= vertices.length || j >= vertices.length || k >= vertices.length) return;
    const a = vertices[i]!.flat;
    const b = vertices[j]!.flat;
    const c = vertices[k]!.flat;
    const twice = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    if (!(twice > 2e-14) || !Number.isFinite(twice)) return;
    const share = (twice * 0.5) / 3;
    area[i] = area[i]! + share;
    area[j] = area[j]! + share;
    area[k] = area[k]! + share;
  }
  const result = new Float32Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) {
    // Default Material::density in kg/m². Require agreement with this
    // particular pack at every vertex before substituting the drape card.
    if (!(area[i]! > 0) || Math.fround(area[i]! * 0.2) !== mass[i]) return;
    result[i] = area[i]! * density;
    if (!(result[i]! > 0) || !Number.isFinite(result[i])) return;
  }
  return result.buffer;
}
