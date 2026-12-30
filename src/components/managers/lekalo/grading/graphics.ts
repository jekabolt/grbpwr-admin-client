import { pointInRing } from 'lib/grade-map/geom';
import { segIntersect } from 'lib/pattern-import/pieces/geom';
import type { ShirtArtworkImage } from '../artwork';
import type { ShirtPoint } from '../fixture';
import { gradePrintSchema, gradeSheetSchema, saveGradeSheet, type GradePrint } from './document';
import type { PieceGrading } from './operations';
import { gradeScene, type GradeScene, type GradePreview } from './view';
import { gradeNumber } from './rules';
import { lineBounds, staysInside } from './internal';

export type GraphicSource = Pick<
  ShirtArtworkImage,
  'placement' | 'imageUrl' | 'sha256' | 'fileName'
>;
type Placement = GradePrint['placement'];
const fields = ['xMm', 'yMm', 'widthMm', 'heightMm', 'rotationDeg'] as const;
export type GraphicEntry = {
  model: PieceGrading;
  size: string;
  anchor?: string;
  linked: boolean;
  ratio: number;
  flipX: boolean;
  flipY: boolean;
  repeat: boolean;
} & Record<(typeof fields)[number], string>;
export function openGraphic(
  model: PieceGrading,
  size: string,
  source?: GraphicSource,
): GraphicEntry {
  const rule = model.sheet.prints?.find((p) => p.size === size);
  const p = rule?.placement ?? source?.placement;
  if (!p) throw new Error('Choose a PNG on this piece.');
  return {
    model,
    size,
    linked: true,
    ratio: p.widthMm / p.heightMm,
    anchor: rule?.anchor,
    xMm: String(p.xMm),
    yMm: String(p.yMm),
    widthMm: String(p.widthMm),
    heightMm: String(p.heightMm),
    rotationDeg: String(p.rotationDeg),
    flipX: p.flipX,
    flipY: p.flipY,
    repeat: p.repeat,
  };
}
export function editGraphic(e: GraphicEntry, key: (typeof fields)[number], value: string) {
  const n = gradeNumber(value);
  const updated = { ...e, [key]: value };
  if (e.linked && n && n > 0) {
    if (key === 'widthMm') updated.heightMm = String(+(n / e.ratio).toFixed(6));
    if (key === 'heightMm') updated.widthMm = String(+(n * e.ratio).toFixed(6));
  }
  return updated;
}
function match(rule: GradePrint, image?: GraphicSource) {
  const placement = image?.placement;
  if (
    !placement ||
    image?.sha256 !== rule.sha256 ||
    (Object.keys(rule.original) as (keyof Placement)[]).some(
      (k) => placement[k] !== rule.original[k],
    )
  )
    throw new Error('Graphic changed. Remove the old rule and review the source.');
}
function checkWritable({ model, size }: GraphicEntry) {
  const { sheet } = model;
  if (
    sheet.constant ||
    size === sheet.base ||
    size === sheet.projectSize ||
    sheet.locked.includes(size) ||
    !model.rings.has(size)
  )
    throw new Error('Protected graphic on ' + size + '.');
}
export function saveGraphic(e: GraphicEntry, rule?: GradePrint) {
  checkWritable(e);
  const {
    model: { workspace, sheet },
    size,
  } = e;
  const prints = (sheet.prints ?? []).filter((p) => p.size !== size);
  if (rule) {
    if (rule.size !== size) throw new Error('Review the graphic size.');
    prints.push(rule);
  }
  return saveGradeSheet(
    workspace,
    gradeSheetSchema.parse({ ...sheet, prints: prints.length ? prints : undefined }),
  );
}
function draftRule(e: GraphicEntry, image?: GraphicSource) {
  checkWritable(e);
  const prior = e.model.sheet.prints?.find((p) => p.size === e.size);
  if (prior) match(prior, image);
  if (!image?.sha256 || !image.placement) throw new Error('Cannot verify the original PNG.');
  const placement: Placement = {
    ...image.placement,
    flipX: e.flipX,
    flipY: e.flipY,
    repeat: e.repeat,
  };
  for (const k of fields) {
    const n = gradeNumber(e[k]);
    if (n === undefined) throw new Error('Enter a number for each graphic field.');
    placement[k] = n;
  }
  const result = gradePrintSchema.safeParse({
    size: e.size,
    anchor: e.anchor,
    placement,
    original: image.placement,
    sha256: image.sha256,
  });
  if (!result.success) throw new Error('Enter positive width and height in mm.');
  return result.data;
}
function placementGeometry(scene: GradeScene, p: Placement, rule?: GradePrint) {
  const { sheet } = scene,
    physical = sheet.projectSize ?? sheet.base;
  const piece = scene.fixture.pieces.find((p) => p.pieceId === sheet.pieceId)!;
  const size = rule?.size ?? physical;
  const target = scene.rows.get(size)?.ring;
  if (!target) throw new Error('Missing cut on ' + size + '.');
  const outline = target.outline;
  const camera = piece.cameraMm;
  const sourceCenter = { x: (camera.minX + camera.maxX) / 2, y: (camera.minY + camera.maxY) / 2 };
  let center = rule ? lineBounds(outline).center : sourceCenter;
  if (rule?.anchor) {
    const a = scene.rows.get(physical)?.ring.anchors.get(rule.anchor);
    const b = target.anchors.get(rule.anchor);
    if (!a || !b) throw new Error('Review graphic anchor ' + rule.anchor + '.');
    center = { x: sourceCenter.x + b.x - a.x, y: sourceCenter.y + b.y - a.y };
  }
  const at = { x: center.x + p.xMm, y: center.y + p.yMm };
  const angle = (p.rotationDeg * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = (i * p.widthMm) / 2,
      y = (j * p.heightMm) / 2;
    return { x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos };
  });
  if (!corners.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)))
    throw new Error('Check graphic dimensions.');
  const inside = (q: ShirtPoint) => pointInRing(q, outline);
  let clipped = false;
  if (rule && !p.repeat) {
    clipped = corners.some((q, i) => !inside(q) || !staysInside(q, corners[(i + 1) % 4], outline));
    if (
      clipped &&
      !corners.some(inside) &&
      !outline.some((q) => pointInRing(q, corners)) &&
      !outline.some((q, i) =>
        corners.some((c, j) =>
          segIntersect(q, outline[(i + 1) % outline.length], c, corners[(j + 1) % 4]),
        ),
      )
    )
      throw new Error('Graphic lies outside the cut.');
  }
  const holes = piece.contours.slice(1).map((c) => c.vertices.map((v) => v.pointMm));
  if (
    rule &&
    (holes.length ||
      scene.fixture.tableProjection.pieces
        .find((p) => p.pieceId === sheet.pieceId)
        ?.contours.some((c) => c.role === 'hole'))
  )
    throw new Error('Review graded cut-outs before placing a graphic.');
  return { size, at, corners, outline, holes, clipped, p };
}
export function checkGraphicEdit(edit: GradePreview) {
  const { sheet } = edit.model;
  const changed = sheet.prints?.filter(
    (p) => edit.changes.has(p.size) || edit.changes.has(sheet.projectSize ?? sheet.base),
  );
  if (!changed?.length) return;
  const scene = gradeScene(edit.model, undefined, edit);
  for (const p of changed) placementGeometry(scene, p.placement, p);
}
function graphic(scene: GradeScene, image: GraphicSource, rule?: GradePrint) {
  return {
    ...placementGeometry(scene, rule?.placement ?? image.placement!, rule),
    url: image.imageUrl,
  };
}
export type GraphicView = ReturnType<typeof graphic>;
export function projectGraphics(
  scene: GradeScene,
  model: PieceGrading,
  image?: GraphicSource,
  e?: GraphicEntry,
) {
  const rows = new Map<string, GraphicView>();
  const errors = new Map<string, string>();
  const physical = scene.sheet.projectSize ?? scene.sheet.base;
  if (image?.placement) rows.set(physical, graphic(scene, image));
  function add(rule: GradePrint) {
    match(rule, image);
    if (model.stale.has(rule.size) || (rule.anchor && model.stale.has(physical)))
      throw new Error('Review the graphic bindings.');
    rows.set(rule.size, graphic(scene, image!, rule));
  }
  for (const rule of scene.sheet.prints ?? []) {
    if (rule.size === e?.size) continue;
    try {
      add(rule);
    } catch (err) {
      errors.set(rule.size, String((err as Error).message));
    }
  }
  let draft: GradePrint | undefined;
  if (e && e.model === model) {
    try {
      const candidate = draftRule(e, image);
      add(candidate);
      draft = candidate;
    } catch (err) {
      errors.set(e.size, String((err as Error).message));
    }
  }
  return { rows, errors, draft };
}
