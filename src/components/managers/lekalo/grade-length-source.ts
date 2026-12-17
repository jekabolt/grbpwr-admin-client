import type { FuseInternalLine } from 'lib/fusing-dxf/dxf';
import { dist, distanceToPolyline, mod, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtStitchingContour } from './sewing';

function sameNativeRing(a: readonly ShirtPoint[], b: readonly ShirtPoint[], toleranceMm = 0.06) {
  return a.length >= 3 && b.length >= 3 &&
    a.every((point) => distanceToPolyline(point, b, true) < toleranceMm) &&
    b.every((point) => distanceToPolyline(point, a, true) < toleranceMm);
}

function sameBaseCut(a: readonly ShirtPoint[], b: readonly ShirtPoint[]) {
  if (sameNativeRing(a, b)) return true;
  const draft = pathOf(a, true)?.pts;
  const source = pathOf(b, true)?.pts;
  if (!draft || !source || draft.length >= source.length) return false;

  // Older drafts kept only a subset of the native DXF stations. Verify they
  // are the same vertices, in the same cyclic order, before looking up a grade.
  const stations = draft.map((point) => source.findIndex((other) => dist(point, other) < 0.01));
  if (stations.includes(-1) || new Set(stations).size !== stations.length) return false;
  const winding = stations.reduce((sum, index, i) =>
    sum + mod(stations[(i + 1) % stations.length]! - index, source.length), 0);
  return winding === source.length && source.every((point) => distanceToPolyline(point, draft, true) < 0.5);
}

function joinStitchFragments(
  lines: readonly FuseInternalLine[],
  first: number,
  second: number,
) {
  const a = lines[first];
  const b = lines[second];
  if (!a || !b || a.closed || b.closed || a.points.length < 2 || b.points.length < 2) return;
  for (const path of [b.points, [...b.points].reverse()]) {
    const gap = Math.max(dist(a.points.at(-1)!, path[0]!), dist(path.at(-1)!, a.points[0]!));
    if (gap < 0.06) return [...a.points, ...path];
  }
}

function stitchFragmentCandidates(base: readonly FuseInternalLine[], stitching: readonly ShirtPoint[]) {
  const fragments: [number, number][] = [];
  const exact: [number, number][] = [];
  for (const [a, first] of base.entries()) {
    if (first.closed || !first.points.every((point) => distanceToPolyline(point, stitching, true) < 0.06)) continue;
    for (let b = a + 1; b < base.length; b++) {
      const joined = joinStitchFragments(base, a, b);
      if (!joined || !sameNativeRing(stitching, joined)) continue;
      fragments.push([a, b]);
      if (sameNativeRing(stitching, joined, 0.0001)) exact.push([a, b]);
    }
  }
  // An original DXF path matches the archived line to DXF coordinate precision.
  // Leave the other nearby paths for the case where the archive was resampled.
  return exact.length ? exact : fragments;
}

function readGradedFragments(base: readonly FuseInternalLine[], native: readonly FuseInternalLine[], slots: readonly [number, number][]) {
  const options = slots.flatMap(([a, b]) => {
    if (base[a]?.layer !== native[a]?.layer || base[b]?.layer !== native[b]?.layer) return [];
    const joined = joinStitchFragments(native, a, b);
    return joined ? [joined] : [];
  });
  const first = options[0];
  return first && options.every((outline) => sameNativeRing(first, outline)) ? first : undefined;
}

/** Restore native layers only for the same geometry in the configured DXF and older draft. */
export function recoverGradedLengthSources(fixture: ShirtFixture, reference: ShirtFixture): ShirtFixture {
  const gradedFusingSources = new Map(fixture.gradedFusingSources);
  const names = new Map(reference.pieces.map(({ pieceId }) => [
    reference.pieceDisplayNames.get(pieceId) ?? pieceId, pieceId,
  ]));
  for (const piece of fixture.pieces) {
    const { pieceId } = piece;
    const grades = fixture.gradeContours.get(pieceId);
    if (!grades?.size) continue;
    const name = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
    const source = reference.pieces.find(({ pieceId }) => pieceId === (names.get(name) ?? name));
    if (!source) continue;
    const sourceSizes = reference.gradedFusingSources.get(source.pieceId);
    if (!sourceSizes?.size) continue;
    const baseCut = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const sourceCut = source.contours[0].vertices.map(({ pointMm }) => pointMm);
    if (!sameBaseCut(baseCut, sourceCut)) continue;
    const baseStitch = shirtStitchingContour(fixture, pieceId);
    const sourceStitch = shirtStitchingContour(reference, source.pieceId);
    const verifiedStitch = baseStitch && sourceStitch && sameNativeRing(baseStitch, sourceStitch);
    const baseInternals = sourceSizes.get(reference.projection.sizeToken)?.internals ?? [];
    const missingStitch = !verifiedStitch || [...sourceSizes.values()].some(({ sewing }) => !sewing);
    const stitchFragments = baseStitch && missingStitch ? stitchFragmentCandidates(baseInternals, baseStitch) : [];
    const recovered = new Map(gradedFusingSources.get(pieceId));
    if (baseInternals.length) {
      const current = recovered.get(fixture.projection.sizeToken);
      recovered.set(fixture.projection.sizeToken, { ...current, internals: current?.internals ?? [...baseInternals] });
    }
    for (const [size, outline] of grades) {
      const expected = reference.gradeContours.get(source.pieceId)?.get(size);
      const native = sourceSizes.get(size);
      if (!expected || !native || !sameNativeRing(outline, expected)) continue;
      const prior = recovered.get(size);
      recovered.set(size, {
        ...prior,
        sewing: prior?.sewing ?? (verifiedStitch ? native.sewing : undefined) ??
          readGradedFragments(baseInternals, native.internals ?? [], stitchFragments),
        internals: prior?.internals ?? native.internals,
      });
    }
    if (recovered.size) gradedFusingSources.set(pieceId, recovered);
  }
  return { ...fixture, gradedFusingSources };
}
