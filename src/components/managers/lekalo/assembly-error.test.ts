import { describe, expect, it } from 'vitest';
import {
  AssemblyError,
  toAssemblyError,
  type AssemblyKind,
  listedAssemblyProblem,
} from './assembly-error';

// Real messages from the Play error catalog, at least one per kind.
const CATALOG: readonly (readonly [AssemblyKind, string, string])[] = [
  ['seam', 'Side seam. The sewn sides have different numbers of corresponding notches.', 'notches'],
  ['seam', 'The seam allowance needs a continuous edge at the cut-on-fold line.', 'cut on fold'],
  [
    'seam',
    'Verify the stitch line for Front before fitting. The DXF stitch contour is ambiguous or incomplete.',
    'stitch line',
  ],
  ['seam', 'The saved seam span no longer follows its cut.', 'seam span'],
  ['seam', 'Missing underarm seam for sleeve.', 'no underarm'],
  ['seam', 'Choose sewing paths with two distinct stitch pairs.', 'stitch pairs'],
  ['seam', 'Missing or duplicate seam ID 4', 'seam data'],
  ['placement', 'Missing placement for back.', 'no placement'],
  ['placement', 'Non-finite placement for back.', 'bad placement'],
  [
    'placement',
    'The default front sleeve does not clear this Lekalo mannequin. Move the part to use a manual placement.',
    'sleeve clash',
  ],
  ['placement', 'OGC initial intersection between faces 4 and 9', 'pieces touch'],
  [
    'placement',
    'OGC initial touching/coplanar features: separation must be positive',
    'pieces touch',
  ],
  ['piece-mesh', 'Degenerate cloth triangle on back.', 'bad triangle'],
  ['piece-mesh', 'Cloth triangles do not cover the cut outline on back.', 'mesh gaps'],
  ['piece-mesh', 'Sewing chart crosses or touches itself.', 'outline crosses'],
  ['piece-mesh', 'detailed mesh exceeds 20,000 vertices', 'mesh too dense'],
  [
    'piece-mesh',
    'OGC requires manifold triangle edges (at most two incident faces)',
    'mesh broken',
  ],
  ['piece-mesh', 'Missing mesh vertex for a seam on back.', 'seam off mesh'],
  ['fold', 'Review the saved fold on back. Its line must cross the cut outline.', 'fold off cut'],
  ['fold', 'Review the saved folds on back. Two folds share the same line.', 'folds overlap'],
  ['fold', 'A fold line no longer matches the cloth mesh. Reassign the fold.', 'fold off cut'],
  [
    'fold',
    'Review allowance press on #3 side seam and #5 yoke seam. They share the same strip.',
    'press clash',
  ],
  ['fold', 'separate iron areas', 'fold'],
  ['hem', 'The hem needs two attached cloth faces at its fold line.', 'hem fold'],
  ['hem', 'A 3D hem endpoint must be on the outline.', 'hem fold'],
  ['hem', 'Use one finish per edge.', 'edge finish'],
  ['pleat', 'The upper back sewing run needs three distinct authored pleat marks.', 'pleat'],
  ['pleat', 'The finished back requires a single cut boundary.', 'pleat'],
  ['collar', 'The saved cut span does not select a unique inner sewing run.', 'cut span'],
  ['collar', 'The yoke facing needs ordered, distinct yoke stations.', 'yoke'],
  ['collar', 'Cannot retain accepted native collar fold: hinge flipped', 'collar'],
  ['fastener', 'Leave room for the buttonhole beside the button.', 'buttons'],
  ['fastener', 'The fitted zipper path could not be found.', 'zipper'],
  ['fastener', 'Cannot start fastening: missing panel', 'fastening'],
  [
    'project-data',
    'The chest adjustment needs a shirt front with a center placket and two side seams.',
    'chest',
  ],
  ['project-data', 'The request needs at least one cloth panel', 'no pieces'],
  ['project-data', 'Invalid or duplicate simulation pin', 'pins'],
  ['material', 'The fitting has no fabric friction on the body.', 'fabric'],
  ['material', 'Quilting needs the fast mesh.', 'quilting'],
  ['material', 'Invalid fabric grain for back', 'grain'],
  ['mannequin', 'Lekalo mannequin geometry is unavailable.', 'no mannequin'],
  ['mannequin', 'Lekalo mannequin winding could not be established.', 'mannequin mesh'],
  ['mannequin', 'Degenerate avatar triangle', 'mannequin mesh'],
  ['runtime', 'WebGPU is not available in this browser.', 'no webgpu'],
  ['runtime', 'cloth solver module: HTTP 500', 'solver offline'],
  ['runtime', 'The cloth session ended. Simulate again to move the cloth.', 'stopped'],
  ['runtime', 'RefCell already borrowed', 'stopped'],
];

