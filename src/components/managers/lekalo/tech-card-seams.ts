import type { common_TechCard } from 'api/proto-http/admin';
import { rowFromHand } from 'components/managers/tech-card/components/assembly-seams/seam-actions';
import { segmentPiece } from 'lib/assembly-skeleton/geometry';
import type { PieceGeom, Pt2 } from 'lib/assembly-skeleton/types';
import type { PieceDTO } from 'lib/nesting/types';
import { grainRotation } from 'lib/pom/upright';
import {
  candidateSideParts,
  expandSidePart,
  fromWire,
  newSeamKey,
  resolveSeamDecisions,
  type SidePart,
  type StoredSeam,
} from 'lib/seams';
import { runById } from 'lib/seams/frame';
import { ulid } from 'utils/ulid';

import { shirtPatternWriteJob } from './export-pattern';
import type { ShirtDxfSource } from './export-project';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamSpanBetweenPositions } from './seam-span';
import { shirtSeamDisplaySides, type ShirtCustomSeam, type ShirtSeamSpan } from './sewing';

export type TechCardSeamIssue = Readonly<{
  code:
    | 'piece-unmapped'
    | 'piece-ambiguous'
    | 'seam-stale'
    | 'seam-unsupported'
    | 'seam-unresolved'
    | 'seam-too-many-spans'
    | 'seam-invalid';
  detail: string;
  seamKey?: string;
}>;

export type TechCardSeamContext = Readonly<{
  techCardId: number;
  scopeKey: string;
  pieceLineKeys: ReadonlyMap<string, string>;
  managedSeamKeys: ReadonlySet<string>;
}>;

export type LekaloSeamOperation = Readonly<{
  seamKey: string;
  operationNumber?: number;
  operationHistoryKey: string;
  pieceLineKeys: readonly string[];
  press?: LekaloSeamPress;
}>;

export type LekaloSeamPress = Readonly<{
  operationType: 'TECH_CARD_OPERATION_TYPE_PRESS' | 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN';
  work: 'press_flat' | 'press_open' | 'press_to_one_side';
  pressAction:
    | 'TECH_CARD_PRESS_ACTION_PRESS_FLAT'
    | 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE'
    | 'TECH_CARD_PRESS_ACTION_UNKNOWN';
  towardPieceLineKey?: string;
}>;

export type LekaloSeamSync = Readonly<{
  upsert: readonly StoredSeam[];
  delete: readonly string[];
  operations: readonly LekaloSeamOperation[];
}>;

export type LoadedTechCardSeams = Readonly<{
  seams: readonly ShirtCustomSeam[];
  context: TechCardSeamContext;
  issues: readonly TechCardSeamIssue[];
}>;

export type PreparedTechCardSeams = Readonly<{
  seams: readonly ShirtCustomSeam[];
  sync: LekaloSeamSync;
  issues: readonly TechCardSeamIssue[];
}>;

const normalizedName = (value: string | undefined) =>
  (value ?? '').trim().normalize('NFKC').toLocaleLowerCase();

const pieceOfTarget = (target: string) => {
  const at = target.lastIndexOf('#');
  return at < 0 ? target : target.slice(0, at);
};

const aliasScope = (alias: { fabricPurpose?: string; bomLineKey?: string }) => {
  const purpose = (alias.fabricPurpose ?? '').trim();
  return purpose && purpose !== 'TECH_CARD_BOM_PURPOSE_UNSET'
    ? purpose
    : (alias.bomLineKey ?? '').trim();
};

