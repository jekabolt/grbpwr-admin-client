import { segmentPiece } from 'lib/assembly-skeleton/geometry/segment';
import type { PieceGeom } from 'lib/assembly-skeleton/types';
import { grainRotation } from 'lib/pom/upright';
import { reverses, runById } from 'lib/seams/frame';
import { resolveSeamDecisions } from 'lib/seams/resolve';
import type { AnchorHit, EdgeAnchor, StoredSeam } from 'lib/seams/types';
import type { ShirtPoint } from './fixture';
import type { LayerCard } from './sheet-layers';

type Row = LayerCard['seams'][number];
export type SewingPanel = {
  key: string;
  contour: readonly ShirtPoint[];
  notches: readonly ShirtPoint[];
  grain: number;
};

function anchor(a: Row['side_a'][number]): EdgeAnchor {
  return {
    piece: a.piece_line_key,
    samples: a.samples.map(({ u, v }) => [u, v]),
    perimShare: a.perim_share,
    lenMm: a.len_mm,
    notches: a.notches,
    turnDeg: a.turn_deg,
    range: !a.range_from && !a.range_to ? [0, 1] : [a.range_from, a.range_to],
    edgeHint: a.edge_hint,
    contourSig: a.contour_sig,
    layer: a.layer,
  };
}

function storedRows(card: LayerCard) {
  const rows: StoredSeam[] = [];
  // A brand or care label is not a missing panel of the garment.
  // Keep the attachment in the archive, outside the panel stitch list.
  const labels = new Set(card.labelKeys);
  for (const piece of card.pieces) labels.delete(piece.lineKey);
  for (const row of card.seams) {
    const { kind, direction } = row;
    if (row.status !== 'confirmed' || !['same', 'reversed'].includes(direction)) continue;
    if (kind !== 'edge' && kind !== 'partial' && kind !== 'composite') continue;
    if ([...row.side_a, ...row.side_b].some((a) => labels.has(a.piece_line_key))) continue;
    rows.push({
      seamKey: row.seam_key,
      kind,
      status: 'confirmed',
      stale: row.stale,
      direction: direction === 'same' ? 'same' : 'reversed',
      source: 'manual',
      sideA: row.side_a.map(anchor),
      sideB: row.side_b.map(anchor),
      anchoredSize: row.anchored_size ?? '',
      note: '',
    });
  }
  const order = new Map<string, number>();
  const steps = [...card.operations].sort((a, b) => a.operationNumber - b.operationNumber);
  for (const step of steps)
    for (const key of step.seamKeys ?? []) {
      if (!order.has(key)) order.set(key, order.size);
    }
  // A confirmed seam can precede its allocation to a manufacturing step.
  // Keep those rows in card order, after the assigned ones.
  return rows.sort(
    (a, b) => (order.get(a.seamKey) ?? order.size) - (order.get(b.seamKey) ?? order.size),
  );
}

const cm = ({ x, y }: ShirtPoint) => ({ x: x / 10, y: y / 10 });
export function signedArea(points: readonly ShirtPoint[]) {
  return (
    points.reduce((sum, a, i) => {
      const b = points[(i + 1) % points.length]!;
      return sum + a.x * b.y - a.y * b.x;
    }, 0) / 2
  );
}

// Use the card editor's own corner segmentation, frame and stale checks.
// Its input is in centimetres. All output and all workbench paths are in mm.
export function resolveSheetRuns(card: LayerCard, panels: SewingPanel[], size: string) {
  const grainDeg = new Map<string, number>();
  const byKey = new Map<string, PieceGeom>();
  const pieces = new Map(card.pieces.map((p) => [p.lineKey, p]));
  for (const { key, contour, notches, grain } of panels) {
    if (byKey.has(key)) throw Error('duplicate sheet links');
    const poly = contour.map(cm);
    const xs = poly.map((p) => p.x),
      ys = poly.map((p) => p.y);
    const piece = {
      id: byKey.size,
      name: key,
      source: '',
      layer: '14',
      poly,
      bboxW: Math.max(...xs) - Math.min(...xs),
      bboxH: Math.max(...ys) - Math.min(...ys),
      areaCm2: Math.abs(signedArea(poly)),
      inner: notches.map((at) => ({ layer: '4', closed: false, pts: [cm(at)] })),
      grain: [{ layer: '7', angleDeg: grain, lengthCm: 0, a: poly[0]!, b: poly[0]! }],
    };
    const row = pieces.get(key);
    grainDeg.set(key, grainRotation(piece));
    byKey.set(
      key,
      segmentPiece({
        piece,
        pieceKey: key,
        name: key,
        piecesPerGarment: row?.piecesPerGarment ?? 1,
        cutSymmetry: null,
        cloth: null,
        fused: false,
      }),
    );
  }
  const rows = storedRows(card);
  const resolve = (input: StoredSeam[]) =>
    resolveSeamDecisions(input, [...byKey.values()], { grainDeg, size });
  let result = resolve(rows);
  // The server record stays stale. Only a locally approved row that
  // passed both sides, ties, notches and length drift in this size
  // may be rechecked for this fitting. Never carry hits across sizes.
  const approved = new Set(
    card.seams.filter((r) => r.fitting === 'verify' && r.stale).map((r) => r.seam_key),
  );
  const eligible = new Set(
    result.stale
      .filter((r) => r.reason === 'server' && r.stillFits && approved.has(r.seam.seamKey))
      .map((r) => r.seam.seamKey),
  );
  if (eligible.size)
    result = resolve(rows.map((s) => (eligible.has(s.seamKey) ? { ...s, stale: false } : s)));
  const verified = new Set(
    result.applied
      .filter(
        ({ seam, a, b }) =>
          eligible.has(seam.seamKey) &&
          a.length &&
          b.length &&
          a.length === seam.sideA.length &&
          b.length === seam.sideB.length,
      )
      .map((r) => r.seam.seamKey),
  );
  return { ...result, byKey, grainDeg, verified };
}

export function sewingRun(geom: PieceGeom, hit: AnchorHit, whole: boolean) {
  const run = runById(geom, hit.run);
  if (!run) return;
  const [from, to] = whole ? [0, 1] : hit.anchor.range;
  if (!(0 <= from && from < to && to <= 1)) return;
  const pts = reverses(hit.frame) ? [...run.pts].reverse() : run.pts;
  const length = (i: number) =>
    Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  const total = pts.reduce((sum, _, i) => (i ? sum + length(i) : sum), 0);
  const path: ShirtPoint[] = [];
  let offset = 0;
  for (let i = 1; i < pts.length; i++) {
    const step = length(i);
    const start = Math.max(0, from * total - offset);
    const end = Math.min(step, to * total - offset);
    if (end > start) {
      const [x, y] = pts[i - 1]!,
        [u, v] = pts[i]!;
      const at = (s: number) => ({ x: x + ((u - x) * s) / step, y: y + ((v - y) * s) / step });
      if (!path.length) path.push(at(start));
      path.push(at(end));
    }
    offset += step;
  }
  return path.length > 1 ? path : undefined;
}
