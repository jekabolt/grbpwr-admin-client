import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { waistAnchor, resolveLandmark } from '../desk-landmarks';
import { prepareLekaloShirtFixture } from '../fixture';
import { projectShirtSizeChest, readShirtSizeState } from '../size-range';
import { workspacePatternKey, workspacePatternSchema } from '../workspace-pieces';
import { checkFitLandmarks } from './fit-landmarks';
import { previewContourOffset } from './contour-preview';

afterEach(() => vi.unstubAllGlobals());

it('keeps the waist level on the same material when grading the side and chest', async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  const raw = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
    file,
    'M',
  );
  const key = workspacePatternKey(raw);
  const store = new Map<string, string>();
  const write = vi.fn();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: write,
    removeItem: write,
  });
  const piece = 'BP_1';
  const ring = raw.pieces.find((p) => p.pieceId === piece)!.contours[0].vertices;
  const ys = ring.map((p) => p.pointMm.y);
  const level = (Math.min(...ys) + Math.max(...ys)) / 2;
  const ref = waistAnchor(raw, piece, level);
  expect(ref.sewing).toBe(true);
  const state = { removed: [], pieces: [], fitLandmarks: [ref] };
  store.set(key, JSON.stringify(state));
  const doc = readShirtSizeState(raw);
  expect(doc.geometry.fitLandmarks).toEqual([ref]);
  const before = resolveLandmark(doc.fixture, ref)!;
  expect(before.level).toBeCloseTo(level, 6);
  const change = previewContourOffset(doc, {
    size: 'M',
    piece,
    line: 'stitch',
    vertices: [ref.to],
    mm: 2,
    pointShift: { x: 0, y: -2 },
  })!;
  expect(resolveLandmark(change.fixture, ref)?.level).toBeCloseTo(level - 2 * ref.fraction!, 6);
  expect(resolveLandmark(doc.fixture, ref)).toEqual(before);
  const changed = projectShirtSizeChest(doc, 10, 60);
  expect(changed.geometry.fitLandmarks).toEqual([ref]);
  expect(resolveLandmark(changed.fixture, ref)?.level).toBeCloseTo(level, 6);
  const lost = { ...raw, pieces: raw.pieces.filter((p) => p.pieceId !== piece) };
  expect(() => checkFitLandmarks(raw, lost, [ref])).toThrow(/Waist width/);
  expect(() => checkFitLandmarks(lost, lost, [ref])).not.toThrow();
  expect(resolveLandmark(raw, { ...ref, sewing: false })).toBeUndefined();
  for (const invalid of [
    { ...ref, future: true },
    { ...ref, fraction: 2 },
    { ...ref, to: ref.from },
  ]) {
    const bytes = JSON.stringify({ ...state, fitLandmarks: [invalid] });
    store.set(key, bytes);
    expect(() => readShirtSizeState(raw)).toThrow(/preserved/);
    expect(store.get(key)).toBe(bytes);
  }
  expect(workspacePatternSchema.parse(state).fitLandmarks).toEqual([ref]);
  expect(write).not.toHaveBeenCalled();
}, 60000);