export function techCardPieceBindings(
  fixture: ShirtFixture,
  card: common_TechCard,
  scopeKey: string,
): {
  byPiece: Map<string, string>;
  slotPieceKeys: Set<string>;
  issues: TechCardSeamIssue[];
} {
  const cardPieces = card.techCard?.pieces ?? [];
  const aliases = (card.techCard?.pieceDxfAliases?.items ?? []).filter(
    (alias) => aliasScope(alias) === scopeKey,
  );
  const slotPieceKeys = new Set(
    aliases.map((alias) => (alias.pieceLineKey ?? '').trim()).filter(Boolean),
  );
  const byPiece = new Map<string, string>();
  const issues: TechCardSeamIssue[] = [];

  for (const piece of fixture.pieces) {
    const projection = fixture.tableProjection.pieces.find(
      (candidate) => candidate.pieceId === piece.pieceId,
    );
    const lineKeys = new Set(
      [piece.pieceLineKey, projection?.pieceLineKey].map(normalizedName).filter(Boolean),
    );
    const names = new Set(
      [piece.pieceId, projection?.pieceId, fixture.pieceDisplayNames.get(piece.pieceId)]
        .map(normalizedName)
        .filter(Boolean),
    );
    // The card's ordinary piece review keeps the physical DXF block spelling. Unlike pieceId,
    // this includes the edited size (BP_1_M) and survives the editor's export/read-back cycle.
    const blockNames = new Set([piece.block].map(normalizedName).filter(Boolean));
    const exactLineKeys = new Set<string>();
    for (const cardPiece of cardPieces) {
      const lineKey = (cardPiece.lineKey ?? '').trim();
      if (lineKey && lineKeys.has(normalizedName(lineKey))) exactLineKeys.add(lineKey);
    }
    const aliasCandidates = new Set<string>();
    for (const alias of aliases) {
      const lineKey = (alias.pieceLineKey ?? '').trim();
      const blockName = normalizedName(alias.blockName);
      if (lineKey && (blockNames.has(blockName) || names.has(blockName) || lineKeys.has(blockName)))
        aliasCandidates.add(lineKey);
    }
    const nameCandidates = new Set<string>();
    if (!exactLineKeys.size && !aliasCandidates.size) {
      for (const cardPiece of cardPieces) {
        const lineKey = (cardPiece.lineKey ?? '').trim();
        const name = normalizedName(cardPiece.name);
        if (lineKey && (blockNames.has(name) || names.has(name))) nameCandidates.add(lineKey);
      }
    }
    const candidates = exactLineKeys.size
      ? exactLineKeys
      : aliasCandidates.size
        ? aliasCandidates
        : nameCandidates;
    if (candidates.size === 1) byPiece.set(piece.pieceId, [...candidates][0]!);
    else if (candidates.size > 1)
      issues.push({
        code: 'piece-ambiguous',
        detail: `${piece.pieceId} matches more than one card piece.`,
      });
  }

  const claimed = new Map<string, string[]>();
  for (const [pieceId, lineKey] of byPiece)
    claimed.set(lineKey, [...(claimed.get(lineKey) ?? []), pieceId]);
  for (const [lineKey, pieceIds] of claimed) {
    if (pieceIds.length < 2) continue;
    for (const pieceId of pieceIds) byPiece.delete(pieceId);
    issues.push({
      code: 'piece-ambiguous',
      detail: `${pieceIds.join(', ')} all match card piece ${lineKey}.`,
    });
  }
  return { byPiece, slotPieceKeys, issues };
}

const distance = (a: ShirtPoint | Pt2, b: ShirtPoint | Pt2) => {
  const ax = Array.isArray(a) ? a[0] : a.x;
  const ay = Array.isArray(a) ? a[1] : a.y;
  const bx = Array.isArray(b) ? b[0] : b.x;
  const by = Array.isArray(b) ? b[1] : b.y;
  return Math.hypot(bx - ax, by - ay);
};

function polygonArea(points: readonly ShirtPoint[]) {
  let twice = 0;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const next = points[(index + 1) % points.length]!;
    twice += point.x * next.y - next.x * point.y;
  }
  return Math.abs(twice) / 2;
}

