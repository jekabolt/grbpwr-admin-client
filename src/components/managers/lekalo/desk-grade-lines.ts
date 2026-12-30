import type { ShirtFixture, ShirtPoint } from './fixture';
import { canLinkPatternMark, filterPatternMarks, type PatternMark } from './pattern-marks';
import { sources, validateInternal, type Marks } from './internal-model';

function same(a: unknown, b: unknown) {
  const encode = (v: unknown) =>
    JSON.stringify(v, (_, n) => (typeof n === 'number' ? Math.round(n * 1e9) / 1e9 : n));
  return encode(a) === encode(b);
}

function anchor(f: ShirtFixture, m: PatternMark) {
  return (
    (m.selectionGroup
      ? f.authoredPatternMarks?.find(
          (other) => other.pieceId === m.pieceId && other.selectionGroup === m.selectionGroup,
        )
      : undefined
    )?.points[0] ?? m.points[0]
  );
}

// The first node of a group locates the drawing on the new panel. Keep physical spans
// (including Bezier handles) unless proportional grading was explicitly chosen.
// Bound nodes and recipes resolve again on the destination stitch geometry.
function gradeDrawing(m: PatternMark, from: ShirtFixture, to: ShirtFixture, scale: boolean) {
  const box = (f: ShirtFixture) => f.pieces.find((p) => p.pieceId === m.pieceId)?.cameraMm;
  const a = box(from),
    b = box(to),
    origin = anchor(from, m);
  if (!a || !b || !origin || !canLinkPatternMark(m) || m.foldAtSeam || m.stitchFinish)
    throw Error('Grade this construction with its own tool.');
  if (scale && !m.internalRecipe) return m;
  const x = (a.maxX - a.minX) / (b.maxX - b.minX),
    y = (a.maxY - a.minY) / (b.maxY - b.minY);
  if (!(x > 0 && y > 0 && Number.isFinite(x + y))) throw Error('Invalid size bounds.');
  const vector = (p: ShirtPoint | null) => p && { x: p.x * x, y: p.y * y };
  return {
    ...m,
    points: m.points.map((p) => ({
      x: origin.x + (p.x - origin.x) * x,
      y: origin.y + (p.y - origin.y) * y,
    })),
    tangentFractions: m.tangentFractions?.map(vector),
    incomingTangentFractions: m.incomingTangentFractions?.map(vector),
  };
}

export function gradeDrawings(
  before: ShirtFixture,
  after: ShirtFixture,
  target: ShirtFixture,
  next: ShirtFixture,
  current: Marks,
  scale: boolean,
) {
  const lines = (f: ShirtFixture) =>
    new Map(f.authoredPatternMarks?.filter((m) => m.mode !== 'notch').map((m) => [m.id, m]));
  const a = lines(before),
    b = lines(after),
    result = new Map(current.map((m) => [m.id, m]));
  const changed = new Set<string>();
  let catalog: ReturnType<typeof sources> | undefined;
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(id),
      mark = b.get(id),
      saved = result.get(id);
    if (
      same(old, mark) &&
      (!old || !mark || !mark.selectionGroup || same(anchor(before, old), anchor(after, mark)))
    )
      continue;
    if (old ? !saved || !same(saved, gradeDrawing(old, before, target, scale)) : saved)
      throw Error('Independent or missing internal line in this size. Review separately.');
    changed.add(id);
    if (!mark) {
      result.delete(id);
      continue;
    }
    if (mark.internalSource) {
      catalog ??= sources(target);
      const item = catalog.get(JSON.stringify([mark.pieceId, mark.internalSource]));
      if (!item || item.lock || item.mark.mode !== mark.mode)
        throw Error('No matching editable DXF line in this size.');
    }
    result.set(id, gradeDrawing(mark, after, next, scale));
  }
  if (!changed.size) return { marks: [...current], changed };
  const proposed = [...result.values()];
  if (filterPatternMarks(next, proposed).length !== proposed.length)
    throw Error('An internal line cannot be saved in this size.');
  const marks = [...validateInternal(next, current, proposed)];
  if (marks.some((m) => !changed.has(m.id) && !same(m, result.get(m.id))))
    throw Error('This change would overwrite a paired station. Grade both sides together.');
  return { marks, changed };
}
