import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';
import { mapShirtPiece, shirtPieceDimensions, type ShirtPieceEdit, type ShirtPieceEdits } from './piece-edits';
import { allowanceStations, type AllowanceProfile } from './seam-allowance';
import { seamChains } from './seam-chain';
import { resolveSide, shirtConstructionFeatures, seamSpanFromSide, seamSpansOverlap, type ShirtCustomSeam, type ShirtSeamSpan } from './sewing';
import { stitchStations } from './contour-stitch';

export type SymmetryLink = Readonly<{ a: string; b: string; sewing: boolean }>;
type Piece = ShirtFixture['pieces'][number];

export function linkedPartner(links: readonly SymmetryLink[], pieceId: string) {
  const link = links.find(({ a, b }) => a === pieceId || b === pieceId);
  return link ? { link, id: link.a === pieceId ? link.b : link.a } : undefined;
}

type Station = { vertexId: string; pointMm: ShirtPoint };

export function symmetryStations(
  first: readonly Station[], second: readonly Station[], map: (point: ShirtPoint) => ShirtPoint, tolerance = 0.1,
) {
  const count = first.length;
  if (count < 3 || second.length !== count) return;
  const close = (point: ShirtPoint, target: ShirtPoint) =>
    Math.hypot(point.x - target.x, point.y - target.y) <= tolerance;
  const origin = map(first[0]!.pointMm);
  for (const [offset, vertex] of second.entries()) {
    if (!close(origin, vertex.pointMm)) continue;
    for (const order of [-1, 1] as const) {
      const match = (index: number) => second[(offset + order * index + count) % count]!;
      if (!first.every(({ pointMm }, index) => close(map(pointMm), match(index).pointMm))) continue;
      return { map, reversed: order === -1, vertices: new Map(first.map(({ vertexId }, index) => [vertexId, match(index).vertexId])) };
    }
  }
}

export function symmetryMatch(a: Piece, b: Piece, tolerance = 0.1) {
  const sumX = (a.cameraMm.minX + a.cameraMm.maxX + b.cameraMm.minX + b.cameraMm.maxX) / 2;
  const deltaY = (b.cameraMm.minY + b.cameraMm.maxY - a.cameraMm.minY - a.cameraMm.maxY) / 2;
  const map = ({ x, y }: ShirtPoint) => ({ x: sumX - x, y: y + deltaY });
  return symmetryStations(a.contours[0].vertices, b.contours[0].vertices, map, tolerance);
}

// Generated stations come from the original pair before any stitch moves.
// The two offsets can start at different corners and have opposite winding.
function insetStations(piece: Piece, edit?: ShirtPieceEdit) {
  if (!edit?.stitchInsetMm) return;
  const first = edit.moves.findIndex((m) => m.stitch);
  const initial = first < 0 ? edit : { ...edit, moves: edit.moves.slice(0, first) };
  return allowanceStations(undefined, [], mapShirtPiece(piece, initial).inset);
}

function mirrorAllowance(
  fixture: ShirtFixture, source: Piece, target: Piece,
  match: NonNullable<ReturnType<typeof symmetryMatch>>, profile?: AllowanceProfile,
  sourceEdit?: ShirtPieceEdit, targetEdit?: ShirtPieceEdit,
): AllowanceProfile | undefined {
  if (!profile) return;
  const stations = (piece: Piece) => allowanceStations(
    fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === piece.pieceId),
    piece.contours[0].vertices,
    shirtConstructionFeatures(fixture, piece.pieceId)?.seamAllowance?.sewing,
  );
  const stitch = symmetryStations(insetStations(source,sourceEdit) ?? stations(source),
    insetStations(target,targetEdit) ?? stations(target), match.map);
  if (!stitch) throw new Error('Unlink the mirrored pieces to edit their separate stitch contours.');
  function targetId(id: string) {
    const mapped = stitch!.vertices.get(id);
    if (!mapped) throw new Error('A linked stitch point is no longer available.');
    return mapped;
  }
  const span = ({ from, to }: { from: string; to: string }) =>
    stitch.reversed ? { from: targetId(to), to: targetId(from) } : { from: targetId(from), to: targetId(to) };
  return {
    ...profile,
    edges: profile.edges.map((edge) => ({ ...span(edge), mm: edge.mm })),
    foldEdges: profile.foldEdges?.map(span),
    corners: profile.corners.map(({ at, kind }) => ({
      at: targetId(at),
      kind: stitch.reversed && kind === 'foldback-before' ? 'foldback-after'
        : stitch.reversed && kind === 'foldback-after' ? 'foldback-before' : kind,
    })),
  };
}