export function techCardPatternGeometry(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  pieceLineKeys: ReadonlyMap<string, string>,
) {
  const job = shirtPatternWriteJob(fixture, source);
  const pieces: PieceGeom[] = [];
  const grainDeg = new Map<string, number>();
  for (const spec of job.pieces) {
    const lineKey = pieceLineKeys.get(spec.identity);
    const size = spec.sizes[0];
    const outline = size?.seam ?? size?.cut;
    if (!lineKey || !size || !outline || outline.length < 3) continue;
    const minX = Math.min(...outline.map(({ x }) => x));
    const minY = Math.min(...outline.map(({ y }) => y));
    // Keep the editor's drawing translation while selecting spans. Stored anchors are written in
    // the piece frame, so the card may normalize this same contour on read without changing them.
    const point = ({ x, y }: ShirtPoint) => ({ x: x / 10, y: y / 10 });
    const poly = outline.map(point);
    const grain = size.grain
      ? [
          {
            layer: '7',
            angleDeg: size.grain.angleDeg,
            lengthCm: distance(size.grain.a, size.grain.b) / 10,
            a: point(size.grain.a),
            b: point(size.grain.b),
          },
        ]
      : undefined;
    const dto: PieceDTO = {
      id: pieces.length + 1,
      name: spec.displayName,
      blockName: spec.identity,
      layer: size.seam ? '14' : '1',
      grain,
      inner: size.notches.map((notch) => ({
        layer: '4',
        closed: false,
        pts: [point(notch.at), point(notch.seg[1])],
      })),
      source: source.fileName,
      poly,
      bboxW: (Math.max(...outline.map(({ x }) => x)) - minX) / 10,
      bboxH: (Math.max(...outline.map(({ y }) => y)) - minY) / 10,
      areaCm2: polygonArea(outline) / 100,
      originX: 0,
      originY: 0,
    };
    pieces.push(
      segmentPiece({
        pieceKey: lineKey,
        name: spec.displayName,
        piece: dto,
        piecesPerGarment: spec.piecesPerGarment,
        cutSymmetry: null,
        cloth: null,
        fused: spec.fused,
      }),
    );
    grainDeg.set(lineKey, grainRotation(dto));
  }
  return {
    pieces,
    byKey: new Map(pieces.map((piece) => [piece.pieceKey, piece])),
    grainDeg,
  };
}

type Projection = { arc: number; gap: number; position: number };

function projectToRing(point: Pt2, ring: readonly Pt2[]): Projection {
  let walked = 0;
  let best: Projection | undefined;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index]!;
    const b = ring[(index + 1) % ring.length]!;
    const length = distance(a, b);
    if (!(length > 0)) continue;
    const share = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1])) / (length * length),
      ),
    );
    const hit: Pt2 = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    const gap = distance(point, hit);
    if (!best || gap < best.gap)
      best = { arc: walked + length * share, gap, position: index + share };
    walked += length;
  }
  if (!best) throw new Error('The sewing contour has no measurable edge.');
  return best;
}

function ringLength(ring: readonly Pt2[]) {
  return ring.reduce(
    (total, point, index) => total + distance(point, ring[(index + 1) % ring.length]!),
    0,
  );
}

function unwrap(values: readonly number[], period: number) {
  if (!values.length || !(period > 0)) return [];
  const out = [values[0]!];
  for (let index = 1; index < values.length; index += 1) {
    const previous = out[index - 1]!;
    let value = values[index]!;
    while (value - previous > period / 2) value -= period;
    while (value - previous < -period / 2) value += period;
    out.push(value);
  }
  return out;
}

function partsOfPath(geom: PieceGeom, points: readonly ShirtPoint[]): SidePart[] {
  if (points.length < 2 || geom.rs.length < 3) return [];
  const perimeter = ringLength(geom.rs);
  const arcs = unwrap(
    points.map((point) => projectToRing([point.x, point.y], geom.rs).arc),
    perimeter,
  );
  if (arcs.length < 2) return [];
  const low = Math.min(arcs[0]!, arcs.at(-1)!);
  const high = Math.max(arcs[0]!, arcs.at(-1)!);
  if (high - low < 0.5 || high - low >= perimeter - 0.05) return [];
  const parts: SidePart[] = [];
  for (const edge of geom.edges) {
    const start = projectToRing(edge.pts[0]!, geom.rs).arc;
    for (let turn = -2; turn <= 2; turn += 1) {
      const edgeStart = start + turn * perimeter;
      const from = Math.max(low, edgeStart);
      const to = Math.min(high, edgeStart + edge.lenMm);
      if (to - from < 0.05) continue;
      const range = [from - edgeStart, to - edgeStart] as const;
      parts.push(
        range[0] <= 0.05 && range[1] >= edge.lenMm - 0.05
          ? { target: edge.id }
          : { target: edge.id, range },
      );
    }
  }
  return parts;
}

function pointAtPolyline(points: readonly Pt2[], distanceMm: number): Pt2 {
  let walked = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const length = distance(a, b);
    if (walked + length >= distanceMm) {
      const share = length ? (distanceMm - walked) / length : 0;
      return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    }
    walked += length;
  }
  return points.at(-1)!;
}

