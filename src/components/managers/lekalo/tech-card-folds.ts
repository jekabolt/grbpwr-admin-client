import type { common_TechCard } from 'api/proto-http/admin';
import {
  foldFromLine,
  foldFromWire,
  pointOnSide,
  resolveFolds,
  sideOf,
  smallerSide,
  type FoldKind,
  type StoredFold,
} from 'lib/folds';
import { frameOf } from 'lib/seams';
import { fromUV } from 'lib/folds/geom';

import { resolveFoldAxis, savedClothFolds } from './cloth-fold';
import type { ShirtDxfSource } from './export-project';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { toPieceFraction, type PatternMark } from './pattern-marks';
import { shirtConstructionFeatures } from './sewing';
import { techCardPatternGeometry, techCardPieceBindings } from './tech-card-seams';

export type TechCardFoldIssue = Readonly<{
  code: 'piece-unmapped' | 'fold-invalid' | 'fold-stale' | 'fold-unresolved';
  detail: string;
  foldKey?: string;
}>;

export type TechCardFoldContext = Readonly<{
  techCardId: number;
  scopeKey: string;
  pieceLineKeys: ReadonlyMap<string, string>;
  managedFoldKeys: ReadonlySet<string>;
  rowsByKey: ReadonlyMap<string, StoredFold>;
  issues: readonly TechCardFoldIssue[];
}>;

export type LekaloFoldSync = Readonly<{
  upsert: readonly StoredFold[];
  delete: readonly string[];
  links: readonly Readonly<{ foldKey: string; pieceLineKey: string }>[];
}>;

export type LoadedTechCardFolds = Readonly<{
  marks: readonly PatternMark[];
  context: TechCardFoldContext;
  issues: readonly TechCardFoldIssue[];
}>;

export type PreparedTechCardFolds = Readonly<{
  marks: readonly PatternMark[];
  sync: LekaloFoldSync;
  issues: readonly TechCardFoldIssue[];
}>;

const point = ([x, y]: readonly [number, number]): ShirtPoint => ({ x, y });
const tuple = ({ x, y }: ShirtPoint): [number, number] => [x, y];

function cardMarkOf(
  fixture: ShirtFixture,
  pieceId: string,
  row: StoredFold,
  geometry: ReturnType<typeof techCardPatternGeometry>,
): PatternMark | TechCardFoldIssue {
  const piece = fixture.pieces.find((candidate) => candidate.pieceId === pieceId);
  const geom = geometry.byKey.get(row.pieceKey);
  if (!piece || !geom)
    return {
      code: 'piece-unmapped',
      detail: `Card fold ${row.foldKey} has no editor piece.`,
      foldKey: row.foldKey,
    };
  if (row.stale)
    return {
      code: 'fold-stale',
      detail: `Card fold ${row.foldKey} is stale.`,
      foldKey: row.foldKey,
    };
  const resolved = resolveFolds([row], [geom], {
    grainDeg: geometry.grainDeg,
    nameOf: () => geom.name,
  });
  const fold = resolved.folds[row.pieceKey]?.[0];
  if (!fold)
    return {
      code: 'fold-unresolved',
      detail:
        resolved.unresolved[0]?.words ??
        `Card fold ${row.foldKey} does not resolve on the slot file.`,
      foldKey: row.foldKey,
    };
  const frame = frameOf(geom, geometry.grainDeg.get(row.pieceKey) ?? 0);
  const a = fromUV(frame, fold.a);
  const b = fromUV(frame, fold.b);
  const flip = fromUV(frame, fold.flipAt);
  return {
    id: `card-${row.foldKey}`,
    pieceId,
    mode: 'line',
    text: 'fold',
    guideline: true,
    foldGuide: true,
    points: [point(a), point(b)].map((value) => toPieceFraction(piece, value)),
    clothFold: {
      side: sideOf(a, b, flip),
      toward: row.kind === 'outward' ? 'outside' : 'inside',
      angle: 90,
    },
    techCardFoldKey: row.foldKey,
    techCardFoldKind: row.kind,
  };
}

const isIssue = (value: PatternMark | TechCardFoldIssue): value is TechCardFoldIssue =>
  'code' in value;

