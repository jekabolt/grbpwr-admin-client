import { coverAcrossFacing, stitchTurnedBands } from './sheet-band-stitches';
import { sheetSplitBridge } from './sheet-band-bridge';
import { catchTurnEnd, finishSheetEdges } from './sheet-band-joins';
import { reverses } from 'lib/seams/frame';
import { sameRunLen } from 'lib/seams/resolve';
import type { AnchorHit } from 'lib/seams/types';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamSpanBetweenPositions } from './seam-span';
import { resolveSide, shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import {
  registeredRanges,
  resolveSheetRuns,
  sewingRun,
  signedArea,
  type PocketReturn,
  type SewingPanel,
} from './sheet-runs';
import {
  orderSurfaceGuides,
  sheetSurfaceGuides,
  sizeSurfaceGuides,
  surfaceJunction,
} from './sheet-surfaces';
import { pathOf } from 'lib/grade-map/geom';
import { layerGuidePath } from './layer-guides';
import { sheetFolds } from './sheet-folds';
import { importedSeamTurns } from './sheet-seam-turn';
import { walkSheetSeams, type RunEnds } from './sheet-walk';
import { sheetStacks } from './sheet-press';
import { assemblyMounts } from './sheet-units';
import { orientUnitJoins } from './sheet-joins';
import { sheetNotchPlans } from './sheet-plies';
import { pocketEdges, pairPocketMounts, type GradePanel, type PocketMount } from './sheet-pockets';

// A confirmed operation may reuse an earlier edge intentionally.
// Flag only unequal composite walks reusing an entire run on *both*
// sides. Keep the operation editable and active unless the user skips it.
export function occupiedJoins(zones: readonly ReadonlySet<string>[] = []) {
  const full = new Set<string>();
  const entire = (hit: AnchorHit) => hit.anchor.range[0] === 0 && hit.anchor.range[1] === 1;
  const reused = (hit: AnchorHit) => entire(hit) && full.has(hit.run);
  return (a: AnchorHit[], b: AnchorHit[], composite: boolean) => {
    const length = (side: AnchorHit[]) =>
      side.reduce((sum, h) => sum + h.lenMm * (h.anchor.range[1] - h.anchor.range[0]), 0);
    // Two partial stretches from distinct panels can already be
    // attached along a single internal line. Sewing them to each
    // other gathers the opening. Let the owner review that choice.
    const x = a[0],
      y = b[0];
    const gathered =
      a.length === 1 &&
      b.length === 1 &&
      x &&
      y &&
      x.anchor.piece !== y.anchor.piece &&
      !entire(x) &&
      !entire(y) &&
      zones.some((zone) => zone.has(x.run) && zone.has(y.run));
    const review =
      gathered ||
      (composite && a.some(reused) && b.some(reused) && !sameRunLen(length(a), length(b)));
    for (const hit of [...a, ...b]) if (entire(hit)) full.add(hit.run);
    return review;
  };
}

function cutStation(cut: readonly ShirtPoint[], p: ShirtPoint) {
  let best = Infinity,
    at = 0;
  for (let i = 0; i < cut.length; i++) {
    const a = cut[i]!,
      b = cut[(i + 1) % cut.length]!;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const square = dx * dx + dy * dy;
    if (!square) continue;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square));
    const gap = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (gap < best) {
      best = gap;
      at = (i + t) % cut.length;
    }
  }
  return at;
}

