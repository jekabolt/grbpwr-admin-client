import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AssemblyChecklist, type AssemblyChecklistProps } from './assembly-checklist';
import { AssemblyError } from './assembly-error';

const noop = () => undefined;
const render = (props: Partial<AssemblyChecklistProps>) =>
  renderToStaticMarkup(
    createElement(AssemblyChecklist, {
      problems: [],
      skippedSeams: [],
      heldOutPieces: [],
      where: () => undefined,
      detail: ({ message }) => message,
      fixes: ({ fixes }) => fixes,
      onSelect: noop,
      onFix: noop,
      onUnskipSeam: noop,
      onRestorePiece: noop,
      onPlayAnyway: noop,
      ...props,
    }),
  ).replace(/<[^>]+>/g, ' ');
const words = (html: string) => html.replace(/\s+/g, ' ').trim();

describe('AssemblyChecklist', () => {
  it('reads ready when nothing stops the build, and shows no count before the checks ran', () => {
    expect(words(render({}))).toBe('assembly ready');
    expect(words(render({ problems: undefined }))).toBe('assembly');
  });

  it('groups problems by what the user changes, where before what, with names only', () => {
    const seam = new AssemblyError('seam', 'Side. Notch 3 has no partner.', {
      target: { seamId: 'a1b2' },
    });
    const mesh = new AssemblyError('piece-mesh', 'Degenerate cloth triangle on p-front.', {
      target: { pieceId: 'p-front' },
    });
    const text = words(
      render({
        problems: [mesh, seam],
        skippedSeams: [{ id: 's-yoke', name: 'Yoke' }],
        where: (problem) => (problem === seam ? 'Side' : 'Front'),
      }),
    );
    expect(text).toBe(
      'assembly 2 to fix play anyway seams Side notches Yoke skipped in 3d × pieces Front bad triangle',
    );
    expect(text).not.toContain('a1b2');
    expect(text).not.toContain('p-front');
  });
});