function mirrorEdit(
  fixture:ShirtFixture,source:Piece,
  edit: ShirtPieceEdit | undefined, targetEdit: ShirtPieceEdit | undefined, target: Piece,
  match: NonNullable<ReturnType<typeof symmetryMatch>>, name: string, allowanceProfile?: AllowanceProfile,
): ShirtPieceEdit {
  const dimensions = shirtPieceDimensions(target);
  const a=insetStations(source,edit) ?? stitchStations(fixture,source);
  const b=insetStations(target,targetEdit) ?? stitchStations(fixture,target);
  const stitch=a&&b&&symmetryStations(a,b,match.map);
  const targetId = (id: string) => {
    const mapped = match.vertices.get(id);
    if (!mapped) throw new Error('Unlink the patterns or restore the original contour point first.');
    return mapped;
  };
  return {
    ...targetEdit,
    name: targetEdit?.name ?? name,
    widthMm: edit?.widthMm ?? dimensions.widthMm,
    heightMm: edit?.heightMm ?? dimensions.heightMm,
    allowanceMm: edit?.allowanceMm,
    stitchInsetMm: edit?.stitchInsetMm,
    zeroAllowance: edit?.zeroAllowance,
    allowanceProfile,
    grainAngleDeg: edit?.grainAngleDeg === undefined ? undefined : (540 - edit.grainAngleDeg) % 360,
    moves: (edit?.moves ?? []).map((move) => {
      const first = targetId(move.vertexId);
      const last = move.endVertexId && targetId(move.endVertexId);
      const reverse = match.reversed && Boolean(last && (move.curveControl || move.edgeLength));
      return {
        ...move,
        vertexId: reverse ? last! : first,
        endVertexId: reverse ? first : last,
        dx: -move.dx,
        stitch:move.stitch && {offsets:move.stitch.offsets.map(({vertexId,dx,dy})=>{
          const id=stitch?.vertices.get(vertexId);
          if(!id)throw new Error('Unlink the mirrored pieces to edit their separate stitch contours.');
          return {vertexId:id,dx:-dx,dy};
        })},
        offsets: move.offsets?.map(({ vertexId, dx, dy }) => ({ vertexId: targetId(vertexId), dx: -dx, dy })),
        curveControl: reverse && move.curveControl
          ? move.curveControl === 'startControl' ? 'endControl' : 'startControl'
          : move.curveControl,
        edgeLength: reverse && move.edgeLength ? {
          ...move.edgeLength, anchor: move.edgeLength.anchor === 'center' ? 'center' :
            move.edgeLength.anchor === 'start' ? 'end' : 'start',
        } : move.edgeLength,
      };
    }),
  };
}

