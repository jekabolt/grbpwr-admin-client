// 6f, 8 Dec: after a mend saved on Check the files are written and checked again; the size says
// in one line what came of it, and every other size whose confirmation the new cut took back says
// so — not silently.

export function mendOutcome(
  size: string,
  placesNow: number,
  confirmedBefore: readonly string[],
  openNow: readonly string[],
): string[] {
  const head =
    placesNow === 0
      ? `size ${size}: the place is gone`
      : `size ${size}: still there — ${placesNow === 1 ? '1 place' : `${placesNow} places`}`;
  const again = confirmedBefore
    .filter((t) => t !== size && openNow.includes(t))
    .map((t) => `size ${t} changed with this mend — asked again`);
  return [head, ...again];
}
