import { reuseSeams } from './reuse-seams';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import type { common_TechCard } from 'api/proto-http/admin';
import { NEST_DEFAULTS } from 'lib/nesting/types';
import { parseSheets } from 'lib/nesting/worker/parse-files';
import { readManifest } from 'lib/pattern-import/manifest';
import { foldToWire } from 'lib/folds';
import { toWire } from 'lib/seams';

import { makeShirtCardPatternDxf, makeShirtPatternDxf } from './export-pattern';
import type { ShirtDxfSource } from './export-project';
import { prepareLekaloShirtFixture, readLekaloShirtCatalog, type ShirtFixture } from './fixture';
import { resolveFoldAxis } from './cloth-fold';
import { toPieceFraction, type PatternMark } from './pattern-marks';
import {
  applyShirtCustomSeams,
  seamSpanFromSide,
  shirtConstructionFeatures,
  type ShirtCustomSeam,
} from './sewing';
import { loadTechCardFolds, prepareTechCardFolds } from './tech-card-folds';
import { syncLekaloOperations } from './tech-card-operations';
import {
  loadTechCardSeams,
  prepareTechCardSeams,
  techCardPatternGeometry,
} from './tech-card-seams';

const golden = fileURLToPath(
  new URL('../../../../public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf', import.meta.url),
);
const scopeKey = 'TECH_CARD_BOM_PURPOSE_MAIN';
const cardId = 271;
let fixture: ShirtFixture;
let source: ShirtDxfSource;

beforeAll(async () => {
  const bytes = Uint8Array.from(await readFile(golden)).buffer;
  fixture = await prepareLekaloShirtFixture(bytes, 'allsizes-l-m-s-xl-xs.dxf');
  source = { bytes, fileName: 'allsizes-l-m-s-xl-xs.dxf' };
});

function cardOf(
  seams: common_TechCard['seams'] = [],
  operationNumber?: number,
  duplicatePieceId?: string,
): common_TechCard {
  const pieces = fixture.pieces.map((piece, index) => ({
    name: fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.pieceId,
    lineKey: `01CARDPIECE${String(index).padStart(15, '0')}`,
  }));
  const duplicateIndex = fixture.pieces.findIndex(({ pieceId }) => pieceId === duplicatePieceId);
  if (duplicateIndex >= 0)
    pieces.push({
      name: pieces[duplicateIndex]!.name,
      lineKey: '01CARDPIECEDUPLICATE000000',
    });
  const aliases = fixture.pieces.map((piece, index) => ({
    fabricPurpose: scopeKey,
    bomLineKey: '',
    blockName: piece.pieceId,
    pieceLineKey: pieces[index]!.lineKey,
  }));
  if (duplicateIndex >= 0)
    aliases.push({
      fabricPurpose: scopeKey,
      bomLineKey: '',
      blockName: fixture.pieces[duplicateIndex]!.pieceId,
      pieceLineKey: pieces.at(-1)!.lineKey,
    });
  const seamKey = seams[0]?.seamKey;
  return {
    id: cardId,
    techCard: {
      pieces,
      pieceDxfAliases: { items: aliases },
      operations: seamKey && operationNumber ? [{ operationNumber, seamKeys: [seamKey] }] : [],
    },
    seams,
  } as unknown as common_TechCard;
}

function firstJoin(): ShirtCustomSeam {
  const seam = fixture.seams.find(
    (candidate) => candidate.sideA.pieceId !== candidate.sideB.pieceId,
  );
  if (!seam) throw new Error('The golden DXF needs one assembly seam.');
  return {
    id: 'golden-join',
    name: 'side seam',
    direction: seam.direction,
    stitchOn: 'sewing',
    a: seamSpanFromSide(seam.sideA),
    b: seamSpanFromSide(seam.sideB),
    ...(seam.sideATail?.length ? { aTail: seam.sideATail.map(seamSpanFromSide) } : {}),
    ...(seam.sideBTail?.length ? { bTail: seam.sideBTail.map(seamSpanFromSide) } : {}),
  };
}

