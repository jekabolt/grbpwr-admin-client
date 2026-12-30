import { fitGrainInside } from 'lib/pattern-import/semantics/grain-inside';
import type { ShirtPoint } from '../fixture';
import { staysInside } from './containment';

type Direction = { a: ShirtPoint; b: ShirtPoint };

// A DXF can use the same long arrow on a collar and on its facing. Shorten
// only the drawn symbol. Keep the actual axis for construction and export.
const cache = new WeakMap<readonly ShirtPoint[], WeakMap<Direction, Direction>>();
export function grainSymbol(grain: Direction | null | undefined, cut: readonly ShirtPoint[]) {
  if (!grain) return;
  let symbols = cache.get(cut);
  if (!symbols) {
    symbols = new WeakMap();
    cache.set(cut, symbols);
  }
  const prior = symbols.get(grain);
  if (prior) return prior;
  const { a, b } = grain;
  const span = staysInside(a, b, cut)
    ? undefined
    : fitGrainInside(a, b, [cut], { minMm: 1, tol: 0.05 });
  const result = span ? { a: span[0], b: span[1] } : grain;
  symbols.set(grain, result);
  return result;
}

export function grainHint(symbol: Direction, source?: Direction | null) {
  return {
    label: source && source !== symbol ? 'Original grainline' : 'Grainline',
    points: [symbol.a, symbol.b],
    lengthMm:
      source && source !== symbol
        ? Math.hypot(source.b.x - source.a.x, source.b.y - source.a.y)
        : undefined,
  };
}
