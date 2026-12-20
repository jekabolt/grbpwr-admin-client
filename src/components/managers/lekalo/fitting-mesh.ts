import { wsLocal } from 'lib/workspace/storage';
// fast | detailed: the screen's own mesh or the dense one (?pack=5k). The URL holds the choice the
// fitting reads; localStorage carries it over a reload that comes without ?pack.
export type ShirtFittingMesh = 'fast' | 'detailed';

const storageKey = 'lekalo:shirt-fitting-mesh';
const densePacks = ['5k', '5k-fitted'];

export function denseFittingMesh() {
  return densePacks.includes(new URLSearchParams(globalThis.location?.search).get('pack') ?? '');
}

export function initialFittingMesh(): ShirtFittingMesh {
  const pack = new URLSearchParams(globalThis.location?.search).get('pack');
  if (pack !== null) return densePacks.includes(pack) ? 'detailed' : 'fast';
  if (wsLocal?.getItem(storageKey) !== 'detailed') return 'fast';
  selectFittingMesh('detailed');
  return 'detailed';
}

export function selectFittingMesh(mesh: ShirtFittingMesh) {
  const url = new URL(window.location.href);
  if (mesh === 'detailed') url.searchParams.set('pack', '5k');
  else url.searchParams.delete('pack');
  window.history.replaceState(window.history.state, '', url);
  try {
    wsLocal.setItem(storageKey, mesh);
  } catch {
    // a private window keeps the choice for this page only
  }
}