function polylineWindow(points: readonly Pt2[], from: number, to: number): Pt2[] {
  const out = [pointAtPolyline(points, from)];
  let walked = 0;
  for (let index = 1; index < points.length; index += 1) {
    walked += distance(points[index - 1]!, points[index]!);
    if (walked > from + 0.01 && walked < to - 0.01) out.push(points[index]!);
  }
  out.push(pointAtPolyline(points, to));
  return out;
}

function spanOfPart(
  fixture: ShirtFixture,
  geom: PieceGeom,
  part: SidePart,
  pieceId: string,
): ShirtSeamSpan | undefined {
  const piece = fixture.pieces.find((candidate) => candidate.pieceId === pieceId);
  const run = runById(geom, part.target, 3);
  if (!piece || !run || run.pts.length < 2) return undefined;
  const from = Math.max(0, Math.min(run.lenMm, part.range?.[0] ?? 0));
  const to = Math.max(from, Math.min(run.lenMm, part.range?.[1] ?? run.lenMm));
  if (to - from < 0.5) return undefined;
  const selected = polylineWindow(run.pts, from, to);
  const cut = piece.contours[0]?.vertices.map(({ pointMm }) => [pointMm.x, pointMm.y] as Pt2);
  if (!cut || cut.length < 3) return undefined;
  const positions = unwrap(
    selected.map((point) => projectToRing(point, cut).position),
    cut.length,
  );
  if (positions.length < 2) return undefined;
  return seamSpanBetweenPositions(piece, positions[0]!, positions.at(-1)!);
}

function customSeamOf(
  fixture: ShirtFixture,
  row: StoredSeam,
  operationNumber: number | undefined,
  geoms: ReturnType<typeof techCardPatternGeometry>,
  pieceIdByLineKey: ReadonlyMap<string, string>,
  index: number,
): ShirtCustomSeam | TechCardSeamIssue {
  if (row.stale)
    return { code: 'seam-stale', detail: 'The card seam is stale.', seamKey: row.seamKey };
  if (row.direction !== 'same' && row.direction !== 'reversed')
    return {
      code: 'seam-unsupported',
      detail: 'The card seam has no sewing direction.',
      seamKey: row.seamKey,
    };
  const resolved = resolveSeamDecisions([row], geoms.pieces, {
    nameOf: (lineKey) => geoms.byKey.get(lineKey)?.name ?? lineKey,
  }).applied[0];
  if (!resolved?.candidate)
    return {
      code: 'seam-unresolved',
      detail: 'The card seam does not resolve on the slot file.',
      seamKey: row.seamKey,
    };
  const side = (which: 'a' | 'b') => {
    const parts = candidateSideParts(resolved.candidate!, which, geoms.byKey).flatMap((part) =>
      expandSidePart(part, geoms.byKey),
    );
    return parts.flatMap((part) => {
      const lineKey = pieceOfTarget(part.target);
      const pieceId = pieceIdByLineKey.get(lineKey);
      const geom = geoms.byKey.get(lineKey);
      const span = pieceId && geom ? spanOfPart(fixture, geom, part, pieceId) : undefined;
      return span ? [span] : [];
    });
  };
  const a = side('a');
  const b = side('b');
  if (!a.length || !b.length)
    return {
      code: 'seam-unresolved',
      detail: 'The card seam span does not map to editor vertices.',
      seamKey: row.seamKey,
    };
  if (a.length > 16 || b.length > 16)
    return {
      code: 'seam-too-many-spans',
      detail: 'The card seam has more spans than the editor can store.',
      seamKey: row.seamKey,
    };
  return {
    id: `card-${row.seamKey}`,
    name: `seam ${index + 1}`,
    direction: row.direction,
    stitchOn: 'sewing',
    ...(operationNumber ? { operationNumber, techCardOperationNumber: operationNumber } : {}),
    techCardSeamKey: row.seamKey,
    techCardOperationHistoryKey: ulid(),
    a: a[0]!,
    b: b[0]!,
    ...(a.length > 1 ? { aTail: a.slice(1) } : {}),
    ...(b.length > 1 ? { bTail: b.slice(1) } : {}),
  };
}

const issueResult = (value: ShirtCustomSeam | TechCardSeamIssue): value is TechCardSeamIssue =>
  'code' in value;

