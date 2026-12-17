// EDITS MADE IN THE UPLOAD WINDOW, AND HOW THEY ARE BAKED INTO THE PICTURE.
//
// Everything is kept in the ORIENTED frame (after rotate and flip) and in fractions of it, so the
// same numbers drive the on-screen preview at any size and the full-resolution bake. Nothing is
// stored next to the picture: on upload the edits are painted into the pixels and the original
// stays behind on this machine.

export type Rect = { x: number; y: number; w: number; h: number };
export type Point = [number, number];

export type Stroke = {
  kind: 'pen' | 'arrow';
  color: string;
  /** Line width as a fraction of the picture width. */
  width: number;
  /** Points as fractions of the oriented picture. */
  points: Point[];
};

export type Caption = {
  x: number;
  y: number;
  text: string;
  color: string;
  /** Font size as a fraction of the picture width. */
  size: number;
};

export type Edit = {
  crop: Rect;
  rot: 0 | 90 | 180 | 270;
  flip: boolean;
  strokes: Stroke[];
  texts: Caption[];
};

export const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

export const blankEdit = (): Edit => ({
  crop: { ...FULL },
  rot: 0,
  flip: false,
  strokes: [],
  texts: [],
});

const isFull = (r: Rect) => r.x <= 0 && r.y <= 0 && r.w >= 1 && r.h >= 1;

export const isEdited = (e: Edit | undefined): boolean =>
  !!e &&
  (!isFull(e.crop) ||
    e.rot !== 0 ||
    e.flip ||
    e.strokes.length > 0 ||
    e.texts.some((t) => t.text.trim()));

/** The biggest centred rect of `aspect` (width / height) inside a picture of `picAspect`. */
export function fitAspect(aspect: number, picAspect: number): Rect {
  if (!aspect || !picAspect) return { ...FULL };
  const ratio = aspect / picAspect;
  if (ratio <= 1) {
    const w = ratio;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = 1 / ratio;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('the picture did not open'));
    image.src = url;
  });
}

/** A canvas holding the picture turned and mirrored, scaled down so the long side fits `maxSide`. */
function orientedCanvas(image: HTMLImageElement, rot: number, flip: boolean, maxSide = Infinity) {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale));
  const h = Math.max(1, Math.round(image.naturalHeight * scale));
  const turned = rot % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = turned ? h : w;
  canvas.height = turned ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (flip) ctx.scale(-1, 1);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(image, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas, ctx };
}

/** Preview of the turned picture for the screen: a small blob, so turning is instant. */
export async function orientedPreview(url: string, rot: number, flip: boolean): Promise<string> {
  const image = await loadImage(url);
  const { canvas } = orientedCanvas(image, rot, flip, 1600);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('no preview');
  return URL.createObjectURL(blob);
}

/** Arrow head: two short strokes back from the tip, in pixels of a W×H picture. */
export function arrowHead(stroke: Stroke, W: number, H: number): [Point, Point, Point] {
  const [x1, y1] = stroke.points[0];
  const [x2, y2] = stroke.points[stroke.points.length - 1];
  const dx = (x2 - x1) * W;
  const dy = (y2 - y1) * H;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const L = W * (0.03 + stroke.width * 1.5);
  const tip: Point = [x2 * W, y2 * H];
  const side = (a: number): Point => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [tip[0] - L * (ux * c - uy * s), tip[1] - L * (ux * s + uy * c)];
  };
  return [side(0.45), tip, side(-0.45)];
}

export const CAPTION_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
export const CAPTION_FONT = `500 {px}px ${CAPTION_FAMILY}`;

function paint(ctx: CanvasRenderingContext2D, edit: Edit, W: number, H: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of edit.strokes) {
    if (!s.points.length) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(1, s.width * W);
    ctx.beginPath();
    if (s.kind === 'arrow') {
      const [a, b] = [s.points[0], s.points[s.points.length - 1]];
      ctx.moveTo(a[0] * W, a[1] * H);
      ctx.lineTo(b[0] * W, b[1] * H);
      const [l, tip, r] = arrowHead(s, W, H);
      ctx.moveTo(l[0], l[1]);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(r[0], r[1]);
    } else {
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] * W + 0.1, s.points[0][1] * H);
    }
    ctx.stroke();
  }
  ctx.textBaseline = 'middle';
  for (const t of edit.texts) {
    if (!t.text.trim()) continue;
    const px = Math.max(1, t.size * W);
    ctx.font = CAPTION_FONT.replace('{px}', String(px));
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x * W + px * 0.25, t.y * H);
  }
}

/** Formats the store keeps byte-for-byte; anything else is baked as PNG. */
const KEEPS = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * The picture with every edit painted in, at full resolution, as a data URL.
 * `quality` 1 is the «without compression» path: the bytes are re-encoded once, at the top.
 */
export async function bakeEdit(
  url: string,
  mime: string,
  edit: Edit,
  quality: number,
): Promise<string> {
  const image = await loadImage(url);
  const { canvas, ctx } = orientedCanvas(image, edit.rot, edit.flip);
  paint(ctx, edit, canvas.width, canvas.height);
  const c = edit.crop;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(c.w * canvas.width));
  out.height = Math.max(1, Math.round(c.h * canvas.height));
  const octx = out.getContext('2d');
  if (!octx) throw new Error('no canvas');
  octx.drawImage(canvas, -c.x * canvas.width, -c.y * canvas.height);
  const type = KEEPS.includes(mime) ? mime : 'image/png';
  return out.toDataURL(type, quality);
}
