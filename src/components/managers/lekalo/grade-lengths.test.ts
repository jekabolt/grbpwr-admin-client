import { beforeAll, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { recoverGradedLengthSources } from './grade-length-source';
import { gradedLengthEdges, gradedLengthRows } from './grade-lengths';
import { applyWorkspacePattern } from './workspace-pieces';

function rectangle(left: number, bottom: number, right: number, top: number) {
  return [{ x: left, y: bottom }, { x: right, y: bottom }, { x: right, y: top }, { x: left, y: top }];
}

const outline = rectangle(0, 0, 100, 80).reverse();
const sewing = rectangle(10, 10, 90, 70).reverse();
const bigCut = rectangle(-10, -5, 110, 85);
const bigSew = rectangle(0, 5, 100, 75);
let fixture: ShirtFixture;

beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000074', name: 'Grade QA', size: 'M',
  });
  fixture = applyWorkspacePattern(draft, { removed: [], pieces: [
    { id: 'cut', name: 'Cut', outline, grades: { L: bigCut } },
    { id: 'stitch', name: 'Stitch', outline, sewing, grades: { L: bigCut } },
  ] });
});

it('follows the same contour run after a reversal of winding in the graded file', () => {
  const piece = fixture.pieces[0]!;
  const { edges } = gradedLengthEdges(fixture, piece);
  const horizontal = edges.find(({ points }) => points.every(({ y }) => y === 0))!;
  const [m, l, xl] = gradedLengthRows(fixture, horizontal, ['M', 'L', 'XL']);
  expect(m?.mm).toBeCloseTo(100);
  expect(l?.mm).toBeCloseTo(120);
  expect(l?.points?.every(({ y }) => y === -5)).toBe(true);
  expect(xl?.unavailable).toBe('No grade');
});

it('restores a grade assembled from verified native stitch fragments and refuses another outline', () => {
  const fragments = (ring: ReturnType<typeof rectangle>) => [
    { layer: 'Internal', closed: false, points: [ring[0]!, ring[1]!, ring[2]!] },
    { layer: 'Internal', closed: false, points: [ring[0]!, ring[3]!, ring[2]!] },
  ];
  const reference = { ...fixture, gradedFusingSources: new Map([['stitch', new Map([
    ['M', { internals: fragments(sewing) }],
    ['L', { internals: fragments(bigSew) }],
  ])]]) };
  const draft = { ...fixture, gradedFusingSources: new Map() };
  const restored = recoverGradedLengthSources(draft, reference);
  const horizontal = gradedLengthEdges(restored, restored.pieces[1]!).edges
    .find(({ points }) => points.every(({ y }) => y === 10))!;
  const [m, l] = gradedLengthRows(restored, horizontal, ['M', 'L']);
  expect(m?.mm).toBeCloseTo(80);
  expect(l?.mm).toBeCloseTo(100);
  expect(l?.projected).toBeUndefined();

  const different = { ...reference, gradeContours: new Map(reference.gradeContours) };
  different.gradeContours.set('stitch', new Map([['L', rectangle(-10, -5, 130, 85)]]));
  const alternative = recoverGradedLengthSources(draft, different);
  expect(alternative.gradedFusingSources.get('stitch')?.get('L')).toBeUndefined();
  expect(gradedLengthRows(alternative, horizontal, ['L'])[0]?.projected).toBe(true);
});
