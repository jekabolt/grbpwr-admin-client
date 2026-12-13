import { contourSignature, sameContourSignature } from 'lib/grade-map/signature';
import { mapFuseSpecToSize } from 'lib/fusing-dxf/dxf';
import { fuseFieldsFromWire, readFuseSpec } from 'lib/fusing-dxf/types';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { interfacingSchema, type ShirtInterfacing } from './interfacing';
import type { LayerCard } from './sheet-layers';

// Drawings in the card are measured from the lower left of the base cut.
// The material editor works in the host DXF's coordinates. The generated
// sheet is laid out independently, so its DXF offsets are never placements.
function local(points: readonly ShirtPoint[]) {
  const left = Math.min(...points.map((p) => p.x));
  const bottom = Math.min(...points.map((p) => p.y));
  return points.map((p) => ({ x: p.x - left, y: p.y - bottom }));
}

export function sheetInterfacings(
  fixture: ShirtFixture,
  card: LayerCard,
  lineByPiece: ReadonlyMap<string, string>,
  sample?: string,
) {
  const result = new Map<string, ShirtInterfacing>();
  const byLine = new Map(card.pieces.map((p) => [p.lineKey, p]));
  const bases = new Map<string, string>();
  for (const [id, key] of lineByPiece) {
    const signature = byLine.get(key)?.fusingBase?.contourSignature;
    if (!signature) continue;
    const match = [...(fixture.gradeContours.get(id) ?? [])].filter(([, pts]) => {
      const current = contourSignature(local(pts));
      return current && sameContourSignature(current, signature);
    });
    if (match.length === 1) bases.set(id, match[0]![0]);
  }
  const known = new Set(bases.values());
  const baseToken = sample ?? (known.size === 1 ? [...known][0] : undefined);
  for (const { pieceId, contours } of fixture.pieces) {
    const key = lineByPiece.get(pieceId);
    const row = key && byLine.get(key);
    if (!row || !row.fused) continue;
    const spec = readFuseSpec({
      fused: true,
      fusingMode: row.fusingMode,
      ...fuseFieldsFromWire(row),
    });
    const meta = {
      article: row.article?.trim() || 'interfacing',
      insetMm: spec.insetMm ?? 0,
      insetNet: spec.insetNet,
      grain: spec.grain,
    };
    if (spec.mode === 'whole') {
      result.set(pieceId, interfacingSchema.parse(meta));
      continue;
    }
    if (spec.mode !== 'zone' || !spec.zone || 'dxfPieceKey' in spec.zone) continue;
    const grades = fixture.gradeContours.get(pieceId);
    const baseSize = row.fusingBase ? bases.get(pieceId) : baseToken;
    const base = grades?.size === 1 ? [...grades.values()][0] : baseSize && grades?.get(baseSize);
    if (!base) continue;
    const cut = contours[0].vertices.map((v) => v.pointMm);
    const { zone } = mapFuseSpecToSize(spec, local(base), cut);
    result.set(pieceId, interfacingSchema.parse({ ...meta, shape: { mode: 'zone', zone } }));
  }
  return result;
}
