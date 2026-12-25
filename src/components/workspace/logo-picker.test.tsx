import { renderToStaticMarkup } from 'react-dom/server';
import { HATCH, placeholderClass } from 'ui';
import { expect, it, vi } from 'vitest';
import { LogoPicker } from './logo-picker';

const props = { bad: false, busy: false, onFile: vi.fn(), onRemove: vi.fn() };

it('uses the same hatched square for local and library uploads', () => {
  const local = renderToStaticMarkup(<LogoPicker {...props} />);
  const library = renderToStaticMarkup(<LogoPicker {...props} onBrowse={vi.fn()} />);
  expect(local).toContain('type="file"');
  expect(library).not.toContain('type="file"');
  for (const html of [local, library]) {
    expect(html).toContain(HATCH);
    expect(html).toContain('aspect-square');
    expect(html).toContain(`class="${placeholderClass({ part: 'plate' })}">logo</span>`);
    expect(html).not.toContain('remove logo');
  }
});

it('shows the picture without a hatch and hides controls for viewers', () => {
  const editable = renderToStaticMarkup(<LogoPicker {...props} src='/logo.png' />);
  expect(editable).toContain('remove logo');
  expect(editable).not.toContain(HATCH);
  const viewer = renderToStaticMarkup(<LogoPicker {...props} readOnly />);
  expect(viewer).toContain(HATCH);
  expect(viewer).not.toMatch(/<button|<input|>logo</);
});
