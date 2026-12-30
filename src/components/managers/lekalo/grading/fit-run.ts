import { useEffect, useRef, useState } from 'react';
import { subscribeModelDisplayedTriangleBodyInputInvalidationV1 } from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import { fitShirtSizeForComparison } from '../size-range-fitting';
import { fittingInput, type useFitBodies } from './fit-bodies';
import { fittingHeight, type FitEntry } from './comparison';
import {
  changedConditions,
  fitConditions,
  patternVersion,
  runFitJobs,
  type FitHistory,
  type FitResult,
  type FitSettings,
  type FitVersion,
  type FitJob,
} from './fit-history';

export type FitColumn = FitEntry & { column: string; reference?: boolean };
type Slot = ReturnType<typeof useFitBodies>['slots'][number];
type Shape = NonNullable<ReturnType<typeof fittingInput>>['shape'] & { frameHeightM: number };
type Batch = {
  pair: FitColumn[];
  settings: string;
  versions: FitVersion[];
  shapes: Shape[];
  results: Map<string, FitResult>;
  bodies: Slot['body'][];
};

export function useFitRun(
  pair: FitColumn[],
  history: FitHistory,
  options: FitSettings,
  slots: Slot[],
  bySize: boolean,
  stale: boolean,
  enabled: boolean,
  sequential: boolean,
  running: boolean,
  setRunning: (next: boolean) => void,
) {
  const [batch, setBatch] = useState<Batch>();

  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  const first = slots[0],
    second = bySize ? slots[1] : first;
  const settings = JSON.stringify([
    options,
    first.revision,
    second.revision,
    first.useDefaultTorso,
    second.useDefaultTorso,
  ]);
  const matching =
    batch?.pair === pair &&
    batch.settings === settings &&
    batch.bodies[0] === first.body &&
    batch.bodies[1] === second.body;
  const visible = matching && !stale && !expired ? batch : undefined;
  const results = visible?.results ?? new Map<string, FitResult>();
  const invalid = stale || expired;
  const complete = pair.length === 2 && pair.every((s) => results.get(s.column)?.snapshot);
  const reset = () => {
    current.current?.abort();
    setBatch(undefined);
    setError('');
    setExpired(false);
    setRunning(false);
  };
  const cancel = () => {
    current.current?.abort();
    setRunning(false);
    setError('Calculation stopped');
    setBatch(
      (b) =>
        b && {
          ...b,
          results: new Map(
            [...b.results].flatMap(([k, r]) =>
              r.snapshot ? [[k, { snapshot: r.snapshot, status: 'Calculated' }] as const] : [],
            ),
          ),
        },
    );
  };
  function prepare() {
    const a = fittingInput(first),
      b = bySize ? fittingInput(second) : a;
    if (!a || !b) return;
    const inputs = [a, b];
    const frameHeightM = fittingHeight(inputs.map((s) => s.shape.bodyPositionsM));
    if (!frameHeightM) return;
    const ready = new Map<string, FitResult>();
    const jobs = pair.map(({ fixture, column, reference }, i): FitJob => {
      const input = inputs[i];
      const config = { ...options, useDefaultTorso: input.useDefaultTorso };
      const conditions = fitConditions(input.mannequin, input.pose, config);
      const version = { pattern: patternVersion(fixture), conditions };
      const stored = history.find(version, reference);
      if (stored) ready.set(column, { status: 'Calculated', snapshot: stored.snapshot });
      return {
        version,
        reference: !!reference,
        valid: () => input.body.isCurrent(),
        calculate: (signal, onStatus) =>
          fitShirtSizeForComparison(fixture, input.body, signal, config, onStatus),
      };
    });
    const data: Batch = {
      pair,
      settings,
      bodies: inputs.map((s) => s.body),
      shapes: inputs.map((s) => ({ ...s.shape, frameHeightM })),
      versions: jobs.map((j) => j.version),
      results: ready,
    };
    return { jobs, data };
  }
  // Body ownership is checked on activation and again at calculation time.
  // Never reuse a snapshot solely by its size or the name of the mannequin.
  useEffect(() => {
    reset();
    if (stale || !enabled || !first.body || !second.body) return;
    let active = true;
    const invalidate = () => {
      if (!active) return;
      current.current?.abort();
      setRunning(false);
      setExpired(true);
    };
    const off = [...new Set([first.body, second.body])].map((body) =>
      subscribeModelDisplayedTriangleBodyInputInvalidationV1(body, invalidate),
    );
    const prepared = prepare();
    if (prepared) setBatch(prepared.data);
    else invalidate();
    return () => {
      active = false;
      current.current?.abort();
      off.forEach((stop) => stop?.());
    };
  }, [pair, history, settings, first.body, second.body, stale, enabled, bySize]);
  function start() {
    if (!enabled || stale || running) return;
    const prepared = prepare();
    if (!prepared) {
      setError('Check mannequin and pose before fitting.');
      return;
    }
    current.current?.abort();
    const control = new AbortController();
    current.current = control;
    setError('');
    setExpired(false);
    setRunning(true);
    setBatch(prepared.data);
    void runFitJobs(
      history,
      prepared.jobs,
      control.signal,
      { sequential, retry: complete },
      (i, value) => {
        setBatch((prev) =>
          prev?.versions === prepared.data.versions
            ? { ...prev, results: new Map(prev.results).set(pair[i].column, value) }
            : prev,
        );
      },
    )
      .catch((reason) => {
        if (!control.signal.aborted) setError(String(reason));
      })
      .finally(() => {
        if (!control.signal.aborted) setRunning(false);
      });
  }
  const original = history.reference?.original;
  const changes =
    pair[0]?.reference && original && visible
      ? changedConditions(original.version.conditions, visible.versions[0].conditions)
      : [];
  return {
    source: visible,
    results,
    invalid,
    complete,
    changes,
    error,
    reset,
    cancel,
    start,
    running,
  };
}
