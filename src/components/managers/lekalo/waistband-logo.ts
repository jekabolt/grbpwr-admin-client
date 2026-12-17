import { CanvasTexture, SRGBColorSpace } from 'three';
import type { ShirtArtworkPiece } from './artwork';
import type { PatternMark } from './pattern-marks';
import type { Waistband } from './waistband';

export function waistbandLogoColor(value: Waistband, fabric: string) {
  if (value.logo?.color) return value.logo.color;
  const rgb = [1, 3, 5].map((index) => {
    const channel = Number.parseInt(fabric.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const lightness = rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
  return lightness < 0.18 ? '#ffffff' : '#151515';
}

export function logoWaistbands(marks: readonly PatternMark[]) {
  return new Map(
    marks.flatMap(({ pieceId, waistband }) =>
      waistband?.kind === 'Logo elastic' ? [[pieceId, waistband] as const] : [],
    ),
  );
}

export function drawWaistbandLogo(
  { minX, minY, maxX, maxY }: ShirtArtworkPiece['boundsMm'],
  value: Waistband,
  clothColor: string,
) {
  const width = maxX - minX;
  const height = maxY - minY;
  if (!(width > 0 && height > 0)) return;

  const canvas = document.createElement('canvas');
  const scale = 1536 / Math.max(width, height);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext('2d');
  if (!pen) return;
  pen.scale(canvas.width / width, canvas.height / height);

  pen.fillStyle = waistbandLogoColor(value, clothColor);
  const thickness = height * 0.055;
  pen.fillRect(0, height * 0.19, width, thickness);
  pen.fillRect(0, height * 0.81 - thickness, width, thickness);

  const words = value.logo?.text.trim();
  pen.font = '700 ' + height * 0.34 + 'px system-ui, sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  const textWidth = words ? pen.measureText(words).width : 0;
  const count = Math.max(1, Math.floor(width / Math.max(height * 1.55, textWidth + height * 0.65)));
  const interval = width / count;
  const dashWidth = Math.min(height * 0.4, interval * 0.55);
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * interval;
    if (words) pen.fillText(words, x, height * 0.51, interval * 0.86);
    else pen.fillRect(x - dashWidth / 2, height * 0.5 - thickness / 2, dashWidth, thickness);
  }
  return canvas;
}

export function paintWaistbandLogo(
  bounds: ShirtArtworkPiece['boundsMm'],
  value: Waistband,
  clothColor: string,
) {
  const canvas = drawWaistbandLogo(bounds, value, clothColor);
  if (!canvas) return;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, chartUrl: canvas.toDataURL('image/png') };
}
