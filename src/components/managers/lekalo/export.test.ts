import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import type { MeasurementSurfaceAcceptedClothV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { sha256Hex } from 'lib/features/sha256';

import assembly from './assembly.json';
import { canExportShirtGlb } from './export-glb';
import {
  makeShirtDxfDownload,
  makeShirtProjectDownload,
  parseShirtProject,
  type ShirtProjectState,
} from './export-project';

const identityRotation = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function smallProject() {
  const vertices = [
    { vertexId: 'v0', normalizedArc: 0, pointMm: { x: 0, y: 0 } },
    { vertexId: 'v1', normalizedArc: 0.25, pointMm: { x: 100, y: 0 } },
    { vertexId: 'v2', normalizedArc: 0.5, pointMm: { x: 100, y: 100 } },
    { vertexId: 'v3', normalizedArc: 0.75, pointMm: { x: 0, y: 100 } },
  ];
  return {
    schemaVersion: 'lekalo-shirt-project/1',
    size: 'M',
    units: { pattern: 'mm', placement: 'm' },
    source: {
      fileName: 'small.dxf',
      path: 'source/original.dxf',
      sha256: '0'.repeat(64),
      byteLength: 10,
    },
    pieces: [
      {
        pieceId: 'panel',
        pieceLineKey: 'panel',
        block: 'BP_M',
        grainDegrees: 0,
        contours: [{ contourId: 'cut', role: 'cut-boundary', closed: true, vertices }],
      },
    ],
    seams: [
      {
        id: 'seam',
        name: 'Opposite edges',
        operationNumber: 10,
        direction: 'reversed',
        sideA: {
          pieceId: 'panel',
          contourId: 'cut',
          range: [0.25, 0.5],
          lengthMm: 100,
          vertexIds: ['v1', 'v2'],
        },
        sideB: {
          pieceId: 'panel',
          contourId: 'cut',
          range: [0.75, 1],
          lengthMm: 100,
          vertexIds: ['v3', 'v0'],
        },
      },
    ],
    placements: [
      {
        pieceId: 'panel',
        sourceOriginM: [0.05, 0.05, 0],
        translationM: [0, 1, 0],
        rotationRowMajor: [...identityRotation],
      },
    ],
  };
}

describe('shirt project validation', () => {
  it('refuses missing or unsupported project features before editing', () => {
    const project = smallProject();
    expect(() => parseShirtProject({ ...project, requiredFeatures: ['future'] })).toThrow(
      'newer editor',
    );
    for (const feature of ['grade-rules', 'grade-origin', 'size-range', 'facing']) {
      expect(() => parseShirtProject({ ...project, requiredFeatures: [feature] })).toThrow(
        'incomplete',
      );
    }
  });

  it('round-trips an editable fixed-notch rule and rejects it without a contour reference', () => {
    const mark = {
      id: 'notch',
      pieceId: 'panel',
      mode: 'notch',
      points: [],
      edges: ['v0', 'v1'],
      notchDistance: { from: 'end', mm: 30 },
    };
    const project = { ...smallProject(), patternMarks: [mark] };
    expect(parseShirtProject(project).patternMarks).toEqual([mark]);
    expect(() =>
      parseShirtProject({
        ...project,
        patternMarks: [{ ...mark, edges: undefined }],
      }),
    ).toThrow('fixed notch needs two distinct contour points');
  });

  it('accepts a seam ending at the closure of a cut contour', () => {
    const project = smallProject();
    expect(parseShirtProject(project)).toEqual(project);
  });

  it('rejects seam lengths or anchors that disagree with the cut contour', () => {
    const project = smallProject();
    project.seams[0]!.sideB.lengthMm = 1;
    expect(() => parseShirtProject(project)).toThrow('Seam length');
    project.seams[0]!.sideB.lengthMm = 100;
    project.seams[0]!.sideB.vertexIds.reverse();
    expect(() => parseShirtProject(project)).toThrow('Seam endpoints');
  });

  it('rejects a missing placement, scale, invalid measurements or a malformed pose', () => {
    const project = smallProject();
    expect(() => parseShirtProject({ ...project, placements: [] })).toThrow();
    project.placements[0]!.rotationRowMajor[0] = 0.5;
    expect(() => parseShirtProject(project)).toThrow('Scale, shear');
    project.placements[0]!.rotationRowMajor = identityRotation;
    const mannequin = {
      name: 'Example',
      measurements: [{ name: 'BODY_MEASUREMENT_NAME_HEIGHT', valueMm: 0 }],
    };
    expect(() => parseShirtProject({ ...project, mannequin })).toThrow();
    mannequin.measurements[0]!.valueMm = 1720;
    expect(() => parseShirtProject({ ...project, mannequin: { ...mannequin, pose: {} } })).toThrow(
      'mannequin pose document',
    );
  });
});

it('offers GLB only for a current frame whose ranges cover valid triangles', () => {
  let current = true;
  const frame: MeasurementSurfaceAcceptedClothV1 = {
    frameNumber: 10,
    isCurrent: () => current,
    positionsM: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    ranges: [{ triangleOffset: 0, triangleCount: 1, color: 0xa2adb1 }],
  };
  expect(canExportShirtGlb(undefined)).toBe(false);
  expect(canExportShirtGlb(frame)).toBe(true);
  expect(
    canExportShirtGlb({ ...frame, ranges: [{ ...frame.ranges[0]!, triangleOffset: 1 }] }),
  ).toBe(false);
  expect(canExportShirtGlb({ ...frame, positionsM: new Float32Array(10) })).toBe(false);
  frame.positionsM[0] = NaN;
  expect(canExportShirtGlb(frame)).toBe(false);
  frame.positionsM[0] = 0;
  current = false;
  expect(canExportShirtGlb(frame)).toBe(false);
});

// Run against the original separately supplied M shirt with LEKALO_SHIRT_TEST_DXF=/path/to/original.dxf.
const originalPath = process.env.LEKALO_SHIRT_TEST_DXF;
it.skipIf(!originalPath)(
  'round-trips the original graded DXF and the size M project',
  async () => {
    const { prepareLekaloShirtFixture } = await import('./fixture');
    const bytes = new Uint8Array(await readFile(originalPath!)).buffer;
    const fixture = await prepareLekaloShirtFixture(bytes);
    const source = { bytes, fileName: basename(originalPath!) };
    const original = await makeShirtDxfDownload(fixture, source);
    expect(Buffer.compare(Buffer.from(await original.blob.arrayBuffer()), Buffer.from(bytes))).toBe(
      0,
    );
    await expect(
      makeShirtDxfDownload(fixture, { ...source, bytes: bytes.slice(1) }),
    ).rejects.toThrow('does not match');

    const placements = fixture.pieces.map(
      ({ pieceId, positionM, sourceCenterMm }) =>
        ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        }) satisfies ShirtProjectState['placements'][number],
    );
    const skippedSeamIds = [
      fixture.seams.find(({ operationNumber }) => operationNumber === 90)!.id,
    ];
    const { blob } = await makeShirtProjectDownload(fixture, source, {
      placements,
      skippedSeamIds,
    });
    const archive = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const project = parseShirtProject(
      JSON.parse(new TextDecoder().decode(archive['project.json'])),
    );
    expect(project.size).toBe('M');
    expect(project.pieces.map(({ pieceId }) => pieceId)).toEqual(
      fixture.pieces.map(({ pieceId }) => pieceId),
    );
    expect(project.pieces).toHaveLength(9);
    expect(project.seams).toHaveLength(20);
    expect(project.panelLayout?.meshDetail).toEqual(assembly.panelLayout.meshDetail);
    expect(project.skippedSeamIds).toEqual(skippedSeamIds);
    expect(project.placements).toEqual(placements);
    expect(project.source.sha256).toBe(await sha256Hex(archive[project.source.path]!));
    expect(Object.keys(archive).sort()).toEqual(['project.json', 'source/original.dxf']);
    expect(Buffer.compare(archive[project.source.path]!, Buffer.from(bytes))).toBe(0);

    const pieceId = fixture.pieces[0]!.pieceId;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQt/cFAAFcALynyomQAAAAAElFTkSuQmCC',
      'base64',
    );
    const pngBlob = new Blob([new Uint8Array(png)], { type: 'image/png' });
    const withPrint = await makeShirtProjectDownload(fixture, source, {
      placements,
      previewPng: pngBlob,
      artwork: new Map([[pieceId, { fileName: 'print.png', bytes: pngBlob }]]),
    });
    const printArchive = unzipSync(new Uint8Array(await withPrint.blob.arrayBuffer()));
    const manifest = parseShirtProject(
      JSON.parse(new TextDecoder().decode(printArchive['project.json'])),
    );
    expect(manifest.artwork?.[0]).toMatchObject({ pieceId, fileName: 'print.png' });
    for (const asset of [manifest.preview!, manifest.artwork![0]!]) {
      expect(asset.sha256).toBe(await sha256Hex(pngBlob));
      expect(Buffer.compare(printArchive[asset.path]!, png)).toBe(0);
    }
  },
  90_000,
);

