import type { ReplayAnswer, RowScope } from '../types';

// Keep every part below the existing manifest value limit. An incomplete group is never applied.
const PER_PART = 64;
export function scopeParts(scope: RowScope, key: string) {
  const count = Math.ceil(scope.paths.length / PER_PART);
  return Array.from({ length: count }, (_, part) => ({
    key,
    part,
    count,
    paths: scope.paths.slice(part * PER_PART, (part + 1) * PER_PART),
  }));
}
export function readScope(
  answers: readonly ReplayAnswer[],
  key: string,
  count: number,
): RowScope | undefined {
  const parts = new Map<number, RowScope['paths']>();
  for (const a of answers) {
    if (a.kind !== 'legend-ranges') continue;
    const v = a.value as unknown as ReturnType<typeof scopeParts>[number] | null;
    if (!v || v.key !== key) continue;
    if (
      !Number.isInteger(v.part) ||
      v.part < 0 ||
      v.part >= count ||
      v.count !== count ||
      parts.has(v.part) ||
      !Array.isArray(v.paths) ||
      !v.paths.length ||
      v.paths.length > PER_PART ||
      !v.paths.every(
        (r) =>
          Array.isArray(r) &&
          r.length === 3 &&
          typeof r[0] === 'string' &&
          /^[a-f0-9]{64}\/\d+\/\d+\/\d+\/[a-f0-9]{64}$/.test(r[0]) &&
          Number.isSafeInteger(r[1]) &&
          Number.isSafeInteger(r[2]) &&
          r[1] >= 0 &&
          r[2] > r[1],
      )
    )
      return;
    parts.set(v.part, v.paths);
  }
  if (!Number.isSafeInteger(count) || count <= 0 || parts.size !== count) return;
  return { v: 1, paths: Array.from({ length: count }, (_, i) => parts.get(i)!).flat() };
}
