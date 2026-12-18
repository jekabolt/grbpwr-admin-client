import { uniqueListedLabels } from '../gate/piece-list';
import { identityProblem, modStage } from '../manifest/identity';
import type { PieceSpec, SeedId } from '../types';
import { readName, type NameReading } from './names';

/** Keep familiar codes for unambiguous dictionary entries. Use a full printed
 * title only when both the list and the drawing independently identify it. */
export function listedNames(
  list: ReadonlyMap<string, string> | undefined,
  seedLabels: Partial<Record<SeedId, string>>,
  isSizeToken: (token: string) => boolean,
) {
  const result = new Map<SeedId, NameReading>();
  if (!list) return result;
  const labels = Object.entries(seedLabels).flatMap(([id, text]) =>
    text ? [{ id: Number(id), text: { text } }] : [],
  );
  const unique = uniqueListedLabels(list, labels);
  const readings = labels
    .filter((l) => unique.has(l.id))
    .map(({ id, text }) => {
      const title = list.get(text.text.trim()[0])!;
      const reading = readName({ texts: [text.text], isSizeToken });
      return {
        id,
        title,
        displayName: text.text,
        key: reading ? [reading.code, ...reading.mods].join('_') : null,
      };
    });
  for (const { id, title, displayName, key } of readings) {
    if (key && !readings.some((other) => other.id !== id && other.key === key)) continue;
    if (!/^[A-Z]+(?:[ -][A-Z]+)*$/.test(title)) continue;
    const code = title.replace(/[ -]/g, '_');
    if (
      code.split('_').some((t) => modStage(t) >= 0 || isSizeToken(t)) ||
      identityProblem(code, { isSizeToken })
    )
      continue;
    if ([...list.values()].filter((t) => t.replace(/[ -]/g, '_') === code).length !== 1) continue;
    result.set(id, {
      code,
      mods: [],
      hand: null,
      displayName,
      nameOrigin: 'text',
      notes: [`Code from matching piece list and printed label “${displayName}”`],
      uni: false,
    });
  }
  return result;
}

/** Compare final identities, including hands. A single front and a mirrored
 * front already have distinct keys. Keep both names in that case. */
export function resolveListedCollisions(
  pieces: Pick<PieceSpec, 'code' | 'identity' | 'seed' | 'pairOf' | 'nameOrigin' | 'displayName'>[],
  candidates: ReadonlyMap<SeedId, NameReading>,
) {
  const conflicts = new Set<SeedId>();
  if (!candidates.size) return conflicts;
  for (const p of pieces) {
    if (!candidates.has(p.seed) || p.nameOrigin !== 'text') continue;
    if (
      pieces.some(
        (q) =>
          q.seed !== p.seed &&
          q.identity === p.identity &&
          q.nameOrigin === 'text' &&
          candidates.has(q.seed),
      )
    )
      conflicts.add(p.seed);
  }
  for (const p of pieces) {
    if (!conflicts.has(p.seed)) continue;
    const name = candidates.get(p.seed)!;
    const rename = (id: string) => name.code + id.slice(p.code.length);
    p.identity = rename(p.identity);
    if (p.pairOf) p.pairOf = rename(p.pairOf);
    p.code = name.code;
  }
  return conflicts;
}
