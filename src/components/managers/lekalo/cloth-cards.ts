// SI values from the five seed fabric cards (report 07, cloth-solver-codex-2).
// The weft bending value for shirting cotton is an estimate. Keep the
// source precision, including estimates, when preparing the solver input.
export const clothCards = {
  'cotton-elastane': {
    warp: 31357.417223507917,
    weft: 3804.5227718450274,
    shear: 43.25831353237715,
    compression_ratio: 0.15,
    compression_transition: 0.005,
    bend_warp: 0.000022690500000000002,
    bend_weft: 8.825000000000002e-7,
    density: 0.22658,
    thickness: 0.0005200000000000001,
    friction: 0.3,
  },
  linen: {
    warp: 12256.665477924249,
    weft: 3574.097415552177,
    shear: 70.24462568303893,
    compression_ratio: 0.15,
    compression_transition: 0.005,
    bend_warp: 0.0000081575,
    bend_weft: 0.0000015675000000000002,
    density: 0.234,
    thickness: 0.0009,
    friction: 0.1595,
  },
  'shirting-cotton': {
    warp: 17931.88616766847,
    weft: 5599.959800591203,
    shear: 87.94902155258137,
    compression_ratio: 0.15,
    compression_transition: 0.005,
    bend_warp: 0.0000022225,
    bend_weft: 2.1249999999999998e-7,
    density: 0.125,
    thickness: 0.0006,
    friction: 0.1492,
  },
  'suiting-wool': {
    warp: 8029.513494738105,
    weft: 1944.338052558901,
    shear: 33,
    compression_ratio: 0.15,
    compression_transition: 0.005,
    bend_warp: 0.000004725,
    bend_weft: 0.0000010250000000000001,
    density: 0.1618,
    thickness: 0.000439,
    friction: 0.3,
  },
  viscose: {
    warp: 4200,
    weft: 5700,
    shear: 19,
    compression_ratio: 0.15,
    compression_transition: 0.005,
    bend_warp: 5.1068129875e-7,
    bend_weft: 2.5276640374999996e-7,
    density: 0.104,
    thickness: 0.00033,
    friction: 0.3,
  },
} as const;

export function clothCard(preset?: string) {
  const name = preset === 'cotton' ? 'shirting-cotton' : preset;
  if (!name || !Object.prototype.hasOwnProperty.call(clothCards, name)) return undefined;
  return { name, parameters: clothCards[name as keyof typeof clothCards] };
}

type Panel = { id: string; sourcePieceId?: string; arealDensityKgPerM2?: number };
type Options = { drapeFabric?: string; panelFabrics?: Record<string, { preset?: string }> };

function panelFabric(panel: Panel, options?: Options) {
  const fabrics = options?.panelFabrics;
  if (!fabrics) return;
  if (Object.hasOwn(fabrics, panel.id)) return fabrics[panel.id];
  if (panel.sourcePieceId && Object.hasOwn(fabrics, panel.sourcePieceId))
    return fabrics[panel.sourcePieceId];
}

// A measured mass does not determine thickness. When a panel has an
// explicit card, require that card instead of borrowing the base material.
export function panelThicknessMm(
  panel: Panel,
  options: Options | undefined,
  baseThicknessMm: number | undefined,
) {
  const fabric = panelFabric(panel, options);
  if (!fabric) return baseThicknessMm;
  const card = clothCard(fabric.preset);
  return card && card.parameters.thickness * 1000;
}

export function drapePanels(panels: readonly Panel[], options?: Options) {
  let changed = false;
  const weighted = panels.map((panel) => {
    if (panel.arealDensityKgPerM2 !== undefined) return panel;
    const piece = panelFabric(panel, options);
    const card = clothCard(piece ? piece.preset : options?.drapeFabric);
    if (!card) return panel;
    changed = true;
    return { ...panel, arealDensityKgPerM2: card.parameters.density };
  });
  return changed ? weighted : undefined;
}