export function attachSheetSeams(fixture: ShirtFixture, gradePanel?: GradePanel): ShirtFixture {
  const sheets = fixture.sheetLayers;
  if (!sheets?.card) return fixture;
  const byLine = new Map<string, ShirtFixture['pieces'][number]>();
  const panels: SewingPanel[] = [];
  for (const piece of fixture.pieces) {
    const key = sheets.lineByPiece.get(piece.pieceId);
    const contour = shirtStitchingContour(fixture, piece.pieceId);
    if (!key || !contour || contour.length < 3) continue;
    const features = shirtConstructionFeatures(fixture, piece.pieceId);
    const notches = features?.notches.map((n) => n.seamSourceAt ?? n.at) ?? [];
    panels.push({ key, contour, notches, grain: piece.grainDegrees });
    byLine.set(key, piece);
  }
  const runs = resolveSheetRuns(
    sheets.card,
    panels,
    fixture.projection.sizeToken,
    gradePanel && sheets.card.gradeCompleteEdges
      ? { sizes: fixture.sizeOptions, read: gradePanel }
      : undefined,
  );
  const card = runs.verified.size
    ? {
        ...sheets.card,
        seams: sheets.card.seams.map((r) =>
          runs.verified.has(r.seam_key) ? { ...r, stale: false } : r,
        ),
      }
    : sheets.card;
  const held = new Set(card.seams.filter((r) => r.review).map((r) => r.seam_key));
  const partial = new Map<ShirtSide, RunEnds>();
  const edgeSections = new Map<readonly ShirtPoint[], import('./sheet-layers').SheetEdgeSection>();
  function edgePortion(id: string, points: ShirtPoint[], reverse: boolean) {
    const piece = fixture.pieces.find((p) => p.pieceId === id);
    if (!piece) return;
    const cut = piece.contours[0].vertices.map((v) => v.pointMm);
    const backward = signedArea(cut) < 0 !== reverse;
    const from = cutStation(cut, points[0]!);
    let to = cutStation(cut, points.at(-1)!);
    if (backward && to > from) to -= cut.length;
    if (!backward && to < from) to += cut.length;
    const span = seamSpanBetweenPositions(piece, from, to);
    if (!span) return;
    try {
      return {
        ...resolveSide(fixture, span),
        fitSewingSamples: backward ? points.reverse() : points,
      };
    } catch {
      return;
    }
  }
  function side(hit: AnchorHit, whole: boolean): ShirtSide[] | undefined {
    const path = sewingRun(runs.byKey.get(hit.anchor.piece)!, hit, whole);
    if (!path) return;
    // The editor selects spans on the cut. Only the matching card stitch
    // path is used to pair the cloth particles, even on a variable allowance.
    const portion = (points: ShirtPoint[]) =>
      edgePortion(byLine.get(hit.anchor.piece)!.pieceId, points, reverses(hit.frame));
    const one = portion(path);
    if (one) {
      const [start, end] = hit.anchor.range;
      const length = hit.lenMm;
      const station = (t: number) => (reverses(hit.frame) ? 1 - t : t) * length;
      const from = station(whole ? 0 : start),
        to = station(whole ? 1 : end);
      edgeSections.set(one.fitSewingSamples, {
        run: hit.run,
        length,
        from: one.walkBackward ? to : from,
        to: one.walkBackward ? from : to,
      });
      if (!whole && (start > 0 || end < 1)) {
        const full = sewingRun(runs.byKey.get(hit.anchor.piece)!, hit, true);
        if (full)
          partial.set(one, {
            from: start > 0 ? full[0] : undefined,
            to: end < 1 ? full.at(-1) : undefined,
          });
      }
      return [one];
    }
    // Both endpoints can fall on adjacent long cut edges, so rounding
    // them outwards covers the entire ring. Split the exact sewing run
    // at a shared sample instead of throwing away either end.
    const middle = Math.floor(path.length / 2);
    const left = portion(path.slice(0, middle + 1)),
      right = portion(path.slice(middle));
    if (left && right) return [left, right];
  }
  const seams: ShirtSeam[] = [];
  const foldedEdges: { seamId: string; secondId: string; pieceId: string }[] = [];
  const changedFrames = new Set(
    runs.applied.flatMap(({ a, b }) =>
      [...a, ...b].filter((h) => h.frame !== 'asis').map((h) => h.anchor.piece),
    ),
  );
  const grade: GradePanel | undefined =
    gradePanel && ((key, size) => (changedFrames.has(key) ? undefined : gradePanel(key, size)));
  const surface = sheetSurfaceGuides(fixture, sheets.card, byLine, runs, grade);
  const checkOverlap = occupiedJoins(surface.zones);
  const skipped: string[] = [];
  const reviewed = new Set<string>();
  const folds = sheetFolds(
    sheets.card,
    byLine,
    runs,
    (id) => shirtConstructionFeatures(fixture, id)?.internal ?? [],
  );
  const returns: PocketReturn[] = [];
  const adjust = registeredRanges(
    runs,
    card,
    fixture.sizeOptions,
    fixture.projection.sizeToken,
    grade,
    returns,
  );
  const steps = new Map<string, number>();
  for (const op of card.operations)
    for (const key of op.seamKeys ?? []) {
      steps.set(key, Math.min(steps.get(key) ?? Infinity, op.operationNumber));
    }
  const stitchedLines = surface.guides.flatMap((guide) => {
    const key = guide.id.replace(/-\d+$/, '');
    const row = card.seams.find((s) => s.seam_key === key);
    if (!row || row.stale || row.review || row.side_b.length !== 1) return [];
    return [{ guide, step: steps.get(key) ?? Infinity }];
  });
  const path = (h: AnchorHit) => {
    const pts = sewingRun(runs.byKey.get(h.anchor.piece)!, h, true);
    return pts && pathOf(pts, false);
  };
  function joinAtSurface(chain: readonly AnchorHit[], i: number, step: number) {
    const hit = chain[i]!;
    if (hit.frame !== 'asis' || (hit.anchor.range[0] === 0) === (hit.anchor.range[1] === 1))
      return hit;
    const base = byLine.get(hit.anchor.piece);
    const matches = [];
    for (const j of [i - 1, i + 1]) {
      const mate = chain[j];
      if (!mate || mate.frame !== 'asis' || mate.anchor.range[0] || mate.anchor.range[1] !== 1)
        continue;
      const panel = byLine.get(mate.anchor.piece);
      for (const { guide, step: prior } of stitchedLines) {
        if (
          prior >= step ||
          guide.b.pieceId !== base?.pieceId ||
          guide.a.pieceId !== panel?.pieceId
        )
          continue;
        const line = path(hit),
          next = path(mate);
        if (!line || !next) continue;
        const range = surfaceJunction(
          line,
          hit.anchor.range,
          hit.anchor.lenMm,
          next,
          layerGuidePath(fixture, guide.b),
          layerGuidePath(fixture, guide.a),
        );
        if (range) matches.push(range);
      }
    }
    return matches.length === 1 ? { ...hit, anchor: { ...hit.anchor, range: matches[0]! } } : hit;
  }
  for (const { seam, a, b } of runs.applied) {
    const whole = seam.kind === 'edge';
    const map = (hit: AnchorHit, i: number, chain: AnchorHit[]) => {
      if (whole || held.has(seam.seamKey)) return side(hit, whole);
      const current = adjust(hit);
      if (current !== hit || seam.kind !== 'composite' || seam.stale) return side(current, false);
      return side(joinAtSurface(chain, i, steps.get(seam.seamKey) ?? -Infinity), false);
    };
    const aa = a.map(map),
      bb = b.map(map);
    if (!aa.every((s) => s !== undefined) || !bb.every((s) => s !== undefined)) {
      skipped.push(seam.seamKey);
      continue;
    }
    const stackedA = folds.stacked(seam.seamKey, a, b);
    const stackedB = folds.stacked(seam.seamKey, b, a);
    const review =
      held.has(seam.seamKey) ||
      checkOverlap(a, b, seam.kind === 'composite' && !stackedA && !stackedB);
    if (review) reviewed.add(seam.seamKey);
    // At a fold both plies travel the length of the mate. The second
    // ply walks the opposite way around the same outline. Keep the
    // original first pair, including the direction of a reversed chain.
    const reverse = seam.direction === 'reversed';
    for (let ply = 0; ply < (stackedA || stackedB ? 2 : 1); ply++) {
      const [sideA, ...tailA] = stackedA ? aa[ply]! : aa.flat();
      const [sideB, ...tailB] = stackedB ? bb[reverse ? 1 - ply : ply]! : bb.flat();
      const id = ply ? seam.seamKey + '-fold' : seam.seamKey;
      if (ply)
        foldedEdges.push({
          seamId: seam.seamKey,
          secondId: id,
          pieceId: (stackedA ? sideA : sideB).pieceId,
        });
      seams.push({
        id,
        name: ply ? 'fold seam' : review ? 'check overlap' : seam.kind + ' seam',
        operationNumber: seams.length + 1,
        direction: reverse !== Boolean(ply) ? 'reversed' : 'same',
        stitchOn: 'sewing',
        proportional: true,
        sideA,
        sideB,
        sideATail: tailA.length ? tailA : undefined,
        sideBTail: tailB.length ? tailB : undefined,
      });
    }
  }
  const stackedEdges = sheetStacks(
    card,
    byLine,
    seams.filter((s) => !held.has(s.id)),
  );
  // Coincident edges of plies stacked face to face are read in the
  // same material direction. Keep the unmodified card in the project.
  const aligned = seams.map((s) =>
    stackedEdges.some((p) => p.seamId === s.id) ? { ...s, direction: 'same' as const } : s,
  );
  const upright = new Map([...byLine].map(([key, p]) => [p.pieceId, runs.grainDeg.get(key) ?? 0]));
  const starts: PocketMount[] = [];
  const current = { ...fixture, sheetLayers: { ...sheets, card, guides: surface.guides } };
  const walked = walkSheetSeams(
    pocketEdges(current, aligned, runs.byKey, starts, grade),
    partial,
    upright,
  );
  const pocketMounts = pairPocketMounts(fixture, walked, starts);
  // Determine the unit ends from the assembly and its body locations
  // before using any seam correspondence to move the panels.
  const { joins, mounts } = assemblyMounts({ ...fixture, seams: walked }, []);
  const oriented = orientUnitJoins(walked, joins, mounts, partial);
  // Number supplemental stitches after the original rows. They keep
  // their manufacturing step, but cannot renumber the operator's edits.
  const closed = [...oriented];
  const order = (row: (typeof card.seams)[number]) => steps.get(row.seam_key) ?? Infinity;
  for (const row of card.seams.filter((r) => r.closeBelow).sort((a, b) => order(a) - order(b))) {
    const ids = row.closeBelow;
    if (!ids || row.stale || row.review) continue;
    const plan = returns.find((p) => p.source[0] === row.seam_key);
    const ends = ({ hit, openingAtStart }: PocketReturn['shell'][number]) => {
      const span = side(hit, false);
      if (span?.length !== 1) return;
      const edge = span[0]!,
        samples = edge.fitSewingSamples;
      const line = samples && edgeSections.get(samples);
      if (!line || line.from === line.to) return;
      return { edge, first: line.from < line.to === openingAtStart };
    };
    const additions: ShirtSeam[] = [];
    if (
      plan &&
      plan.source.every((key) => oriented.some((s) => s.id === key && !reviewed.has(key)))
    ) {
      for (const part of ['walls', 'shell'] as const) {
        const [a, b] = plan[part].map(ends),
          id = ids[part];
        if (!a || !b || closed.some((s) => s.id === id)) break;
        additions.push({
          id,
          name: part === 'walls' ? 'pocket bag seam' : 'side seam below pocket',
          operationNumber: closed.length + additions.length + 1,
          sideA: a.edge,
          sideB: b.edge,
          direction: a.first === b.first ? 'same' : 'reversed',
          stitchOn: 'sewing',
          proportional: true,
        });
      }
    }
    if (additions.length === 2) closed.push(...additions);
    else skipped.push(ids.walls, ids.shell);
  }
  const finishing = finishSheetEdges(
    fixture,
    card,
    stackedEdges,
    closed,
    reviewed,
    skipped,
    edgePortion,
  );
  const turns = new Map<
    ShirtSeam,
    { edge: ShirtSeam; waist: ShirtSeam; cover: ShirtSeam; via?: ShirtSeam }
  >();
  const covers = new Map<ShirtSeam, ShirtSeam>();
  // A facing can replace the last part of the shell in a compound
  // seam. Catch that free part only at the specified earlier guide.
  // Keep the actual, possibly curved, edge and its original length.
  for (const row of card.seams) {
    const id = row.seam_key + '-cover',
      shortId = id + '-end';
    if (!row.catchCoverAt) {
      if (row.catchCoverEndAt) skipped.push(shortId);
      continue;
    }
    const waist = closed.find((s) => s.id === row.seam_key);
    const line = stitchedLines.filter(
      ({ guide, step }) => guide.id === row.catchCoverAt + '-0' && step < order(row),
    );
    const guide = line[0]?.guide;
    const match =
      waist &&
      guide &&
      line.length === 1 &&
      row.status === 'confirmed' &&
      !row.stale &&
      !reviewed.has(waist.id) &&
      !held.has(waist.id) &&
      !closed.some((s) => s.id === id) &&
      coverAcrossFacing(fixture, waist, guide, partial, edgePortion);
    if (!match || !waist) {
      skipped.push(id);
      if (row.catchCoverEndAt) skipped.push(shortId);
      continue;
    }
    finishing.add(id);
    closed.push({
      id,
      name: 'Catch cover at facing',
      operationNumber: closed.length + 1,
      stitchOn: 'sewing',
      proportional: true,
      ...match,
    });
    const cover = closed.at(-1)!;
    covers.set(cover, waist);
    if (!row.catchCoverEndAt) continue;
    const source = card.seams.find((s) => s.seam_key === row.catchCoverEndAt);
    const stack = stackedEdges.find((s) => s.seamId === row.catchCoverEndAt);
    const edge = closed.find((s) => s.id === row.catchCoverEndAt);
    const finish =
      source?.turnUnderAt === waist.id &&
      source.status === 'confirmed' &&
      !source.stale &&
      !source.review &&
      edge &&
      stack &&
      !reviewed.has(edge.id) &&
      !held.has(edge.id) &&
      edge.operationNumber < waist.operationNumber &&
      !closed.some((s) => s.id === shortId) &&
      catchTurnEnd(
        fixture,
        waist,
        cover,
        edge,
        stack.upper,
        edgePortion,
        closed,
        row.catchEndFacing,
      );
    if (!finish || !edge) {
      skipped.push(shortId);
      continue;
    }
    // Thread each neighbouring pair at the same stations. The buttonhole
    // strip is not part of this join. Do not span across the facing.
    const facing = finish.facing;
    let via: ShirtSeam | undefined;
    if (facing) {
      const inner = shortId + '-facing';
      if (closed.some((s) => s.id === inner)) {
        skipped.push(shortId);
        continue;
      }
      via = {
        id: inner,
        name: 'Catch facing at turned end',
        operationNumber: closed.length + 1,
        stitchOn: 'sewing',
        proportional: true,
        direction: 'same',
        sideA: facing,
        sideB: finish.sideB,
      };
      finishing.add(inner);
      closed.push(via);
      turns.set(via, { edge, waist, cover });
    }
    finishing.add(shortId);
    closed.push({
      id: shortId,
      name: 'Catch turned end to notch',
      operationNumber: closed.length + 1,
      stitchOn: 'sewing',
      proportional: true,
      direction: 'same',
      sideA: finish.sideA,
      sideB: facing ?? finish.sideB,
    });
    turns.set(closed.at(-1)!, { edge, waist, cover, via });
  }
  const assembled = {
    ...fixture,
    seams: closed,
    sheetLayers: { ...sheets, guides: surface.guides },
  };
  const splitBridge = sheetSplitBridge(assembled, surface.guides);
  const sized = sizeSurfaceGuides(assembled, surface.guides);
  const ordered = orderSurfaceGuides(
    { ...assembled, sheetLayers: { ...sheets, guides: sized } },
    sized,
  );
  const absent = card.operations
    .filter((op) => op.bridgeTurns && !splitBridge)
    .map((op) => 'bridge-' + op.operationNumber);
  const turnStitches = stitchTurnedBands(
    {
      ...assembled,
      layerGuides: ordered,
      sheetLayers: { ...assembled.sheetLayers, guides: ordered },
    },
    stackedEdges,
    reviewed,
    absent,
  );
  const guides = [...ordered, ...(splitBridge?.guides ?? []), ...turnStitches];
  return {
    ...fixture,
    seams: assembled.seams,
    sheetLayers: {
      ...sheets,
      notchPlans: sheetNotchPlans(assembled, covers, turns),
      guides,
      turnStitches,
      splitBridge,
      folds: [
        ...folds.marks,
        ...importedSeamTurns({ ...assembled, sheetLayers: { ...sheets, stackedEdges } }),
      ],
      verified: runs.verified,
      edgeSections,
      foldedEdges,
      stackedEdges,
      finishing,
      pocketMounts,
      unresolved: {
        surfaces: [...surface.unresolved, ...absent],
        skipped,
        stale: runs.stale.map((r) => r.seam.seamKey),
        missing: runs.orphan.map((r) => r.seam.seamKey),
        stillFits: runs.stale.filter((r) => r.stillFits).map((r) => r.seam.seamKey),
      },
    },
  };
}
