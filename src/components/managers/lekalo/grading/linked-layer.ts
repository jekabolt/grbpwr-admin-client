import type { ShirtPoint } from '../fixture';
import { readPieceGrading, type PieceGrading, type GradeEditPreview } from './operations';
import { savedGradeSheet, saveGradeOutlines, type GradeSheet } from './document';
import { dependencyOrder, type Dependency } from './dependency-graph';
import { storeDependencies, checkGradeDependencies } from './inheritance';
import { assertGradeOutline } from './contour';

// An ungraded native layer is the one case where a complete source ring
// can be copied without asking for point matches on a second garment part.
// Prove the translation at every base station before reusing its indices.
export function previewLayerGrades(model: PieceGrading): GradeEditPreview {
  const { sheet, workspace, fixture } = model;
  const id = sheet.pieceId;
  const part = workspace.pieces.find((p) => p.id === id);
  if (!part?.layer) throw new Error('Choose a layer created from a pattern piece.');
  if (
    savedGradeSheet(workspace, id) ||
    (part.grades && Object.keys(part.grades).length) ||
    model.rings.size !== 1 ||
    sheet.anchors.length ||
    workspace.symmetryLinks?.some((p) => p.a === id || p.b === id)
  )
    throw new Error('Use individual point links on an existing grade or mirrored layer.');
  const source = part.layer.sourceId;
  const parent = readPieceGrading(fixture, workspace, source);
  const base = sheet.base;
  const original = parent.rings.get(base),
    copy = model.rings.get(base)!;
  if (
    !original ||
    parent.stale.size ||
    parent.sheet.constant ||
    parent.sheet.stations?.length ||
    original.outline.length !== copy.outline.length
  )
    throw new Error('Review the original cut and matches before linking this layer.');
  const dx = copy.outline[0].x - original.outline[0].x,
    dy = copy.outline[0].y - original.outline[0].y;
  const map = (p: ShirtPoint) => ({ x: p.x + dx, y: p.y + dy });
  if (
    original.outline.some(
      (p, i) => Math.hypot(p.x + dx - copy.outline[i].x, p.y + dy - copy.outline[i].y) > 1e-6,
    )
  )
    throw new Error('The layer cut differs from its source. Link points individually.');
  const sizes = parent.sheet.sizes.slice(),
    targets = sizes.filter((s) => s !== base);
  if (
    !targets.length ||
    original.bindings.size < 2 ||
    parent.sheet.anchors.length !== original.bindings.size
  )
    throw new Error('Grade the source and match at least two points first.');
  const outlines = new Map<string, ShirtPoint[]>();
  const rows: GradeSheet['rows'] = [];
  const lineage = new Map(original.vertices.map((v, i) => [v, copy.vertices[i]]));
  for (const size of targets) {
    const ring = parent.rings.get(size);
    if (!ring || [...original.bindings.keys()].some((k) => !ring.bindings.has(k)))
      throw new Error('Review the source points and cut on ' + size + '.');
    const points = ring.outline.map(map);
    assertGradeOutline(points, ring.outline);
    outlines.set(size, points);
    const from = parent.sheet.rows.find((r) => r.size === size)?.lineage;
    rows.push({
      size,
      original: parent.sheet.rows.find((r) => r.size === size)?.original?.map(map),
      lineage: from?.every((k) => lineage.has(k)) ? from.map((k) => lineage.get(k)!) : undefined,
    });
  }
  const rules: Dependency[] = [...(workspace.grading?.dependencies ?? [])];
  const anchors = parent.sheet.anchors.map(({ id: point, influence }) => ({
    id: point,
    influence,
    links: sizes.map((size) => {
      const ring = parent.rings.get(size)!;
      const index = ring.vertices.indexOf(ring.bindings.get(point)!);
      if (size !== base)
        rules.push({
          lead: { pieceId: source, point, size },
          follow: { pieceId: id, point, size },
          transform: 'xy',
          copied: true,
        });
      return {
        size,
        index,
        at: size === base ? copy.outline[index] : outlines.get(size)![index],
        vertexId:
          size === base
            ? copy.vertices[index]
            : rows.find((r) => r.size === size)?.lineage?.[index],
        source: 'created' as const,
      };
    }),
  }));
  dependencyOrder(rules, workspace.symmetryLinks, workspace.pieces, workspace.grading?.sheets);
  const saved = saveGradeOutlines(
    workspace,
    {
      pieceId: id,
      base,
      sizes,
      anchors,
      rows,
      locked: [],
      breaksBefore: parent.sheet.breaksBefore,
      heightGrid: parent.sheet.heightGrid,
      heightBreaksBefore: parent.sheet.heightBreaksBefore,
    },
    outlines,
  );
  const note =
    'COPY CUT · ' +
    (fixture.pieceDisplayNames.get(source) ?? source) +
    ' → ' +
    part.name +
    ' · ' +
    anchors.length +
    ' LINKED POINTS · ' +
    targets.length +
    ' SIZES';
  const dependencies = { rules, members: [parent.sheet], locals: [], note };
  const next = storeDependencies(saved, dependencies);
  const contours = new Map(fixture.gradeContours);
  contours.set(id, outlines);
  const projected = { ...fixture, gradeContours: contours };
  const layer = readPieceGrading(projected, next, id);
  checkGradeDependencies(projected, next);
  return {
    model,
    pointId: anchors[0].id,
    targets,
    pieces: [id],
    changes: new Map(),
    dependencies,
    layer,
  };
}
