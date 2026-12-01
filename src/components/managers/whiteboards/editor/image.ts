import { createObject } from '../model/objects';
import type { Point } from '../model/camera';

export async function readBoardImage(file: File, center: Point, author: string) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('Image decoder unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const scale = Math.min(1, 480 / Math.max(canvas.width, canvas.height));
  const width = canvas.width * scale,
    height = canvas.height * scale;
  return {
    ...createObject('image', { x: center.x - width / 2, y: center.y - height / 2 }, author),
    width,
    height,
    imageSrc: canvas.toDataURL('image/webp', 0.85),
  };
}