export function loadTechCardSeams(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  card: common_TechCard,
  scopeKey: string,
  existing: readonly ShirtCustomSeam[],
): LoadedTechCardSeams {
  const techCardId = card.id ?? 0;
  const bindings = techCardPieceBindings(fixture, card, scopeKey);
  const geoms = techCardPatternGeometry(fixture, source, bindings.byPiece);
  const pieceIdByLineKey = new Map(
    [...bindings.byPiece].map(([pieceId, lineKey]) => [lineKey, pieceId]),
  );
  const operationNumbers = new Map<string, number[]>();
  for (const operation of card.techCard?.operations ?? [])
    for (const seamKey of operation.seamKeys ?? [])
      operationNumbers.set(seamKey, [
        ...(operationNumbers.get(seamKey) ?? []),
        operation.operationNumber ?? 0,
      ]);
  const issues: TechCardSeamIssue[] = [];
  const imported: ShirtCustomSeam[] = [];
  const managedSeamKeys = new Set<string>();
  const projectSeamKeys = new Set(
    existing.map((seam) => seam.techCardSeamKey).filter((key): key is string => Boolean(key)),
  );
  let index = 0;
  for (const wire of card.seams ?? []) {
    const row = fromWire(wire);
    if (!row) continue;
    // Rejections, closures, surface placements and poses are card decisions, not Sewing-tool
    // joins. They stay untouched and do not become editor-owned rows.
    if (row.status !== 'confirmed' || !['edge', 'partial', 'composite'].includes(row.kind))
      continue;
    const pieceKeys = new Set([...row.sideA, ...row.sideB].map((anchor) => anchor.piece));
    const belongsToSlot = bindings.slotPieceKeys.size
      ? [...pieceKeys].every((pieceKey) => bindings.slotPieceKeys.has(pieceKey))
      : [...pieceKeys].every((pieceKey) => pieceIdByLineKey.has(pieceKey));
    if (!belongsToSlot) continue;
    const missing = [...pieceKeys].filter((pieceKey) => !pieceIdByLineKey.has(pieceKey));
    if (missing.length) {
      if (projectSeamKeys.has(row.seamKey)) managedSeamKeys.add(row.seamKey);
      issues.push({
        code: 'piece-unmapped',
        detail: `Card seam ${row.seamKey} references unmapped pieces: ${missing.join(', ')}.`,
        seamKey: row.seamKey,
      });
      continue;
    }
    const numbers = (operationNumbers.get(row.seamKey) ?? []).filter((number) => number > 0);
    const converted = customSeamOf(
      fixture,
      row,
      numbers.length === 1 ? numbers[0] : undefined,
      geoms,
      pieceIdByLineKey,
      index,
    );
    index += 1;
    if (issueResult(converted)) {
      if (projectSeamKeys.has(row.seamKey)) managedSeamKeys.add(row.seamKey);
      issues.push(converted);
      continue;
    }
    imported.push(converted);
    managedSeamKeys.add(row.seamKey);
  }

  const importedByKey = new Map(imported.map((seam) => [seam.techCardSeamKey!, seam]));
  const represented = new Set<string>();
  const seams = existing.flatMap((seam) => {
    const key = seam.techCardSeamKey;
    if (!key || !importedByKey.has(key)) return [seam];
    represented.add(key);
    const server = importedByKey.get(key)!;
    return [
      {
        ...seam,
        operationNumber: server.operationNumber,
        techCardOperationNumber: server.techCardOperationNumber,
        techCardOperationHistoryKey: seam.techCardOperationHistoryKey ?? ulid(),
      },
    ];
  });
  seams.push(...imported.filter((seam) => !represented.has(seam.techCardSeamKey!)));
  return {
    seams,
    context: { techCardId, scopeKey, pieceLineKeys: bindings.byPiece, managedSeamKeys },
    issues: [
      ...bindings.issues.filter((issue) =>
        existing.some((seam) =>
          [seam.a, seam.b, ...(seam.aTail ?? []), ...(seam.bTail ?? [])].some((span) =>
            issue.detail.startsWith(span.pieceId),
          ),
        ),
      ),
      ...issues,
    ],
  };
}

