export type DraftPoint = Readonly<{ x: number; y: number }>;
type Path = Readonly<{ sewingPath: readonly DraftPoint[]; lengthMm: number }>;
type Station = Readonly<{ arcMm: number }>;
type AuthoredYokePlan = Readonly<{
  back: Path;
  yoke: Path;
  pleat: Readonly<{
    first: Station;
    turn: Station;
    last: Station;
    yokeCatch: Station;
    backingSewnLengthMm: number;
  }>;
}>;

type CrownStitch = Readonly<{ id: string; yoke: DraftPoint; backing: DraftPoint }>;

function pathPoint(points: readonly DraftPoint[]) {
  const spans = points.slice(1).map((b, i) => {
    const a = points[i]!;
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  return (arcMm: number): DraftPoint => {
    let remainder = arcMm;
    for (const { a, b, length } of spans) {
      if (length < 1e-8) continue;
      if (remainder <= length) {
        const t = Math.max(0, remainder / length);
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      remainder -= length;
    }
    return points.at(-1)!;
  };
}

/** Catch the two return plies in the yoke along their real top stitch line.
 * Base catches are already in the authored outer-shell join. The shared free
 * turn only needs one catch at the top. Its other rows remain loose.
 */
export function pleatCrownStitches(plan: AuthoredYokePlan): CrownStitch[] {
  const { first, turn, last, yokeCatch, backingSewnLengthMm } = plan.pleat;
  const outerDepth = turn.arcMm - first.arcMm;
  const innerDepth = last.arcMm - turn.arcMm;
  if (
    outerDepth <= 0 ||
    innerDepth <= 0 ||
    backingSewnLengthMm <= 0 ||
    Math.abs(outerDepth - innerDepth) > 3
  )
    throw new Error('The saved knife pleat needs two matching return widths.');
  const yokeDepth = ((outerDepth + innerDepth) * 0.5 * plan.yoke.lengthMm) / backingSewnLengthMm;
  const yokeAt = pathPoint(plan.yoke.sewingPath),
    backAt = pathPoint(plan.back.sewingPath);
  return [1 / 3, 2 / 3, 1].flatMap((t, i) => {
    const yoke = yokeAt(yokeCatch.arcMm + t * yokeDepth);
    const outer = {
      id: `pleat-crown-outer-${i + 1}`,
      yoke,
      backing: backAt(first.arcMm + t * outerDepth),
    };
    if (t === 1) return [outer];
    const inside = {
      id: `pleat-crown-return-${i + 1}`,
      yoke,
      backing: backAt(last.arcMm - t * innerDepth),
    };
    return [outer, inside];
  });
}