export function syncSymmetryEdits(
  fixture: ShirtFixture, links: readonly SymmetryLink[], previous: ShirtPieceEdits, requested: ShirtPieceEdits,
  firstSide?: string,
): ShirtPieceEdits {
  if (!links.length || requested === previous && !firstSide) return requested;
  let result = requested;
  for (const { a, b } of links) {
    const geometryChanged = (id: string) => {
      const old = previous[id], next = requested[id];
      return old?.widthMm !== next?.widthMm || old?.heightMm !== next?.heightMm ||
        old?.moves !== next?.moves || old?.allowanceMm !== next?.allowanceMm ||
        old?.stitchInsetMm !== next?.stitchInsetMm || old?.zeroAllowance !== next?.zeroAllowance ||
        old?.allowanceProfile !== next?.allowanceProfile || old?.grainAngleDeg !== next?.grainAngleDeg;
    };
    const sourceId = firstSide && [a, b].includes(firstSide) ? firstSide :
      geometryChanged(a) ? a : geometryChanged(b) ? b : undefined;
    if (!sourceId) continue;
    const targetId = sourceId === a ? b : a;
    const source = fixture.pieces.find(({ pieceId }) => pieceId === sourceId);
    const target = fixture.pieces.find(({ pieceId }) => pieceId === targetId);
    const match = source && target && symmetryMatch(source, target);
    if (!source || !target || !match) throw new Error('Linked outlines no longer match. Restore the contour or unlink the pair.');
    result = { ...result, [targetId]: mirrorEdit(fixture,source,requested[sourceId], requested[targetId], target, match,
      fixture.pieceDisplayNames.get(targetId) ?? targetId,
      mirrorAllowance(fixture, source, target, match, requested[sourceId]?.allowanceProfile,
        requested[sourceId], requested[targetId])) };
  }
  return result;
}

function sourceSeam(seam: ShirtSeam): ShirtCustomSeam {
  const [a, b] = seamChains(seam);
  return {
    id: seam.id, name: seam.name, direction: seam.direction, stitchOn: seam.stitchOn,
    operationNumber: seam.operationNumber, finish: seam.finish, zipper: seam.zipper, pressFlat: seam.pressFlat,
    plannedRatio: seam.plannedRatio, equalLength: seam.equalLength, proportional: seam.proportional,
    notchSections: seam.notchSections, skipFoldMirror: seam.skipFoldMirror, preserveBaseGeometry: true,
    allowancePress: seam.allowancePress, sectionEase: seam.sectionEase,
    a: seamSpanFromSide(a[0]!), b: seamSpanFromSide(b[0]!),
    aTail: a.length > 1 ? a.slice(1).map(seamSpanFromSide) : undefined,
    bTail: b.length > 1 ? b.slice(1).map(seamSpanFromSide) : undefined,
  };
}

const spans = (op: ShirtCustomSeam) => [op.a, ...op.aTail ?? [], op.b, ...op.bTail ?? []];
const trimOf = (span: ShirtSeamSpan) => span.trim ?? [0, 0];
function sameSpan(a: ShirtSeamSpan, b: ShirtSeamSpan) {
  return a.pieceId === b.pieceId && a.from === b.from && a.to === b.to &&
    Boolean(a.crossesOrigin) === Boolean(b.crossesOrigin) &&
    trimOf(a).every((part, i) => Math.abs(part - trimOf(b)[i]!) < 1e-7);
}
function courseOrder(a: ShirtCustomSeam, b: ShirtCustomSeam): 'same' | 'swapped' | undefined {
  const reverse = (chain: readonly ShirtSeamSpan[]) => [...chain].reverse().map((span) => ({
    ...span, walkBackward: span.walkBackward ? undefined : true as const,
  }));
  function oriented(op: ShirtCustomSeam) {
    const second = [op.b, ...op.bTail ?? []];
    return [[op.a, ...op.aTail ?? []], op.direction === 'reversed' ? reverse(second) : second] as const;
  }
  const [a1, a2] = oriented(a);
  const [b1, b2] = oriented(b);
  const sameChain = (first: readonly ShirtSeamSpan[], second: readonly ShirtSeamSpan[]) =>
    first.length === second.length && first.every((span, index) => sameSpan(span, second[index]!) &&
      Boolean(span.walkBackward) === Boolean(second[index]!.walkBackward));
  const equivalent = (first: readonly ShirtSeamSpan[], second: readonly ShirtSeamSpan[]) =>
    (sameChain(a1, first) && sameChain(a2, second)) ||
    (sameChain(a1, reverse(first)) && sameChain(a2, reverse(second)));
  if (equivalent(b1, b2)) return 'same';
  if (equivalent(b2, b1)) return 'swapped';
}

