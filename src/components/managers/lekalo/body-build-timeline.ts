import type { BodyBuildState } from './body-build';
import type { BodyZone } from './body-build-slices';

/** Seconds since the build started. A zone that is not measured yet ends at Infinity. */
export type BodyTimeline = Readonly<{
  ends: Readonly<Record<BodyZone, number>>;
  /** The zone being filled now, null once all of them are done. */
  live: BodyZone | null;
  liveSince: number;
  /** When the body took its final pose; the view starts to face it from here. */
  posed: number;
  arrived: number;
}>;

export const BUILD_ORDER: readonly BodyZone[] = ['waist', 'chest', 'legs', 'arms', 'head'];
/** Chest, legs and arms are one step of the build; they close one after another. */
const LIMB_LAG_S = 0.25;

/** The picture gives up when the view has not drawn a computed body for this long. */
export const LOST_S = 10;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => clamp01(x) ** 2 * (3 - 2 * clamp01(x));
export const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export function bodyTimeline(state: BodyBuildState, now: number, still: boolean): BodyTimeline {
  const seconds = (at: number | undefined | null) =>
    at === undefined || at === null ? Infinity : Math.max(0, (at - state.startedAt) / 1000);
  const arrived = seconds(state.shownAt);
  const lag = still ? 0 : LIMB_LAG_S;
  const by = (end: number) => Math.min(end, arrived);
  const waist = by(seconds(state.steps.waist?.at));
  const chest = by(seconds(state.steps.shape?.at));
  const legs = by(chest + lag);
  const arms = by(legs + lag);
  const posed = by(seconds(state.steps.pose?.at));
  const ends = { waist, chest, legs, arms, head: Math.max(posed, arms) };
  const t = seconds(now);
  const at = BUILD_ORDER.findIndex((zone) => t < ends[zone]);
  return {
    ends,
    live: BUILD_ORDER[at] ?? null,
    liveSince: at > 0 ? ends[BUILD_ORDER[at - 1]!] : 0,
    posed,
    arrived,
  };
}

const FLIGHT_S = 0.55;
/** A build shorter than this still shows where the pieces come from. */
const FIRST_FLIGHT_S = 0.25;
/** Flights that the finished body overtakes land within this time. */
const LANDING_S = 0.2;

/** How far a piece is on its way from the board (0) to its place (1). */
export function flightOf(
  zoneEnd: number,
  delay: number,
  t: number,
  arrived: number,
  still: boolean,
) {
  if (still) return t >= zoneEnd ? 1 : 0;
  const at = (time: number) =>
    clamp01((time - Math.max(zoneEnd, FIRST_FLIGHT_S) - delay) / FLIGHT_S);
  if (t < arrived) return at(t);
  const from = at(arrived);
  return Math.max(at(t), from + (1 - from) * clamp01((t - arrived) / LANDING_S));
}

const DELAY_STEP_S = 0.07;
const DELAY_SPAN_S = 0.28;

/** Pieces that wait for the same zone leave one after another, backs first, from the bottom up. */
export function flightDelays(
  pieces: readonly Readonly<{ id: string; zone: BodyZone; behind: boolean; low: number }>[],
): ReadonlyMap<string, number> {
  const delays = new Map<string, number>();
  for (const zone of BUILD_ORDER) {
    const group = pieces
      .filter((piece) => piece.zone === zone)
      .sort((a, b) => Number(b.behind) - Number(a.behind) || a.low - b.low);
    const step = Math.min(DELAY_STEP_S, DELAY_SPAN_S / Math.max(1, group.length - 1));
    group.forEach((piece, i) => delays.set(piece.id, i * step));
  }
  return delays;
}
