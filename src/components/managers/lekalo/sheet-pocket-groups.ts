import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import type { ShirtFixture } from './fixture';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { seamChains } from './seam-chain';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';

export type PocketGroup = { a: string[]; b: string[]; normal: [number, number, number] };

// A bag has a wall sewn to the opening, and a second wall sewn to that
// one. Include shell panels caught in the guide stitches at the corners.
// A join across several panels is not a separate opening on each panel.
export function sheetPocketGroups(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  ranges: readonly { pieceId: string; vertexCount: number }[],
): PocketGroup[] {
  const slots = fixture.patternSlots;
  if (!fixture.sheetLayers || !slots) return [];
  const bag = (id: string) => slots.get(id) === PURPOSE.pocketing;
  const shell = (id: string) => slots.get(id) === PURPOSE.main;
  const neighbours = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!bag(a) || a === b) return;
    if (!neighbours.has(a)) neighbours.set(a, new Set());
    neighbours.get(a)!.add(b);
  };
  for (const seam of fixture.seams) {
    const [a, b] = seamChains(seam);
    const first = a[0]!.pieceId,
      second = b[0]!.pieceId;
    if (a.some((p) => p.pieceId !== first) || b.some((p) => p.pieceId !== second)) continue;
    link(first, second);
    link(second, first);
  }

  // Only the original flat, separated planes are safe to register.
  // Never reuse them after a manual move or a wrap around the body.
  const excluded = new Set(fixture.panelLayout?.steps.map((s) => s.piece));
  for (const { piece } of fixture.panelLayout?.arms ?? []) excluded.add(piece);
  const original = new Map(defaults.map((p) => [p.pieceId, p]));
  const present = new Set(ranges.filter((r) => r.vertexCount > 0).map((r) => r.pieceId));
  const planes = new Map<string, number>();
  for (const p of placements) {
    const id = p.pieceId;
    if (
      !present.has(id) ||
      excluded.has(id) ||
      fixture.sheetLayers.sleeves?.has(id) ||
      !samePlacement(p, original.get(id))
    )
      continue;
    const r = p.rotationRowMajor;
    if (Math.hypot(r[6], r[7]) > 1e-9) continue;
    planes.set(id, p.translationM[2] - r[8] * p.sourceOriginM[2]);
  }

  const groups: PocketGroup[] = [];
  for (const [part, adjacent] of neighbours) {
    const hosts = [...adjacent].filter(shell),
      walls = [...adjacent].filter(bag);
    if (hosts.length !== 1 || walls.length !== 1) continue;
    const host = hosts[0]!,
      peer = walls[0]!;
    const mates = [...neighbours.get(peer)!];
    if (mates.some((id) => shell(id) || (bag(id) && id !== part))) continue;
    const a = [part, peer],
      cover = new Set([host]);
    for (const guide of fixture.layerGuides ?? []) {
      const x = guide.a.pieceId,
        y = guide.b.pieceId;
      if (a.includes(x) && shell(y)) cover.add(y);
      if (a.includes(y) && shell(x)) cover.add(x);
    }
    const b = [...cover];
    if (![...a, ...b].every((id) => planes.has(id))) continue;
    const side = Math.sign(planes.get(host)!);
    const depth = (id: string) => side * planes.get(id)!;
    if (!a.every((id) => depth(id) > 0)) continue;
    if (Math.min(...b.map(depth)) - Math.max(...a.map(depth)) < SELF_GAP) continue;
    groups.push({ a, b, normal: [0, 0, 1] });
  }
  return groups;
}
