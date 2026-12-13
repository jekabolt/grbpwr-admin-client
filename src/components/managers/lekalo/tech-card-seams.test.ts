import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import type { common_TechCard } from 'api/proto-http/admin';
import { NEST_DEFAULTS } from 'lib/nesting/types';
import { parseSheets } from 'lib/nesting/worker/parse-files';
import { readManifest } from 'lib/pattern-import/manifest';
import { toWire } from 'lib/seams';

import { makeShirtCardPatternDxf, makeShirtPatternDxf } from './export-pattern';
import type { ShirtDxfSource } from './export-project';
import { prepareLekaloShirtFixture, readLekaloShirtCatalog, type ShirtFixture } from './fixture';
import { applyShirtCustomSeams, seamSpanFromSide, type ShirtCustomSeam } from './sewing';
import { loadTechCardSeams, prepareTechCardSeams } from './tech-card-seams';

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

  it('writes the opening card identity into the exported manifest', async () => {
    const exported = makeShirtPatternDxf(fixture, source, cardId);
    const manifest = readManifest(await exported.blob.text());
    expect(manifest?.techCardId).toBe(cardId);
  });
});
