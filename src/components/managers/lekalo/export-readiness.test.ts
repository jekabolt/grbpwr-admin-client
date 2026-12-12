import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { prepareLekaloShirtFixture } from './fixture';
import { shirtExportChecks, shirtProjectImageChecks } from './export-readiness';

const dxfPath = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!dxfPath)('keeps the original and project available when GLB has no fitting', async () => {
  const bytes = Uint8Array.from(await readFile(dxfPath!)).buffer;
  const fixture = await prepareLekaloShirtFixture(bytes);
  const input = {
    fixture, source: { bytes, fileName: 'shirt.dxf' }, project: { placements: [] },
    canCapture: true, hasSewing: true, sections: [], patternArtwork: false, patternMeasurements: false,
  } as const;

  expect(shirtExportChecks('pattern-dxf', input)).toContainEqual(
    expect.objectContaining({ id: 'outlines', state: 'pass' }),
  );
  expect(shirtExportChecks('project', input).every(({ state }) => state === 'pass')).toBe(true);
  expect(shirtExportChecks('source-dxf', input).every(({ state }) => state === 'pass')).toBe(true);
  expect(shirtExportChecks('images', input)).toContainEqual(
    expect.objectContaining({ id: 'fitting', state: 'review' }),
  );
  expect(shirtExportChecks('glb', input)).toContainEqual(
    expect.objectContaining({ id: 'fitting', state: 'required', target: { kind: 'fitting' } }),
  );
  expect(shirtExportChecks('tech-pack', input)).toContainEqual(
    expect.objectContaining({ id: 'sections', state: 'required' }),
  );
  expect(shirtExportChecks('glb', { ...input, hasSewing: false })).toContainEqual(
    expect.objectContaining({ id: 'sewing', state: 'required', target: { kind: 'sewing' } }),
  );
  expect(shirtExportChecks('tech-pack', { ...input, sections: ['Artworks'] })).toContainEqual(
    expect.objectContaining({ id: 'empty-pdf', state: 'required' }),
  );
});

it.skipIf(!dxfPath)('checks only the selected sections and opens the correct measurement and print tools', async () => {
  const bytes = Uint8Array.from(await readFile(dxfPath!)).buffer;
  const fixture = await prepareLekaloShirtFixture(bytes);
  const input = {
    fixture, source: { bytes, fileName: 'shirt.dxf' }, project: { placements: [] },
    canCapture: false, hasSewing: true, sections: ['Overview'], patternArtwork: true, patternMeasurements: true,
  } as const;

  expect(shirtExportChecks('tech-pack', input).every(({ state }) => state === 'pass')).toBe(true);
  expect(shirtExportChecks('tech-pack', { ...input, sections: ['Sample Measurements'] })).toContainEqual(
    expect.objectContaining({ state: 'review', target: { kind: 'measurement' } }),
  );
  expect(shirtExportChecks('pattern-image', input)).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'artwork', state: 'review', target: { kind: 'library', section: 'print' } }),
    expect.objectContaining({ id: 'measurements', state: 'review', target: { kind: 'pattern-measure' } }),
  ]));
  expect(shirtExportChecks('images', input)).toContainEqual(
    expect.objectContaining({ id: 'view', state: 'required' }),
  );
});

it('reports a print the project archive cannot preserve', async () => {
  const complete = new Blob([Uint8Array.from(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y0AAAAASUVORK5CYII=',
    'base64',
  ))]);
  const artwork = new Map([
    ['front', { fileName: 'front.png', bytes: complete }],
    ['back', { fileName: 'back.png', bytes: complete.slice(0, -4) }],
  ]);
  expect(await shirtProjectImageChecks(artwork, undefined)).toEqual([
    {
      id: 'project-print:back',
      state: 'required',
      label: 'Replace back.png with a complete PNG file.',
      target: { kind: 'library', section: 'print', pieceId: 'back' },
    },
  ]);
  expect(await shirtProjectImageChecks(undefined, complete)).toEqual([]);
});
