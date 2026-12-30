import type { PieceSizeSpec } from 'lib/pattern-import/types';
import type { GradeArtwork, ShirtFixture } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { readPieceGrading } from './operations';
import { gradeScene } from './view';
import { gradeArtwork } from './layers';
import { markOverlay } from './marks';
import { gradeHardware, pieceFasteners, withHardware } from './hardware';

// A DXF tick conveys cut geometry. A separate stitching station chosen
// during review belongs to the project and cannot be inferred from that tick.
export function reviewedNotchWarnings(
  pieces: readonly import('lib/pattern-import/types').PieceSpec[],
  state?: WorkspacePatternGeometry,
) {
  const sheets = state?.grading?.sheets;
  if (!sheets) return [];
  return pieces.flatMap((piece) => {
    const sheet = sheets.find((s) => s.pieceId === piece.identity);
    return piece.sizes.flatMap(({ sizeToken }) => {
      const reviewed = sheet?.rows
        .find((r) => r.size === sizeToken)
        ?.allowance?.notchOrigins?.filter((n) => n.reviewed).length;
      if (!reviewed) return [];
      return [
        piece.displayName +
          ' · ' +
          sizeToken +
          ' · ' +
          reviewed +
          (reviewed === 1 ? ' notch' : ' notches') +
          ' on the cut. Only the project keeps the confirmed stitching positions.',
      ];
    });
  });
}

// Rebuild from the document, never from the visible sizes or layer filters.
export function exchangeArtwork(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
  id: string,
) {
  const model = readPieceGrading(fixture, state, id);
  if (model.stale.size)
    throw new Error(id + ' · Review matches in ' + [...model.stale].join(', ') + '.');
  const input = gradeArtwork(fixture, id, model.sheet.projectSize ?? model.sheet.base);
  const overlay = markOverlay(gradeScene(model), input);
  if (overlay.errors.size) throw new Error(id + ' · ' + [...overlay.errors.values()][0]);
  const hardware = gradeHardware(model, fixture, pieceFasteners(fixture, id));
  if (hardware.errors.length) throw new Error(id + ' · ' + hardware.errors[0]);
  return withHardware(overlay.artwork, hardware.glyphs);
}

export function exchangeFeatures(
  art?: GradeArtwork,
): Pick<
  PieceSizeSpec,
  'seam' | 'grain' | 'fold' | 'notches' | 'drills' | 'internal' | 'textMarks' | 'pointMarks'
> {
  const f = art?.features;
  const internal = [...(f?.internal ?? [])];
  const removed = new Set<number>();
  const drills = [...(f?.drills ?? [])];
  const operator = { origin: 'operator' as const, ranges: [], confidence: 1 };
  for (const g of art?.hardware ?? []) {
    const match = g.station.match;
    if (g.side === 'a') {
      const point = {
        ...operator,
        kind: 'drill' as const,
        form: 'circle' as const,
        sizeMm: g.diameter,
        at: g.at,
      };
      if (match) drills[match.index] = point;
      else drills.push(point);
    } else {
      if (match) removed.add(match.index);
      internal.push({
        ...operator,
        kind: 'internal',
        pts: [...g.pts],
        closed: false,
        label: 'Buttonhole',
      });
    }
  }
  return {
    seam: art?.sewing ? [...art.sewing] : null,
    grain: f?.grain ?? null,
    fold: f?.fold ?? null,
    notches: [...(f?.notches ?? [])],
    drills: drills.filter((_, i) => !removed.has(i)),
    internal,
    pointMarks: f?.pointMarks,
    textMarks: f?.textMarks,
  };
}