describe('toAssemblyError', () => {
  it.each(CATALOG)('%s ← %s', (kind, message, what) => {
    const error = toAssemblyError(new Error(message));
    expect(error).toBeInstanceOf(AssemblyError);
    expect(error.kind).toBe(kind);
    expect(error.what).toBe(what);
    expect(error.message).toBe(message);
  });

  it('keeps an unknown message as a runtime stop with retry and fast', () => {
    const error = toAssemblyError('unreachable');
    expect(error.kind).toBe('runtime');
    expect(error.fixes).toEqual(['retry', 'fast']);
  });

  it('passes a typed throw through with its target', () => {
    const typed = new AssemblyError('seam', 'Side seam. Select a span on each side.', {
      code: 'path-invalid',
      target: { seamId: 'seam-a' },
    });
    expect(toAssemblyError(typed)).toBe(typed);
    expect(typed.what).toBe('seam span');
    expect(typed.fixes).toEqual(['skip']);
  });

  const context = {
    pieces: [
      { pieceId: 'p-front', name: 'Front' },
      { pieceId: 'p-back', name: 'Back' },
      { pieceId: 'p-sleeve', name: 'Sleeve' },
    ],
    seams: [
      { id: 's-side', name: 'Side seam', operationNumber: 3 },
      { id: 's-yoke', name: 'Yoke seam', operationNumber: 5 },
    ],
    panels: [
      { id: 'p-front', vertexStart: 0, vertexCount: 10 },
      { id: 'p-back-left', vertexStart: 10, vertexCount: 10, sourcePieceId: 'p-back' },
    ],
    triangles: [
      [0, 1, 2],
      [11, 12, 13],
    ],
  };

  it('reads the seam from its name prefix and from an operation number', () => {
    expect(
      toAssemblyError(
        new Error('Side seam. The notches do not follow the sewing direction.'),
        context,
      ).target?.seamId,
    ).toBe('s-side');
    expect(
      toAssemblyError(new Error('Cannot start sewing operation 5: open seam'), context).target
        ?.seamId,
    ).toBe('s-yoke');
  });

  it('reads pieces by id and by display name', () => {
    expect(
      toAssemblyError(new Error('Degenerate cloth triangle on p-back.'), context).target,
    ).toEqual({ pieceId: 'p-back', pieceIds: ['p-back'] });
    expect(
      toAssemblyError(
        new Error(
          'Verify the stitch line for Front, Sleeve before fitting. The DXF stitch contour is ambiguous or incomplete.',
        ),
        context,
      ).target?.pieceIds,
    ).toEqual(['p-front', 'p-sleeve']);
    expect(
      toAssemblyError(
        new Error('The default sleeve sleeve does not clear this Lekalo mannequin.'),
        context,
      ).target?.pieceId,
    ).toBe('p-sleeve');
  });

  it('maps solver face indices to the pieces of their panels', () => {
    const error = toAssemblyError(
      new Error('OGC initial intersection between faces 0 and 1'),
      context,
    );
    expect(error.kind).toBe('placement');
    expect(error.target?.pieceIds).toEqual(['p-front', 'p-back']);
    expect(error.fixes).toEqual(['step-apart', 'reset-layout']);
  });

  it('names no piece for an unknown word', () => {
    expect(
      toAssemblyError(new Error('The fitting has no fabric friction on the body.'), context).target,
    ).toBeUndefined();
  });
});

describe('listedAssemblyProblem', () => {
  const stitch = (names: string, pieceIds: string[]) =>
    new AssemblyError(
      'seam',
      `Verify the stitch line for ${names} before fitting. The DXF stitch contour is ambiguous or incomplete.`,
      { target: { pieceId: pieceIds[0], pieceIds } },
    );

  it('drops a Play failure that one row per named piece already lists', () => {
    const rows = [stitch('Front', ['p-front']), stitch('Sleeve', ['p-sleeve'])];
    expect(listedAssemblyProblem(rows, stitch('Front, Sleeve', ['p-front', 'p-sleeve']))).toBe(
      true,
    );
    expect(
      listedAssemblyProblem(rows.slice(0, 1), stitch('Front, Sleeve', ['p-front', 'p-sleeve'])),
    ).toBe(false);
  });

  it('keeps a failure of another kind on the same piece', () => {
    const rows = [stitch('Front', ['p-front'])];
    const mesh = new AssemblyError('piece-mesh', 'Degenerate cloth triangle on p-front.', {
      target: { pieceId: 'p-front', pieceIds: ['p-front'] },
    });
    expect(listedAssemblyProblem(rows, mesh)).toBe(false);
  });
});
