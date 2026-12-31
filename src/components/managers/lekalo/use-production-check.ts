import { useEffect, useMemo, useReducer, useState } from 'react';
import { type CardDxfInput, verifyCardDxf } from './export-pattern';
import { onWorkerNavigation } from './worker-navigation';
import {
  checkProduction,
  type CheckedDxf,
  type ProductionOptions,
  type ProductionResult,
} from './production-check';
import { ProductionError, type ProductionIssue } from './production-issue';
import type { ShirtFixture } from './fixture';
import type { ShirtDxfSource } from './export-project';

// A superseded check is discarded, including any errors and download bytes.
// Never send the DXF source, the project or session credentials to a worker.
function background(input: CardDxfInput, signal: AbortSignal): Promise<CheckedDxf> {
  if (typeof Worker === 'undefined') return verifyCardDxf(input);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./production-check.worker.ts', import.meta.url), {
      type: 'module',
    });
    const stop = () => {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    const cancel = () => {
      stop();
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({
      data,
    }: MessageEvent<{ output: CheckedDxf } | { issue: ProductionIssue }>) => {
      stop();
      if ('issue' in data) reject(new ProductionError(data.issue));
      else resolve(data.output);
    };
    worker.onerror = worker.onmessageerror = () => {
      stop();
      reject(Error('The DXF check was interrupted. Check again.'));
    };
    try {
      worker.postMessage(input);
    } catch (error) {
      stop();
      reject(error);
    }
  });
}

export function useProductionCheck(
  fixture: ShirtFixture,
  source: ShirtDxfSource | undefined,
  enabled: boolean,
  options?: ProductionOptions,
  assertLoaded?: () => void,
) {
  const [revision, retry] = useReducer((v) => v + 1, 0);
  const request = useMemo(
    () => ({ fixture, source, options, enabled, revision, assertLoaded }),
    [fixture, source, options, enabled, revision, assertLoaded],
  );
  const [last, store] = useState<{ request: typeof request; result: ProductionResult }>();
  useEffect(() => {
    if (!enabled || !source || !fixture.pieces.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    let validate: (() => void) | undefined;
    const recheck = () => {
      if (!validate) return;
      try {
        validate();
      } catch {
        validate = undefined;
        retry();
      }
    };
    const stop = () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    const stopListening = onWorkerNavigation(stop, () => {
      if (!signal.aborted) return;
      stopListening();
      retry();
    });
    const timer = window.setTimeout(async () => {
      try {
        assertLoaded?.();
      } catch (e) {
        stopListening();
        store({
          request,
          result: {
            status: 'blocked',
            issue: { code: 'file', detail: e instanceof Error ? e.message : 'Reopen the drawing.' },
          },
        });
        return;
      }
      const result = await checkProduction(
        fixture,
        source,
        options,
        (input) => background(input, signal),
        signal,
      );
      if (signal.aborted) return;
      stopListening();
      validate = () => {
        assertLoaded?.();
        result.assertCurrent?.();
      };
      try {
        validate();
      } catch {
        retry();
        return;
      }
      // Re-read the same stamps again on download, even before a queued
      // storage event reaches this tab.
      store({ request, result: { ...result, assertCurrent: validate } });
    }, 500);
    window.addEventListener('storage', recheck);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      stopListening();
      stop();
      window.removeEventListener('storage', recheck);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [request]);
  const result = last?.request === request ? last.result : undefined;
  return { result, retry };
}
