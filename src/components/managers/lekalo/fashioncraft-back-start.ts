import type { AuthoredYokeRoles } from './fashioncraft-authored-yoke';
import type { FashionCraftInput } from './fashioncraft-input';

/**
 * Bring the drafted back crown and yoke nearer their authored sewing path before
 * the first side seams pull the backing away from the torso.
 *
 * The Workbench calls this only for the matching reference fit with its default
 * placements. Material coordinates, seams, layers, and topology are retained.
 */
export function orientShirtBackForSewing<T extends FashionCraftInput>(
  input: T,
  roles: AuthoredYokeRoles,
  seamId: string,
  backSide: 0 | 1,
): T {
  const join = input.seams.find(({ id }) => id === seamId);
  const yoke = input.panels.find(({ id }) => id === roles.yoke);
  const facing = input.panels.find(({ id }) => id === roles.facing);
  const back = input.panels.find(({ id }) => id === roles.back);
  if (!join || join.pairs.length < 2 || !yoke || !facing || !back) return input;

  const vertices = [...input.vertices];
  for (const panel of [yoke, facing]) {
    const end = panel.vertexStart + panel.vertexCount;
    for (let i = panel.vertexStart; i < end; i++) {
      const entry = vertices[i]!;
      const [x, y, z] = entry.world;
      vertices[i] = { ...entry, world: [x, y + 0.025, z] };
    }
  }

  const rows = join.pairs
    .map((pair) => {
      const [ax, ay, az] = vertices[pair[1 - backSide]!]!.world;
      const [x, y, z] = vertices[pair[backSide]]!.world;
      return { x, y, dx: ax - x, dy: ay + 0.005 - y, dz: az - 0.04 - z };
    })
    .toSorted((a, b) => a.x - b.x);
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const end = back.vertexStart + back.vertexCount;
  for (let i = back.vertexStart; i < end; i++) {
    const entry = vertices[i]!;
    const [x, y, z] = entry.world;
    const next = rows.findIndex((row) => row.x > x);
    const high = next < 0 ? rows.length - 1 : next;
    const a = rows[Math.max(0, high - 1)]!,
      b = rows[high]!;
    const t = a === b || a.x === b.x ? 0 : clamp((x - a.x) / (b.x - a.x));
    const height = mix(a.y, b.y, t);
    const taper = 1 - clamp((height - y) / 0.18);
    const weight = taper * taper * (3 - 2 * taper) * 0.85;
    vertices[i] = {
      ...entry,
      world: [
        x + mix(a.dx, b.dx, t) * weight * 0.55,
        y + mix(a.dy, b.dy, t) * weight * 0.8,
        z + mix(a.dz, b.dz, t) * weight,
      ],
    };
  }
  return { ...input, vertices };
}