export function loadTechCardFolds(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  card: common_TechCard,
  scopeKey: string,
  existing: readonly PatternMark[],
): LoadedTechCardFolds {
  const bindings = techCardPieceBindings(fixture, card, scopeKey);
  const geometry = techCardPatternGeometry(fixture, source, bindings.byPiece);
  const pieceIdByLineKey = new Map(
    [...bindings.byPiece].map(([pieceId, lineKey]) => [lineKey, pieceId]),
  );
  const projectKeys = new Set(
    existing.flatMap(({ techCardFoldKey }) => (techCardFoldKey ? [techCardFoldKey] : [])),
  );
  const imported: PatternMark[] = [];
  const issues: TechCardFoldIssue[] = [];
  const managedFoldKeys = new Set<string>();
  const rowsByKey = new Map<string, StoredFold>();

  for (const wire of card.pieceFolds ?? []) {
    const pieceLineKey = (wire.pieceLineKey ?? '').trim();
    const belongsToSlot = bindings.slotPieceKeys.size
      ? bindings.slotPieceKeys.has(pieceLineKey)
      : pieceIdByLineKey.has(pieceLineKey);
    if (!belongsToSlot) continue;
    const row = foldFromWire(wire);
    if (!row) {
      const foldKey = (wire.foldKey ?? '').trim() || undefined;
      if (foldKey && projectKeys.has(foldKey)) managedFoldKeys.add(foldKey);
      issues.push({
        code: 'fold-invalid',
        detail: `Card fold ${foldKey ?? 'unknown'} cannot be read.`,
        ...(foldKey ? { foldKey } : {}),
      });
      continue;
    }
    rowsByKey.set(row.foldKey, row);
    const pieceId = pieceIdByLineKey.get(row.pieceKey);
    if (!pieceId) {
      if (projectKeys.has(row.foldKey)) managedFoldKeys.add(row.foldKey);
      issues.push({
        code: 'piece-unmapped',
        detail: `Card fold ${row.foldKey} references unmapped piece ${row.pieceKey}.`,
        foldKey: row.foldKey,
      });
      continue;
    }
    const converted = cardMarkOf(fixture, pieceId, row, geometry);
    if (isIssue(converted)) {
      if (projectKeys.has(row.foldKey)) managedFoldKeys.add(row.foldKey);
      issues.push(converted);
      continue;
    }
    imported.push(converted);
    managedFoldKeys.add(row.foldKey);
  }

  const importedByKey = new Map(imported.map((mark) => [mark.techCardFoldKey!, mark]));
  const represented = new Set<string>();
  const marks = existing.map((mark) => {
    const key = mark.techCardFoldKey;
    const server = key ? importedByKey.get(key) : undefined;
    if (!key || !server) return mark;
    represented.add(key);
    return { ...mark, techCardFoldKind: server.techCardFoldKind };
  });
  marks.push(...imported.filter((mark) => !represented.has(mark.techCardFoldKey!)));
  const contextIssues = [
    ...bindings.issues
      .filter((issue) => existing.some(({ pieceId }) => issue.detail.startsWith(pieceId)))
      .map(
        (issue): TechCardFoldIssue => ({
          code: 'piece-unmapped',
          detail: issue.detail,
        }),
      ),
    ...issues,
  ];
  return {
    marks,
    context: {
      techCardId: card.id ?? 0,
      scopeKey,
      pieceLineKeys: bindings.byPiece,
      managedFoldKeys,
      rowsByKey,
      issues: contextIssues,
    },
    issues: contextIssues,
  };
}

type FoldCandidate = Readonly<{
  id: string;
  pieceId: string;
  path: readonly ShirtPoint[];
  kind: FoldKind;
  side: 1 | -1;
  mark?: PatternMark;
}>;

const sameLine = (left: readonly ShirtPoint[], right: readonly ShirtPoint[]) => {
  const a = left[0];
  const b = left.at(-1);
  const c = right[0];
  const d = right.at(-1);
  if (!a || !b || !c || !d) return false;
  const x = b.x - a.x;
  const y = b.y - a.y;
  const size = Math.hypot(x, y);
  const rx = d.x - c.x;
  const ry = d.y - c.y;
  const rightSize = Math.hypot(rx, ry);
  if (size < 1 || rightSize < 1 || Math.abs(x * ry - y * rx) / (size * rightSize) > 0.02)
    return false;
  const gap = (value: ShirtPoint) => Math.abs(x * (value.y - a.y) - y * (value.x - a.x)) / size;
  return gap(c) < 1 && gap(d) < 1;
};

const pleatKind = (label: string | undefined): FoldKind | undefined => {
  if (label === 'pleat:knife-right') return 'pleat_r';
  if (label === 'pleat:knife-left') return 'pleat_l';
  if (label === 'pleat:box' || label === 'pleat:inverted') return 'pleat';
};

