import type { ShirtColorways } from './colorways';

// Used by the DXF worker, which must not import the colorway picker or its styles.
export function activeColorway(state: ShirtColorways) {
  return state.choices.find(({ id }) => id === state.current) ?? state.choices[0]!;
}
