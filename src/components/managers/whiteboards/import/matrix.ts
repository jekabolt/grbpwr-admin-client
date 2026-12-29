import type { Point, Rect } from '../model/camera';

/** FigJam's 2×3 transform of a node inside its parent. */
export type Matrix = {
  m00: number;
  m01: number;
  m02: number;
  m10: number;
  m11: number;
  m12: number;
};

export const IDENTITY: Matrix = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };

export const multiply = (a: Matrix, b: Matrix): Matrix => ({
  m00: a.m00 * b.m00 + a.m01 * b.m10,
  m01: a.m00 * b.m01 + a.m01 * b.m11,
  m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
  m10: a.m10 * b.m00 + a.m11 * b.m10,
  m11: a.m10 * b.m01 + a.m11 * b.m11,
  m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12,
});

export const apply = (m: Matrix, p: Point): Point => ({
  x: m.m00 * p.x + m.m01 * p.y + m.m02,
  y: m.m10 * p.x + m.m11 * p.y + m.m12,
});

/** Our boxes are upright, with a turn about the centre and mirrors kept apart. */
export function place(m: Matrix, size: Point): Rect & { rotation?: number; flipY?: boolean } {
  const c = apply(m, { x: size.x / 2, y: size.y / 2 });
  const degrees = (Math.atan2(m.m10, m.m00) * 180) / Math.PI;
  return {
    x: c.x - size.x / 2,
    y: c.y - size.y / 2,
    width: size.x,
    height: size.y,
    ...(Math.abs(degrees) > 0.01 && { rotation: degrees }),
    ...(m.m00 * m.m11 - m.m01 * m.m10 < 0 && { flipY: true }),
  };
}
