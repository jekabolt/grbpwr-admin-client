import { cutOnFoldZipperGroups, shirtCutOnFold } from './cut-on-fold';
import { buttonFinishDetails, underbuttonLabel } from './button-finishing';
import { effectiveShirtFasteners } from './fasteners';
import {
  formatPatternImportDxfPhaseEMeasurementValueV1,
  type PatternImportDxfPhaseEMeasurementUnitV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import { getShirtArtworkPieces } from './artwork';
import { seamFinishPresets } from './seam-finish';
import { edgeFinishCatalog, type ShirtEdgeFinish } from './edge-finishing';
import { doubledWaistband, waistbandElastic, waistbandMaterial } from './waistband';
import { reinforcementLabel } from './reinforcement';
import { finishMaterialLabel, type FinishMaterial } from './finish-material';

import { lacingRoutes, lacingRungs } from './hardware';
import { labelAttachmentFact } from 'components/managers/tech-card/components/label-attach-stitch';
import { garmentLabelKindName, labelDesignShape } from './garment-label';
import { activeColorway } from './colorways';
import type { ShirtProjectState } from './export-project';
import type { ShirtFixture } from './fixture';
import { markLabel, markPath } from './pattern-marks';
import { shirtSurfaceDistanceMm } from './surface-measurements';
import { patternCallouts } from './callouts';
import { shirtBodyRows } from './pom-body-chart';
import { emptyMeasurementSpec, pomSizes, shirtPomSpecs } from './points-of-measure';
import { zipperInstalledLengthMm, type Zipper } from './zipper';

const articleDetail = (article?: FinishMaterial) =>
  article ? ' · ' + finishMaterialLabel(article) : '';

export function shirtTechPackData(
  fixture: ShirtFixture,
  project: ShirtProjectState,
  unit: PatternImportDxfPhaseEMeasurementUnitV1,
) {
  const size = fixture.projection.sizeToken;
  const measurementSpec = project.measurementSpec ?? emptyMeasurementSpec;
  const bodyRows = shirtBodyRows(project.mannequin?.measurements ?? [], size, measurementSpec.bodyRows);
  const pomGrades = pomSizes(fixture, measurementSpec.extraSizes);
  const sampleSize = measurementSpec.sampleSize && pomGrades.includes(measurementSpec.sampleSize)
    ? measurementSpec.sampleSize : size;
  const poms = (project.pointsOfMeasure ?? []).map((pom) => ({
    pom, values: shirtPomSpecs(fixture, pom, pomGrades, sampleSize, { ...measurementSpec, bodyRows }),
  }));
  const labels = new Map(
    getShirtArtworkPieces(fixture).map(({ pieceId, label }) => [pieceId, label]),
  );
  const nameOf = (pieceId: string) => labels.get(pieceId) ?? pieceId;
  const length = (mm: number) => formatPatternImportDxfPhaseEMeasurementValueV1(mm, unit).formatted;
  const gradeRows = fixture.pieces.map(({ pieceId, cameraMm }) => ({
    pieceId,
    name: nameOf(pieceId),
    values: fixture.sizeOptions.map((token) => {
      const dimension =
        token === size
          ? { widthMm: cameraMm.maxX - cameraMm.minX, heightMm: cameraMm.maxY - cameraMm.minY }
          : fixture.gradeDimensions.get(pieceId)?.get(token);
      return dimension ? `${length(dimension.widthMm)} × ${length(dimension.heightMm)}` : '—';
    }),
  }));
  const marks = (project.patternMarks ?? []).flatMap((mark) => {
    const value = markLabel(mark, markPath(fixture, mark), unit);
    return value ? [{ id: mark.id, label: nameOf(mark.pieceId), value, mode: mark.mode }] : [];
  });
  const measurements = [
    ...marks.flatMap(({ id, label, value, mode }) => {
      const kind =
        mode === 'measure-point'
          ? 'Point'
          : mode === 'measure-line'
            ? 'Line'
            : mode === 'measure-edge'
              ? 'Edge'
              : undefined;
      return kind ? [{ id, label: `${label} · ${kind}`, value }] : [];
    }),
    ...(project.surfaceMeasurements?.map((mark, index) => ({
      id: mark.id,
      label: `3D measurement ${index + 1}`,
      value: length(shirtSurfaceDistanceMm(mark)),
    })) ?? []),
  ];
  const artworks = [...(project.artwork ?? [])].map(([pieceId, graphic]) => {
    const placement = graphic.placement;
    return {
      pieceId,
      pieceName: nameOf(pieceId),
      name: placement?.name ?? graphic.fileName,
      dimensions: placement
        ? `${length(placement.widthMm)} × ${length(placement.heightMm)}`
        : undefined,
    };
  });
  const colorway = project.colorways && activeColorway(project.colorways);
  const article = colorway?.design.catalogFabric;
  const hardware = new Map<string, { name: string; diameterMm: number; count: number }>();
  for (const { name, diameterMm, finish } of effectiveShirtFasteners(fixture)) {
    const spec = [name, ...buttonFinishDetails(finish)].join(' · ');
    const key = spec + ':' + diameterMm;
    const previous = hardware.get(key);
    hardware.set(key, { name: spec, diameterMm, count: (previous?.count ?? 0) + 1 });
    if (finish?.underbutton) {
      const backing = finish.underbutton;
      const name = underbuttonLabel(backing);
      const key = name + ':' + backing.diameterMm + ':' + backing.button + ':' + backing.color;
      hardware.set(key, {
        name,
        diameterMm: backing.diameterMm,
        count: (hardware.get(key)?.count ?? 0) + 1,
      });
    }
  }
  const garmentLabels = (fixture.authoredPatternMarks ?? []).flatMap(
    ({ id, pieceId, garmentLabel }) =>
      garmentLabel
        ? [
            {
              id,
              piece: nameOf(pieceId),
              ...garmentLabel,
              name: garmentLabelKindName(garmentLabel.kind),
              attachment: labelAttachmentFact(labelDesignShape(garmentLabel)).words,
            },
          ]
        : [],
  );
  const laceRows = (fixture.authoredPatternMarks ?? []).flatMap(({ id, lacing }) => {
    if (!lacing) return [];
    try {
      const [a, b] = lacingRoutes(fixture, lacing);
      const cordMm = lacingRungs(lacing).reduce((sum, [i, j]) => {
        const along = Math.hypot(a[i]!.x - a[j]!.x, a[i]!.y - a[j]!.y);
        return sum + Math.hypot(lacing.gapMm, along);
      }, 120);
      return [
        {
          id,
          label: nameOf(lacing.a.pieceId) + ' / ' + nameOf(lacing.b.pieceId),
          style: lacing.style,
          eyelets: lacing.count * 2,
          cord: length(cordMm),
          color: lacing.color,
          article: lacing.article,
        },
      ];
    } catch {
      return [];
    }
  });
  for (const { hardware: item, lacing } of fixture.authoredPatternMarks ?? []) {
    const name = item
      ? [item.kind, item.material, item.color.toLowerCase()].join(' · ') +
        articleDetail(item.article)
      : lacing
        ? 'Eyelet' + articleDetail(lacing.eyeletArticle)
        : undefined;
    const diameterMm = item?.sizeMm ?? lacing?.diameterMm;
    if (!name || !diameterMm) continue;
    const key = name + ':' + diameterMm;
    hardware.set(key, {
      name,
      diameterMm,
      count: (hardware.get(key)?.count ?? 0) + (lacing ? lacing.count * 2 : 1),
    });
  }
  const waistbands = [
    ...new Map(
      (fixture.authoredPatternMarks ?? []).flatMap((mark) =>
        mark.waistband ? [[mark.waistband.id, mark.waistband] as const] : [],
      ),
    ).values(),
  ].map((band) => {
    const spans = (fixture.authoredPatternMarks ?? []).filter(
      ({ waistband }) => waistband?.id === band.id,
    );
    const run = spans.reduce((sum, mark) => {
      const path = markPath(fixture, mark);
      return path.slice(1).reduce((length, to, index) => {
        const from = path[index]!;
        return length + Math.hypot(to.x - from.x, to.y - from.y);
      }, sum + 2);
    }, 0);
    const material = band.article
      ? finishMaterialLabel(band.article)
      : waistbandMaterial(band.kind)?.label;
    const placement = band.position?.replace('_', ' ');
    return {
      id: band.id,
      label: band.kind,
      value:
        (material ? material + ' · ' : '') +
        length(band.widthMm) +
        ' wide' +
        (doubledWaistband(band.kind) ? ' · ' + length(band.widthMm * 2) + ' cut width' : '') +
        (band.knitCutMm !== undefined ? ' · ' + length(band.knitCutMm) + ' cut length' : '') +
        (placement ? ' · ' + placement : '') +
        (band.fabricColor ? ' · ' + band.fabricColor : '') +
        (band.kind === 'Logo elastic' && band.logo?.text
          ? ' · Logo ' + band.logo.text + (band.logo.color ? ' ' + band.logo.color : '')
          : '') +
        (band.stock
          ? ' · elastic ' +
            length(band.stock.workingMm + band.stock.spliceMm) +
            (band.stock.spliceMm ? ' including ' + length(band.stock.spliceMm) + ' join' : '')
          : waistbandElastic(band.kind)
            ? ' · elastic ' + length(run / band.ratio + 20)
            : ''),
    };
  });
  const zipperRoutes = new Map<string, { seam: ShirtFixture['seams'][number]; zipper: Zipper }[]>();
  for (const seam of fixture.seams) {
    if (!seam.zipper) continue;
    const { group } = seam.zipper;
    const run = zipperRoutes.get(group) ?? [];
    run.push({ seam, zipper: seam.zipper });
    zipperRoutes.set(group, run);
  }
  const zipperCopies = cutOnFoldZipperGroups(fixture.seams, shirtCutOnFold(fixture));
  const zippers = Array.from(zipperRoutes, ([id, route]) => {
    route.sort((a, b) => a.zipper.start - b.zipper.start);
    const { zipper } = route[0]!;
    const { settings } = zipper;
    const installedMm = zipperInstalledLengthMm(fixture, route);
    const operations = route.map(({ seam }) => seam.operationNumber);
    const name = [...new Set(route.map(({ seam }) => seam.name))].join(' / ');
    return {
      id,
      name,
      installation: settings.installation,
      specification:
        [
          '#' + settings.size,
          settings.teeth,
          settings.end,
          (zipperCopies.has(id) ? '2 × ' : '') + length(zipper.stockMm) + ' stock',
          length(settings.tapeMm) + ' tape',
          settings.sliderType,
          settings.puller,
        ].join(' · ') + articleDetail(settings.article),
      dimensions:
        length(installedMm) + ' between stops · ' + length(settings.teethMm) + ' teeth width',
      colors: `Tape ${settings.tapeColor} · Teeth ${settings.teethColor} · Hardware ${settings.hardwareColor}`,
      operations: (operations.length > 1 ? 'Operations ' : 'Operation ') + operations.join(' → '),
    };
  });
  return {
    size, sampleSize, poms, pomGrades, bodyRows,
    waistbands,
    zippers,
    nameOf,
    gradeRows,
    finishRows: [
      ...garmentLabels.map(
        ({ id, piece, name, words, widthMm, heightMm, attachment, article }) => ({
          id,
          label: piece,
          value:
            name +
            (words ? ' · ' + words : '') +
            ' · ' +
            length(widthMm) +
            ' × ' +
            length(heightMm) +
            ' · ' +
            attachment +
            articleDetail(article),
        }),
      ),
      ...laceRows.map(({ id, label, style, eyelets, cord, article }) => ({
        id,
        label,
        value: style + ' lacing · ' + eyelets + ' eyelets · cord ' + cord + articleDetail(article),
      })),
      ...waistbands,
      ...(fixture.authoredPatternMarks ?? []).flatMap((mark) => {
        if (!mark.reinforcement) return [];
        const path = markPath(fixture, mark);
        const run = path.slice(1).reduce((sum, point, index) => {
          const before = path[index]!;
          return sum + Math.hypot(point.x - before.x, point.y - before.y);
        }, 0);
        return [
          {
            id: mark.id,
            label: nameOf(mark.pieceId),
            value:
              reinforcementLabel(mark.reinforcement) +
              ' · ' +
              length(mark.reinforcement.widthMm) +
              ' wide · ' +
              length(run) +
              ' long' +
              articleDetail(mark.reinforcement.article),
          },
        ];
      }),
      ...zippers.map(({ id, name, installation, specification, dimensions, operations }) => ({
        id,
        label: name,
        value: ['Zip', installation, specification, dimensions, operations].join(' · '),
      })),
      ...fixture.seams.flatMap(({ id, name, allowancePress, sideA, sideB, stitchOn, zipper }) => allowancePress && stitchOn !== 'cut' && !zipper ? [{
        id: 'allowance-press:' + id,
        label: name,
        value: allowancePress === 'open' ? 'Press allowances open' : 'Press allowances toward ' +
          nameOf((allowancePress === 'toward-a' ? sideA : sideB).pieceId),
      }] : []),
      ...fixture.seams.flatMap(({ id, name, finish }) => {
        if (!finish) return [];
        const preset = seamFinishPresets[finish.kind];
        return [
          {
            id: 'finish:' + id,
            label: name,
            value:
              preset.label +
              (finish.allowances === 'preset' && preset.allowances
                ? ' · ' + preset.allowances.map(length).join(' / ')
                : '') +
              articleDetail(finish.article),
          },
        ];
      }),
      ...(fixture.authoredTopstitches ?? [])
        .filter(({ finish }) => !finish?.quilt)
        .map(({ id, pieceId, stitchMm, finish }) => ({
          id,
          label: nameOf(pieceId),
          value:
            (finish
              ? finish.technique + ' · ' + finish.style + ' · Tex ' + finish.tex
              : 'Topstitch') +
            ' · ' +
            length(stitchMm) +
            ' per stitch' +
            articleDetail(finish?.article),
        })),
      ...[
        ...new Map(
          (fixture.authoredTopstitches ?? []).flatMap(({ id, pieceId, finish }) =>
            finish?.quilt
              ? [
                  [
                    finish.groupId ?? id,
                    { pieceId, quilt: finish.quilt, article: finish.article },
                  ] as const,
                ]
              : [],
          ),
        ).entries(),
      ].map(([id, { pieceId, quilt, article }]) => ({
        id,
        label: nameOf(pieceId),
        value:
          'Quilting · ' +
          quilt.pattern +
          ' · ' +
          length(quilt.spacingMm) +
          ' spacing · ' +
          length(quilt.paddingMm) +
          ' padding' +
          articleDetail(article),
      })),
      ...Array.from(fixture.authoredAllowances ?? [], ([pieceId, millimetres]) => {
        const profile = fixture.allowanceProfiles?.get(pieceId);
        const widths = profile && [...new Set(profile.edges.map(({ mm }) => mm))].sort((a, b) => a - b);
        return {
          id: pieceId,
          label: nameOf(pieceId),
          value: widths?.length
            ? `Seam allowance ${length(millimetres)} default · edge widths ${widths.map(length).join(', ')}`
            : `Seam allowance ${length(millimetres)}`,
        };
      }),
      ...Array.from(fixture.authoredFinishes ?? []).flatMap(([pieceId, edges]) => {
        const vertices = new Map(
          fixture.pieces
            .find((piece) => piece.pieceId === pieceId)
            ?.contours[0].vertices.map(({ vertexId, pointMm }) => [vertexId, pointMm]),
        );
        const totals = new Map<
          string,
          {
            kind: ShirtEdgeFinish['kind'];
            widthMm: number;
            lengthMm: number;
            article?: FinishMaterial;
          }
        >();
        for (const { from, to, kind, widthMm, waistbandId, article } of edges) {
          if (waistbandId) continue;
          const a = vertices.get(from);
          const b = vertices.get(to);
          if (!a || !b) continue;
          const key = kind + ':' + widthMm + (article ? ':' + article.id : '');
          const entry = totals.get(key) ?? { kind, widthMm, lengthMm: 0, article };
          entry.lengthMm += Math.hypot(b.x - a.x, b.y - a.y);
          totals.set(key, entry);
        }
        return Array.from(totals, ([key, { kind, widthMm, lengthMm, article }]) => {
          const finish = edgeFinishCatalog[kind];
          const width = widthMm
            ? ' · ' + length(widthMm) + (finish.turns ? ' per turn' : ' wide')
            : '';
          return {
            id: pieceId + ':edge-finish:' + key,
            label: nameOf(pieceId),
            value:
              finish.label + width + ' · ' + length(lengthMm) + ' of edge' + articleDetail(article),
          };
        });
      }),
    ],
    artworks,
    trimMaterials: [
      ...garmentLabels.map(
        ({ id, piece, name, words, widthMm, heightMm, attachment, color, article }) => ({
          id,
          label: name + ' · ' + piece,
          value:
            [words, length(widthMm) + ' × ' + length(heightMm), attachment, color]
              .filter(Boolean)
              .join(' · ') + articleDetail(article),
        }),
      ),
      ...laceRows.map(({ id, label, style, cord, color, article }) => ({
        id,
        label: 'Lacing cord · ' + label,
        value: [style, cord, color].join(' · ') + articleDetail(article),
      })),
      ...Array.from(hardware, ([id, { name, diameterMm, count }]) => ({
        id: 'hardware:' + id,
        label: name,
        value: `${count} × ${length(diameterMm)}`,
      })),
    ],
    measurements,
    length,
    callouts: (project.callouts ?? patternCallouts(project.patternMarks ?? [])).map((callout) => ({
      ...callout, label: callout.anchor ? nameOf(callout.anchor.pieceId) : 'Construction',
      value: callout.text,
    })),
    interfacings: Array.from(
      fixture.authoredInterfacings ?? [],
      ([pieceId, { article, stockArticle, insetMm, areaMm2, quantity }]) => ({
        pieceId,
        piece: nameOf(pieceId),
        article: stockArticle ? finishMaterialLabel(stockArticle) : article,
        insetMm,
        areaMm2,
        quantity,
        value: `${quantity} × ${(areaMm2 / 100).toFixed(1)} cm² · inset ${length(insetMm)}`,
      }),
    ),
    fabricName: article?.name ?? project.fabric?.label,
    color: article?.color ?? project.color,
    fabricWeightGsm: article?.gsm,
    colorway: colorway?.name,
  };
}