const gradedSourcePath = process.env.LEKALO_SHIRT_TEST_RUL_DXF;
it.skipIf(!gradedSourcePath)(
  'keeps the uploaded DXF and RUL, restoring the same expanded pattern and saved size',
  async () => {
    const { readShirtPatternSource } = await import('./pattern-source');
    const { readShirtProjectArchive } = await import('./export-project');
    const raw = new Uint8Array(await readFile(gradedSourcePath!));
    const rulesName = basename(gradedSourcePath!).replace(/\.dxf$/i, '.rul');
    const rules = new Uint8Array(await readFile(gradedSourcePath!.replace(/\.dxf$/i, '.rul')));
    const file = new File([raw], basename(gradedSourcePath!));
    const rul = new File([rules], rulesName);
    const { fixture, source } = await readShirtPatternSource({ file, rul });
    expect(fixture.projection.sizeToken).toBe('M');
    expect(fixture.sizeOptions).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    // The sample size retains the original geometry and its saved operations.
    // Other sizes must use the expanded pattern, including when imported from the sample.
    const original = await sha256Hex(raw);
    if (original === assembly.sha256 && assembly.size === fixture.projection.sizeToken) {
      expect(fixture.sha256).toBe(original);
      expect(fixture.canonicalShirt).toBe(true);
      expect(source.bytes).toEqual(raw.buffer);
    } else {
      expect(fixture.sha256).not.toBe(original);
    }
    const chosen = await readShirtPatternSource({ file, rul }, 'L');
    expect(chosen.fixture.projection.sizeToken).toBe('L');
    expect(chosen.fixture.sha256).not.toBe(original);
    expect(await sha256Hex(new Uint8Array(chosen.source.bytes))).toBe(chosen.fixture.sha256);
    const { blob } = await makeShirtProjectDownload(chosen.fixture, chosen.source, {
      placements: chosen.fixture.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
      editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [] },
      gradingRules: rul,
    });
    const archive = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(archive['source/original.dxf']).toEqual(raw);
    expect(archive['source/grade.rul']).toEqual(rules);
    const project = await readShirtProjectArchive(new File([blob], 'graded.zip'));
    expect(project.project.source.expandedSha256).toBe(chosen.fixture.sha256);
    const { document } = project;
    if (!('file' in document)) throw new Error('Expected the original imported DXF.');
    const reopened = await readShirtPatternSource(document, document.size);
    expect(reopened.fixture.sha256).toEqual(chosen.fixture.sha256);
    expect(reopened.fixture.projection.sizeToken).toBe('L');
    expect(reopened.fixture.pieces).toEqual(chosen.fixture.pieces);
  },
  90_000,
);
