import type { ShirtSeam, ShirtSide } from './fixture';

export function seamChains(seam: ShirtSeam) {
  return [
    [seam.sideA, ...(seam.sideATail ?? [])],
    [seam.sideB, ...(seam.sideBTail ?? [])],
  ] as const;
}

export type ChainStation = Readonly<{ side: ShirtSide; fraction: number }>;

export function pairSeamChain(seam: ShirtSeam, spacingMm: number) {
  const groups = seamChains(seam);
  const lengths = groups.map((group) => group.reduce((sum, side) => sum + side.lengthMm, 0));
  const chains = groups.map((group, index) => {
    const backward = index === 1 && seam.direction === 'reversed';
    let from = 0;
    return (backward ? [...group].reverse() : group).map((side, ordinal) => {
      const start = from;
      const end = ++ordinal === group.length ? 1 : start + side.lengthMm / lengths[index]!;
      from = end;
      return { side, start, end, reverse: backward !== Boolean(side.walkBackward) };
    });
  });
  const ends = chains.flatMap((chain) => chain.slice(0, -1).map(({ end }) => end));
  const count = Math.ceil(Math.max(...lengths) / spacingMm);
  const ticks = [...ends, ...Array.from({ length: count + 1 }, (_, index) => index / count)]
    .sort((a, b) => a - b)
    .filter((tick, i, all) => i === 0 || tick - all[i - 1]! > 1e-9);
  const station = (chain: (typeof chains)[number], tick: number, before: boolean): ChainStation => {
    const span =
      chain.find(({ end }) => tick < end - 1e-9 || (before && Math.abs(tick - end) < 1e-9)) ??
      chain.at(-1)!;
    const t = Math.max(0, Math.min(1, (tick - span.start) / (span.end - span.start)));
    return { side: span.side, fraction: span.reverse ? 1 - t : t };
  };
  const pairs = ticks.flatMap((progress) =>
    (ends.some((end) => Math.abs(end - progress) < 1e-9) ? [true, false] : [false]).map(
      (before) => ({
        progress,
        a: station(chains[0]!, progress, before),
        b: station(chains[1]!, progress, before),
      }),
    ),
  );
  const sumMetres = (lengths[0]! + lengths[1]!) * 0.001;
  return {
    pairs,
    lengthsM: [lengths[0]! * 0.001, lengths[1]! * 0.001] as const,
    weightsM: pairs.map(({ progress }, i) => {
      const before = pairs[i - 1]?.progress ?? progress;
      const after = pairs[i + 1]?.progress ?? progress;
      return ((after - before) * sumMetres) / 4;
    }),
  };
}
