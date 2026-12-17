import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';

export type MeasurementSurfaceClothLabelV1 = Readonly<{
  id: string;
  name: string;
  words: string;
  color: string;
  stitch: 'Two ends' | 'All around' | 'Top only' | 'Thread loop';
  ratio: number;
  positionsM: Float32Array;
  loopM?: Float32Array;
}>;

export function createMeasurementSurfaceClothLabelV1(label: MeasurementSurfaceClothLabelV1) {
  const image = document.createElement('canvas');
  image.width = Math.max(48, Math.round(256 * Math.min(1, label.ratio)));
  image.height = Math.max(48, Math.round(256 / Math.max(1, label.ratio)));
  const ctx = image.getContext('2d');
  if (!ctx) return;
  const { width, height } = image;
  ctx.fillStyle = label.color;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#65564d';
  ctx.lineWidth = Math.max(1, Math.min(width, height) * 0.02);
  ctx.setLineDash([ctx.lineWidth * 2, ctx.lineWidth * 2]);
  const m = ctx.lineWidth * 2;
  if (label.stitch === 'All around') ctx.strokeRect(m, m, width - 2 * m, height - 2 * m);
  if (label.stitch === 'Two ends' || label.stitch === 'Top only') {
    ctx.beginPath();
    if (label.stitch === 'Two ends') {
      ctx.moveTo(m, m);
      ctx.lineTo(m, height - m);
      ctx.moveTo(width - m, m);
      ctx.lineTo(width - m, height - m);
    } else {
      ctx.moveTo(m, m);
      ctx.lineTo(width - m, m);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#211b15';
  ctx.font = Math.floor(Math.min(height * 0.34, width * 0.32)) + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.words, width / 2, height / 2, width * 0.88);
  const texture = new CanvasTexture(image);
  texture.colorSpace = SRGBColorSpace;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(label.positionsM.slice(), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ map: texture, side: DoubleSide, roughness: 0.82 }),
  );
  mesh.name = label.name;
  if (label.loopM) {
    const loop = new BufferGeometry();
    loop.setAttribute('position', new BufferAttribute(label.loopM.slice(), 3));
    const thread = new LineSegments(loop, new LineBasicMaterial({ color: 0x544238 }));
    thread.name = 'Hang tag thread loop';
    mesh.add(thread);
  }
  return mesh;
}


export function updateMeasurementSurfaceClothLabelV1(
  mesh: NonNullable<ReturnType<typeof createMeasurementSurfaceClothLabelV1>>,
  label: MeasurementSurfaceClothLabelV1,
) {
  const position = mesh.geometry.getAttribute('position');
  (position.array as Float32Array).set(label.positionsM);
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
  const loop = mesh.children[0];
  if (label.loopM && loop instanceof LineSegments) {
    const stations = loop.geometry.getAttribute('position');
    (stations.array as Float32Array).set(label.loopM);
    stations.needsUpdate = true;
    loop.geometry.computeBoundingSphere();
  }
}
