import { dist } from 'lib/grade-map/geom';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import assembly from '../assembly.json';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { boundaryReferencePath, type PointLineBinding } from '../point-line-binding';
import { seamChains } from '../seam-chain';
import { shirtSeamCheckGeometry } from '../sewing';
import { outlineRuns } from './hint-runs';
import { samePieceEdges } from './edge-names';
import type { GradeScene } from './view';

type Path = readonly ShirtPoint[];
type Edge = { points: Path; name: string };
const neckIds = new Set(
  assembly.seams.filter((s) => s.label.startsWith('Neckline ')).map((s) => s.id),
);
const ends = (points: Path) => [points[0], points[points.length - 1]];
const close = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) < 0.05;

function sameEnds(a: Path, b: Path) {
  if (a.length < 2 || b.length < 2) return false;
  const [p, q] = ends(a),
    [r, s] = ends(b);
  return !close(p, q) && ((close(p, r) && close(q, s)) || (close(p, s) && close(q, r)));
}

export function labelledEdge(edges: readonly Edge[] | undefined, points: Path) {
  if (!edges) return;
  const matches = edges.filter(
    (edge) =>
      sameEnds(edge.points, points) &&
      Math.abs(polylineLength(edge.points) - polylineLength(points)) < 0.1,
  );
  if (matches.length === 1) return matches[0].name;
}

function joint(a: Path, b: Path) {
  const shared = ends(a).filter((p) => ends(b).some((q) => close(p, q)));
  if (shared.length === 1) return shared[0];
}

// Identify actual sewn neighbours, never the order of corners in a DXF.
// The cut and stitching corners are distinct even on a constant allowance.
export function frontLandmarks(
  fixture: ShirtFixture,
  piece: string,
  outline: Path,
  stitching: boolean,
) {
  if (!fixture.canonicalShirt && !fixture.gradedShirt) return;
  const arm = assembly.panelLayout.arms.find((a) => a.front === piece);
  if (!arm) return;
  const runs = outlineRuns(outline).map((r) => r.points);
  const candidates = fixture.seams.flatMap((seam) => {
    const chains = seamChains(seam);
    if (chains.some((c) => c.length !== 1)) return [];
    const i = chains[0][0].pieceId === piece ? 0 : 1;
    const side = chains[i][0];
    if (side.pieceId !== piece) return [];
    const mate = chains[1 - i][0].pieceId;
    const role =
      mate === arm.piece
        ? 'Armhole'
        : mate === assembly.patternViews.yoke
          ? 'Shoulder'
          : mate === assembly.patternViews.back
            ? 'Side seam'
            : neckIds.has(seam.id)
              ? 'Neckline'
              : undefined;
    return role ? [{ seam, i, side, role }] : [];
  });
  const locate = (role: string) => {
    const matches = candidates.filter((c) => c.role === role);
    if (matches.length !== 1) return;
    const { seam, i, side } = matches[0];
    const sides = stitching ? shirtSeamCheckGeometry(fixture, seam)?.sides[i] : [side];
    if (sides?.length !== 1) return;
    const path = sides[0].samples;
    const found = runs.filter(
      (run) => sameEnds(run, path) && Math.abs(polylineLength(run) - polylineLength(path)) < 0.1,
    );
    if (found.length === 1) return found[0];
  };
  const top = locate('Shoulder'),
    armhole = locate('Armhole'),
    side = locate('Side seam'),
    neck = locate('Neckline');
  const edges: Edge[] = [];
  if (top) edges.push({ name: 'Shoulder', points: top });
  if (armhole) edges.push({ name: 'Armhole', points: armhole });
  if (side) edges.push({ name: 'Side seam', points: side });
  if (neck) edges.push({ name: 'Neckline', points: neck });
  const shoulder = top && armhole && joint(top, armhole);
  const result = { edges, shoulder, hem: undefined as ShirtPoint | undefined };
  // Walk the two free edges from the side seam and neck opening. An added
  // facing, extension or dart may split them. In that case do not guess.
  if (!side || !armhole || !top || !neck || !shoulder || !joint(side, armhole) || !joint(top, neck))
    return result;
  const free = runs.filter((r) => !edges.some((edge) => edge.points === r));
  if (free.length !== 2) return result;
  const bottoms = free.filter((r) => joint(side, r)),
    fronts = free.filter((r) => joint(neck, r));
  if (bottoms.length !== 1 || fronts.length !== 1 || bottoms[0] === fronts[0]) return result;
  const hem = joint(bottoms[0], fronts[0]);
  if (hem) {
    edges.push({ name: 'Hem', points: bottoms[0] }, { name: 'Front edge', points: fronts[0] });
    result.hem = hem;
  }
  return result;
}

