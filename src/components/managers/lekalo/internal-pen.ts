import type { ShirtPoint as Point } from './fixture';
import { controls } from './desk-path';
import { vector, type Piece } from './internal-geometry';
import type { PatternMark } from './pattern-marks';

export type PenGrip = import('./desk-path').Grip;

export function penVectors(
  piece: Piece,
  grips: PenGrip[],
): Pick<PatternMark, 'tangentFractions' | 'incomingTangentFractions'> {
  return {
    tangentFractions: grips.map((g) => (g.outgoing ? vector(piece, g.outgoing) : null)),
    incomingTangentFractions: grips.map((g) => (g.incoming ? vector(piece, g.incoming) : null)),
  };
}

// The cursor and the saved PatternMark share the same cubic control vectors.
export function penStroke(points: Point[], grips: PenGrip[], close = false) {
  if (!points.length) return '';
  const xy = (p: Point) => p.x + ',' + -p.y;
  let d = 'M' + xy(points[0]!);
  for (let i = 1; i < points.length + (close ? 1 : 0); i++) {
    const j = i % points.length;
    const a = points[i - 1]!,
      b = points[j]!;
    const out = grips[i - 1]?.outgoing,
      inc = grips[j]?.incoming;
    const [c, dest] = controls({ ...a, outgoing: out }, { ...b, incoming: inc });
    d += out || inc ? ' C' + xy(c) + ' ' + xy(dest) + ' ' + xy(b) : ' L' + xy(b);
  }
  return d;
}
