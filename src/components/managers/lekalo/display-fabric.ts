import { cottonWeaveChartV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cotton-v1';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import type { ShirtFixture } from './fixture';
import type { SheetLayers } from './sheet-layers';

type Sheets = Pick<ShirtFixture, 'patternSlots' | 'fabricByPiece'> & {
  sheetLayers?: Pick<SheetLayers, 'fabrics'>;
};
type Panel = Readonly<{ preset?: string; grainDegrees?: number }>;

// A purpose can contain multiple articles. Only inherit the global finish
// when the main pieces identify a single article, independent of sheet order.
export function separateStock(fixture: Sheets, source: string) {
  const sheets = fixture.fabricByPiece;
  const stock = sheets?.get(source);
  if (!sheets || !stock) return false;
  const code = stock.stockCode.trim();
  const isMain = (id: string) => (fixture.patternSlots?.get(id) ?? PURPOSE.main) === PURPOSE.main;
  if (!code && !isMain(source)) return true;
  const main = fixture.sheetLayers?.fabrics.get(PURPOSE.main);
  if (main) return main.stockCode.trim() !== code;

  // If the import has no common swatch (e.g. two colors), check the
  // articles themselves. A separate layer needs a positive match.
  let shared = false;
  for (const [id, fabric] of sheets) {
    if (!isMain(id)) continue;
    if (fabric.stockCode.trim() !== code) return true;
    shared = true;
  }
  return !shared;
}

export function displayFabric(
  base: string | undefined,
  panels: Readonly<Record<string, Panel>> | undefined,
  fixture: Sheets & { pieces: readonly { pieceId: string; grainDegrees?: number }[] },
) {
  const grain = new Map(fixture.pieces.map(({ pieceId, grainDegrees }) => [pieceId, grainDegrees]));
  const material = (id: string, source: string) => {
    const assigned =
      panels?.[id]?.preset ??
      panels?.[source]?.preset ??
      fixture.fabricByPiece?.get(source)?.preset;
    const inheritsFabric = assigned === undefined && !separateStock(fixture, source);
    return { fabricPreset: (inheritsFabric ? base : assigned) ?? null, inheritsFabric };
  };
  return {
    hasCotton:
      fixture.pieces.some(({ pieceId }) => material(pieceId, pieceId).fabricPreset === 'cotton') ||
      Object.values(panels ?? {}).some((panel) => panel.preset === 'cotton'),
    cut(id: string, source: string) {
      const angle =
        panels?.[id]?.grainDegrees ??
        panels?.[source]?.grainDegrees ??
        fixture.fabricByPiece?.get(source)?.grainDegrees ??
        grain.get(source);
      return { ...material(id, source), weave: cottonWeaveChartV1(angle) };
    },
  };
}
