import type { RulPieceGrade, RulGradedEntity } from 'lib/pattern-import/adapters/rul/expand';
import { dist, lerp as interpolate } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { gradeSheetSchema, type GradeSheet } from './document';

const tolerance = 0.05;
function lower(points: readonly ShirtPoint[]) {
  return points.reduce((q, p) => ({ x: Math.min(q.x, p.x), y: Math.min(q.y, p.y) }), {
    x: Infinity,
    y: Infinity,
  });
}

// Verify the whole ring, not only the rule stations. The DXF reader may
// translate, rotate the start of, or reverse a closed sequence.
export function matchRuleRing(slots: readonly ShirtPoint[], ring: readonly ShirtPoint[]) {
  if (!slots.length || ring.length < 3) return;
  const closed = slots.length === ring.length + 1 && dist(slots[0], slots[slots.length - 1]) < 1e-6;
  if (slots.length !== ring.length && !closed) return;
  const a = lower(slots),
    b = lower(ring);
  const displaced = slots.map((p) => ({ x: p.x + b.x - a.x, y: p.y + b.y - a.y }));
  let result: number[] | undefined;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    if (dist(ring[i], displaced[0]) > tolerance) continue;
    for (const dir of [1, -1]) {
      const index = (j: number) => (i + dir * j + n) % n;
      if (displaced.every((p, j) => dist(p, ring[index(j)]) <= tolerance)) {
        if (result) return;
        result = displaced.map((_, j) => index(j));
      }
    }
  }
  return result;
}

// The shirt assembly may retain fractional seam stations between native
// DXF vertices. Verify their positions before projecting the exact slots
// back onto the full working contour. Never drop unlabelled vertices.
export function matchAssemblyRing(
  slots: readonly ShirtPoint[],
  ring: readonly ShirtPoint[],
  native: readonly number[],
) {
  if (native.length !== ring.length) return;
  const ordinals: number[] = [];
  for (const [i, index] of native.entries()) {
    if (!Number.isFinite(index) || index < 0 || (i > 0 && index <= native[i - 1])) return;
    if (Number.isInteger(index)) {
      if (index !== ordinals.length) return;
      ordinals.push(i);
    }
  }
  if (ordinals.length < 3 || native[native.length - 1] >= ordinals.length) return;
  const raw = ordinals.map((i) => ring[i]);
  for (const [i, index] of native.entries()) {
    if (Number.isInteger(index)) continue;
    const start = Math.floor(index);
    if (dist(ring[i], interpolate(raw[start], raw[(start + 1) % raw.length], index - start)) > 1e-6)
      return;
  }
  return matchRuleRing(slots, raw)?.map((i) => ordinals[i]);
}

function sourceSheet(
  fixture: ShirtFixture,
  piece: ShirtFixture['pieces'][number],
  sizes: readonly string[],
  cut: RulGradedEntity,
) {
  const pieceId = piece.pieceId;
  const base = fixture.projection.sizeToken;
  const vertices = piece.contours[0].vertices;
  const basePoints = vertices.map((v) => v.pointMm);
  const columns = sizes.map((size, column) => {
    const outline = size === base ? basePoints : fixture.gradeContours.get(pieceId)?.get(size);
    if (!outline) return;
    const points = cut.at.map((slots) => slots[column]);
    if (points.some((p) => !p)) return;
    const indices =
      matchRuleRing(points, outline) ??
      (size === base && piece.nativeIndices
        ? matchAssemblyRing(points, outline, piece.nativeIndices)
        : undefined);
    if (indices) return { size, outline, indices };
  });
  const primary = columns[sizes.indexOf(base)];
  if (!primary) return;
  const anchors: GradeSheet['anchors'] = [];
  const tagged = new Map<number, number>();
  for (const [slot, how] of cut.how.entries()) {
    if (how !== 'rule') continue;
    const rule = cut.ruleIds?.[slot];
    const station = primary.indices[slot];
    if (rule == null || station === undefined) return;
    if (tagged.has(station)) {
      if (tagged.get(station) !== rule) return;
      continue;
    }
    tagged.set(station, rule);
    anchors.push({
      id: 'P' + (anchors.length + 1),
      links: columns.flatMap((col) => {
        if (!col) return [];
        const index = col.indices[slot];
        return [
          {
            size: col.size,
            index,
            at: col.outline[index],
            vertexId: col.size === base ? vertices[index].vertexId : undefined,
            source: 'exact' as const,
            ruleId: String(rule),
          },
        ];
      }),
    });
  }
  if (!anchors.length) return;
  const sheet = gradeSheetSchema.safeParse({ pieceId, base, sizes, locked: [], rows: [], anchors });
  return sheet.success ? sheet.data : undefined;
}

export function importedRuleSheets(
  fixture: ShirtFixture,
  sizes: readonly string[],
  grades: readonly RulPieceGrade[],
) {
  const result = new Map<string, GradeSheet>();
  const baseIndex = sizes.indexOf(fixture.projection.sizeToken);
  if (baseIndex < 0) return result;
  for (const piece of fixture.pieces) {
    const matches = grades.filter((g) => g.blocks[baseIndex] === piece.block);
    if (matches.length !== 1) continue;
    const cuts = matches[0].entities.filter(
      (e) => e.kind === 'chain' && e.closed && e.layer === '1',
    );
    if (cuts.length !== 1) continue;
    const sheet = sourceSheet(fixture, piece, sizes, cuts[0]);
    if (sheet) result.set(piece.pieceId, sheet);
  }
  return result;
}