function editorFoldCandidates(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
): FoldCandidate[] {
  const candidates = savedClothFolds(fixture, marks).map((saved): FoldCandidate => {
    const mark = marks.find(({ id }) => id === saved.id)!;
    return {
      id: saved.id,
      pieceId: saved.pieceId,
      path: saved.path,
      kind: mark.techCardFoldKind ?? (saved.fold.toward === 'outside' ? 'outward' : 'inward'),
      side: saved.fold.side,
      mark,
    };
  });
  for (const piece of fixture.pieces) {
    const features = shirtConstructionFeatures(fixture, piece.pieceId);
    for (const [index, feature] of (features?.internal ?? []).entries()) {
      const kind = pleatKind(feature.label);
      if (
        !kind ||
        feature.origin !== 'operator' ||
        feature.closed ||
        feature.pts.length < 2 ||
        candidates.some(
          (candidate) =>
            candidate.pieceId === piece.pieceId && sameLine(candidate.path, feature.pts),
        )
      )
        continue;
      const path = [feature.pts[0]!, feature.pts.at(-1)!];
      candidates.push({
        id: `pleat-${piece.pieceId}-${index}`,
        pieceId: piece.pieceId,
        path,
        kind,
        side: 1,
      });
    }
  }
  return candidates;
}

export function prepareTechCardFolds(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  marks: readonly PatternMark[],
  context: TechCardFoldContext,
  keys: Readonly<{ foldKey?: () => string }> = {},
): PreparedTechCardFolds {
  const geometry = techCardPatternGeometry(fixture, source, context.pieceLineKeys);
  const issues: TechCardFoldIssue[] = [...context.issues];
  const upsert: StoredFold[] = [];
  const links: Array<{ foldKey: string; pieceLineKey: string }> = [];
  const nextMarks = [...marks];
  const nextSeq = new Map<string, number>();

  for (const candidate of editorFoldCandidates(fixture, marks)) {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === candidate.pieceId);
    const lineKey = context.pieceLineKeys.get(candidate.pieceId);
    const geom = lineKey ? geometry.byKey.get(lineKey) : undefined;
    if (!piece || !lineKey || !geom) {
      issues.push({
        code: 'piece-unmapped',
        detail: `${candidate.pieceId} has no unique card piece name or line key.`,
        ...(candidate.mark?.techCardFoldKey ? { foldKey: candidate.mark.techCardFoldKey } : {}),
      });
      continue;
    }
    const axis = resolveFoldAxis(candidate.path, geom.rs.map(point));
    if (!axis) {
      issues.push({
        code: 'fold-unresolved',
        detail: `${candidate.id} does not cross the card sewing contour.`,
        ...(candidate.mark?.techCardFoldKey ? { foldKey: candidate.mark.techCardFoldKey } : {}),
      });
      continue;
    }
    const a = tuple(axis.path[0]);
    const b = tuple(axis.path[1]);
    const preferredSide = candidate.mark ? candidate.side : smallerSide(geom.rs, a, b);
    const preferredFlip = pointOnSide(geom.rs, a, b, preferredSide);
    const side = preferredFlip ? preferredSide : preferredSide === 1 ? -1 : 1;
    const flip = preferredFlip ?? pointOnSide(geom.rs, a, b, side);
    if (!flip) {
      issues.push({
        code: 'fold-unresolved',
        detail: `${candidate.id} has no flipping side inside the card piece.`,
      });
      continue;
    }
    const seq = (nextSeq.get(lineKey) ?? 0) + 1;
    nextSeq.set(lineKey, seq);
    const oldKey = candidate.mark?.techCardFoldKey;
    const oldRow = oldKey ? context.rowsByKey.get(oldKey) : undefined;
    const row = foldFromLine(geom, [a, b], flip, {
      seq,
      kind: candidate.kind,
      source: oldRow?.source ?? 'owner',
      foldKey: oldKey ?? keys.foldKey?.(),
      anchoredSize: fixture.projection.sizeToken,
      grainDeg: geometry.grainDeg.get(lineKey),
    });
    upsert.push(row);
    links.push({ foldKey: row.foldKey, pieceLineKey: lineKey });
    if (candidate.mark) {
      const index = nextMarks.findIndex(({ id }) => id === candidate.mark!.id);
      if (index >= 0)
        nextMarks[index] = {
          ...nextMarks[index]!,
          techCardFoldKey: row.foldKey,
          techCardFoldKind: row.kind,
        };
    } else {
      nextMarks.push({
        id: `card-${row.foldKey}`,
        pieceId: piece.pieceId,
        mode: 'line',
        text: 'pleat',
        guideline: true,
        foldGuide: true,
        points: [point(a), point(b)].map((value) => toPieceFraction(piece, value)),
        clothFold: { side, toward: 'inside', angle: 90 },
        techCardFoldKey: row.foldKey,
        techCardFoldKind: row.kind,
      });
    }
  }

  const kept = new Set(upsert.map(({ foldKey }) => foldKey));
  return {
    marks: nextMarks,
    sync: {
      upsert,
      delete: [...context.managedFoldKeys].filter((foldKey) => !kept.has(foldKey)),
      links,
    },
    issues,
  };
}
