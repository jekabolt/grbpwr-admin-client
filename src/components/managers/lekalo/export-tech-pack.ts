import { seamChains } from './seam-chain';
import {
  paperFontData,
  registerPaperFonts,
} from 'components/managers/tech-card/assembly-print/paper-pdf';
import type { ShirtProjectState } from './export-project';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  flatDrawingStyle, flatFinishCenter, flatFinishRadius, flatPaths, flatCaption, flatStitchLegend, flatLayoutUnavailable, techPackFlats,
} from './tech-flats';
import { flatStitchNotation } from './flat-stitch-notation';
import type { ShirtClothFrame } from './simulation';
import { shirtTechPackData } from './tech-pack-data';
import type { PatternImportDxfPhaseEMeasurementUnitV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';

export const techPackSections = [
  'Overview',
  'Flats',
  'Sample Measurements',
  'Size Chart',
  'Bill of Materials',
  'Construction Callouts',
  'Artworks',
] as const;
export type TechPackSection = (typeof techPackSections)[number];

export async function makeShirtTechPack(
  fixture: ShirtFixture,
  project: ShirtProjectState,
  sections: readonly TechPackSection[],
  unit: PatternImportDxfPhaseEMeasurementUnitV1 = 'mm',
  flatOptions: { stitches?: boolean; fitting?: ShirtClothFrame } = {},
) {
  const [{ jsPDF }, fonts] = await Promise.all([import('jspdf'), paperFontData()]);
  const doc = new jsPDF({ compress: true, putOnlyUsedFonts: true });
  const family = registerPaperFonts(doc, fonts);
  doc.setFont(family, 'normal');
  let y = 18;
  function line(text: string, indent = 17) {
    for (const row of doc.splitTextToSize(text, 190 - indent) as string[]) {
      if (y > 278) {
        doc.addPage();
        y = 18;
      }
      doc.text(row, indent, y);
      y += 6;
    }
  }
  function section(title: string, rows: readonly string[]) {
    if (y > 252) {
      doc.addPage();
      y = 18;
    }
    y += 5;
    doc.setFont(family, 'bold');
    line(title);
    doc.setFont(family, 'normal');
    rows.forEach((value) => line(value, 21));
  }
  function drawFlats() {
    const flats = techPackFlats(fixture, project, flatOptions.fitting);
    if (fixture.seams.length && !flats) {
      section('Flats', [flatLayoutUnavailable]);
      return;
    }
    if (!flats) return;
    if (y + 139 > 278) {
      doc.addPage();
      y = 18;
    }
    section('Flats', [flatCaption(flats)]);
    const scale = Math.min(82 / flats.width, 108 / flats.height);
    const top = y + 3;
    const stitches = flatOptions.stitches !== false;
    function drawPath(points: readonly ShirtPoint[], ink: ReturnType<typeof flatDrawingStyle>, left: number, top: number, scale: number) {
      const [first, ...rest] = points;
      doc.setDrawColor(ink.color);
      doc.setLineWidth(Math.max(0.13, ink.width * scale));
      doc.setLineDashPattern(ink.dash?.map((value) => value * scale) ?? [], 0);
      doc.moveTo(left + first!.x * scale, top + first!.y * scale);
      for (const point of rest) doc.lineTo(left + point.x * scale, top + point.y * scale);
      if (ink.width === 0) {
        doc.setFillColor(ink.color);
        doc.fill();
      } else doc.stroke();
    }
    doc.setLineCap('round');
    doc.setLineJoin('round');
    for (const [view, center] of [['front', 59], ['back', 151]] as const) {
      const left = center - flats.width * scale / 2;
      for (const path of flatPaths(flats[view], stitches)) {
        drawPath(path.points, flatDrawingStyle(path, flats.source), left, top, scale);
      }
      if (stitches) for (const mark of flats.finishMarks[view]) {
        const center = flatFinishCenter(mark, flats);
        const x = left + center.x * scale;
        const y = top + center.y * scale;
        drawPath([mark.at, center], { color: '#181818', width: 1.4, dash: undefined }, left, top, scale);
        doc.setFillColor('#ffffff');
        doc.circle(x, y, flatFinishRadius * scale, 'FD');
        doc.setFontSize(Math.max(5, 18 * scale * 72 / 25.4));
        doc.text(String(mark.number), x, y, { align: 'center', baseline: 'middle' });
        doc.setFontSize(10);
      }
      doc.text(view === 'front' ? 'Front' : 'Back', center, top + flats.height * scale + 6, { align: 'center' });
    }
    y = top + flats.height * scale + 12;
    const types = stitches ? flatStitchLegend(flats) : [];
    if (types.length) {
      section('Stitch types', []);
      for (const stitch of types) {
        if (y > 278) {
          doc.addPage();
          y = 18;
        }
        const ink = flatStitchNotation[stitch.kind];
        for (const points of ink.sample) drawPath(points, ink, 21, y - 2.6, 0.23);
        line(stitch.label, 34);
      }
    }
    if (stitches && flats.finishNotes.length)
      section('Seam finishes', flats.finishNotes.map(({ number, seam, finish }) => `${number}. ${seam} · ${finish}`));
    if (flats.back.some(({ construction }) => construction === 'Back pleat'))
      line('Back: knife pleat and folded return');
    if (flats.constructionIssues?.length) section('Construction to review', flats.constructionIssues);
    doc.setLineDashPattern([], 0);
  }
  const data = shirtTechPackData(fixture, project, unit);
  const { size } = data;
  doc.setProperties({ title: `Lekalo shirt - Size ${size}` });
  doc.setFontSize(18);
  line(`Lekalo shirt - Size ${size}`);
  doc.setFontSize(10);
  if (sections.includes('Overview'))
    section('Overview', [
      `${fixture.pieces.length} pattern pieces`,
      `${fixture.seams.length} assembly operations`,
    ]);
  if (sections.includes('Flats')) drawFlats();
  if (sections.includes('Sample Measurements') && project.mannequin)
    section('Sample Measurements', [
      project.mannequin.name,
      ...project.mannequin.measurements.flatMap(({ name, valueMm }) =>
        name && valueMm !== undefined
          ? [
              `${name.replace('BODY_MEASUREMENT_NAME_', '').replaceAll('_', ' ').toLowerCase()}: ${data.length(valueMm)}`,
            ]
          : [],
      ),
    ]);
  if (sections.includes('Size Chart'))
    section(
      'Size Chart',
      data.gradeRows.flatMap((row) =>
        row.values.map((value, index) => `${row.name} · ${fixture.sizeOptions[index]}: ${value}`),
      ),
    );
  if (sections.includes('Bill of Materials'))
    section('Bill of Materials', [
      `Main fabric: ${data.fabricName ?? 'unset'}`,
      `Color: ${data.color ?? 'unset'}`,
      ...(data.fabricWeightGsm ? [`Fabric weight: ${data.fabricWeightGsm} g/m2`] : []),
      ...(data.colorway ? [`Colorway: ${data.colorway}`] : []),
      ...data.waistbands.map(({ label, value }) => label + ' · ' + value),
      ...data.zippers.flatMap(({ name, installation, specification, dimensions, colors, operations }) => [
        ['Zipper', name, installation, specification].join(' · '),
        dimensions + ' · ' + operations,
        colors,
      ]),
      ...data.interfacings.map(({ article, piece, value }) => `${article} · ${piece}: ${value}`),
      ...data.trimMaterials.map(({ label, value }) => `${label}: ${value}`),
    ]);
  if (sections.includes('Construction Callouts'))
    section(
      'Construction Callouts',
      fixture.seams.map((operation) => {
        const { operationNumber, name, pressFlat } = operation;
        const sides = seamChains(operation).map((spans) =>
          spans
            .map(({ pieceId, lengthMm }) => `${data.nameOf(pieceId)} ${lengthMm.toFixed(1)} mm`)
            .join(' + '),
        );
        return `${operationNumber}  ${name}${pressFlat ? ' · Press flat' : ''}  |  ${sides.join(' / ')}`;
      }),
    );
  if (sections.includes('Construction Callouts') && data.finishRows.length)
    section(
      'Finishing',
      data.finishRows.map(({ label, value }) => `${label}: ${value}`),
    );
  if (sections.includes('Construction Callouts') && data.callouts.some((callout) => !callout.excluded))
    section(
      'Pattern callouts',
      data.callouts.flatMap(({ label, value, references, excluded }, index) => excluded ? [] : [
        `${index + 1}. ${label}: ${value}`, ...(references ?? []),
      ]),
    );
  if (sections.includes('Sample Measurements') && data.poms.some(({ pom }) => !pom.excluded))
    section('Points of measure', data.poms.filter(({ pom }) => !pom.excluded).flatMap(({ pom, values }) => [
      `${pom.code} · ${pom.name}${pom.fullRound ? ' · full round' : ''}${pom.qc ? ' · QC' : ''}`,
      values.map((value, index) => `${data.pomGrades[index]} ${value === undefined ? '—' : data.length(value)}`).join(' · '),
      ...(pom.lowerMm !== undefined || pom.upperMm !== undefined
        ? [`Tolerance: ${pom.lowerMm === undefined ? '—' : '−' + data.length(pom.lowerMm)} / ${pom.upperMm === undefined ? '—' : '+' + data.length(pom.upperMm)}`] : []),
      ...(pom.instructions ? [pom.instructions] : []),
    ]));
  if (sections.includes('Sample Measurements') && data.measurements.length)
    section(
      'Garment measurements',
      data.measurements.map(({ label, value }) => `${label}: ${value}`),
    );
  if (sections.includes('Artworks') && data.artworks.length)
    section(
      'Artworks',
      data.artworks.map(
        ({ pieceName, name, dimensions }) =>
          `${pieceName}: ${name}${dimensions ? ` · ${dimensions}` : ''}`,
      ),
    );
  return { blob: doc.output('blob'), fileName: `lekalo-shirt-${size}-tech-pack.pdf` };
}
