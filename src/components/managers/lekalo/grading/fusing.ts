import type { ShirtFixture, GradeArtwork } from '../fixture';
import {
  previewShirtFusingGrade,
  type InterfacingSource,
  type ProjectedShirtInterfacing,
} from '../interfacing';
import type { GradeScene } from './view';
import {
  gradeRow,
  gradeFusingRule,
  sameGradeOutline,
  saveGradeSheet,
  type GradeRow,
} from './document';
import type { GradeEditPreview, PieceGrading } from './operations';

type LocalRule = NonNullable<GradeRow['fusing']>;
function fusingIdentity(base: ProjectedShirtInterfacing) {
  return {
    article: base.article,
    stock: base.stockArticle ? String(base.stockArticle.id) : undefined,
    shape: base.shape?.mode ?? 'whole',
  };
}
function withRule(base: ProjectedShirtInterfacing, rule?: LocalRule): ProjectedShirtInterfacing {
  if (!rule) return base;
  const { article, stock, shape } = fusingIdentity(base);
  if (rule.article !== article || rule.stock !== stock || rule.shape !== shape)
    throw new Error('The material or zone changed. Review the local fusing rule.');
  if (rule.net && !base.source.sewing?.length)
    throw new Error('Verify the sewing line on the working size first.');
  if (
    base.shape?.mode === 'strip' &&
    base.shape.edges.length &&
    rule.net !== Boolean(base.insetNet)
  )
    throw new Error('Match the strip edges on the new contour first.');
  return {
    ...base,
    insetNet: rule.net,
    insetMm: rule.insetMm,
    spec: {
      ...base.spec,
      insetNet: false,
      insetMm: rule.insetMm,
      widthMm: rule.widthMm ?? base.spec.widthMm,
    },
  };
}

export type FusingSample = ReturnType<typeof previewShirtFusingGrade>;
export function gradeFusing(
  fixture: ShirtFixture,
  scene: GradeScene,
  artwork: ReadonlyMap<string, GradeArtwork>,
) {
  const id = scene.sheet.pieceId;
  const base = fixture.authoredInterfacings?.get(id);
  if (!base) return;
  const physical = scene.sheet.projectSize ?? scene.sheet.base;
  const rows = new Map<string, FusingSample>();
  const errors = new Map<string, string>();
  const rules = new Map(
    scene.sheet.rows.flatMap((r) => (r.fusing ? [[r.size, r.fusing] as const] : [])),
  );
  const trusted = sameGradeOutline(scene.rows.get(physical)?.ring.outline, base.materialOutline);
  for (const [size, { ring }] of scene.rows) {
    try {
      if (!trusted)
        throw new Error('Review the material cut and its allowance before grading fusing.');
      if (size === physical) {
        rows.set(size, { regions: [...base.regions], areaMm2: base.areaMm2, guessedLine: false });
        continue;
      }
      const raw = fixture.gradedFusingSources?.get(id)?.get(size);
      const art = artwork.get(size);
      const target: InterfacingSource = {
        ...raw,
        sewing: art?.sewing ?? raw?.sewing,
        internals:
          art?.features?.internal.map((l) => ({
            layer: l.label || 'Internal',
            closed: l.closed,
            points: [...l.pts],
          })) ?? raw?.internals,
      };
      if (base.source.holes?.length && !target.holes?.length)
        throw new Error('Match the holes before grading fusing.');
      if (base.shape?.mode === 'allowance' && !target.sewing && !base.source.allowanceMm)
        throw new Error('Verify the sewing line for this allowance.');
      const sample = previewShirtFusingGrade(withRule(base, rules.get(size)), ring.outline, target);
      if (sample.guessedLine) throw new Error('Confirm the internal line for this fusing zone.');
      if (!(sample.areaMm2 > 0) || !Number.isFinite(sample.areaMm2))
        throw new Error('Review the empty fusing zone.');
      rows.set(size, sample);
    } catch (e) {
      errors.set(size, e instanceof Error ? e.message : String(e));
    }
  }
  return { rows, errors, rules, article: base.article, quantity: base.quantity };
}

export function previewFusing(
  model: PieceGrading,
  fixture: ShirtFixture,
  scene: GradeScene,
  artwork: ReadonlyMap<string, GradeArtwork>,
  size: string,
  local?: Pick<LocalRule, 'net' | 'insetMm' | 'widthMm'>,
): GradeEditPreview {
  const { sheet, workspace } = model;
  const id = sheet.pieceId;
  const base = fixture.authoredInterfacings?.get(id);
  if (!base || scene.sheet !== sheet || !scene.rows.has(size) || model.stale.has(size))
    throw new Error('Review the material and target size.');
  if (
    sheet.constant ||
    sheet.locked.includes(size) ||
    size === sheet.base ||
    size === sheet.projectSize
  )
    throw new Error('Choose an unlocked graded size.');
  const prior = sheet.rows.find((r) => r.size === size)?.fusing;
  if (!local && !prior) throw new Error('This size already follows the material.');
  const fusing = local ? gradeFusingRule.parse({ ...local, ...fusingIdentity(base) }) : undefined;
  const next = gradeRow(sheet, size, { fusing });
  const before = gradeFusing(fixture, scene, artwork)?.rows.get(size);
  const preview = gradeFusing(fixture, { ...scene, sheet: next }, artwork)!;
  const after = preview.rows.get(size);
  if (!after && local) throw new Error(preview.errors.get(size) ?? 'Review the fusing zone.');
  const area = (sample?: FusingSample) =>
    sample ? (sample.areaMm2 / 100).toFixed(2) + ' cm²' : 'REVIEW';
  return {
    model,
    pointId: '',
    changes: new Map(),
    targets: [size],
    pieces: [id],
    layer: { ...model, sheet: next, workspace: saveGradeSheet(workspace, next) },
    fusingNote:
      base.article +
      ' · ' +
      (local ? 'LOCAL' : 'INHERIT') +
      ' · ' +
      size +
      ' · ' +
      area(before) +
      ' → ' +
      area(after),
  };
}
