import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';

type Link = { id: string; peer: string; weight: number };
type Panel = ShirtFixture['pieces'][number];

// Each operation can join earlier units, some of which contain both
// shell fabric (e.g. facings) and lining. Membership is independent of
// the sheet's material, and only affects the initial arrangement.
export function assemblyMounts(fixture: ShirtFixture, links: readonly Link[]) {
  const { card, lineByPiece } = fixture.sheetLayers!;
  const pieces = new Map(fixture.pieces.map((p) => [p.pieceId, p]));
  const units = new Map<string, Set<string>>();
  const mounts = new Map<string, NonNullable<NonNullable<typeof card>['mounts']>[number]>();
  const inner = new Set<string>();
  const direct = new Set<string>();
  const groups: Set<string>[] = [];
  const joinTargets = new Map<string, Set<string>>();
  const joins = new Map<string, number>();
  const hasLining = [...(fixture.patternSlots?.values() ?? [])].includes(PURPOSE.lining);
  for (const [id, line] of lineByPiece) {
    units.set(line, new Set([id]));
    const mount = card?.mounts?.find((m) => m.lineKey === line);
    if (mount) {
      mounts.set(id, mount);
      direct.add(id);
    }
  }
  const steps = [...(card?.operations ?? [])].sort((a, b) => a.operationNumber - b.operationNumber);
  for (const op of steps) {
    if (!op.outputUnitKey) continue;
    const inputs = (op.inputKeys ?? op.pieceLineKeys ?? []).map((k) => units.get(k));
    if (!inputs.length || !inputs.every((g) => g !== undefined)) continue;
    const all = new Set(inputs.flatMap((ids) => [...ids]));
    units.set(op.outputUnitKey, all);
    groups.push(all);
    // A subassembly with a single referenced body location (for
    // example, a pocket already joined to a front) shares its frame.
    const mounted = [...all].filter((id) => direct.has(id));
    if (mounted.length === 1) {
      for (const id of all) if (!mounts.has(id)) mounts.set(id, mounts.get(mounted[0]!)!);
    }
    if (hasLining && op.zone === 'TECH_CARD_GARMENT_ZONE_LINING') {
      for (const id of all) inner.add(id);
    }
    if (inputs.length !== 2) continue;
    const lining = inputs.find((ids) => [...ids].every((id) => inner.has(id)));
    const shell = inputs.find(
      (ids) => [...ids].every((id) => !inner.has(id)) && [...ids].some((id) => direct.has(id)),
    );
    if (!lining || !shell) continue;
    // At a join between finished units, use only its actual participants.
    // For a cuff seam shared by two sleeves, keep the linked sleeve group.
    for (const seam of fixture.seams.filter((s) => op.seamKeys?.includes(s.id))) {
      const sides = seamChains(seam);
      const a = sides.find((ss) => ss.every((s) => lining.has(s.pieceId)));
      const b = sides.find((ss) => ss.every((s) => shell.has(s.pieceId)));
      if (!a || !b) continue;
      joins.set(seam.id, op.operationNumber);
      const targets = new Set(b.map((p) => p.pieceId).filter((id) => mounts.has(id)));
      const lengths = (ss: readonly ShirtSide[]) => {
        const total = new Map<string, number>();
        for (const part of ss)
          total.set(
            part.pieceId,
            (total.get(part.pieceId) ?? 0) +
              (pathOf(part.fitSewingSamples ?? part.samples, false)?.total ?? part.lengthMm),
          );
        return total;
      };
      const outer = lengths(b);
      for (const [id, length] of lengths(a)) {
        const peer = links.find((l) => l.id === id && targets.has(l.peer))?.peer;
        const candidates = peer
          ? new Set(
              [...targets].filter(
                (other) => Math.sign(mounts.get(other)!.x) === Math.sign(mounts.get(peer)!.x),
              ),
            )
          : targets;
        if (!candidates.size) continue;
        joinTargets.set(id, candidates);
        const ranked = [...candidates].sort(
          (p, q) => Math.abs(outer.get(p)! - length) - Math.abs(outer.get(q)! - length),
        );
        if (!mounts.has(id)) mounts.set(id, mounts.get(ranked[0]!)!);
      }
    }
  }
  // Transfer the frame within the smallest completed unit. Paired outer
  // and inner panels sharing a cuff can be distinguished by their cut width.
  const width = (p: Panel) => p.cameraMm.maxX - p.cameraMm.minX;
  for (const ids of groups) {
    const frames = [...ids].filter((id) => mounts.has(id));
    if (!frames.length) continue;
    const first = mounts.get(frames[0]!)!;
    if (
      !frames.every((id) => {
        const m = mounts.get(id)!;
        return m.angle === first.angle && m.back === first.back && m.x === first.x;
      })
    )
      continue;
    const choices = new Set(frames.flatMap((id) => [...(joinTargets.get(id) ?? [])]));
    for (const id of ids) {
      if (mounts.has(id)) continue;
      const w = width(pieces.get(id)!);
      const score = (other: string) => Math.abs(width(pieces.get(other)!) - w);
      const peer = [...choices]
        .filter((p) => mounts.get(p)!.angle === first.angle && mounts.get(p)!.x === first.x)
        .sort((a, b) => score(a) - score(b))[0];
      mounts.set(id, peer ? mounts.get(peer)! : first);
    }
  }
  return { mounts, inner, direct, joins };
}
