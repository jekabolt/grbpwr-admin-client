import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtPoint } from './fixture';
import type { ProjectedShirtInterfacing } from './interfacing';
import type { SheetFabric } from './sheet-layers';

// Directional laminate ratios for the three tech card choices.
// The two directions are warp and weft of the panel, in that order.
const bending = { Light: [2.3, 2.09], Medium: [3.7, 2.77], Heavy: [9.1, 7.14] } as const;

const chartMetres = (points: readonly ShirtPoint[]) =>
  points.map(({ x, y }): [number, number] => [x / 1000, y / 1000]);

type Stock = Pick<SheetFabric, 'weightGsm' | 'preset'> & { grainDegrees: number };
type Fuse = Pick<ProjectedShirtInterfacing, 'shape' | 'weight' | 'regions'>;
type Selection = { preset: string; grainDegrees: number };
export function panelCloth(stock?: Stock, fuse?: Fuse, grain?: number, selected?: Selection) {
  const grainDegrees = stock?.grainDegrees ?? selected?.grainDegrees ?? grain;
  const preset = selected?.preset ?? stock?.preset;
  const active = fuse?.weight && fuse.shape?.mode !== 'allowance' && fuse.regions.length;
  if (active && !Number.isFinite(grainDegrees)) throw Error('missing grain direction');
  const factors = active && fuse?.weight ? bending[fuse.weight] : undefined;
  const interfacing =
    factors && fuse
      ? {
          bendWarpMultiplier: factors[0],
          bendWeftMultiplier: factors[1],
          regionsFlatM: fuse.regions.map(({ outer, holes }) => ({
            outer: chartMetres(outer),
            holes: holes.map(chartMetres),
          })),
        }
      : undefined;
  return {
    // A stock code identifies an article. Only a selected solver preset
    // supplies moduli. A measured weight is independent of those moduli.
    selection: preset && grainDegrees !== undefined ? { preset, grainDegrees } : undefined,
    panel: {
      ...(stock ? { arealDensityKgPerM2: stock.weightGsm / 1000 } : {}),
      ...((stock || interfacing || preset) && grainDegrees !== undefined ? { grainDegrees } : {}),
      ...(interfacing ? { interfacing } : {}),
    },
  };
}
export type PanelCloth = ReturnType<typeof panelCloth>['panel'];

// Reusing a mesh must preserve its indices and replace all previous
// material choices. Removing a setting must clear it on a cache hit.
type MeshCloth = Pick<FashionCraftInput, 'panels' | 'options'>;
export function withPatternCloth<T extends MeshCloth>(mesh: T, source: MeshCloth): T {
  const current = new Map(source.panels.map((p) => [p.id, p]));
  const panels = mesh.panels.map((p) => {
    const live = current.get(p.id) ?? (p.sourcePieceId ? current.get(p.sourcePieceId) : undefined);
    if (!live) return p;
    const { grainDegrees, arealDensityKgPerM2, interfacing } = live;
    return { ...p, grainDegrees, arealDensityKgPerM2, interfacing };
  });
  return {
    ...mesh,
    panels,
    options: {
      ...mesh.options,
      panelFabrics: source.options?.panelFabrics,
      drapeFabric: source.options?.drapeFabric,
      interfacingCoverage: source.options?.interfacingCoverage,
    },
  };
}
