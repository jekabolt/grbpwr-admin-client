import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import { readPieceGrading, commitGradeEdit } from './operations';
import { makeShirtGradedDxf } from '../export-pattern';
import { checkGradedCuts } from './cut-check';
import { previewAllowance } from './allowance';
import { gradeArtwork } from './layers';
import { gradeScene } from './view';
import { markPreview } from './marks';

const path = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = path?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!path || !rules || !existsSync(rules))(
  'checks matched construction marks through changing the sewing line and exporting the original shirt',
  async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const files = {
      file: new File([Uint8Array.from(await readFile(path!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rules!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: source, source: originalFile } = await readShirtPatternSource(files, 'M');
    const id = 'FP_R';
    const initial: WorkspacePatternGeometry = { pieces: [], removed: [] };
    const pristine = applyWorkspacePattern(source, initial);
    const model = readPieceGrading(pristine, initial, id);
    const art = gradeArtwork(pristine, id, 'M');
    const original = art.get('L')!.features!;
    const size = 'L';
    const placement = { mode: 'xy', offset: { x: 1, y: 0 } } as const;
    expect(original.internal).toHaveLength(2);
    expect(original.drills).toHaveLength(6);
    // All six source drills already belong to fasteners.
    expect(() =>
      markPreview(model, gradeScene(model), art, { kind: 'drills', size, index: 0 }, placement, 0),
    ).toThrow(/Fasteners/);
    const edited = markPreview(
      model,
      gradeScene(model),
      art,
      { kind: 'internal', size, index: 0 },
      placement,
      0,
    );
    const expected = edited.artwork.get(size)!.features!;
    expect(expected.internal[0].pts).not.toEqual(original.internal[0].pts);
    expect(expected.internal[1]).toEqual(original.internal[1]);
    const marked = readPieceGrading(applyWorkspacePattern(source, edited.state), edited.state, id);
    const choice = { master: 'cut', mm: 10 } as const;
    const change = previewAllowance(marked, size, choice, art.get('M'));
    expect(change.allowancePreview).toMatchObject({ internal: 1, kept: 2, shifted: [] });
    const workspace = commitGradeEdit(edited.state, change);
    const working = applyWorkspacePattern(source, workspace);
    const { blob } = await makeShirtProjectDownload(working, originalFile, {
      placements: working.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
      })),
      gradingRules: files.rul,
      editable: { geometry: workspace, edits: {}, seams: [] },
    });
    const archive = await readShirtProjectArchive(new File([blob], 'allowances.zip'));
    if (!('file' in archive.document)) throw Error('Missing archived pattern.');
    const reopened = await readShirtPatternSource(archive.document, 'M');
    const saved = archive.editable.geometry;
    const restored = applyWorkspacePattern(reopened.fixture, saved);

    const file = makeShirtGradedDxf(restored, reopened.source, restored.sizeOptions, saved)!;
    const report = await checkGradedCuts(file);
    expect(report.checks.filter((row) => row.state === 'required').map((row) => row.label)).toEqual(
      [],
    );
    const larger = report.outlines!.find((row) => row.size === size && row.piece === id)!;
    const actual = larger.artwork!.features!;
    const { dx, dy } = file.offsets[id];
    expect(larger.sewing?.distance?.within).toBe(true);
    expect(actual.internal).toHaveLength(expected.internal.length);
    expect(actual.notches).toHaveLength(original.notches.length);
    expect(actual.drills).toHaveLength(original.drills.length);
    for (const { at } of original.drills) {
      expect(
        actual.drills.some((d) => Math.hypot(d.at.x - dx - at.x, d.at.y - dy - at.y) < 0.001),
      ).toBe(true);
    }
    const moved = expected.internal[0].pts;
    const written = file.pieces
      .find((p) => p.identity === id)!
      .sizes.find((r) => r.sizeToken === size)!;
    expect(written.internal[0].pts).toEqual(moved);
    for (const { x, y } of [moved[0], moved[moved.length - 1]])
      expect(
        actual.internal.some((l) =>
          l.pts.some((p) => Math.hypot(p.x - dx - x, p.y - dy - y) < 0.001),
        ),
      ).toBe(true);
    expect(restored.gradeContours.get(id)).toEqual(pristine.gradeContours.get(id));
    console.log(
      'Right front L: replaced line, second original line, six fastener drills and two notches after ZIP and DXF',
    );
  },
  120000,
);
