import type { DollReport } from 'lib/doll/types';
import { DollWorkerClient } from 'lib/doll/worker/client';
import type { PomReport } from 'lib/pom/types';
import { create } from 'zustand';

export type DollSolve = {
  key: string;
  size: string;
  lining: boolean;
  status: 'solving' | 'done' | 'error';
  report?: DollReport;
  /** The column's still (object URL of the worker's PNG). */
  thumbUrl?: string;
  error?: string;
  /** ms from the request to the first frame on screen data (mesh + first positions). */
  firstFrameMs?: number;
  /** ms from the request to the report. */
  doneMs?: number;
  graphMs?: number;
};

export type PomRead = {
  key: string;
  status: 'reading' | 'done' | 'error';
  report?: PomReport;
  error?: string;
  ms?: number;
};

// The standalone assembly probe still reads its old store shape. No preview is created.
type DollState = {
  solves: Record<string, DollSolve>;
  poms: Record<string, PomRead>;
  live: null;
  hoverPom: null;
  open: false;
};

export const useDollStore = create<DollState>(() => ({
  solves: {},
  poms: {},
  live: null,
  hoverPom: null,
  open: false,
}));

let pomClient: DollWorkerClient | null = null;
const ms = () => performance.now();

export type PomRequest = Parameters<DollWorkerClient['measure']>[0];

/** Read the POM values of every size for `key` unless read or reading. */
export function requestPoms(key: string, input: PomRequest): void {
  const have = useDollStore.getState().poms[key];
  if (have && have.status !== 'error') return;
  pomClient ??= new DollWorkerClient();
  const t0 = ms();
  useDollStore.setState((st) => {
    // The last few reads only: a card read is a new key, and each holds every size's POMs.
    const poms = { ...st.poms, [key]: { key, status: 'reading' as const } };
    const keys = Object.keys(poms);
    for (const k of keys.slice(0, Math.max(0, keys.length - 3))) delete poms[k];
    return { poms };
  });
  pomClient
    .measure(input)
    .then((report) =>
      useDollStore.setState((st) =>
        st.poms[key]
          ? { poms: { ...st.poms, [key]: { key, status: 'done', report, ms: ms() - t0 } } }
          : {},
      ),
    )
    .catch((e: Error) => {
      if (e.message === 'cancelled') return;
      useDollStore.setState((st) => ({
        poms: { ...st.poms, [key]: { key, status: 'error', error: e.message } },
      }));
    });
}

export function resetPatternMeasurements() {
  pomClient?.terminate();
  pomClient = null;
  useDollStore.setState({ poms: {} });
}
