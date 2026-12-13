import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { casingFace } from './waistband';

type Face = NonNullable<ReturnType<typeof casingFace>>;

function trace(points: readonly ShirtPoint[]) {
  const path = new Path2D();
  for (const { x, y } of points) path.lineTo(x, y);
  return path;
}

/** Paint in the same cut coordinates as the print. In particular a narrow
 * strip can cross a triangle without covering its centre or any of its knots. */
export function paintFittedCasings(
  fixture: ShirtFixture,
  prints: ReadonlyMap<string, { texture: Texture }>,
  clothColor: (pieceId: string) => string,
) {
  const byPiece = new Map<string, Face[]>();
  for (const mark of fixture.authoredPatternMarks ?? []) {
    if (!mark.waistband?.fabricColor) continue;
    const face = casingFace(fixture, mark);
    if (!face) continue;
    const faces = byPiece.get(mark.pieceId) ?? [];
    faces.push(face);
    byPiece.set(mark.pieceId, faces);
  }
  const dyed = new Map<string, { texture: CanvasTexture }>();
  for (const [pieceId, faces] of byPiece) {
    const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
    if (!piece) continue;
    const { minX, minY, maxX, maxY } = piece.cameraMm;
    const w = maxX - minX,
      h = maxY - minY;
    if (!(w > 0 && h > 0)) continue;
    const image: unknown = prints.get(pieceId)?.texture.image;
    if (image != null && !(image instanceof HTMLCanvasElement || image instanceof HTMLImageElement))
      continue;
    const canvas = document.createElement('canvas');
    const scale = 2048 / Math.max(w, h);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const pen = canvas.getContext('2d');
    if (!pen) continue;
    pen.fillStyle = clothColor(pieceId);
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.save();
    pen.scale(canvas.width / w, -canvas.height / h);
    pen.translate(-minX, -maxY);
    const exterior = trace(piece.contours[0].vertices.map(({ pointMm }) => pointMm));
    exterior.closePath();
    exterior.rect(minX, minY, w, h);
    // Keep the first authored color where two strips meet. Carry it across
    // the outer edge only onto cloth that already exists beyond the rim.
    for (const { path, outline, waistband } of faces.reverse()) {
      pen.fillStyle = pen.strokeStyle = waistband.fabricColor!;
      const edge = trace(path);
      pen.save();
      pen.clip(exterior, 'evenodd');
      pen.lineCap = pen.lineJoin = 'round';
      pen.lineWidth = 2 * (waistband.widthMm + 1);
      pen.stroke(edge);
      pen.restore();
      pen.fill(trace(outline));
      // Shared boundary of two antialiased fills must not leave a pale hairline.
      pen.lineWidth = 2 / scale;
      pen.stroke(edge);
    }
    pen.restore();
    if (image) pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    dyed.set(pieceId, { texture });
  }
  return dyed;
}
