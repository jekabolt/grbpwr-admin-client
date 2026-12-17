import { CanvasTexture, SRGBColorSpace } from 'three';
import type { ShirtArtworkPiece } from './artwork';

export type ShirtPrintPlacement = Readonly<{
  name: string;
  widthMm: number;
  heightMm: number;
  xMm: number;
  yMm: number;
  rotationDeg: number;
  flipX: boolean;
  flipY: boolean;
  repeat: boolean;
}>;

export function defaultShirtPrintPlacement(
  piece: ShirtArtworkPiece,
  image: HTMLImageElement,
  name: string,
): ShirtPrintPlacement {
  const { minX, minY, maxX, maxY } = piece.boundsMm;
  const scale = Math.min((maxX - minX) / image.naturalWidth, (maxY - minY) / image.naturalHeight);
  return {
    name,
    widthMm: image.naturalWidth * scale,
    heightMm: image.naturalHeight * scale,
    xMm: 0,
    yMm: 0,
    rotationDeg: 0,
    flipX: false,
    flipY: false,
    repeat: false,
  };
}

export function paintShirtPrint(
  piece: ShirtArtworkPiece,
  image: HTMLImageElement,
  placement: ShirtPrintPlacement,
) {
  const { minX, minY, maxX, maxY } = piece.boundsMm;
  const width = maxX - minX;
  const height = maxY - minY;
  const { widthMm, heightMm, xMm, yMm, rotationDeg, flipX, flipY, repeat } = placement;
  if (
    ![widthMm, heightMm, xMm, yMm, rotationDeg].every(Number.isFinite) ||
    widthMm <= 0 ||
    heightMm <= 0
  )
    throw new Error('The print dimensions or placement are invalid.');
  const scale = 1536 / Math.max(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The browser could not draw the print.');
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.translate(width / 2 + xMm, height / 2 - yMm);
  ctx.rotate((-rotationDeg * Math.PI) / 180);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  if (repeat) {
    const pattern = ctx.createPattern(image, 'repeat');
    if (!pattern) throw new Error('The browser could not repeat the print.');
    pattern.setTransform(
      new DOMMatrix()
        .translate(-widthMm / 2, -heightMm / 2)
        .scale(widthMm / image.naturalWidth, heightMm / image.naturalHeight),
    );
    const radius = Math.hypot(width / 2 + Math.abs(xMm), height / 2 + Math.abs(yMm));
    ctx.fillStyle = pattern;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  } else {
    ctx.drawImage(image, -widthMm / 2, -heightMm / 2, widthMm, heightMm);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, chartUrl: canvas.toDataURL('image/png') };
}
