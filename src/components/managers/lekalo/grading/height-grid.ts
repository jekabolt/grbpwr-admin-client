import { z } from 'zod';

const cm = z.number().int().positive().max(999);
export const heightGridSchema = z
  .object({
    primary: cm,
    heights: z.array(cm).min(1),
    cells: z.array(z.object({ key: z.string().min(1), size: z.string().min(1), height: cm })),
  })
  .refine(({ primary, heights, cells }) => {
    const keys = new Set(cells.map((c) => c.key));
    return (
      heights.includes(primary) &&
      heights.every((h, i) => !i || heights[i - 1] < h) &&
      keys.size === cells.length &&
      new Set(cells.map((c) => JSON.stringify([c.size, c.height]))).size === cells.length &&
      cells.every((c) => c.height !== primary && heights.includes(c.height) && !keys.has(c.size))
    );
  }, 'Check height order and duplicate combinations.');
export type HeightGrid = z.infer<typeof heightGridSchema>;
export type GridAxis = 'size' | 'height';
type Source = {
  sizes: readonly string[];
  base: string;
  heightGrid?: HeightGrid;
  gridAxis?: GridAxis;
};
export function seriesOf<T extends Source>(model: {
  sheet: T;
  gridAxis?: GridAxis;
}): T & { gridAxis?: GridAxis } {
  return model.gridAxis && model.sheet.heightGrid
    ? { ...model.sheet, gridAxis: model.gridAxis }
    : model.sheet;
}

export function heightSizes(sheet: Source) {
  const extra = new Set(sheet.heightGrid?.cells.map((c) => c.key));
  return sheet.sizes.filter((key) => !extra.has(key));
}

// Do not infer the meaning of underscores, numbers or other imported names.
export function gridPosition(grid: HeightGrid, key: string) {
  return grid.cells.find((c) => c.key === key) ?? { key, size: key, height: grid.primary };
}
export function gridKey(grid: HeightGrid, size: string, height: number) {
  return height === grid.primary
    ? size
    : grid.cells.find((c) => c.size === size && c.height === height)?.key;
}
export function gridLabel(sheet: Pick<Source, 'heightGrid'>, key: string) {
  if (!sheet.heightGrid) return key;
  const pos = gridPosition(sheet.heightGrid, key);
  return pos.size + '/' + pos.height;
}
export function samePosition(
  a: Pick<Source, 'heightGrid'>,
  b: Pick<Source, 'heightGrid'>,
  key: string,
) {
  return !!a.heightGrid === !!b.heightGrid && gridLabel(a, key) === gridLabel(b, key);
}

// A row retains empty positions for clipboard offsets, adjacent steps and
// traces. Empty strings can never be real grade tokens in the document.
export function gradeRun(sheet: Source, key: string) {
  const grid = sheet.heightGrid;
  if (!grid)
    return {
      keys: sheet.sizes,
      zero: sheet.sizes.indexOf(sheet.base),
      fixed: '',
      labels: sheet.sizes,
    };
  const base = gridPosition(grid, sheet.base);
  const current = gridPosition(grid, key);
  if (sheet.gridAxis === 'height') {
    const byHeight = new Map(
      grid.cells.filter((c) => c.size === current.size).map((c) => [c.height, c.key]),
    );
    byHeight.set(grid.primary, current.size);
    return {
      keys: grid.heights.map((h) => byHeight.get(h) ?? ''),
      zero: grid.heights.indexOf(base.height),
      fixed: current.size,
      labels: grid.heights.map(String),
    };
  }
  const sizes = heightSizes(sheet);
  const bySize = new Map(
    grid.cells.filter((c) => c.height === current.height).map((c) => [c.size, c.key]),
  );
  return {
    keys: current.height === grid.primary ? sizes : sizes.map((s) => bySize.get(s) ?? ''),
    zero: sizes.indexOf(base.size),
    fixed: String(current.height),
    labels: sizes,
  };
}

// DXF readers strip punctuation or interpret 44_176 as a paired size.
export function heightCode(sheet: Source, size: string, height: number) {
  const prefix = size.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'S';
  const known = new Set(sheet.sizes.map((key) => key.toUpperCase()));
  for (let n = 0; ; ++n) {
    const suffix = 'H' + height + (n ? 'V' + n : '');
    const code = prefix.slice(0, 16 - suffix.length) + suffix;
    if (!known.has(code)) return code;
  }
}
