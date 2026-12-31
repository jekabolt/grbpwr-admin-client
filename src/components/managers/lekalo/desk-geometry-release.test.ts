import { archiveOutlineChanges } from './archive-outlines';
import { checkedSizeDrawing, checkedSizePoint } from './desk-grading';
import { productionIssue, withCheckedPiece } from './production-issue';
import { verifyWrittenSize } from './outline-readback';
import { expect, it } from 'vitest';
import { readManifest } from 'lib/pattern-import/manifest';
import { writeDxfDetailed } from 'lib/pattern-import/write';
import { cardIdentities } from './card-identities';
import { readShirtDraftProject } from './draft-project';
import { shirtPatternWriteJob } from './export-pattern';
import { readShirtPatternSource } from './pattern-source';
import { assertPatternOutline, assertOutputGeometry } from './outline-quality';
import { applyWorkspacePattern } from './workspace-pieces';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
  parseShirtProject,
} from './export-project';

const box = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 200 },
  { x: 0, y: 200 },
];
const crossed = [box[0]!, box[2]!, box[1]!, box[3]!];
async function sample(keys = ['SIDE']) {
  const { fixture, source } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Review',
    size: 'L',
  });
  const geometry = {
    pieces: keys.map((id) => ({ id, name: 'Panel ' + id, outline: box })),
    removed: [],
  };
  const base = applyWorkspacePattern(fixture, geometry);
  return { source, base, geometry, job: shirtPatternWriteJob(base, source) };
}

it('keeps sampled microsteps without moving the stations and rejects new collapses', () => {
  const input = [box[0]!, { x: 20, y: 0 }, { x: 19.99998, y: 0 }, ...box.slice(1)];
  const before = structuredClone(input);
  assertPatternOutline(input, input);
  expect(input).toEqual(before);
  expect(() => assertPatternOutline(input)).toThrow();
  expect(() =>
    assertPatternOutline(input, [box[0]!, { x: 18, y: 0 }, ...input.slice(2)]),
  ).toThrow();
  expect(() => assertPatternOutline(crossed, crossed)).toThrow();
  expect(() => assertPatternOutline([...box, box[0]!], [...box, box[0]!])).toThrow();
});

it('checks the stitch boundary of every size and identifies the failing layer', async () => {
  const { job, base } = await sample();
  const p = job.pieces[0]!;
  const offset = (v: (typeof box)[number]) => ({ x: v.x + 1200, y: v.y - 830 });
  p.sizes.push({
    ...p.sizes[0]!,
    sizeToken: 'XXL',
    seam: crossed.map(offset),
    cut: box.map(offset),
  });
  expect(() => assertOutputGeometry(job)).toThrow(/XXL · Stitch/);
  let failure: unknown;
  try {
    assertOutputGeometry(job);
  } catch (e) {
    failure = e;
  }
  const issue = productionIssue(failure);
  expect(withCheckedPiece(issue, job, 'XXL').checkedPiece).toBeUndefined();
  const checked = withCheckedPiece(issue, job, 'L');
  expect(checkedSizeDrawing(base, checked, 'XL')).toBeUndefined();
  expect(checkedSizeDrawing(base, checked, 'L')).toBeUndefined();
  const drawing = checkedSizeDrawing(base, checked, 'XXL')!;
  expect(drawing.shape.id).toBe('SIDE');
  expect(drawing.shape.overlay).toEqual(crossed);
  expect(drawing.paths?.at(-1)).toEqual([{ x: 60, y: 100 }]);
  expect(drawing.shape.before).toEqual(crossed.map(offset));
  expect(drawing.shape.vertices).toBeUndefined();
  const selectable = { ...drawing.shape, vertices: ['a', 'b', 'c', 'd'] };
  expect(checkedSizePoint(selectable, checked)).toBe(-1);
  const located = { ...checked, paths: undefined, at: selectable.before[2]! };
  expect(checkedSizeDrawing(base, located, 'XXL')?.paths).toEqual([[crossed[2]]]);
  expect(checkedSizePoint(selectable, located)).toBe(2);
  const mark = { ...checked, paths: [[selectable.before[2]!]] };
  expect(checkedSizePoint(selectable, mark)).toBe(2);
  expect(
    checkedSizePoint(
      { ...selectable, before: [...selectable.before, selectable.before[2]!] },
      mark,
    ),
  ).toBe(-1);
});