function adoptMirror(mirrored: ShirtCustomSeam, target: ShirtCustomSeam): ShirtCustomSeam {
  // Section targets refer to concrete notch identities on this garment side.
  const result = { ...mirrored, id: target.id, operationNumber: target.operationNumber, sectionEase: target.sectionEase };
  if (!target.preserveBaseGeometry) return result;
  const reversed = target.direction === 'same' ? 'reversed' : 'same';
  const originalOrder = courseOrder(mirrored, target);
  const order = originalOrder ?? courseOrder(mirrored, { ...target, direction: reversed });
  if (!order) throw new Error('Unlink the mirrored patterns before moving the ends of an imported seam.');
  return {
    ...result, a: target.a, b: target.b, aTail: target.aTail, bTail: target.bTail, preserveBaseGeometry: true,
    direction: originalOrder ? target.direction : reversed,
    plannedRatio: order === 'swapped' && mirrored.plannedRatio !== undefined ? 1 / mirrored.plannedRatio : mirrored.plannedRatio,
    allowancePress: order === 'swapped' && mirrored.allowancePress !== undefined && mirrored.allowancePress !== 'open'
      ? mirrored.allowancePress === 'toward-a' ? 'toward-b' : 'toward-a'
      : mirrored.allowancePress,
  };
}

function overlaps(fixture: ShirtFixture, a: ShirtCustomSeam, b: ShirtCustomSeam) {
  const first = spans(a).map((span) => resolveSide(fixture, span));
  const second = spans(b).map((span) => resolveSide(fixture, span));
  return first.some((part) => second.some((other) => seamSpansOverlap(part, other)));
}

export function mirrorShirtSeam(fixture: ShirtFixture, links: readonly SymmetryLink[], operation: ShirtCustomSeam) {
  const parts = spans(operation);
  if (!parts.some(({ pieceId }) => linkedPartner(links, pieceId)?.link.sewing)) return;
  const pieces = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
  const correspondences = new Map<string, { piece: Piece; match: NonNullable<ReturnType<typeof symmetryMatch>> }>();
  for (const { pieceId } of parts) {
    if (correspondences.has(pieceId)) continue;
    const pair = linkedPartner(links, pieceId);
    if (!pair?.link.sewing) return;
    const source = pieces.get(pieceId);
    const target = pieces.get(pair.id);
    const match = source && target && symmetryMatch(source, target);
    if (!target || !match) return;
    correspondences.set(pieceId, { piece: target, match });
  }
  function mirror(span: ShirtSeamSpan): ShirtSeamSpan {
    const { piece, match } = correspondences.get(span.pieceId)!;
    const side = resolveSide(fixture, span);
    const first = match.vertices.get(side.vertexIds[0]!)!;
    const last = match.vertices.get(side.vertexIds.at(-1)!)!;
    const [from, to] = match.reversed ? [last, first] : [first, last];
    const vertices = piece.contours[0].vertices;
    return {
      pieceId: piece.pieceId, from, to,
      crossesOrigin: vertices.findIndex(({ vertexId }) => vertexId === from) >
        vertices.findIndex(({ vertexId }) => vertexId === to) || undefined,
      walkBackward: match.reversed !== Boolean(span.walkBackward) ? true : undefined,
      trim: match.reversed && span.trim ? [span.trim[1], span.trim[0]] : span.trim,
    };
  }
  const mirrored = {
    ...operation, a: mirror(operation.a), b: mirror(operation.b),
    aTail: operation.aTail?.map(mirror), bTail: operation.bTail?.map(mirror),
    symmetryPeer: undefined, preserveBaseGeometry: undefined, operationNumber: undefined,
    sectionEase: undefined,
  };
  if (overlaps(fixture, mirrored, operation)) return;
  return mirrored;
}

