import type { ModelDisplayedTriangleBodyInputProjectionV1 } from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';

export function renderMannequinOrthographicProjection(
  mesh: ModelDisplayedTriangleBodyInputProjectionV1,
  horizontalAxis: 0 | 2,
) {
  const { bodyPositionsM: xyz, bodyTriangles: faces } = mesh;
  if (!xyz?.length || !faces?.length) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < xyz.length; i += 3) {
    minX = Math.min(minX, xyz[i + horizontalAxis]!);
    maxX = Math.max(maxX, xyz[i + horizontalAxis]!);
    minY = Math.min(minY, xyz[i + 1]!);
    maxY = Math.max(maxY, xyz[i + 1]!);
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (!(width > 0 && height > 0)) return;
  const canvas = document.createElement('canvas');
  const scale = 680 / Math.max(height, width);
  canvas.width = Math.ceil(width * scale) + 2;
  canvas.height = Math.ceil(height * scale) + 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#515252';
  for (let i = 0; i < faces.length; i += 3) {
    ctx.beginPath();
    for (let j = 0; j < 3; j++) {
      const index = 3 * faces[i + j]!;
      const x = 1 + (xyz[index + horizontalAxis]! - minX) * scale;
      const y = 1 + (maxY - xyz[index + 1]!) * scale;
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.fill();
  }
  return {
    url: canvas.toDataURL(),
    minX: minX * 1000,
    maxY: maxY * 1000,
    width: width * 1000,
    height: height * 1000,
  };
}
