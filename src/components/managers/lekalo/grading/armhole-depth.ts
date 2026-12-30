import { dist } from 'lib/grade-map/geom';
import assembly from '../assembly.json';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { readShirtChest } from '../chest-adjustment';
import { shirtSeamCheckGeometry, shirtUnverifiedStitchPieces } from '../sewing';
import type { Station } from '../contour-geometry';

type Edge = { piece: string; stitch?: readonly Station[]; length: number };
const capSeams = new Set(assembly.seams.filter((s) => s.previousSleeveSpans).map((s) => s.id));
const { sideSeams, yoke } = assembly.patternViews;
const ends = <T>(ps: readonly T[]) => [ps[0], ps.at(-1)!];

// A direction in the native piece plane survives a rotated, mirrored or
// independently arranged Stack. The opposite endpoint stays at the hem.
export function depthAxis(horizontal: ShirtPoint, arm: ShirtPoint, hem: ShirtPoint) {
  const n = Math.hypot(horizontal.x, horizontal.y);
  if (!Number.isFinite(n) || n < 1e-8) return;
  const x = -horizontal.y / n,
    y = horizontal.x / n;
  const along = (hem.x - arm.x) * x + (hem.y - arm.y) * y;
  if (!Number.isFinite(along) || Math.abs(along) < 1e-5) return;
  return { x: x * Math.sign(along), y: y * Math.sign(along) };
}

export function armholeFrames(f: ShirtFixture, id: string, edges: readonly Edge[]) {
  const side = sideSeams.indexOf(id);
  if (side < 0 || edges.length !== 2) return;
  try {
    const { frames } = readShirtChest(f);
    const body = edges.map((edge) => {
      const frame = frames.find((r) => r.pieceId === edge.piece);
      const stations = edge.stitch;
      if (!frame || !stations || stations.length < 2) return;
      const connections = f.seams.flatMap((seam) => {
        if (
          !capSeams.has(seam.id) ||
          ![seam.sideA.pieceId, seam.sideB.pieceId].includes(edge.piece) ||
          shirtUnverifiedStitchPieces(f, seam).length
        )
          return [];
        const geometry = shirtSeamCheckGeometry(f, seam);
        if (!geometry || geometry.sides.some((c) => c.length !== 1)) return [];
        const axis = geometry.sides[0][0].pieceId === edge.piece ? 0 : 1;
        const arc = geometry.sides[axis][0].samples;
        const cap = geometry.sides[1 - axis][0];
        const contacts = ends(stations).flatMap((station, i) =>
          ends(arc).flatMap((p, j) =>
            dist(p, station.pointMm) < 1e-5
              ? [{ station, hem: ends(stations)[1 - i], anchor: ends(arc)[1 - j] }]
              : [],
          ),
        );
        if (contacts.length !== 1) return [];
        return [
          {
            ...contacts[0],
            arc,
            cap: cap.samples,
            sleeve: cap.pieceId,
            length: geometry.lengths[axis],
            capLength: geometry.lengths[1 - axis],
            seam: seam.id,
          },
        ];
      });
      const a = connections[0];
      if (connections.length !== 1 || !a) return;
      const axis = depthAxis(frame.horizontal, a.station.pointMm, a.hem.pointMm);
      if (!axis || frame.along(a.station.pointMm) <= frame.along(a.hem.pointMm)) return;
      return { ...a, axis, piece: edge.piece };
    });
    const [one, two] = body;
    if (!one || !two || one.sleeve !== two.sleeve || one.seam === two.seam) return;
    const front = body.find((b) => b?.piece === frames[side].pieceId);
    if (!front || !body.some((b) => b?.piece === frames[2].pieceId)) return;
    const shoulders = f.seams.flatMap((s) => {
      if (
        ![s.sideA.pieceId, s.sideB.pieceId].includes(front.piece) ||
        ![s.sideA.pieceId, s.sideB.pieceId].includes(yoke)
      )
        return [];
      const run = shirtSeamCheckGeometry(f, s)
        ?.sides.flat()
        .find((c) => c.pieceId === front.piece);
      return run && ends(run.samples).some((p) => dist(p, front.anchor) < 1e-5)
        ? [run.samples]
        : [];
    });
    if (shoulders.length !== 1) return;
    return { panels: [one, two], shoulder: shoulders[0] };
  } catch {
    return;
  }
}
export type ArmholeFrame = NonNullable<ReturnType<typeof armholeFrames>>;

export function verifyDepth(before: ArmholeFrame, after: ArmholeFrame | undefined, mm: number) {
  const fixed = (a: readonly ShirtPoint[], b: readonly ShirtPoint[]) =>
    a.length === b.length && a.every((p, i) => dist(p, b[i]) < 1e-5);
  if (!after || !fixed(before.shoulder, after.shoulder))
    throw Error('The shoulder must stay fixed.');
  for (const [i, p] of before.panels.entries()) {
    const q = after.panels[i];
    const expected = {
      x: p.station.pointMm.x + mm * p.axis.x,
      y: p.station.pointMm.y + mm * p.axis.y,
    };
    if (
      q.piece !== p.piece ||
      q.seam !== p.seam ||
      q.sleeve !== p.sleeve ||
      q.station.vertexId !== p.station.vertexId ||
      !fixed(p.cap, q.cap) ||
      dist(p.anchor, q.anchor) > 1e-5 ||
      dist(p.hem.pointMm, q.hem.pointMm) > 1e-5 ||
      dist(expected, q.station.pointMm) > 1e-5
    )
      throw Error('Review the armhole ends and sleeve cap before changing depth.');
  }
}

// Resolve the body from the sewn sleeve, including a yoke section whose own
// endpoints are both above the underarm. Never infer a side from its label.
export function depthSide(f: ShirtFixture, id: string, resolve: (seam: string) => Edge[]) {
  if (!capSeams.has(id)) return;
  const seam = f.seams.find((s) => s.id === id);
  if (!seam) return;
  const ids = [seam.sideA.pieceId, seam.sideB.pieceId];
  const matches = f.seams
    .filter((s) => sideSeams.includes(s.id))
    .filter((side) => {
      try {
        const frames = armholeFrames(f, side.id, resolve(side.id));
        return (
          frames &&
          ids.includes(frames.panels[0].sleeve) &&
          (frames.panels.some((panel) => panel.seam === id) || ids.includes(yoke))
        );
      } catch {
        return false;
      }
    });
  return matches.length === 1 ? matches[0] : undefined;
}
