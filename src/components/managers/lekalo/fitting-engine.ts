import type { ShirtFittingEngine } from './fashioncraft-fitting';

export type ActiveFittingEngine = Exclude<ShirtFittingEngine, 'seamstress'>;

export function requestedFittingEngine(search: string): ActiveFittingEngine {
  const solver = new URLSearchParams(search).get('solver');
  return solver === 'fashioncraft' || solver === 'browser' || solver === 'gpu' ? solver : 'gpu';
}

type GpuBrowser = Pick<GPU, 'requestAdapter'>;

export async function resolveFittingEngine(
  requested: ActiveFittingEngine,
  gpu: GpuBrowser | undefined = globalThis.navigator?.gpu,
): Promise<ActiveFittingEngine> {
  if (requested !== 'gpu') return requested;
  try {
    const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (adapter) return 'gpu';
  } catch {
    // A blocked or failed adapter request is the same unavailable path as a missing adapter.
  }
  return 'fashioncraft';
}