// Mirrored pieces often traverse the same edge in opposite directions.
// Name the neighbouring edge only when the actual corner and line are known.
export function stationOrigin(fixture: ShirtFixture, pieceId: string, binding?: PointLineBinding) {
  const ref = binding?.reference;
  if (!binding || ref?.kind !== 'boundary') return;
  const contour = fixture.tableProjection.pieces
    .find((piece) => piece.pieceId === pieceId)
    ?.contours.find((c) => c.role === ref.role);
  if (!contour?.closed) return;
  const path = boundaryReferencePath(fixture, pieceId, ref)?.points;
  if (!path) return;
  const edges = frontLandmarks(
    fixture,
    pieceId,
    contour.vertices.map((v) => v.pointMm),
    ref.role === 'sewing-boundary',
  )?.edges;
  const line = labelledEdge(edges, path);
  if (!edges || !line) return;
  const origin = binding.fromEnd ? path.at(-1)! : path[0]!;
  const adjacent = edges.filter(
    (e) => e.name !== line && ends(e.points).some((p) => close(p, origin)),
  );
  if (adjacent.length === 1) return { line, from: adjacent[0]!.name };
}

// Identify a sleeve by its two sewn underarm edges and the panels joined to
// their cap ends. A mirrored sleeve can put the front on either side.
function sleeveEdges(fixture: ShirtFixture, piece: string, outline: Path): Edge[] | undefined {
  if (!fixture.canonicalShirt && !fixture.gradedShirt) return;
  const arm = assembly.panelLayout.arms.find((a) => a.piece === piece);
  if (!arm) return;
  const seams = fixture.seams.filter((s) => s.sideA.pieceId === piece && s.sideB.pieceId === piece);
  if (seams.length !== 1) return;
  const seam = seams[0];
  const labels = samePieceEdges(fixture, seam);
  if (!labels?.includes('Front edge') || !labels.includes('Back edge')) return;
  const runs = outlineRuns(outline).map((r) => r.points);
  const related = fixture.seams.flatMap((join) => {
    const [a, b] = seamChains(join);
    if (a.length !== 1 || b.length !== 1) return [];
    const [side, panel] = a[0].pieceId === piece ? [a[0], b[0]] : [b[0], a[0]];
    return side.pieceId === piece && [arm.front, assembly.patternViews.back].includes(panel.pieceId)
      ? [side]
      : [];
  });
  const capEnds: ShirtPoint[] = [];
  const edges: Edge[] = [];
  for (const [i, side] of [seam.sideA, seam.sideB].entries()) {
    const match = runs.filter(
      (r) =>
        sameEnds(r, side.samples) &&
        Math.abs(polylineLength(r) - polylineLength(side.samples)) < 0.1,
    );
    if (match.length !== 1) return;
    const cap = ends(match[0]).filter((p) =>
      related.some(
        (s) =>
          s.contourId === side.contourId &&
          s.samples.length > 1 &&
          ends(s.samples).some((q) => close(p, q)),
      ),
    );
    if (cap.length !== 1) return;
    capEnds.push(cap[0]);
    edges.push({ points: match[0], name: labels[i] });
  }
  const caps = runs.filter((r) => sameEnds(r, capEnds));
  if (caps.length === 1) edges.push({ name: 'Sleeve cap', points: caps[0] });
  const hemEnds = edges
    .slice(0, 2)
    .map((edge, i) => ends(edge.points).find((p) => p !== capEnds[i])!);
  const hems = runs.filter((r) => sameEnds(r, hemEnds));
  if (hems.length === 1) edges.push({ name: 'Sleeve hem', points: hems[0] });
  return edges;
}

// Follow the project's verified grade links, including when a mirrored target
// has a different start vertex. A label never comes from screen coordinates.
export function gradeFrontLabels(scene: GradeScene, size: string) {
  const project = scene.sheet.projectSize ?? scene.sheet.base;
  const source = scene.rows.get(project)?.source;
  const target = scene.rows.get(size)?.ring;
  if (!source || !target) return;
  const edges =
    frontLandmarks(scene.fixture, scene.sheet.pieceId, source.outline, false)?.edges ??
    sleeveEdges(scene.fixture, scene.sheet.pieceId, source.outline);
  if (!edges?.length) return;
  const mapped = new Map<ShirtPoint, ShirtPoint>();
  for (const a of scene.sheet.anchors) {
    if (a.links.some((l) => (l.size === size || l.size === project) && l.source === 'fitted'))
      continue;
    const from = source.anchors.get(a.id),
      to = target.anchors.get(a.id);
    if (from && to) mapped.set(from, to);
  }
  const runs = outlineRuns(target.outline);
  const names = new Map<Path, string>();
  const parts: { nodes: Set<ShirtPoint>; name: string }[] = [];
  for (const edge of edges) {
    const [a, b] = ends(edge.points).map((p) => mapped.get(p));
    if (!a || !b) continue;
    const found = runs.filter((r) => sameEnds(r.points, [a, b]));
    if (found.length !== 1) continue;
    const points = found[0].points;
    const name = edge.name === 'Side seam' ? 'Side cut' : edge.name;
    names.set(points, name);
    parts.push({ nodes: new Set(points), name });
  }
  return {
    names,
    segment: (points: Path) => {
      if (points.length < 2) return;
      const matching = parts.filter(({ nodes }) => points.every((p) => nodes.has(p)));
      if (matching.length !== 1) return;
      const { nodes, name } = matching[0];
      return points.length === nodes.size ? name : name + ' part';
    },
  };
}
