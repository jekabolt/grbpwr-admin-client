import type { ShirtFixture } from '../fixture';
import type { SizeFitSnapshot, fitShirtSizeForComparison } from '../size-range-fitting';
import type { FitEntry, FitFocus } from './comparison';

export type FitSettings = Parameters<typeof fitShirtSizeForComparison>[3];
export type FitConditions = { mannequin: string; pose: string; fabric: string; closures: string };
export type FitVersion = { pattern: string; conditions: FitConditions };
type Stored = { version: FitVersion; snapshot: SizeFitSnapshot };
export type FitReference = {
  entry: FitEntry;
  cut?: Pick<FitFocus, 'cut' | 'piece'>;
  pattern: string;
  original?: Stored;
};

// The native assembly includes the projected seams, construction, layers,
// fasteners and physical fabric assignments. Exclude the other sizes and
// their edit history, which cannot change this assembly's cloth.
const metadata = new Set([
  'gradeSource',
  'gradingOrigin',
  'chestGradeSource',
  'chestGradeFixtures',
  'importedGrading',
  'importedRuleTable',
  'gradeContours',
  'gradeDimensions',
  'gradedFusingSources',
  'gradeArtwork',
  'sizeOptions',
  'sourceSizeTokens',
]);
const versions = new WeakMap<ShirtFixture, string>();
export function patternVersion(fixture: ShirtFixture) {
  const known = versions.get(fixture);
  if (known) return known;
  const fields = Object.fromEntries(Object.entries(fixture).filter(([key]) => !metadata.has(key)));
  const text = JSON.stringify(fields, (_, value) =>
    value instanceof Map ? { map: [...value] } : value instanceof Set ? { set: [...value] } : value,
  );
  versions.set(fixture, text);
  return text;
}

export function fitConditions(
  mannequin: string,
  pose: string,
  settings: FitSettings,
): FitConditions {
  return {
    mannequin: JSON.stringify([mannequin, settings.useDefaultTorso]),
    pose,
    fabric: JSON.stringify([settings.cotton, settings.materialId]),
    closures: JSON.stringify([settings.buttoned, [...(settings.unfastened ?? [])].sort()]),
  };
}
export function changedConditions(a: FitConditions, b: FitConditions) {
  return (['mannequin', 'pose', 'fabric', 'closures'] as const).filter((k) => a[k] !== b[k]);
}
export function sameFit(a: FitVersion, b: FitVersion) {
  return a.pattern === b.pattern && !changedConditions(a.conditions, b.conditions).length;
}

// Lives only for this open source. Eviction or a retry never replaces a
// reference captured by the constructor.
export class FitHistory {
  private latest: Stored[] = [];
  reference?: FitReference;
  constructor(readonly owner?: ShirtFixture) {}
  pin(entry: FitEntry, focus?: FitFocus, version?: FitVersion) {
    if (entry.issue || entry.fixture.projection.sizeToken !== entry.size) return;
    const pattern = patternVersion(entry.fixture);
    const original = version && version.pattern === pattern ? this.find(version) : undefined;
    this.reference = {
      entry: { size: entry.size, fixture: entry.fixture },
      pattern,
      cut: focus?.cut ? { piece: focus.piece, cut: focus.cut } : undefined,
      original,
    };
  }
  find(version: FitVersion, reference = false) {
    const pinned = this.reference?.original;
    if (reference && pinned && sameFit(pinned.version, version)) return pinned;
    return (
      this.latest.find((s) => sameFit(s.version, version)) ??
      (pinned && sameFit(pinned.version, version) ? pinned : undefined)
    );
  }
  save(version: FitVersion, snapshot: SizeFitSnapshot) {
    const record = { version, snapshot };
    this.latest = [record, ...this.latest.filter((s) => !sameFit(s.version, version))].slice(0, 4);
    const ref = this.reference;
    if (ref && ref.pattern === version.pattern && !ref.original) ref.original = record;
  }
}
export type FitJob = {
  version: FitVersion;
  reference: boolean;
  calculate: (signal: AbortSignal, status: (message: string) => void) => Promise<SizeFitSnapshot>;
  valid: () => boolean;
};
export type FitResult = { status: string; snapshot?: SizeFitSnapshot; error?: string };
export async function runFitJobs(
  history: FitHistory,
  jobs: FitJob[],
  signal: AbortSignal,
  mode: { sequential: boolean; retry: boolean },
  publish: (i: number, result: FitResult) => void,
) {
  const running = new Map<FitVersion, Promise<SizeFitSnapshot>>();
  const run = async (job: FitJob, i: number) => {
    const valid = () => !signal.aborted && job.valid();
    if (!valid()) return;
    const { reference, version } = job;
    const prior = history.find(version, reference)?.snapshot;
    if (prior && (!mode.retry || reference)) {
      publish(i, { status: 'Calculated', snapshot: prior });
      return;
    }
    const progress = (status: string) => {
      if (valid()) publish(i, { status, snapshot: prior });
    };
    progress('Preparing fitting…');
    try {
      const same = [...running].find(([key]) => sameFit(key, version));
      const request = same?.[1] ?? job.calculate(signal, progress);
      running.set(version, request);
      const snapshot = await request;
      if (!valid()) return;
      history.save(version, snapshot);
      publish(i, { status: 'Calculated', snapshot });
    } catch (error) {
      if (valid())
        publish(i, {
          status: 'Fitting stopped',
          snapshot: prior,
          error: error instanceof Error ? error.message : String(error),
        });
    }
  };
  if (mode.sequential) {
    for (const [i, job] of jobs.entries()) await run(job, i);
  } else await Promise.all(jobs.map(run));
}
