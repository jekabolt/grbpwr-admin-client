import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import type { PatternMark } from './pattern-marks';
import { referenceKey } from './point-line-binding';

export const pairSchema = z.strictObject({
  group: z.string().min(1).max(128),
  slot: z.number().int().min(0).max(255),
  kind: z.enum(['placket', 'balance']),
});
export type StationPair = z.infer<typeof pairSchema>;
type Marks = readonly PatternMark[];

export function pairStations(a: Marks, b: Marks, kind: StationPair['kind']) {
  if (!a.length || a.length !== b.length) throw Error('Both sides need the same number of marks.');
  const group = uuid();
  const tag = (m: PatternMark, slot: number) => ({ ...m, stationPair: { kind, group, slot } });
  return [...a.map(tag), ...b.map(tag)];
}

export function unlinkGroup(marks: Marks, group: string) {
  return marks
    .filter((m) => m.stationPair?.group === group)
    .map((m) => ({ ...m, stationPair: undefined }));
}

// A pair shares one distance, not two mutually recursive geometric bindings.
// Each side resolves that distance on its own oriented reference path.
// Changing the origin is a deliberate operation on one side of the pair.
// In a button row every slot on that piece shares the same oriented axis.
export type PairOrigins = { group: string; ends: ReadonlyMap<string, boolean> };

function orientStations(marks: Marks, origins: PairOrigins): Marks {
  const found = new Set<string>();
  const next = marks.map((mark) => {
    if (mark.stationPair?.group !== origins.group) return mark;
    const end = origins.ends.get(mark.pieceId);
    if (end === undefined) return mark;
    found.add(mark.pieceId);
    const binding = mark.pointBindings?.[0];
    if (!binding || !!binding.fromEnd === end) return mark;
    return {
      ...mark,
      pointBindings: [{ ...binding, fromEnd: end ? (true as const) : undefined }],
    };
  });
  if (found.size !== origins.ends.size) throw Error('The pair changed. Select the marks again.');
  return next;
}

// A pair shares one distance, not two mutually recursive geometric bindings.
// Each side resolves that distance on its own oriented reference path.
export function syncStations(before: Marks, changes: Marks, origins?: PairOrigins): Marks {
  const next = origins ? orientStations(changes, origins) : changes;
  if (!before.some((m) => m.stationPair) && !next.some((m) => m.stationPair)) return next;
  const old = new Map(before.map((m) => [m.id, m]));
  const byId = new Map(next.map((m) => [m.id, m]));
  if (byId.size !== next.length) throw Error('Each matched mark needs a unique identifier.');
  const groups = new Map<string, Map<number, PatternMark[]>>();
  for (const m of before) {
    const pair = m.stationPair;
    if (!pair) continue;
    const candidate = byId.get(m.id);
    if (!candidate) throw Error('Disconnect the matched marks before removing them.');
    if (!candidate.stationPair) continue;
    const prev = m.pointBindings?.[0],
      now = candidate.pointBindings?.[0];
    if (
      !prev ||
      !now ||
      referenceKey(prev.reference) !== referenceKey(now.reference) ||
      pair.group !== candidate.stationPair.group ||
      pair.slot !== candidate.stationPair.slot ||
      pair.kind !== candidate.stationPair.kind ||
      m.pieceId !== candidate.pieceId ||
      (!!prev.fromEnd !== !!now.fromEnd &&
        (origins?.group !== pair.group || origins.ends.get(m.pieceId) !== !!now.fromEnd))
    )
      throw Error('Disconnect before changing a paired reference or its direction.');
  }
  for (const m of next) {
    const p = m.stationPair;
    if (!p) continue;
    const link = m.pointBindings?.[0];
    if (
      !pairSchema.safeParse(p).success ||
      m.mode !== 'drill' ||
      m.points.length !== 1 ||
      m.pointBindings?.length !== 1 ||
      !link ||
      link.index !== 0 ||
      link.station.unit !== 'mm' ||
      link.offsetMm !== 0 ||
      link.level ||
      link.translate
    )
      throw Error('Matched marks need a distance along their lines. Disconnect to move freely.');
    const slots = groups.get(p.group) ?? new Map<number, PatternMark[]>();
    slots.set(p.slot, [...(slots.get(p.slot) ?? []), m]);
    groups.set(p.group, slots);
  }
  let changed = false;
  for (const [group, slots] of groups) {
    const seen = new Set<string>();
    let previous = -Infinity;
    for (let i = 0; i < slots.size; i++) {
      const marks = slots.get(i),
        a = marks?.[0],
        b = marks?.[1];
      if (
        !a ||
        !b ||
        marks?.length !== 2 ||
        a.pieceId === b.pieceId ||
        a.stationPair!.kind !== b.stationPair!.kind
      )
        throw Error('A matched pair is incomplete. Disconnect both sides together.');
      for (const m of [a, b]) {
        const link = m.pointBindings![0]!;
        const key = JSON.stringify([
          m.pieceId,
          referenceKey(link.reference),
          !!link.fromEnd,
          m.stationPair!.kind,
        ]);
        if (i && !seen.has(key)) throw Error('Inconsistent paired axes.');
        seen.add(key);
      }
      const x = a.pointBindings![0]!.station.value,
        y = b.pointBindings![0]!.station.value;
      let value = x;
      if (Math.abs(x - y) > 1e-7) {
        const prior = (m: PatternMark) => {
          const prev = old.get(m.id);
          return prev?.stationPair?.group === group
            ? prev.pointBindings?.[0]?.station.value
            : undefined;
        };
        const aChanged = prior(a) !== x,
          bChanged = prior(b) !== y;
        if (aChanged === bChanged) throw Error('Conflicting changes to a matched pair.');
        value = aChanged ? x : y;
        const target = aChanged ? b : a;
        byId.set(target.id, {
          ...target,
          pointBindings: [{ ...target.pointBindings![0]!, station: { unit: 'mm', value } }],
        });
        changed = true;
      }
      if (value - previous < 0.01) throw Error('Matched marks must stay in order.');
      previous = value;
    }
  }
  return changed ? [...byId.values()] : next;
}
