import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Button } from 'ui';

import { newCardAddBusyProps } from './new-card-add-state';

describe('new-card add button', () => {
  it('keeps its word while the save overlay is active', () => {
    const html = renderToStaticMarkup(
      <Button
        type='button'
        variant='main'
        size='lg'
        {...newCardAddBusyProps(true)}
        onClick={vi.fn()}
      >
        add
      </Button>,
    );
    expect(html).toContain('add');
    expect(html).toContain('disabled=""');
    expect(html).toContain('relative z-10 text-bgColor');
  });
});
