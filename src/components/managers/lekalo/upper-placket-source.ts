import type { FashionCraftInput } from './fashioncraft-input';

type Pair = readonly [number, number];
type Triple = readonly [number, number, number];

export type FashionCraftPlacketUpperReturn = Readonly<{
  panelId: string;
  buttonId: string;
  rawTip: number;
  outwardFace: Triple;
  creases: readonly [Pair, Pair];
}>;

const panelId = 'piece-739e7715-0a1c-4cc8-a795-f91968b865f7';
const buttonId = 'bc3aa31d-0da2-4b3b-a7b4-64e739034e85';
const points = [
  [0.005442912814814804, 1.4563698775925926],
  [0.015442940212765962, 1.4684472482978725],
  [0.015442935319148945, 1.4545450174468086],
  [0.015442930425531926, 1.4406427865957447],
  [0.01651488500000002, 1.4648289186874999],
] as const;

/** Resolve the marked top placket return in the original M chart. */
export function prepareDraftMUpperPlacketReturn(
  input: FashionCraftInput,
  activeButtonIds: readonly string[],
): FashionCraftPlacketUpperReturn | undefined {
  if (!activeButtonIds.includes(buttonId)) return;
  const panel = input.panels.find((row) => row.id === panelId);
  if (!panel) return;
  const end = panel.vertexStart + panel.vertexCount;
  const indices = points.map(([x, y]) =>
    input.vertices.findIndex(({ flat }, index) =>
      index >= panel.vertexStart && index < end && Math.hypot(flat[0] - x, flat[1] - y) < 1e-8,
    ),
  );
  const [rawTip, upper, center, lower, shell] = indices as [number, number, number, number, number];
  if (indices.some((index) => index < 0)) return;
  const outwardFace = input.triangles.find(([a, b, c]) => a === shell && b === upper && c === center);
  if (!outwardFace) return;
  const creases = [[upper, center], [center, lower]] as const;
  if (!creases.every(([a, b]) => input.options?.hemCreases?.some(([u, v]) => u === a && v === b || u === b && v === a))) return;
  return { panelId, buttonId, rawTip, outwardFace, creases };
}
