import type { ShirtFixture } from './fixture';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { seamTurnPlan } from './sheet-seam-turn';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';

type Range = { pieceId: string; vertexOffset: number; vertexCount: number };

// Place a single facing by reflecting the entire material chart at its
// sewing edge. Keep its own lengths. No extra attachments, pins or forces.
export function laySeamTurns(
  f: ShirtFixture,
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  ranges: readonly Range[],
  flat: ArrayLike<number>,
  world: Float32Array,
) {
  const turns = f.authoredPatternMarks?.filter((m) => m.foldAtSeam) ?? [];
  if (!turns.length) return;
  const byId = new Map(ranges.map((r) => [r.pieceId, r]));
  for (const mark of turns) {
    const { seamId, side } = mark.foldAtSeam!;
    const seam = f.seams.find((s) => s.id === seamId);
    if (!seam) continue;
    const plan = seamTurnPlan(f, seam, side);
    if (!plan?.move || mark.pieceId !== plan.flap.pieceId) continue;
    const { source, target } = plan.move;
    const flap = byId.get(source.id),
      base = byId.get(target.id);
    const pose = placements.find((p) => p.pieceId === target.id);
    const free = placements.find((p) => p.pieceId === source.id);
    if (
      !pose ||
      !free ||
      !flap ||
      !base ||
      !samePlacement(
        free,
        defaults.find((p) => p.pieceId === source.id),
      ) ||
      turns.some((m) => m.pieceId === target.id || (m !== mark && m.pieceId === source.id)) ||
      f.authoredPatternMarks?.some(
        (m) =>
          m.clothFold &&
          (m.pieceId === source.id ||
            m.pieceId === target.id ||
            m.clothFold.innerLayer?.pieceId === source.id ||
            m.clothFold.innerLayer?.pieceId === target.id),
      )
    )
      continue;
    const { sourceOriginM: origin, rotationRowMajor: r, translationM: t } = pose;
    const placed = (i: number, turn: boolean) => {
      const uv = { x: flat[2 * i]!, y: flat[2 * i + 1]! };
      const q = turn ? target.point(source.local(uv)) : uv;
      const x = q.x / 1000 - origin[0],
        y = q.y / 1000 - origin[1];
      const z = -origin[2] - (turn ? 2 * SELF_GAP : 0);
      return [
        t[0] + r[0] * x + r[1] * y + r[2] * z,
        t[1] + r[3] * x + r[4] * y + r[5] * z,
        t[2] + r[6] * x + r[7] * y + r[8] * z,
      ];
    };
    // Do not undo an existing pre-wrap or a user's manual placement.
    const flatPanel = ({ vertexOffset: a, vertexCount: count }: Range) => {
      for (let i = a; i < a + count; i++) {
        const xyz = placed(i, false);
        if (xyz.some((x, k) => Math.abs(x - world[4 * i + k]!) > 1e-6)) return false;
      }
      return true;
    };
    if (!flatPanel(base)) continue;
    for (let i = flap.vertexOffset; i < flap.vertexOffset + flap.vertexCount; i++)
      world.set(placed(i, true), i * 4);
  }
}