it('reserves valid keys, resolves collisions deterministically and restores names from the manifest', async () => {
  const keys = ['FP_L', 'a-b', 'AB', 'a_b', 'LKAB', 'Жакет'];
  const { job } = await sample(keys);
  const written = cardIdentities(job);
  const names = (j: typeof written) =>
    Object.fromEntries(j.pieces.map((p) => [p.sourceIdentity ?? p.identity, p.identity]));
  expect(names(written)).toEqual(
    names(cardIdentities({ ...job, pieces: [...job.pieces].reverse() })),
  );
  expect(names(written).LKAB).toBe('LKAB');
  expect(new Set(written.pieces.map((p) => p.identity)).size).toBe(keys.length);
  expect(job.pieces.map((p) => p.identity)).toEqual(keys);
  expect(() => cardIdentities({ ...job, pieces: [job.pieces[0]!, job.pieces[0]!] })).toThrow(
    /Duplicate/,
  );
  const { dxfText } = writeDxfDetailed(written);
  expect(
    readManifest(dxfText)
      ?.pieces.map((p) => p.sourceIdentity ?? p.identity)
      .sort(),
  ).toEqual([...keys].sort());
  const { fixture } = await readShirtPatternSource({ file: new File([dxfText], 'test.dxf') }, 'L');
  expect(fixture.pieces.map((p) => p.pieceId).sort()).toEqual([...keys].sort());
  for (const key of keys) expect(fixture.pieceDisplayNames.get(key)).toBe('Panel ' + key);
});

it('keeps held edges across ZIP and rejects stale endpoints, line references and duplicate holds', async () => {
  const { base, geometry, source } = await sample();
  const edge = { type: 'edge' as const, from: 'SIDE:cut:0', to: 'SIDE:cut:1' };
  const hold = {
    id: 'h',
    to: 'waist' as const,
    release: 'hand' as const,
    runs: [{ pieceId: 'SIDE', target: edge }],
  };
  const { blob } = await makeShirtProjectDownload(
    base,
    { ...source, extensions: { edgeHolds: [hold] } },
    {
      editable: { draftName: 'Review', geometry, edits: {}, seams: [] },
      placements: base.pieces.map(({ pieceId, positionM }) => ({
        pieceId,
        sourceOriginM: [0, 0, 0],
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
    },
  );
  const { document, project } = await readShirtProjectArchive(new File([blob], 'test.zip'));
  expect(document.extensions?.edgeHolds).toEqual([hold]);
  expect(archiveOutlineChanges(project, base)).toEqual([]);
  const snapshot = structuredClone(project);
  const vertices = snapshot.pieces[0]!.contours[0]!.vertices;
  vertices.reverse();
  expect(archiveOutlineChanges(snapshot, base)).toEqual([]);
  vertices[0]!.pointMm.x += 8;
  expect(archiveOutlineChanges(snapshot, base)).toMatchObject([{ id: 'SIDE' }]);
  expect(archiveOutlineChanges(project, base)).toEqual([]);
  expect(() => parseShirtProject({ ...project, edgeHolds: [hold, hold] })).toThrow();
  for (const target of [
    { ...edge, to: 'missing' },
    { type: 'line', markId: 'missing' },
  ]) {
    expect(() =>
      parseShirtProject({
        ...project,
        edgeHolds: [{ ...hold, runs: [{ pieceId: 'SIDE', target }] }],
      }),
    ).toThrow(/held edge/);
  }
});

it('accepts a measured notch ending on the stitch line but rejects missing, shifted or arbitrary internal marks', async () => {
  const { job } = await sample();
  const s = job.pieces[0]!.sizes[0]!;
  s.seam = box.map(({ x, y }) => ({ x: x ? 110 : 10, y: y ? 190 : 10 }));
  const at = { x: 50, y: 14 },
    end = { x: 50, y: 10 };
  s.notches = [
    {
      kind: 'notch',
      at,
      seg: [at, end],
      depthMm: 4,
      origin: 'detected',
      confidence: 1,
      ranges: [],
    },
  ];
  const reopened = structuredClone(job);
  const marks = reopened.pieces[0]!.sizes[0]!.notches;
  marks[0]!.at = { x: 50, y: 0 };
  verifyWrittenSize(job, reopened, 'L');
  marks[0]!.at = { x: 52, y: 0 };
  expect(() => verifyWrittenSize(job, reopened, 'L')).toThrow(/moved/);
  marks[0]!.at = { x: 50, y: 0 };
  end.y = 9;
  expect(() => verifyWrittenSize(job, reopened, 'L')).toThrow(/moved/);
  marks.pop();
  expect(() => verifyWrittenSize(job, reopened, 'L')).toThrow(/changed/);
});