export function syncSymmetrySeams(
  fixture: ShirtFixture, links: readonly SymmetryLink[], previous: readonly ShirtCustomSeam[],
  requested: readonly ShirtCustomSeam[], seedExisting = false,
) {
  if (!links.length && !previous.some(({ symmetryPeer }) => symmetryPeer)) return requested;
  const base = new Map(fixture.seams.map((seam) => [seam.id, sourceSeam(seam)]));
  const results = new Map(requested.map((seam) => [seam.id, seam]));
  const old = new Map(previous.map((seam) => [seam.id, seam]));
  const visited = new Set<string>();
  const paired = (operation: ShirtCustomSeam, partner: ShirtCustomSeam) => {
    results.set(operation.id, { ...operation, symmetryPeer: partner.id });
    results.set(partner.id, { ...partner, symmetryPeer: operation.id });
    visited.add(operation.id);
    visited.add(partner.id);
  };
  const detached = (seam: ShirtCustomSeam | undefined) => {
    if (seam?.symmetryPeer) results.set(seam.id, { ...seam, symmetryPeer: undefined });
  };
  for (const prior of previous) {
    const peer = prior.symmetryPeer && old.get(prior.symmetryPeer);
    if (!peer || visited.has(prior.id)) continue;
    visited.add(prior.id);
    visited.add(peer.id);
    const a = results.get(prior.id);
    const b = results.get(peer.id);
    const current = b && b !== peer && a === prior ? b : a ?? b;
    const mirrored = current && mirrorShirtSeam(fixture, links, current);
    if (!current || !mirrored) {
      if (!seedExisting && current && ((a && a !== prior) || (b && b !== peer)))
        throw new Error('Turn off linked sewing before moving one seam to an unlinked edge.');
      detached(a);
      detached(b);
      continue;
    }
    if (!a || !b) {
      if (base.has(prior.id) || base.has(peer.id)) {
        detached(a);
        detached(b);
      } else {
        results.delete(prior.id);
        results.delete(peer.id);
      }
      continue;
    }
    if (a === prior && b === peer) continue;
    if (current.zipper) throw new Error('Turn off linked sewing before fitting a zipper.');
    const other = current.id === a.id ? b : a;
    if ([...new Map([...base, ...results]).values()].some((item) =>
      item.id !== current.id && item.id !== other.id && overlaps(fixture, item, mirrored)))
      throw new Error('The mirrored seam overlaps an existing operation. Free that edge or turn off linked sewing.');
    paired(current, adoptMirror(mirrored, other));
  }
  const candidates = seedExisting ? [...new Map([...base, ...results]).values()] : [...results.values()];
  for (const candidate of candidates) {
    const operation = results.get(candidate.id) ?? candidate;
    if (visited.has(operation.id) || operation.symmetryPeer ||
      (!seedExisting && old.get(operation.id) === operation) || operation.zipper || operation.id.startsWith('layer:')) continue;
    const mirrored = mirrorShirtSeam(fixture, links, operation);
    if (!mirrored) continue;
    const options = [...new Map([...base, ...results]).values()];
    const existing = options.find((item) => item.id !== operation.id && courseOrder(item, mirrored));
    if (existing?.symmetryPeer || existing?.zipper) continue;
    if (options.some((item) => item.id !== operation.id && item.id !== existing?.id && overlaps(fixture, item, mirrored)))
      throw new Error('The mirrored seam overlaps an existing operation. Free that edge or turn off linked sewing.');
    const id = existing?.id ?? 'symmetry:' + operation.id;
    if (!existing && results.has(id)) throw new Error('The mirror seam ID is already in use.');
    paired(operation, existing ? adoptMirror(mirrored, existing) : { ...mirrored, id });
  }
  const ordered = [...results.values()];
  return ordered.length === requested.length && ordered.every((seam, index) => seam === requested[index]) ? requested : ordered;
}