describe('editor joins and card seams', () => {
  it('accepts trailing newlines only for template recognition, while preserving the original file identity', async () => {
    const bytes = await new Blob([source.bytes, '\r\n']).arrayBuffer();
    const resaved = await prepareLekaloShirtFixture(bytes, 'saved.dxf');
    expect(resaved.sha256).not.toBe(fixture.sha256);
    expect(resaved.seams.map((s) => s.id)).toEqual(fixture.seams.map((s) => s.id));
    const changed = await new Blob(['999\r\nextra\r\n', source.bytes]).arrayBuffer();
    expect((await prepareLekaloShirtFixture(changed, 'other.dxf')).seams).toHaveLength(0);
  });
  it('round-trips every golden size and piece through the card completion DXF', async () => {
    const exported = await makeShirtCardPatternDxf(fixture, source, {
      techCardId: cardId,
      scope: {
        scopeKey: 'TECH_CARD_BOM_PURPOSE_CONTRAST',
        fabricPurpose: 'TECH_CARD_BOM_PURPOSE_CONTRAST',
        bomLineKey: '',
        label: 'Contrast',
        isInterlining: false,
      },
      fileName: 'SS27-014 contrast.dxf',
    });
    expect(exported).not.toBeNull();
    if (!exported) throw new Error('Expected the golden sizes to export.');

    const outputBytes = await exported.blob.arrayBuffer();
    const reopened = await readLekaloShirtCatalog(outputBytes, exported.fileName);
    expect(reopened.sourceSizeTokens).toEqual(fixture.sourceSizeTokens);
    for (const token of fixture.sourceSizeTokens) {
      const expected = [...fixture.gradeContours]
        .filter(
          ([identity, contours]) => fixture.ungradedIdentities.has(identity) || contours.has(token),
        )
        .map(([identity]) => identity)
        .sort();
      const actual = [...reopened.gradeContours]
        .filter(
          ([identity, contours]) =>
            reopened.ungradedIdentities.has(identity) || contours.has(token),
        )
        .map(([identity]) => identity)
        .sort();
      expect(actual, token).toEqual(expected);
    }

    const manifest = readManifest(await exported.blob.text());
    expect(manifest?.techCardId).toBe(cardId);
    expect(manifest?.scope).toEqual({
      fabricPurpose: 'TECH_CARD_BOM_PURPOSE_CONTRAST',
      bomLineKey: '',
    });
    expect(manifest?.sizes.map(({ token }) => token)).toEqual(fixture.sourceSizeTokens);
    expect(exported.fileName).toBe('SS27-014 contrast.dxf');

    const cardRead = await parseSheets(
      [{ name: exported.fileName, open: async () => outputBytes }],
      { unit: 'auto', tol: NEST_DEFAULTS.tol, tolChain: NEST_DEFAULTS.tolChain },
    );
    expect(cardRead.failedFiles).toBe(0);
    expect(cardRead.manifestDistrust).toEqual([null]);
  }, 120_000);

  it('refuses card completion when an editor piece cannot be exported in every source size', async () => {
    const omitted = fixture.tableProjection.pieces[0]?.pieceId;
    const incomplete = {
      ...fixture,
      tableProjection: {
        ...fixture.tableProjection,
        pieces: fixture.tableProjection.pieces.filter(({ pieceId }) => pieceId !== omitted),
      },
    };
    expect(
      await makeShirtCardPatternDxf(incomplete, source, {
        techCardId: cardId,
        scope: {
          scopeKey,
          fabricPurpose: scopeKey,
          bomLineKey: '',
          label: 'Main fabric',
          isInterlining: false,
        },
        fileName: 'test.dxf',
      }),
    ).toBeNull();
  });

  it('reuses assigned spans without borrowing another card’s keys or changing a conflicting role', () => {
    const join = { ...firstJoin(), constructionRole: 'side' as const, techCardSeamKey: 'other' };
    const next = reuseSeams(fixture, [join], fixture, []);
    expect(next[0]?.techCardSeamKey).toBeUndefined();
    expect(() =>
      reuseSeams(fixture, [join], fixture, [{ ...join, id: 'reversed', a: join.b, b: join.a }]),
    ).toThrow('different seam');
    const vertices = fixture.pieces.find((p) => p.pieceId === join.a.pieceId)!.contours[0]!
      .vertices;
    const edge = (i: number) => vertices[i]!.vertexId;
    const a = { pieceId: join.a.pieceId, from: edge(0), to: edge(3) };
    const overlap = { ...join, id: 'overlap', a: { ...a, from: edge(1), to: edge(4) } };
    expect(() =>
      reuseSeams(fixture, [{ ...join, a }], fixture, [
        { ...overlap, b: { ...a, from: edge(4), to: edge(6) }, aTail: [], bTail: [] },
      ]),
    ).toThrow('different seam');
    expect(reuseSeams(fixture, [join], fixture, next)).toHaveLength(1);
    expect(() =>
      reuseSeams(fixture, [join], fixture, [{ ...join, constructionRole: 'inseam' }]),
    ).toThrow('conflicting');
    expect(() => reuseSeams(fixture, [join], { ...fixture, pieces: [] }, [])).toThrow(
      'missing piece',
    );
  });
  it('maps the golden DXF by scoped aliases and round-trips the saved card row', () => {
    const join = firstJoin();
    const empty = loadTechCardSeams(fixture, source, cardOf(), scopeKey, []);
    expect(empty.issues).toEqual([]);

    const sewn = applyShirtCustomSeams(fixture, [join]);
    const prepared = prepareTechCardSeams(sewn, source, [join], empty.context, {
      seamKey: () => '01HZZZZZZZZZZZZZZZZZZZZZZZ',
      operationHistoryKey: () => '01HYYYYYYYYYYYYYYYYYYYYYYY',
    });
    expect(prepared.issues).toEqual([]);
    expect(prepared.sync.upsert).toHaveLength(1);
    expect(prepared.sync.operations).toEqual([
      expect.objectContaining({
        seamKey: '01HZZZZZZZZZZZZZZZZZZZZZZZ',
        operationHistoryKey: '01HYYYYYYYYYYYYYYYYYYYYYYY',
      }),
    ]);

    const stored = prepared.sync.upsert[0]!;
    const reopenedCard = cardOf(
      [toWire(stored) as unknown as NonNullable<common_TechCard['seams']>[number]],
      40,
    );
    const reopened = loadTechCardSeams(fixture, source, reopenedCard, scopeKey, []);
    expect(reopened.issues).toEqual([]);
    expect(reopened.seams).toHaveLength(1);
    expect(reopened.seams[0]).toEqual(
      expect.objectContaining({
        direction: firstJoin().direction,
        techCardSeamKey: stored.seamKey,
        techCardOperationNumber: 40,
      }),
    );

    const roundTripFixture = applyShirtCustomSeams(fixture, reopened.seams);
    const roundTrip = prepareTechCardSeams(
      roundTripFixture,
      source,
      reopened.seams,
      reopened.context,
    );
    expect(roundTrip.issues).toEqual([]);
    expect(roundTrip.sync.delete).toEqual([]);
    expect(roundTrip.sync.upsert[0]?.seamKey).toBe(stored.seamKey);
    expect(roundTrip.sync.upsert[0]?.sideA.map(({ piece }) => piece)).toEqual(
      stored.sideA.map(({ piece }) => piece),
    );
    expect(roundTrip.sync.upsert[0]?.sideB.map(({ piece }) => piece)).toEqual(
      stored.sideB.map(({ piece }) => piece),
    );
  });

  it('deletes a managed seam when its editor join is removed', () => {
    const join = firstJoin();
    const empty = loadTechCardSeams(fixture, source, cardOf(), scopeKey, []);
    const sewn = applyShirtCustomSeams(fixture, [join]);
    const prepared = prepareTechCardSeams(sewn, source, [join], empty.context, {
      seamKey: () => '01HZZZZZZZZZZZZZZZZZZZZZZZ',
    });
    const loaded = loadTechCardSeams(
      fixture,
      source,
      cardOf(
        prepared.sync.upsert.map(
          (seam) => toWire(seam) as unknown as NonNullable<common_TechCard['seams']>[number],
        ),
        50,
      ),
      scopeKey,
      [],
    );
    const removed = prepareTechCardSeams(fixture, source, [], loaded.context);
    expect(removed.sync).toEqual({
      upsert: [],
      delete: ['01HZZZZZZZZZZZZZZZZZZZZZZZ'],
      operations: [],
    });
  });

  it('can remove a project-owned join even when its card row became stale', () => {
    const join = firstJoin();
    const empty = loadTechCardSeams(fixture, source, cardOf(), scopeKey, []);
    const prepared = prepareTechCardSeams(
      applyShirtCustomSeams(fixture, [join]),
      source,
      [join],
      empty.context,
      { seamKey: () => '01HSTALESEAM00000000000000' },
    );
    const wire = {
      ...toWire(prepared.sync.upsert[0]!),
      stale: true,
    } as unknown as NonNullable<common_TechCard['seams']>[number];
    const loaded = loadTechCardSeams(fixture, source, cardOf([wire], 60), scopeKey, prepared.seams);
    expect(loaded.issues).toEqual([expect.objectContaining({ code: 'seam-stale' })]);
    expect(prepareTechCardSeams(fixture, source, [], loaded.context).sync.delete).toEqual([
      '01HSTALESEAM00000000000000',
    ]);
  });

  it('keeps disjoint editor spans on one edge as separate card anchors', () => {
    const join = firstJoin();
    expect(join.a.trim).toBeUndefined();
    const split: ShirtCustomSeam = {
      ...join,
      id: 'split-edge-join',
      a: { ...join.a, trim: [0, 0.6] },
      aTail: [{ ...join.a, trim: [0.6, 0] }],
    };
    const loaded = loadTechCardSeams(fixture, source, cardOf(), scopeKey, []);
    const sewn = applyShirtCustomSeams(fixture, [split]);
    const prepared = prepareTechCardSeams(sewn, source, [split], loaded.context, {
      seamKey: () => '01HXXXXXXXXXXXXXXXXXXXXXXX',
    });
    expect(prepared.issues).toEqual([]);
    const anchors = prepared.sync.upsert[0]!.sideA;
    expect(anchors.length).toBeGreaterThanOrEqual(2);
    expect(new Set(anchors.map(({ edgeHint }) => edgeHint)).size).toBeLessThan(anchors.length);
    expect(anchors.every(({ range }) => range[0] < range[1])).toBe(true);
  });

  it('reports an ambiguous piece identity instead of choosing one', () => {
    const join = firstJoin();
    const loaded = loadTechCardSeams(
      fixture,
      source,
      cardOf([], undefined, join.a.pieceId),
      scopeKey,
      [join],
    );
    expect(loaded.issues).toEqual([expect.objectContaining({ code: 'piece-ambiguous' })]);
    const prepared = prepareTechCardSeams(
      applyShirtCustomSeams(fixture, [join]),
      source,
      [join],
      loaded.context,
    );
    expect(prepared.sync.upsert).toEqual([]);
    expect(prepared.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'piece-unmapped' })]),
    );
  });

  it('maps a seam pressed to one side onto the seam operation', () => {
    const join = { ...firstJoin(), allowancePress: 'toward-a' as const };
    const card = cardOf();
    const loaded = loadTechCardSeams(fixture, source, card, scopeKey, []);
    const prepared = prepareTechCardSeams(
      applyShirtCustomSeams(fixture, [join]),
      source,
      [join],
      loaded.context,
      {
        seamKey: () => '01HPRESSSIDESEAM0000000000',
        operationHistoryKey: () => '01HPRESSSIDEOP000000000000',
      },
    );
    const operations = syncLekaloOperations(
      [],
      prepared.sync,
      { upsert: [], delete: [], links: [] },
      {
        pieces: card.techCard!.pieces!.map((piece) => ({
          lineKey: piece.lineKey!,
          name: piece.name ?? '',
        })),
        aliases: card.techCard!.pieceDxfAliases!.items!,
        bomLines: [],
        presses: [],
        machines: [],
      },
    );
    expect(operations.operations[0]).toEqual(
      expect.objectContaining({
        operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
        work: 'press_to_one_side',
        pressAction: 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE',
        pressEquipment: 'TECH_CARD_PRESS_EQUIPMENT_IRON',
      }),
    );
    expect(operations.operations[0]?.pressToward).not.toBe('TECH_CARD_PRESS_TOWARD_UNKNOWN');
  });

  it('stores editor knife-pleat construction lines as directional card folds', () => {
    const loaded = loadTechCardFolds(fixture, source, cardOf(), scopeKey, []);
    const geometry = techCardPatternGeometry(fixture, source, loaded.context.pieceLineKeys);
    const geom = [...geometry.pieces].sort((left, right) => {
      const area = (piece: (typeof geometry.pieces)[number]) => {
        const xs = piece.rs.map(([x]) => x);
        const ys = piece.rs.map(([, y]) => y);
        return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      };
      return area(right) - area(left);
    })[0]!;
    const pieceId = [...loaded.context.pieceLineKeys].find(([, key]) => key === geom.pieceKey)?.[0];
    const piece = fixture.pieces.find((candidate) => candidate.pieceId === pieceId)!;
    const ring = geom.rs.map(([x, y]) => ({ x, y }));
    let line: readonly [(typeof ring)[number], (typeof ring)[number]] | undefined;
    for (let left = 0; left < ring.length && !line; left += 1)
      for (let right = left + 2; right < ring.length; right += 1) {
        const axis = resolveFoldAxis([ring[left]!, ring[right]!], ring);
        if (axis) {
          line = axis.path;
          break;
        }
      }
    if (!line) throw new Error('The golden piece needs a pleat axis.');
    const features = shirtConstructionFeatures(fixture, piece.pieceId);
    const featureKey = [...fixture.pieceFeatures].find(([, value]) => value === features)?.[0];
    if (!features || !featureKey) throw new Error('The golden piece needs construction features.');
    const pieceFeatures = new Map(fixture.pieceFeatures);
    pieceFeatures.set(featureKey, {
      ...features,
      internal: [
        ...features.internal,
        {
          kind: 'internal',
          origin: 'operator',
          confidence: 1,
          ranges: [],
          pts: [...line],
          closed: false,
          label: 'pleat:knife-right',
        },
      ],
    });
    const pleated = { ...fixture, pieceFeatures };
    const prepared = prepareTechCardFolds(pleated, source, [], loaded.context, {
      foldKey: () => '01HEDITORPLEAT000000000000',
    });
    expect(prepared.issues).toEqual([]);
    expect(prepared.sync.upsert).toEqual([
      expect.objectContaining({
        foldKey: '01HEDITORPLEAT000000000000',
        kind: 'pleat_r',
        source: 'owner',
      }),
    ]);
    expect(prepared.marks).toEqual([
      expect.objectContaining({
        text: 'pleat',
        techCardFoldKey: '01HEDITORPLEAT000000000000',
        techCardFoldKind: 'pleat_r',
      }),
    ]);
    const repeated = prepareTechCardFolds(pleated, source, prepared.marks, loaded.context, {
      foldKey: () => '01HUNWANTEDDUPLICATE000000',
    });
    expect(repeated.sync.upsert.map(({ foldKey }) => foldKey)).toEqual([
      '01HEDITORPLEAT000000000000',
    ]);
  });

  it('writes the opening card identity into the exported manifest', async () => {
    const exported = makeShirtPatternDxf(fixture, source, cardId);
    const manifest = readManifest(await exported.blob.text());
    expect(manifest?.techCardId).toBe(cardId);
  });

  it('maps a whole-edge join after the editor DXF passes through the card importer', async () => {
    const exported = await makeShirtCardPatternDxf(fixture, source, {
      techCardId: cardId,
      scope: {
        scopeKey,
        fabricPurpose: scopeKey,
        bomLineKey: '',
        label: 'Main fabric',
        isInterlining: false,
      },
      fileName: 'done-round-trip.dxf',
    });
    expect(exported).not.toBeNull();
    if (!exported) throw new Error('Expected the completion DXF to export.');
    const bytes = await exported.blob.arrayBuffer();
    const reopened = await prepareLekaloShirtFixture(bytes, exported.fileName);
    const reopenedSource = { bytes, fileName: exported.fileName };
    const parsed = await parseSheets([{ name: exported.fileName, open: async () => bytes }], {
      unit: 'auto',
      tol: NEST_DEFAULTS.tol,
      tolChain: NEST_DEFAULTS.tolChain,
    });
    expect(parsed.failedFiles).toBe(0);

    const importedByBlock = new Map(
      parsed.pieces
        .filter((piece) => piece.layer === '1' && piece.blockName)
        .map((piece) => [piece.blockName, piece]),
    );
    const imported = [...importedByBlock.values()];
    const importedPieces = imported.map((piece, index) => ({
      name: piece.name,
      lineKey: `01ROUNDTRIP${String(index).padStart(14, '0')}`,
    }));
    const importedAliases = imported.map((piece, index) => ({
      fabricPurpose: scopeKey,
      bomLineKey: '',
      blockName: piece.blockName,
      pieceLineKey: importedPieces[index]!.lineKey,
    }));
    const importedCard = {
      id: cardId,
      techCard: {
        pieces: importedPieces,
        pieceDxfAliases: { items: importedAliases },
        operations: [],
      },
      seams: [],
    } as unknown as common_TechCard;

    const a = reopened.pieces.find(({ pieceId }) => pieceId === 'BP_2');
    const b = reopened.pieces.find(({ pieceId }) => pieceId === 'BP_1');
    const cardA = importedPieces.find(({ name }) => name === 'BP_2_M');
    const cardB = importedPieces.find(({ name }) => name === 'BP_1_M');
    expect(a?.block).toBe('BP_2_M');
    expect(b?.block).toBe('BP_1_M');
    expect(cardA?.lineKey).toMatch(/^01ROUNDTRIP/);
    expect(cardB?.lineKey).toMatch(/^01ROUNDTRIP/);
    expect(importedAliases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ blockName: 'BP_2_M', pieceLineKey: cardA?.lineKey }),
        expect.objectContaining({ blockName: 'BP_1_M', pieceLineKey: cardB?.lineKey }),
      ]),
    );
    if (!a || !b) throw new Error('The round-trip DXF needs BP_2 and BP_1.');
    const wholeEdge = (piece: typeof a) => ({
      pieceId: piece.pieceId,
      from: piece.contours[0]!.vertices[0]!.vertexId,
      to: piece.contours[0]!.vertices[1]!.vertexId,
    });
    const join: ShirtCustomSeam = {
      id: 'round-trip-whole-edge',
      name: 'seam 1',
      direction: 'same',
      stitchOn: 'sewing',
      allowancePress: 'open',
      a: wholeEdge(a),
      b: wholeEdge(b),
    };
    const loaded = loadTechCardSeams(reopened, reopenedSource, importedCard, scopeKey, [join]);
    expect(loaded.issues).toEqual([]);

    const prepared = prepareTechCardSeams(
      applyShirtCustomSeams(reopened, [join]),
      reopenedSource,
      [join],
      loaded.context,
      {
        seamKey: () => '01HROUNDTRIPSEAM0000000000',
        operationHistoryKey: () => '01HROUNDTRIPOPERATION000000',
      },
    );
    expect(prepared.issues).toEqual([]);
    expect(prepared.sync.upsert).toHaveLength(1);

    const loadedFolds = loadTechCardFolds(reopened, reopenedSource, importedCard, scopeKey, []);
    expect(loadedFolds.issues).toEqual([]);
    const foldPiece = a;
    const foldLine = (() => {
      const lineKey = loadedFolds.context.pieceLineKeys.get(foldPiece.pieceId)!;
      const geom = techCardPatternGeometry(
        reopened,
        reopenedSource,
        loadedFolds.context.pieceLineKeys,
      ).byKey.get(lineKey)!;
      const ring = geom.rs.map(([x, y]) => ({ x, y }));
      for (let left = 0; left < ring.length; left += 1)
        for (let right = left + 2; right < ring.length; right += 1) {
          const axis = resolveFoldAxis([ring[left]!, ring[right]!], ring);
          if (axis) return axis.path;
        }
      throw new Error('The round-trip piece needs a fold axis.');
    })();
    const foldMark: PatternMark = {
      id: 'editor-fold',
      pieceId: foldPiece.pieceId,
      mode: 'line',
      points: foldLine.map((point) => toPieceFraction(foldPiece, point)),
      guideline: true,
      foldGuide: true,
      clothFold: { side: 1, toward: 'inside', angle: 90 },
    };
    const preparedFolds = prepareTechCardFolds(
      reopened,
      reopenedSource,
      [foldMark],
      loadedFolds.context,
      { foldKey: () => '01HROUNDTRIPFOLD0000000000' },
    );
    expect(preparedFolds.issues).toEqual([]);
    expect(preparedFolds.sync.upsert).toEqual([
      expect.objectContaining({
        foldKey: '01HROUNDTRIPFOLD0000000000',
        kind: 'inward',
        source: 'owner',
      }),
    ]);

    const operationSync = syncLekaloOperations([], prepared.sync, preparedFolds.sync, {
      pieces: importedPieces.map((piece) => ({
        lineKey: piece.lineKey,
        name: piece.name ?? '',
      })),
      aliases: importedAliases,
      bomLines: [],
      presses: [],
      machines: [],
      defaultSeamClass: '',
    });
    expect(operationSync.seamLinks).toEqual([
      {
        step: { historyKey: '01HROUNDTRIPOPERATION000000' },
        seamKey: '01HROUNDTRIPSEAM0000000000',
      },
    ]);
    expect(operationSync.operations[0]).toEqual(
      expect.objectContaining({
        operationType: 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN',
        work: 'press_open',
        pressAction: 'TECH_CARD_PRESS_ACTION_UNKNOWN',
        pressEquipment: 'TECH_CARD_PRESS_EQUIPMENT_IRON',
        zone: 'TECH_CARD_GARMENT_ZONE_BACK',
      }),
    );
    expect(operationSync.operations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          draft: true,
          foldKeys: ['01HROUNDTRIPFOLD0000000000'],
          operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
          pressAction: 'TECH_CARD_PRESS_ACTION_PRESS_FLAT',
          pressEquipment: 'TECH_CARD_PRESS_EQUIPMENT_IRON',
        }),
      ]),
    );
    const foldOperation = operationSync.operations.find((operation) =>
      (operation.foldKeys ?? []).includes('01HROUNDTRIPFOLD0000000000'),
    );
    expect(foldOperation?.zone).not.toBe('TECH_CARD_GARMENT_ZONE_OTHER');

    const cardWithFold = {
      ...importedCard,
      pieceFolds: preparedFolds.sync.upsert.map(foldToWire),
    } as unknown as common_TechCard;
    const reopenedFolds = loadTechCardFolds(
      reopened,
      reopenedSource,
      cardWithFold,
      scopeKey,
      preparedFolds.marks,
    );
    expect(reopenedFolds.issues).toEqual([]);
    expect(reopenedFolds.marks).toEqual([
      expect.objectContaining({
        techCardFoldKey: '01HROUNDTRIPFOLD0000000000',
        techCardFoldKind: 'inward',
      }),
    ]);
    expect(
      prepareTechCardFolds(reopened, reopenedSource, [], reopenedFolds.context).sync.delete,
    ).toEqual(['01HROUNDTRIPFOLD0000000000']);
  });
});
