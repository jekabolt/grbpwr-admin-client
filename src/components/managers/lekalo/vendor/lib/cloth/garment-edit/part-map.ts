import type { Affine } from 'lib/pattern-import/types';
import { ALL_PANELS } from './protocol';
import type { GarmentSeamSnapshot } from './snapshot';

/** Which editor contour a scene panel is meshed from: with seam allowance or without. */
export type EditorContourRole = 'cut-boundary' | 'sewing-boundary';

/** Who wrote the map: the scene builder while building, or a script from the finished scene. */
export type GarmentPartMapSource = 'builder' | 'reconstructed';

const SOURCES: ReadonlySet<string> = new Set<GarmentPartMapSource>(['builder', 'reconstructed']);

/** One scene panel and the editor piece it is cut from (section 4, rule 10). */
export type GarmentPartMapPanel = Readonly<{
  /** Scene panel id: the `panel` of every change. */
  panel: string;
  /** Two panels may share a piece: a mirrored copy (rule 11). */
  pieceId: string;
  pieceLineKey?: string;
  contour: EditorContourRole;
  /** The solver's fabric preset, as `sceneSolverFabric` picks it; never a display label. */
  fabric: string;
  /**
   * Editor piece (metres, y up) → scene layout, with a reflection for a mirrored copy. The fit
   * side places the panel with it (rule 9); the editor side sends outlines in piece coordinates
   * and only checks that this can be inverted.
   */
  placement: Affine;
}>;

/**
 * What the scene builder sends with the scene, so the editor can talk to the fit: one entry per
 * scene panel, and the seams with their two fingerprints (which points are sewn; how they pull).
 * Without it the editor is not connected to the fit.
 */
export type GarmentPartMap = Readonly<{
  /** The garment card's internal key; `garmentKey` adds the size. */
  garment: string;
  /** The editor's size token: a scene, and its map, is built for one size. */
  size: string;
  source: GarmentPartMapSource;
  panels: readonly GarmentPartMapPanel[];
  seams: readonly GarmentSeamSnapshot[];
  darts: readonly string[];
  closures: readonly string[];
}>;

const CONTOURS: ReadonlySet<string> = new Set<EditorContourRole>([
  'cut-boundary',
  'sewing-boundary',
]);

function text(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function invertible(placement: Affine | undefined): boolean {
  if (!placement) return false;
  const { a, b, c, d, e, f } = placement;
  return [a, b, c, d, e, f].every(Number.isFinite) && a * d - b * c !== 0;
}

/** What a scene says about fabric: a preset per panel, and one for the panels it does not name. */
export type SceneFabricOptions = Readonly<{
  panelFabrics?: Readonly<Record<string, Readonly<{ preset: string }>>>;
  drapeFabric?: string;
}>;

/**
 * The fabric the solver drapes a scene panel in: the panel's own preset, otherwise the garment's.
 * The material label a scene panel also carries is for the picture only and is never the answer.
 * Null when the scene names neither, so the map cannot be built.
 */
export function sceneSolverFabric(options: SceneFabricOptions, panel: string): string | null {
  const own = options.panelFabrics?.[panel]?.preset;
  if (text(own)) return own;
  return text(options.drapeFabric) ? options.drapeFabric : null;
}

/** Returns the first problem with a part map, or null when the editor can use it. */
export function partMapProblem(map: GarmentPartMap): string | null {
  if (!text(map.garment)) return 'garment must be a non-empty string';
  if (!text(map.size)) return 'size must be a non-empty string';
  if (!SOURCES.has(map.source)) return 'source must be builder or reconstructed';
  if (map.panels.length === 0) return 'the map has no panels';
  const panels = new Set<string>();
  for (const entry of map.panels) {
    if (!text(entry.panel) || entry.panel === ALL_PANELS)
      return 'panel id must be a non-empty string other than "*"';
    if (panels.has(entry.panel)) return `panel ${entry.panel} appears twice`;
    panels.add(entry.panel);
    if (!text(entry.pieceId)) return `panel ${entry.panel} has no editor piece`;
    if (entry.pieceLineKey !== undefined && !text(entry.pieceLineKey))
      return `panel ${entry.panel} piece line key must be a non-empty string`;
    if (!CONTOURS.has(entry.contour))
      return `panel ${entry.panel} contour must be cut-boundary or sewing-boundary`;
    if (!text(entry.fabric)) return `panel ${entry.panel} has no fabric`;
    if (!invertible(entry.placement)) return `panel ${entry.panel} placement cannot be inverted`;
  }
  const seams = new Set<string>();
  for (const seam of map.seams) {
    if (!text(seam.key)) return 'seam key must be a non-empty string';
    if (seams.has(seam.key)) return `seam ${seam.key} appears twice`;
    seams.add(seam.key);
    for (const value of [seam.stitch, seam.tuning])
      if (value !== undefined && typeof value !== 'string')
        return `seam ${seam.key} fingerprints must be strings`;
  }
  for (const [name, keys] of [
    ['dart', map.darts],
    ['closure', map.closures],
  ] as const) {
    if (!Array.isArray(keys)) return `${name}s must be a list`;
    for (const key of keys) if (!text(key)) return `${name} key must be a non-empty string`;
  }
  return null;
}

/** True when the panel's placement reflects the piece: the mirrored copy. */
export function isMirrored(entry: Pick<GarmentPartMapPanel, 'placement'>): boolean {
  const { a, b, c, d } = entry.placement;
  return a * d - b * c < 0;
}
