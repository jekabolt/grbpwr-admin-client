import type { Cdt2dEdge, Cdt2dPoint, Cdt2dTriangle } from 'cdt2d';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import type { ShirtHemStrip } from './edge-finishing';
import type { ShirtPoint } from './fixture';

export type FoldedVertex = readonly [number, number, number];

export function appendHemStrips(
  hems: readonly ShirtHemStrip[],
  origin: ShirtPoint,
  boundary: readonly number[],
  mesh: Cdt2dPoint[],
  faces: Cdt2dTriangle[],
) {
  const folded = new Map<number, FoldedVertex>();
  const creases: Cdt2dEdge[] = [];
  const foldSteps: number[] = [];
  const shared = new Map<string, number>();
  const casingEnds: { band: string; fold: number; raw: number }[] = [];
  const casingLips: { band: string; row: readonly number[] }[] = [];
  if (!hems.length) return { folded, creases, foldSteps, casingEnds, casingLips };
  const lerp = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const put = (vertices: Cdt2dTriangle) => {
    const [a, b, c] = vertices.map((index) => mesh[index]!);
    const signed = (b![0] - a![0]) * (c![1] - a![1]) - (b![1] - a![1]) * (c![0] - a![0]);
    if (Math.abs(signed) < 1e-6) throw new Error('The hem creates a degenerate fold triangle.');
    faces.push(signed > 0 ? vertices : [vertices[0], vertices[2], vertices[1]]);
  };

  for (const {
    sewing: [a, b],
    cut: [x, y],
    turns,
    waistbandId,
  } of hems) {
    const axisX = b.x - a.x,
      axisY = b.y - a.y;
    const lengthSq = axisX * axisX + axisY * axisY;
    if (lengthSq < 0.01) throw new Error('Choose a longer straight edge for the 3D hem.');
    const length = Math.sqrt(lengthSq);
    const endTolerance = Math.max(1e-6, 1 / (length * OFFSET_SCALE));
    const along = { x: axisX / length, y: axisY / length };
    const away = { x: along.y, y: -along.x };
    const base = boundary
      .flatMap((index) => {
        const [p, q] = mesh[index]!;
        const px = p + origin.x - a.x,
          py = q + origin.y - a.y;
        const t = (px * axisX + py * axisY) / lengthSq;
        const deviation = Math.abs(px * away.x + py * away.y);
        return deviation <= 0.02 && t >= -endTolerance && t <= 1 + endTolerance
          ? [{ index, t: Math.max(0, Math.min(1, t)) }]
          : [];
      })
      .sort((u, v) => u.t - v.t);
    if (base.length < 2 || base[0]!.t > endTolerance || base.at(-1)!.t < 1 - endTolerance)
      throw new Error('The mesher could not retain both ends of a 3D hem.');

    let prior = base.map(({ index }) => index);
    for (let turn = 1; turn <= turns; turn++) {
      const row = base.map(({ t, index: boundaryIndex }) => {
        const seamPoint = lerp(a, b, t);
        const cutPoint = lerp(x, y, t);
        const unrolled = lerp(seamPoint, cutPoint, turn / turns);
        const dx = unrolled.x - seamPoint.x;
        const dy = unrolled.y - seamPoint.y;
        const lengthwise = dx * along.x + dy * along.y;
        const distance = dx * away.x + dy * away.y;
        const widthPerTurn = distance / turn;
        const firstAngle = ((waistbandId ? 176.5 : 155) / 180) * Math.PI;
        const secondAngle = (30 / 180) * Math.PI;
        const across =
          widthPerTurn * (Math.cos(firstAngle) + (turn > 1 ? Math.cos(secondAngle) : 0));
        const depth =
          -widthPerTurn * (Math.sin(firstAngle) + (turn > 1 ? Math.sin(secondAngle) : 0));
        const key = [
          boundaryIndex,
          turn,
          turns,
          Math.round(unrolled.x * 100),
          Math.round(unrolled.y * 100),
        ].join(':');
        const nextPosition = [
          seamPoint.x - origin.x + lengthwise * along.x + across * away.x,
          seamPoint.y - origin.y + lengthwise * along.y + across * away.y,
          depth,
        ] as const;
        const previous = shared.get(key);
        if (previous !== undefined) {
          const prior = folded.get(previous)!;
          folded.set(previous, [
            (prior[0] + nextPosition[0]) / 2,
            (prior[1] + nextPosition[1]) / 2,
            (prior[2] + nextPosition[2]) / 2,
          ]);
          return previous;
        }
        const index = mesh.length;
        mesh.push([unrolled.x - origin.x, unrolled.y - origin.y]);
        folded.set(index, nextPosition);
        shared.set(key, index);
        return index;
      });
      for (let i = 1; i < row.length; i++) {
        const p = prior[i - 1]!,
          q = prior[i]!,
          u = row[i - 1]!,
          v = row[i]!;
        put([p, q, u]);
        put([q, v, u]);
        creases.push([p, q]);
        foldSteps.push(turns - turn);
      }
      prior = row;
    }
    if (waistbandId) {
      casingLips.push({ band: waistbandId, row: prior });
      casingEnds.push(
        { band: waistbandId, fold: base[0]!.index, raw: prior[0]! },
        { band: waistbandId, fold: base.at(-1)!.index, raw: prior.at(-1)! },
      );
    }
  }
  return { folded, creases, foldSteps, casingEnds, casingLips };
}
