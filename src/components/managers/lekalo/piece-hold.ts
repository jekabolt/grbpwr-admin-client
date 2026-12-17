import { z } from 'zod';

export const stiffenFactor = z.number().finite().gt(1);
export const placementSchema = z.union([
  z.object({ frozen: z.literal(true) }).strict(),
  z.object({ stiffnessMultiplier: stiffenFactor }).strict(),
]);
export type PieceHold = { frozen?: true; stiffnessMultiplier?: number };
export type PieceAction = z.infer<typeof placementSchema>;
type Panel = { id: string; vertexStart: number; vertexCount: number; sourcePieceId?: string };
type Pack = { positions: Float32Array<ArrayBuffer>; terms: ArrayBuffer };

export function heldPieces(panels: readonly Panel[], choices: Readonly<Record<string, PieceHold>>) {
  const found = new Set<string>();
  const out = panels.flatMap((p) => {
    const key = Object.hasOwn(choices, p.id) ? p.id : p.sourcePieceId;
    if (!key || !Object.hasOwn(choices, key)) return [];
    found.add(key);
    return [{ ...p, ...choices[key]! }];
  });
  if (found.size !== Object.keys(choices).length) throw Error('missing held piece');
  return out;
}

// Device-side equivalent of placement.apply in the core. Work on a
// copy so release restores the original material, including interfacings,
// final crease weights, and any permanent pins. Only material terms with
// every vertex on one panel are eligible; stitches and contacts stay live.
export function temporaryPlacement(
  pack: Pack,
  panels: readonly Panel[],
  choices: Readonly<Record<string, PieceHold>>,
) {
  const selected = heldPieces(panels, choices);
  const fixed = selected.filter((p) => p.frozen);
  const positions = fixed.length ? pack.positions.slice() : pack.positions;
  for (const p of fixed) {
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) positions[4 * i + 3] = 1;
  }
  const stiff = selected.filter((p) => p.stiffnessMultiplier !== undefined);
  const terms = stiff.length ? pack.terms.slice(0) : pack.terms;
  let changed = 0;
  if (stiff.length) {
    const words = new Uint32Array(terms);
    const data = new Float32Array(terms);
    const owners = new Int32Array(positions.length / 4).fill(-1);
    for (const [index, p] of stiff.entries())
      owners.fill(index, p.vertexStart, p.vertexStart + p.vertexCount);
    for (let off = 0; off < words.length; off += 20) {
      const kind = words[off + 4];
      if (kind !== 0 && kind !== 1) continue;
      const owner = owners[words[off]!]!;
      if (owner === undefined || owner < 0) continue;
      const count = kind === 0 ? 3 : 4;
      if (!words.subarray(off + 1, off + count).every((v) => owners[v] === owner)) continue;
      const factor = stiff[owner]!.stiffnessMultiplier!;
      // membrane: b.w, c.x, c.y = warp, weft and shear.
      // hinge: a.x = flexural rigidity times its geometry weight.
      for (const field of kind === 0 ? [15, 16, 17] : [8]) {
        const v = Math.fround(data[off + field]! * factor);
        if (!Number.isFinite(v) || factor <= 1) throw Error('check stiffness factor');
        data[off + field] = v;
      }
      changed++;
    }
    if (!changed) throw Error('missing material terms');
  }
  return { terms, positions, fixed, changed };
}
