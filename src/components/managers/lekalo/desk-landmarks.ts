import { z } from 'zod';
import { stitchStations } from './contour-stitch';
import type { ShirtFixture } from './fixture';

export const tasks = {
  armhole: 'Armhole depth',
  hem: 'Panel length',
  shoulder: 'Shoulder slope',
  sleeve: 'Sleeve width',
  sleeveLength: 'Sleeve · cap to cuff',
  shoulderLength: 'Shoulder length',
  neck: 'Neck drop',
  waist: 'Waist width',
  chest: 'Chest circumference',
  side: 'Side seam height',
  cap: 'Sleeve cap height',
  depth: 'Depth',
  width: 'Width',
};
export type Task = keyof typeof tasks;
const key = z.string().min(1);
export const landmarkTask = z.enum(Object.keys(tasks) as [Task, ...Task[]]);
export const landmarkSchema = z
  .object({
    pieceId: key,
    task: landmarkTask,
    sewing: z.boolean(),
    from: key,
    to: key,
    fraction: z.number().finite().min(0).max(1).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.task !== 'chest' && v.from !== v.to && (v.task === 'waist') === (v.fraction !== undefined),
  );
export type Landmark = z.infer<typeof landmarkSchema>;

// Keep references on their original material. A missing stitch point must
// never silently become a similarly named point on the cutting line.
export function resolveLandmark(f: ShirtFixture, anchor: Landmark) {
  const piece = f.pieces.find((p) => p.pieceId === anchor.pieceId);
  if (!piece) return;
  const stitch = stitchStations(f, piece);
  if (!!stitch !== anchor.sewing) return;
  const ring = stitch ?? piece.contours[0].vertices;
  const a = ring.find((p) => p.vertexId === anchor.from)?.pointMm;
  const b = ring.find((p) => p.vertexId === anchor.to)?.pointMm;
  if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 0.01) return;
  if (anchor.fraction !== undefined && Math.abs(a.y - b.y) < 0.01) return;
  return {
    from: anchor.from,
    to: anchor.to,
    level: anchor.fraction === undefined ? undefined : a.y + (b.y - a.y) * anchor.fraction,
  };
}

export function waistAnchor(f: ShirtFixture, pieceId: string, level: number): Landmark {
  const piece = f.pieces.find((p) => p.pieceId === pieceId)!;
  const stitch = stitchStations(f, piece);
  const ring = stitch ?? piece.contours[0].vertices;
  const hits = ring
    .flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      if (a.pointMm.y > level === b.pointMm.y > level) return [];
      const fraction = (level - a.pointMm.y) / (b.pointMm.y - a.pointMm.y);
      return [
        {
          from: a.vertexId,
          to: b.vertexId,
          fraction,
          x: a.pointMm.x + (b.pointMm.x - a.pointMm.x) * fraction,
        },
      ];
    })
    .sort((a, b) => a.x - b.x);
  if (hits.length !== 2) throw Error('Choose a waist level crossing two sides.');
  const { from, to, fraction } = hits[0]!;
  return { task: 'waist', pieceId, sewing: !!stitch, from, to, fraction };
}
