import { dist, lerp } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { readShirtPatternSource, type PatternSourceFiles } from '../pattern-source';
import {
  applyWorkspacePattern,
  readWorkspacePattern,
  withWorkspaceBoundary,
  workspacePatternKey,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { gradeDimensionsOf, remapGradeSizes, type GradeRow } from './document';
import { matchRuleRing, matchAssemblyRing } from './rul';

type Origin = NonNullable<ShirtFixture['gradingOrigin']>;

// A fitting size has its own editing history. Never write a copy of the
// grading table or a synthetic manual cut to that size's workspace.
export function gradingBaseFor(fixture: ShirtFixture, state: WorkspacePatternGeometry) {
  if (fixture.gradingOrigin) return fixture.gradingOrigin.base;
  return state.grading?.sheets.some((s) => !state.pieces.some((p) => p.id === s.pieceId))
    ? fixture.projection.sizeToken
    : undefined;
}

export function localFittingCuts(fixture: ShirtFixture, state: WorkspacePatternGeometry) {
  if (!fixture.gradingOrigin) return [];
  const size = fixture.projection.sizeToken;
  const local = new Set(
    state.boundaryEdits?.filter((e) => e.role === 'cut-boundary').map((e) => e.pieceId),
  );
  return (
    fixture.gradingOrigin.geometry.grading?.sheets.flatMap((s) =>
      local.has(s.pieceId) &&
      !state.removed.includes(s.pieceId) &&
      s.rows.some((r) => (r.sourceSize ?? r.size) === size && r.override)
        ? [fixture.pieceDisplayNames.get(s.pieceId) ?? s.pieceId]
        : [],
    ) ?? []
  );
}

export function fittedCut(row: GradeRow, ring: readonly ShirtPoint[], native: readonly number[]) {
  const { original, override } = row;
  if (!original || !override || original.length !== override.length) return;
  const direct = matchRuleRing(original, ring);
  const slots = direct ?? matchAssemblyRing(original, ring, native);
  if (!slots || new Set(slots).size !== slots.length) return;
  const points = ring.slice();
  for (const [i, index] of slots.entries()) {
    const p = ring[index];
    points[index] = {
      x: p.x + (override[i].x - original[i].x),
      y: p.y + (override[i].y - original[i].y),
    };
  }
  if (!direct) {
    const ordinals = native.flatMap((v, i) => (Number.isInteger(v) ? [i] : []));
    for (const [i, v] of native.entries()) {
      if (Number.isInteger(v)) continue;
      const a = Math.floor(v);
      points[i] = lerp(points[ordinals[a]], points[ordinals[(a + 1) % ordinals.length]], v - a);
    }
  }
  return points;
}

// Rebuild the native witness before interleaving new grade stations with
// the seam stations of the destination assembly.
export function fittedStations(
  row: GradeRow,
  ring: readonly ShirtPoint[],
  native: readonly number[],
  ids: string[],
) {
  if (!row.splits?.length) {
    const points = fittedCut(row, ring, native);
    return points && { points, vertexIds: ids };
  }
  if (!row.original || !row.override || row.original.length !== row.override.length) return;
  const original = row.original.slice();
  for (const s of row.splits.slice().reverse()) {
    if (s.index + 1 >= original.length) return;
    const [point] = original.splice(s.index + 1, 1);
    if (dist(point, lerp(original[s.index], original[(s.index + 1) % original.length], s.t)) > 1e-6)
      return;
  }
  const slots = matchAssemblyRing(original, ring, native);
  if (!slots || slots.length !== original.length) return;
  const n = slots.length;
  const direction = (native[slots[1]] - native[slots[0]] + n) % n === 1 ? 1 : -1;
  const steps = slots.map((index, i) => ({ u: i, id: ids[index] }));
  for (const { index, t, id } of row.splits) {
    const start = steps[index].u,
      end = steps[index + 1]?.u ?? n;
    steps.splice(index + 1, 0, { u: start + t * (end - start), id });
  }
  const start = native[slots[0]];
  const samples = steps
    .map(({ u, id }, i) => {
      const k = Math.floor(u),
        t = u - k;
      const a = ring[slots[k]],
        b = ring[slots[(k + 1) % n]];
      const p = lerp(a, b, t),
        v = row.override![i],
        ref = row.original![i];
      return {
        u: (start + direction * u + n) % n,
        id,
        p: { x: p.x + (v.x - ref.x), y: p.y + (v.y - ref.y) },
      };
    })
    .sort((a, b) => a.u - b.u);
  const all = samples.slice();
  let j = 0;
  for (const [index, u] of native.entries()) {
    if (Number.isInteger(u)) continue;
    while (j + 1 < samples.length && samples[j + 1].u < u) j++;
    const a = samples[j],
      b = samples[j + 1] ?? { ...samples[0], u: n };
    const coincident = [a, b].find((s) => Math.abs(s.u - u) < 1e-9);
    if (coincident) coincident.id = ids[index];
    else all.push({ u, id: ids[index], p: lerp(a.p, b.p, (u - a.u) / (b.u - a.u)) });
  }
  all.sort((a, b) => a.u - b.u);
  const vertexIds = all.map((s) => s.id);
  if (new Set(vertexIds).size !== vertexIds.length) return;
  // An inserted grade becomes a full vertex. Re-express assembly-only
  // stations as fractions of the two new neighbours, including at the wrap.
  let k = 0;
  const nativeIndices = all.map(({ u }) => {
    while (k + 1 < samples.length && samples[k + 1].u <= u) k++;
    const start = samples[k].u;
    return k + (u - start) / ((samples[k + 1]?.u ?? n) - start);
  });
  return { points: all.map((s) => s.p), vertexIds, nativeIndices };
}

export function projectFittingGrade(raw: ShirtFixture, origin: Origin): ShirtFixture {
  const { base, geometry } = origin;
  const size = raw.projection.sizeToken;
  if (size === base || !geometry.grading?.sheets.length) return raw;
  const gradeContours = new Map(raw.gradeContours),
    gradeDimensions = new Map(raw.gradeDimensions);
  let cuts: WorkspacePatternGeometry = { pieces: [], removed: [] };
  const stations = new Map<string, { vertexIds: string[]; nativeIndices: number[] }>();
  for (const sheet of geometry.grading.sheets) {
    const id = sheet.pieceId;
    if ((sheet.projectSize ?? sheet.base) !== base)
      throw new Error('Review the grading base before fitting.');
    if (geometry.removed.includes(id) || geometry.pieces.some((p) => p.id === id)) continue;
    const piece = raw.pieces.find((p) => p.pieceId === id);
    if (!piece) continue;
    const contours = remapGradeSizes(gradeContours.get(id), sheet);
    const dimensions = remapGradeSizes(gradeDimensions.get(id), sheet);
    for (const row of sheet.rows) {
      if (!row.override) continue;
      let points: readonly ShirtPoint[] = row.override;
      if ((row.sourceSize ?? row.size) === size) {
        const vertices = piece.contours[0].vertices;
        const next = fittedStations(
          row,
          vertices.map((v) => v.pointMm),
          piece.nativeIndices,
          vertices.map((v) => v.vertexId),
        );
        if (!next)
          throw new Error(
            'Review the original outline of ' + id + ' in size ' + size + ' before fitting.',
          );
        if ('nativeIndices' in next && next.nativeIndices)
          stations.set(id, { vertexIds: next.vertexIds, nativeIndices: next.nativeIndices });
        cuts = withWorkspaceBoundary(cuts, raw, {
          pieceId: id,
          role: 'cut-boundary',
          points: next.points,
          vertexIds: next.vertexIds,
        });
        // A DXF can carry two explicitly drawn copies of the very same path.
        // Transfer the same station deltas, preserving the sewing path's own IDs.
        // Never create a missing line or infer a zero allowance from proximity.
        const sewing = raw.tableProjection.pieces
          .find((p) => p.pieceId === id)
          ?.contours.find((c) => c.role === 'sewing-boundary')?.vertices;
        if (
          sewing &&
          !row.allowance &&
          !row.facing &&
          sewing.length === vertices.length &&
          sewing.length === next.points.length &&
          sewing.every(({ pointMm: p }, i) => {
            const v = vertices[i];
            return v.vertexId === next.vertexIds[i] && v.pointMm.x === p.x && v.pointMm.y === p.y;
          })
        ) {
          cuts = withWorkspaceBoundary(cuts, raw, {
            pieceId: id,
            role: 'sewing-boundary',
            points: next.points,
            vertexIds: sewing.map((v) => v.vertexId),
          });
        }
        points = next.points;
      }
      contours.set(row.size, points);
      dimensions.set(row.size, gradeDimensionsOf(points));
    }
    gradeContours.set(id, contours);
    gradeDimensions.set(id, dimensions);
  }
  const fitted = applyWorkspacePattern(raw, cuts);
  const pieces = stations.size
    ? fitted.pieces.map((piece) => {
        const mapped = stations.get(piece.pieceId);
        if (!mapped) return piece;
        const vertices = piece.contours[0].vertices;
        if (
          vertices.length !== mapped.vertexIds.length ||
          vertices.some((v, i) => v.vertexId !== mapped.vertexIds[i])
        )
          throw Error('Review inserted grade points before fitting.');
        return { ...piece, nativeIndices: mapped.nativeIndices };
      })
    : fitted.pieces;
  return { ...fitted, pieces, gradeContours, gradeDimensions, gradingOrigin: origin };
}

export async function readDeskPattern(files: PatternSourceFiles, size?: string, archived?: Origin) {
  const loaded = await readShirtPatternSource(files, size);
  const base = archived?.base ?? files.gradingBase;
  if (!base || base === loaded.fixture.projection.sizeToken) return loaded;
  const { fixture: owner } = await readShirtPatternSource(files, base);
  if (owner.projection.sizeToken !== base) throw new Error('The saved grading base is missing.');
  const origin = archived ?? { base, geometry: readWorkspacePattern(owner) };
  const originKey = workspacePatternKey(owner);
  return {
    ...loaded,
    fixture: { ...projectFittingGrade(loaded.fixture, origin), gradingOriginKey: originKey },
    originKey,
  };
}
