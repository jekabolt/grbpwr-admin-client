import type { ShirtFixture, ShirtSeam } from '../fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import { patternImportDxfPhaseECadTablePieceKeyV1 as pieceKey } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { gradeArtwork } from './layers';
import { markOverlay } from './marks';
import { gradeScene } from './view';
import type { PieceGrading } from './operations';
import { sameGradeOutline } from './document';

type Features = NonNullable<ReturnType<typeof shirtConstructionFeatures>>;
const notches = (f: Features | undefined) =>
  (f?.notches ?? []).map((n) => [
    n.at.x,
    n.at.y,
    n.seg[0].x,
    n.seg[0].y,
    n.seg[1].x,
    n.seg[1].y,
    n.depthMm,
    n.seamSourceAt?.x,
    n.seamSourceAt?.y,
    n.authoredGroup?.groupId,
    n.authoredGroup?.index,
    n.markId,
  ]);

// Only the confirmed assembly for this size supplies sewing, section ease,
// neighbouring notches and direction. Replace the matched marks on a copy.
export function reviewNotches(
  source: ShirtFixture,
  saved: ShirtFixture,
  seam: ShirtSeam,
  parts: Map<string, PieceGrading>,
  size: string,
) {
  const updated = new Map(
    [...parts].filter(([, p]) =>
      p.sheet.marks?.some((m) => m.size === size && m.kind === 'notches'),
    ),
  );
  if (!updated.size) return { assembly: saved, operation: seam };
  const pieceFeatures = new Map(saved.pieceFeatures);
  for (const [id, part] of updated) {
    const rules = part.sheet.marks?.filter((m) => m.size === size && m.kind === 'notches');
    if (!rules?.length) continue;
    if (seam.stitchOn === 'cut' || seam.foldPly || seam.foldReflection || seam.proportional) return;
    const piece = saved.pieces.find((p) => p.pieceId === id);
    if (
      !piece ||
      !sameGradeOutline(
        part.rings.get(size)?.outline,
        piece.contours[0].vertices.map((v) => v.pointMm),
      )
    )
      return;
    const input = gradeArtwork(source, id, part.sheet.projectSize ?? part.sheet.base);
    const target = input.get(size);
    const measured = shirtConstructionFeatures(saved, id);
    const sewing = shirtStitchingContour(saved, id);
    if (
      !sameGradeOutline(target?.sewing, sewing) ||
      JSON.stringify(notches(target?.features)) !== JSON.stringify(notches(measured))
    )
      return;
    input.set(size, { ...target, features: measured, sewing });
    const result = markOverlay(gradeScene(part), input, rules);
    const marks = result.artwork.get(size)?.features;
    if (result.errors.size || !marks) return;
    pieceFeatures.set(pieceKey(id, piece.pieceLineKey), {
      ...(measured ?? marks),
      notches: marks.notches,
    });
  }
  const operation = { ...seam, notchPlan: undefined, notchSections: true as const };
  const assembly = {
    ...saved,
    pieceFeatures,
    seams: saved.seams.map((s) => (s.id === seam.id ? operation : s)),
  };
  return { assembly, operation };
}
