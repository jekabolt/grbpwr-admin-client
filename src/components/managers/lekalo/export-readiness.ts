import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { MeasurementSurfaceAcceptedClothV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { fastenerCheck } from './button-row-layout';
import { effectiveShirtFasteners } from './fasteners';
import { canExportShirtGlb } from './export-glb';
import { shirtPatternWriteJob } from './export-pattern';
import { canArchiveShirtProjectPng, type ShirtDxfSource, type ShirtProjectState } from './export-project';
import type { TechPackSection } from './export-tech-pack';
import { finishingIssues, type FinishIssue } from './finishing-review';
import type { ShirtFixture } from './fixture';
import { shirtInterfacingSheets } from './interfacing';
import { markPath } from './pattern-marks';
import { seamLengthDiagnostics, hasNotchWarning } from './seam-length-check';
import type { ShirtClothFrame } from './simulation';
import { techPackFlats } from './tech-flats';
import { shirtTechPackData } from './tech-pack-data';
import { assertNativeMarks, misplacedMarks } from './native-marks';
import { assertPatternLayers } from './outline-quality';

export type ShirtExportOutput = 'tech-pack' | 'images' | 'pattern-dxf' | 'pattern-image' |
  'source-dxf' | 'graded-cuts' | 'interfacing' | 'artwork' | 'project' | 'glb';

export type ShirtExportTarget =
  | { kind: 'production'; pieceId?:string;mark?:string;index?:number }
  | { kind: 'pattern'; pieceId?: string }
  | { kind: 'grade'; pieceId: string; size: string; point?: string }
  | { kind: 'notch'; pieceId: string; id: string }
  | { kind: 'seam'; issue: FinishIssue }
  | { kind: 'fastener'; id: string; pieceId: string }
  | { kind: 'fitting' }
  | { kind: 'sewing' }
  | { kind: 'pattern-measure' }
  | { kind: 'measurement'; id?: string }
  | { kind: 'library'; section: 'print' | 'fabric'; pieceId?: string };

export type ShirtExportCheck = Readonly<{
  id: string;
  state: 'pass' | 'review' | 'required';
  label: string;
  target?: ShirtExportTarget;
}>;

export async function shirtProjectImageChecks(
  artwork: ShirtProjectState['artwork'],
  previewPng: ShirtProjectState['previewPng'],
): Promise<ShirtExportCheck[]> {
  const artworkIssues = Array.from(artwork ?? [], async ([pieceId, image]): Promise<ShirtExportCheck | undefined> =>
    await canArchiveShirtProjectPng(image.bytes).catch(() => false) ? undefined : {
      id: 'project-print:' + pieceId,
      state: 'required',
      label: 'Replace ' + image.fileName + ' with a complete PNG file.',
      target: { kind: 'library', section: 'print', pieceId },
    },
  );
  const issues = await Promise.all(artworkIssues);
  if (previewPng && !await canArchiveShirtProjectPng(previewPng).catch(() => false))
    issues.push({ id: 'project-preview', state: 'required', label: 'Replace the preview with a complete PNG file.' });
  return issues.filter((issue): issue is ShirtExportCheck => issue !== undefined);
}

type Inputs = Readonly<{
  fixture: ShirtFixture;
  source?: ShirtDxfSource;
  project?: ShirtProjectState;
  acceptedCloth?: MeasurementSurfaceAcceptedClothV1;
  flatFitting?: ShirtClothFrame;
  fittingRunning?: boolean;
  hasSewing: boolean;
  canCapture: boolean;
  sections: readonly TechPackSection[];
  patternArtwork: boolean;
  patternMeasurements: boolean;
}>;

export function shirtExportChecks(output: ShirtExportOutput, input: Inputs): ShirtExportCheck[] {
  const { fixture, source, project } = input;
  const checks: ShirtExportCheck[] = [];
  const count = fixture.tableProjection.pieces.length;
  const pattern = { kind: 'pattern' } as const;
  const fitting = { kind: 'fitting' } as const;
  const print = { kind: 'library', section: 'print' } as const;
  const size = fixture.projection.sizeToken;
  const sourceSize = source?.bytes instanceof Blob ? source.bytes.size : source?.bytes.byteLength;
  const add = (id: string, state: ShirtExportCheck['state'], label: string, target?: ShirtExportTarget) =>
    checks.push({ id, state, label, target });

  if (output === 'glb') {
    if (input.fittingRunning) add('fitting', 'required', 'Wait for fitting to finish.', fitting);
    else if (canExportShirtGlb(input.acceptedCloth)) {
      add('fitting', 'pass', 'Current fitting has exportable cloth geometry.');
    } else if (!count) {
      add('pieces', 'required', 'Add a pattern piece before fitting.', pattern);
    } else if (!input.hasSewing) {
      add('sewing', 'required', 'Add a seam for fitting.', { kind: 'sewing' });
    } else {
      add('fitting', 'required', 'Run a fitting for 3D export.', fitting);
    }
    return checks;
  }
  if (output === 'images') {
    if (!input.canCapture)
      add('view', 'required', 'Open 3D for images.', fitting);
    else if (!count)
      add('pieces', 'required', 'Add a piece for images.', pattern);
    else if (input.fittingRunning)
      add('fitting', 'review', 'Fitting in progress. Images show this frame.', fitting);
    else if (!canExportShirtGlb(input.acceptedCloth))
      add('fitting', 'review', 'Pieces are unsewn. Run a fitting first for a sewn view.', fitting);
    else add('view', 'pass', 'Images will show the current fitted garment.');
    return checks;
  }
  if (output === 'artwork') {
    if (project?.artwork?.size) add('artwork', 'pass', 'The attached print is available as its original image.');
    else add('artwork', 'required', 'Add a print to a piece.', print);
    return checks;
  }
  if (output === 'graded-cuts') {
    if (!source || !count) add('pieces', 'required', 'Load a graded pattern to export the cuts.', pattern);
    add('cut-only', 'review', 'Cut outlines only. Sewing lines, notches, drills, internal marks and grainlines are omitted.');
    add('no-rule-table', 'review', 'No editable rules or artwork. Use Project → Shirt project to keep local edits.');
    return checks;
  }
  if (output === 'project' || output === 'source-dxf') {
    const hasUploadedSource = source?.uploadedBytes === undefined ||
      (source.uploadedBytes instanceof Blob ? source.uploadedBytes.size : source.uploadedBytes.byteLength) > 0;
    if (sourceSize && hasUploadedSource) add('source', 'pass', 'The source DXF is available.');
    else add('source', 'required', 'Load the original pattern.', pattern);
    if (output === 'project') {
      if (!project || (!count && !project.draftSheets?.length))
        add('project', 'required', 'Add a pattern piece or a draft sheet.', pattern);
      else add('project', 'pass', 'Editable pieces, marks and settings will be saved in the project.');
    }
    return checks;
  }

  if (output === 'tech-pack') {
    if (!project) {
      add('project', 'required', 'Open a shirt project to build a tech pack.', pattern);
      return checks;
    }
    const { sections } = input;
    if (!sections.length) {
      add('sections', 'required', 'Select at least one PDF section.');
      return checks;
    }
    add('sections', 'pass', sections.length === 1 ? 'One PDF section selected.' : sections.length + ' PDF sections selected.');
    const data = shirtTechPackData(fixture, project, 'mm');
    let hasContent = sections.includes('Overview');
    if (sections.includes('Flats')) {
      if (techPackFlats(fixture, project, input.flatFitting)) {
        add('flats', 'pass', 'Front and back flats are available.');
        hasContent = true;
      } else {
        add('flats', 'review', 'No front and back flats are available for this assembly.', count ? fitting : pattern);
      }
    }
    if (sections.includes('Sample Measurements') || sections.includes('Size Chart') || sections.includes('Bill of Materials')) {
      if (sections.includes('Sample Measurements')) {
        const poms = data.poms.filter(({ pom }) => !pom.excluded);
        hasContent ||= Boolean(project.mannequin?.measurements.some(({ valueMm }) => valueMm !== undefined) ||
          data.measurements.length || poms.some(({ values }) => values.some((value) => value !== undefined)));
        if (!poms.length && !data.measurements.length)
          add('measurements', 'review', 'Sample Measurements has no garment measurements.', { kind: 'measurement' });
        else {
          const pending = poms.filter(({ values }) => values.some((value) => value === undefined));
          if (!pending.length) add('measurements', 'pass', 'The selected garment measurements have values.');
          for (const { pom, values } of pending) {
            const sizes = data.pomGrades.filter((_, index) => values[index] === undefined);
            add('pom:' + pom.id, 'review', pom.code + ' ' + pom.name + ' is missing a value for ' +
              (sizes.length ? sizes.join(', ') : 'one or more sizes') + '.', { kind: 'measurement', id: pom.id });
          }
        }
      }
      if (sections.includes('Size Chart')) {
        hasContent ||= data.gradeRows.some(({ values }) => values.some((value) => value !== '—'));
        const missing = data.gradeRows.find(({ values }) => values.some((value) => value === '—'));
        if (missing) add('size-chart', 'review', 'Size Chart has missing dimensions for ' + missing.name + '.',
          { kind: 'pattern', pieceId: missing.pieceId });
        else if (!data.gradeRows.length) add('size-chart', 'review', 'Size Chart has no pattern pieces.', pattern);
        else add('size-chart', 'pass', 'Pattern dimensions are available for the exported size chart.');
      }
      if (sections.includes('Bill of Materials')) {
        hasContent ||= Boolean(data.fabricName || data.trimMaterials.length || data.zippers.length || data.interfacings.length);
        if (data.fabricName) add('fabric', 'pass', 'The bill of materials has a main fabric.');
        else add('fabric', 'review', 'Choose the main fabric for the bill of materials.', { kind: 'library', section: 'fabric' });
      }
    }
    if (sections.includes('Construction Callouts')) {
      hasContent ||= Boolean(fixture.seams.length || data.finishRows.length || data.callouts.some(({ excluded }) => !excluded));
      if (!fixture.seams.length && !project.callouts?.some(({ excluded }) => !excluded))
        add('assembly', 'review', 'The Construction section has no seams or callouts.', pattern);
      addConstructionReviews(fixture, add, true);
    }
    if (sections.includes('Artworks')) {
      if (project.artwork?.size) {
        add('artwork', 'pass', 'Attached print information is included.');
        hasContent = true;
      } else {
        add('artwork', 'review', 'The selected Artworks section has no attached prints.', print);
      }
    }
    if (!hasContent) add('empty-pdf', 'required', 'Add content or select another section before downloading.');
    return checks;
  }

  if (!count || !sourceSize || !source) {
    add('pieces', 'required', 'Load or draw a pattern piece before exporting.', pattern);
    return checks;
  }
  add('size', 'pass', count + (count === 1 ? ' piece' : ' pieces') + ' · size ' + size + ' · mm');
  if (output === 'interfacing') {
    const sheets = shirtInterfacingSheets(fixture);
    if (sheets.length)
      add('interfacing', 'pass', 'Interfacing DXF outlines are available.');
    else add('interfacing', 'required', 'Add or correct an interfacing area to export its pattern.', pattern);
    return checks;
  }
  if (output === 'pattern-image') {
    if (input.patternArtwork && !project?.artwork?.size)
      add('artwork', 'review', 'No surface designs are attached for the image overlay.', print);
    if (input.patternMeasurements && !project?.patternMarks?.some(({ mode }) => mode.startsWith('measure-')))
      add('measurements', 'review', 'No 2D measurement marks are available for this image.', { kind: 'pattern-measure' });
    return checks;
  }

  for (const mark of fixture.authoredPatternMarks ?? []) {
    if (!mark.notchDistance || markPath(fixture, mark).length) continue;
    add('notch:' + mark.id, 'required', 'Review the fixed notch on ' +
      (fixture.pieceDisplayNames.get(mark.pieceId) ?? mark.pieceId) + '.',
      { kind: 'notch', pieceId: mark.pieceId, id: mark.id });
  }
  try {
    const job = shirtPatternWriteJob(fixture, source);
    let invalid = false;
    for (const { identity, displayName, sizes } of job.pieces) {
      const cut = sizes[0]?.cut;
      try {
        assertPatternLayers(cut ?? [], sizes[0]?.seam);
        if(sizes[0])assertNativeMarks(sizes[0]);
      } catch (reason) {
        invalid = true;
        const mark=sizes[0]&&misplacedMarks(sizes[0])[0];
        add('outline:' + identity, 'required', displayName + ' · ' + (reason instanceof Error ? reason.message : 'Review the outline.'),
          mark?{kind:'production',pieceId:identity,mark:mark.key,index:mark.index}:{ kind: 'pattern', pieceId: identity });
      }
    }
    if (!invalid) add('outlines', 'pass', 'The export cut outlines are closed and do not cross themselves.');
  } catch (reason) {
    add('outlines', 'required', reason instanceof Error ? reason.message : 'The pattern export could not be prepared.', pattern);
  }
  const missingGrain = fixture.tableProjection.pieces.find(({ pieceId, pieceLineKey }) => {
    const key = patternImportDxfPhaseECadTablePieceKeyV1(pieceId, pieceLineKey);
    return !fixture.pieceFeatures.get(key)?.grain;
  });
  if (missingGrain) add('grain', 'review', 'No grainline on ' +
    (fixture.pieceDisplayNames.get(missingGrain.pieceId) ?? missingGrain.pieceId) + '.',
    { kind: 'pattern', pieceId: missingGrain.pieceId });
  addConstructionReviews(fixture, add, false);
  return checks;
}

function addConstructionReviews(
  fixture: ShirtFixture,
  add: (id: string, state: ShirtExportCheck['state'], label: string, target?: ShirtExportTarget) => void,
  showMissingFinish: boolean,
) {
  const issues = finishingIssues(fixture);
  const note = issues.find(({ id }) => id.startsWith('finish:'));
  if (showMissingFinish && note) {
    const count = issues.filter(({ id }) => id.startsWith('finish:')).length;
    add('finish', 'review', count === 1 ? 'One seam has no finish specified.' : count + ' seams have no finish specified.',
      { kind: 'seam', issue: note });
  }
  for (const issue of issues) {
    if (issue.id.startsWith('zip:') || issue.id.startsWith('trim:'))
      add(issue.id, 'review', issue.title + ' · ' + issue.action, { kind: 'seam', issue });
  }
  const { measured, unverifiedPieceIds } = seamLengthDiagnostics(fixture);
  for (const entry of measured) {
    const { seam, differenceMm } = entry;
    const notchIssue = hasNotchWarning(entry, 'mm', 3);
    if (notchIssue || Math.abs(differenceMm) > 3) {
      const issue = { id: 'length:' + seam.id, title: seam.name,
        action: notchIssue ? 'Review the notch sections' : Math.abs(differenceMm).toFixed(1) + ' mm seam difference',
        seamId: seam.id };
      add(issue.id, 'review', issue.title + ' · ' + issue.action, { kind: 'seam', issue });
    }
  }
  if (unverifiedPieceIds.length)
    add('stitch-outline', 'review', 'A sewing contour needs verification.',
      { kind: 'pattern', pieceId: unverifiedPieceIds[0] });
  for (const fastener of effectiveShirtFasteners(fixture)) {
    const check = fastenerCheck(fixture, fastener);
    if (check.holeTooShort || check.aMm <= 0 || check.bMm <= 0) {
      const pieceId = check.holeTooShort || check.bMm <= 0 ? fastener.b.pieceId : fastener.a.pieceId;
      add('fastener:' + fastener.id, 'review', fastener.name + ' · ' +
        (check.holeTooShort ? 'Buttonhole is shorter than its button.' : 'Button or buttonhole reaches the cut edge.'),
        { kind: 'fastener', id: fastener.id, pieceId });
    }
  }
}