function pressOfSeam(
  seam: ShirtFixture['seams'][number],
  pieceLineKeys: ReadonlyMap<string, string>,
): LekaloSeamPress | undefined {
  const press = seam.allowancePress;
  if (press === 'open')
    return {
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN',
      work: 'press_open',
      pressAction: 'TECH_CARD_PRESS_ACTION_UNKNOWN',
    };
  if (press === 'toward-a' || press === 'toward-b') {
    const side = press === 'toward-a' ? seam.sideA : seam.sideB;
    return {
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
      work: 'press_to_one_side',
      pressAction: 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE',
      ...(pieceLineKeys.get(side.pieceId)
        ? { towardPieceLineKey: pieceLineKeys.get(side.pieceId) }
        : {}),
    };
  }
  if (seam.finish?.kind === 'plain-open' || seam.finish?.kind === 'plain-open-overlocked')
    return {
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN',
      work: 'press_open',
      pressAction: 'TECH_CARD_PRESS_ACTION_UNKNOWN',
    };
  if (seam.finish?.kind === 'plain-to-one-side')
    return {
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
      work: 'press_to_one_side',
      pressAction: 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE',
    };
  if (seam.pressFlat)
    return {
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
      work: 'press_flat',
      pressAction: 'TECH_CARD_PRESS_ACTION_PRESS_FLAT',
    };
}

export function prepareTechCardSeams(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  seams: readonly ShirtCustomSeam[],
  context: TechCardSeamContext,
  keys: Readonly<{
    seamKey?: () => string;
    operationHistoryKey?: () => string;
  }> = {},
): PreparedTechCardSeams {
  const geoms = techCardPatternGeometry(fixture, source, context.pieceLineKeys);
  const issues: TechCardSeamIssue[] = [];
  const prepared: ShirtCustomSeam[] = [];
  const upsert: StoredSeam[] = [];
  const operations: LekaloSeamOperation[] = [];
  for (const custom of seams) {
    const seam = fixture.seams.find((candidate) => candidate.id === custom.id);
    if (!seam) {
      issues.push({ code: 'seam-invalid', detail: `${custom.name} is absent from the editor.` });
      continue;
    }
    const sides = shirtSeamDisplaySides(fixture, seam);
    const mappedPieces = new Set<string>();
    const mapped = sides.map((side) =>
      side.flatMap((span) => {
        const lineKey = context.pieceLineKeys.get(span.pieceId);
        const geom = lineKey ? geoms.byKey.get(lineKey) : undefined;
        if (!lineKey || !geom) {
          issues.push({
            code: 'piece-unmapped',
            detail: `${span.pieceId} has no unique card piece name or line key.`,
            seamKey: custom.techCardSeamKey,
          });
          return [];
        }
        mappedPieces.add(lineKey);
        return partsOfPath(geom, span.samples);
      }),
    );
    if (mapped.some((side) => side.length === 0)) {
      issues.push({
        code: 'seam-unresolved',
        detail: `${custom.name} does not select a card sewing edge.`,
        seamKey: custom.techCardSeamKey,
      });
      continue;
    }
    const seamKey = custom.techCardSeamKey ?? keys.seamKey?.() ?? newSeamKey();
    const operationHistoryKey =
      custom.techCardOperationHistoryKey ?? keys.operationHistoryKey?.() ?? ulid();
    const row = rowFromHand(
      mapped[0],
      mapped[1],
      geoms.byKey,
      {
        pieces: geoms.pieces,
        grainDeg: null,
        nameOf: (lineKey) => geoms.byKey.get(lineKey)?.name ?? lineKey,
        size: fixture.projection.sizeToken,
      },
      {
        direction: custom.direction,
        seamKey,
      },
    );
    if (!row) {
      issues.push({
        code: 'seam-unresolved',
        detail: `${custom.name} cannot be stored as a card seam.`,
        seamKey,
      });
      continue;
    }
    const next = {
      ...custom,
      techCardSeamKey: seamKey,
      techCardOperationHistoryKey: operationHistoryKey,
    };
    prepared.push(next);
    upsert.push(row);
    const press = pressOfSeam(seam, context.pieceLineKeys);
    operations.push({
      seamKey,
      operationNumber: custom.techCardOperationNumber,
      operationHistoryKey,
      pieceLineKeys: [...mappedPieces],
      ...(press ? { press } : {}),
    });
  }
  const kept = new Set(prepared.map((seam) => seam.techCardSeamKey!));
  return {
    seams: prepared,
    sync: {
      upsert,
      delete: [...context.managedSeamKeys].filter((seamKey) => !kept.has(seamKey)),
      operations,
    },
    issues,
  };
}
