import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtChest } from './chest-adjustment';
import { prepareFashionCraftButtons } from './fashioncraft-buttons';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { preFoldGuides, sameGuide } from './pre-fold-guides';
import { shirtConstructionFeatures } from './sewing';
import { fromPieceFraction, patternMarksKey } from './pattern-marks';
import { readShirtConstructionEdits } from './shirt-construction-edits';
import { readShirtPatternSource } from './pattern-source';
import { evaluateShirtPom, shirtChestPom } from './points-of-measure';
import {
  checkShirtSize,
  projectShirtSizeChest,
  readShirtSizeState,
  withGradeSizeGeometry,
} from './size-range';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
const rule = source?.replace(/\.dxf$/i, '.rul');

function emptyStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rule || !existsSync(rule))(
  'uses the verified seam assembly and the same chest geometry for grade edits and Techpack',
  async () => {
    emptyStorage();
    const sample = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: base } = await readShirtPatternSource(sample, 'M');
    expect(base.sizeOptions).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    const wider = projectShirtSizeChest(readShirtSizeState(base), 20, 60).fixture;
    expect(wider.authoredPatternMarks).toHaveLength(3);
    for (const mark of wider.authoredPatternMarks!) {
      const piece = wider.pieces.find((p) => p.pieceId === mark.pieceId)!;
      const lines = shirtConstructionFeatures(wider, mark.pieceId)!.internal.filter(
        (line) => !line.closed,
      );
      const path = mark.points.map((p) => fromPieceFraction(piece, p));
      expect(
        preFoldGuides(lines.map((line) => line.pts)).some((guide) => sameGuide(guide, path)),
      ).toBe(true);
    }
    const ids = base.seams.map(({ id }) => id);
    const projected = new Map<string, ShirtFixture>();
    for (const size of ['XS', 'S', 'L', 'XL']) {
      const { fixture } = await readShirtPatternSource(sample, size);
      expect(fixture.gradedShirt).toBe(true);
      expect(fixture.seams.map(({ id }) => id)).toEqual(ids);
      const before = readShirtChest(fixture);
      const change = size === 'XL' ? 12 : size === 'L' ? 0 : 20;
      const state = readShirtSizeState(fixture);
      const turns = readShirtConstructionEdits(fixture).marks;
      expect(turns).toHaveLength(3);
      expect(state.fixture.authoredPatternMarks).toEqual(turns);
      const adjusted = projectShirtSizeChest(state, change, 60).fixture;
      expect(adjusted.authoredPatternMarks).toEqual(readShirtConstructionEdits(adjusted).marks);
      const key = patternMarksKey(fixture);
      expect(localStorage.getItem(key)).toBeNull();
      localStorage.setItem(key, JSON.stringify(turns));
      expect(() => projectShirtSizeChest(readShirtSizeState(fixture), 20, 60)).toThrow(
        /independent construction/,
      );
      localStorage.setItem(key, '[]');
      expect(readShirtSizeState(fixture).fixture.authoredPatternMarks ?? []).toEqual([]);
      localStorage.removeItem(key);
      const after = readShirtChest(adjusted);
      expect(after.front - before.front, size).toBeCloseTo(change * 0.6, 6);
      expect(after.back - before.back, size).toBeCloseTo(change * 0.4, 6);
      const review = checkShirtSize(adjusted);
      expect(review.filter(({ lengths }) => lengths?.every(Number.isFinite))).toHaveLength(20);
      expect(
        review.some(({ unpairedNotches }) => unpairedNotches),
        size,
      ).toBe(true);
      if (size === 'XS' || size === 'XL') {
        const fixture = {
          ...adjusted,
          pieces: adjusted.pieces.filter(({ pieceId }) => pieceId === 'FP_L' || pieceId === 'FP_R'),
          seams: [],
        };
        const input = prepareFashionCraftInput(fixture, initialFashionCraftPlacements(fixture), {
          bodyPositionsM: new Float32Array(48),
          bodyTriangles: new Uint32Array(12),
        });
        const buttons = prepareFashionCraftButtons(fixture, input);
        expect(buttons.map(({ id }) => id)).toEqual(
          Array.from({ length: 6 }, (_, index) => 'placket-button-' + (index + 1)),
        );
      }
      projected.set(size, adjusted);
    }
    const catalog = withGradeSizeGeometry(base, projected);
    const pom = shirtChestPom(catalog, [])!;
    for (const [size, fixture] of projected) {
      const actual = readShirtChest(fixture);
      expect(evaluateShirtPom(catalog, pom, size)?.mm).toBeCloseTo(actual.front + actual.back, 6);
    }
    expect(evaluateShirtPom(catalog, pom, 'XL')?.mm).toBeCloseTo(653.657671, 4);
  },
  120_000,
);
