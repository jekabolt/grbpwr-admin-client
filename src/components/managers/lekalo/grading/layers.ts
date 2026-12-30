import type { GradeArtwork, ShirtFixture, ShirtPoint } from '../fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import type { PieceGrading } from './operations';
import { sameGradeOutline } from './document';
import { sourceHardware } from './hardware';

import { layerNames } from './layer-names';
export { layerNames };
export type GradeLayer = (typeof layerNames)[number];
export type LayerMode = 'pick' | 'background' | 'off';
export type Layers = Record<GradeLayer, LayerMode>;
export type Isolation = 'all' | 'piece' | 'pair';
export const gradingLayers: Layers = {
  cut: 'pick',
  sewing: 'background',
  internal: 'off',
  notches: 'pick',
  drills: 'background',
  fasteners: 'background',
  graphics: 'background',
  fusing: 'off',
  grain: 'pick',
  text: 'pick',
  points: 'pick',
  vectors: 'pick',
  lengths: 'off',
  original: 'off',
  previous: 'off',
};
export const layerPresets = {
  clean: {
    ...gradingLayers,
    grain: 'off',
    text: 'off',
    sewing: 'off',
    drills: 'off',
    fasteners: 'off',
    graphics: 'off',
    notches: 'off',
    points: 'off',
    vectors: 'off',
    lengths: 'off',
  },
  grading: gradingLayers,
  check: {
    ...gradingLayers,
    sewing: 'pick',
    lengths: 'pick',
    internal: 'background',
    grain: 'background',
    notches: 'pick',
    drills: 'pick',
    fasteners: 'pick',
    graphics: 'pick',
    fusing: 'background',
    previous: 'background',
  },
} satisfies Record<string, Layers>;
export function cycleLayer(mode: LayerMode): LayerMode {
  return mode === 'pick' ? 'background' : mode === 'background' ? 'off' : 'pick';
}
export function otherHalf(links: readonly { a: string; b: string }[] | undefined, id: string) {
  const pair = links?.find((l) => l.a === id || l.b === id);
  return pair?.a === id ? pair.b : pair?.a;
}

export function gradeArtwork(fixture: ShirtFixture, pieceId: string, base: string) {
  const artwork = new Map(fixture.gradeArtwork?.get(pieceId));
  artwork.set(base, {
    ...sourceHardware(fixture, pieceId, base),
    features: shirtConstructionFeatures(fixture, pieceId),
    darts: fixture.authoredDarts?.filter((d) => d.dart.pieceId === pieceId),
    sewing: shirtStitchingContour(fixture, pieceId),
  });
  return artwork;
}

export function hasArtwork(layer: GradeLayer, art?: GradeArtwork) {
  const f = art?.features;
  switch (layer) {
    case 'sewing':
      return !!art?.sewing?.length;
    case 'internal':
      return !!(f?.internal.length || f?.fold || f?.savedFoldAxes?.length || f?.pointMarks?.length);
    case 'notches':
      return !!f?.notches.length;
    case 'drills':
      return !!f?.drills.length;
    case 'fasteners':
      return !!art?.hardware?.length;
    case 'grain':
      return !!f?.grain;
    case 'text':
      return !!f?.textMarks?.length;
    default:
      return true;
  }
}

// A view-only snapshot of the last contour change. Visibility, locks and
// adding an anchor without moving the contour must not erase the comparison.
export type PriorOutlines = ReadonlyMap<string, readonly ShirtPoint[]>;
export function priorOutlines(
  before: PieceGrading | undefined,
  after: PieceGrading | undefined,
  previous?: PriorOutlines,
): PriorOutlines | undefined {
  if (
    !after ||
    before?.sheet.pieceId !== after.sheet.pieceId ||
    before.sheet.base !== after.sheet.base
  )
    return;
  const changed = new Map<string, readonly ShirtPoint[]>();
  for (const [size, ring] of after.rings) {
    const from = before.rings.get(size)?.outline;
    if (from && !sameGradeOutline(from, ring.outline)) changed.set(size, from);
  }
  return changed.size ? changed : previous;
}
