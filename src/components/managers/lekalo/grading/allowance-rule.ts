import { offsetRegisteredEdges } from './allowance-edge-offset';
import { z } from 'zod';
import { offsetContour } from 'lib/pattern-import/semantics/offset';
import { ringStrictlyInside, ringSelfIntersects } from '../vendor/lib/fusing-dxf/spline';
import { allowanceProfileSchema, projectAllowance, type AllowanceProfile } from '../seam-allowance';
import type { ShirtPoint } from '../fixture';
import { dist, signedArea } from 'lib/grade-map/geom';
import { allowanceStations } from './allowance-stations';
import { allowanceVertices } from './allowance-runs';
import { registeredCut } from './allowance-registration';
import { staysInside } from './containment';

type Ring = readonly ShirtPoint[];
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const path = z.array(point).min(3);
const marks = {
  notchCuts: z.array(point).min(1).optional(),
  notchOrigins: z
    .array(
      z.object({
        at: point,
        tip: point,
        station: point.optional(),
        group: z
          .object({
            groupId: z.string().min(1).max(128),
            shape: z.enum(['double', 'triple', 'v']),
            index: z.number().int().min(0).max(2),
          })
          .optional(),
        reviewed: z
          .object({ at: point, nearest: point, mm: z.number().positive().max(100) })
          .optional(),
        depthMm: z.number().positive().finite(),
        markId: z.string().optional(),
      }),
    )
    .min(1)
    .optional(),
};
export const allowanceRule = z.discriminatedUnion('master', [
  z.object({ ...marks, master: z.literal('cut'), mm: z.number().positive().max(100) }),
  z.object({
    ...marks,
    master: z.literal('sewing'),
    sewing: path,
    profile: allowanceProfileSchema,
    registration: z
      .object({ cut: path, native: z.literal(true).optional(), mm: z.number().positive().max(100) })
      .optional(),
  }),
  z.object({
    ...marks,
    master: z.literal('independent'),
    sewing: path,
    reviewCut: path.optional(),
  }),
]);
export type AllowanceRule = z.infer<typeof allowanceRule>;
export { allowanceVertices };
function valid(points: Ring) {
  if (
    points.length < 3 ||
    Math.abs(signedArea(points)) < 1 ||
    ringSelfIntersects(points) ||
    points.some(
      (p, i) => !Number.isFinite(p.x + p.y) || dist(p, points[(i + 1) % points.length]) < 1e-8,
    )
  )
    throw new Error('Review the collapsed or crossing allowance.');
}
export function netFromCut(cut: Ring, mm: number) {
  if (!Number.isFinite(mm) || mm <= 0 || mm > 100)
    throw new Error('Choose a positive inset up to 100 mm.');
  const result = offsetContour(cut, -mm);
  if (!result.report.ok || !ringStrictlyInside(result.pts, cut))
    throw new Error('Reduce the inset to keep one sewing contour inside the cut.');
  valid(result.pts);
  return result.pts;
}
export function cutFromNet(sewing: Ring, profile: AllowanceProfile) {
  valid(sewing);
  const { cut } = projectAllowance(allowanceVertices(sewing), profile);
  valid(cut);
  // JSON represents both signed zeros as 0. Keep live and restored coordinates identical.
  return cut.map(({ x, y }) => ({ x: x + 0, y: y + 0 }));
}
function buildSewing(rule: AllowanceRule, cut: Ring): Ring {
  if (rule.master === 'cut') return netFromCut(cut, rule.mm);
  valid(rule.sewing);
  if (
    rule.master === 'independent' &&
    !rule.sewing.every((p, i) => staysInside(p, rule.sewing[(i + 1) % rule.sewing.length], cut))
  )
    throw new Error('Keep the independent sewing contour inside the cut.');
  if (rule.master === 'sewing') {
    let required: Ring;
    if (rule.registration) {
      const { cut: origin, mm } = rule.registration;
      const verified = netFromCut(origin, mm);
      if (
        (rule.profile.edges.length && !rule.registration.native) ||
        rule.profile.corners.length ||
        rule.profile.foldEdges?.length ||
        verified.length !== rule.sewing.length ||
        verified.some((p, i) => dist(p, rule.sewing[i]) > 1e-6)
      )
        throw Error('Review the original grading points.');
      required = rule.registration.native
        ? offsetRegisteredEdges(origin, rule.sewing, mm, rule.profile)
        : registeredCut(origin, cutFromNet(rule.sewing, rule.profile), rule.profile.defaultMm - mm)
            .outline;
    } else required = cutFromNet(rule.sewing, rule.profile);
    if (required.length !== cut.length || required.some((p, i) => dist(p, cut[i]) > 1e-6))
      throw new Error('Sewing drives this cut. Change its allowance or choose Independent first.');
  }
  return rule.sewing;
}

export function resolveAllowance(rule: AllowanceRule, cut: Ring) {
  const sewing = buildSewing(rule, cut);
  const stations = rule.notchCuts && allowanceStations(rule.notchCuts, sewing, cut, rule);
  return { sewing, stations };
}

export function gradedSewing(rule: AllowanceRule, cut: Ring) {
  return resolveAllowance(rule, cut).sewing;
}
