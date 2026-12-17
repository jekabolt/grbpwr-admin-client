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
): Promise<Readonly<{ engine: ActiveFittingEngine; status: '' | 'fashioncraft fallback' }>> {
  if (requested !== 'gpu') return { engine: requested, status: '' };
  try {
    const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (adapter) return { engine: 'gpu', status: '' };
  } catch {
    // A blocked or failed adapter request is the same unavailable path as a missing adapter.
  }
  return { engine: 'fashioncraft', status: 'fashioncraft fallback' };
}
