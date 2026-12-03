import type { PrintedDash as Key } from '../../sizes/printed-dash';
import type { Style } from '../../types';

export type Match = { key: Key; error: number; scale: number };
export function period(d: number[]) {
  const values = d.map((v) => (v < 0.02 ? 0 : v));
  while (values.length > 2 && values.at(-1) === 0 && values.at(-2) === 0) values.splice(-2);
  return values;
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function matches(d: number[], keys: Key[]): Match[] {
  const result: Match[] = [];
  for (const key of keys) {
    if (d.length !== key.dash.length) continue;
    const scale = sum(d) / sum(key.dash);
    if (!(scale > 0)) continue;
    let error = Infinity;
    for (let shift = 0; shift < d.length; shift += 2) {
      let worst = 0;
      for (let i = 0; i < d.length; i++) {
        const expected = key.dash[(i + shift) % d.length];
        worst = Math.max(
          worst,
          Math.abs(d[i] - expected * scale) / (scale * Math.max(expected, 0.25)),
        );
      }
      error = Math.min(error, worst);
    }
    result.push({ key, error, scale });
  }
  return result.sort((a, b) => a.error - b.error || a.key.size.localeCompare(b.key.size));
}

/** Match the proportions of the complete dash period, including rotations of
 * the starting dash. Two equally plausible sizes cannot identify a side. */
export function polygonPen(style: Style, keys: Key[]): string | undefined {
  if (!style.dash?.length || style.fill || !style.strokeRgb) return;
  const [best, other] = matches(
    style.dash,
    keys.filter((key) => Math.abs(key.width - style.widthMm) < 0.02),
  ).filter((match) => match.scale > 0.5 && match.scale < 2);
  if (best && best.error < 0.06 && (!other || other.error - best.error > 0.015))
    return best.key.size;
}
