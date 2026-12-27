import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { clearSubmittedDraft, useSingleSubmit } from './useSingleSubmit';

it('ignores a second submit in the same frame and releases after success or failure', async () => {
  const save = vi.fn(async (value: string) => {
    if (value === 'bad') throw new Error('failed');
  });
  let submit!: (value: string) => Promise<void>;
  function Probe() {
    submit = useSingleSubmit(save);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  await Promise.all([submit('first'), submit('first')]);
  await expect(submit('bad')).rejects.toThrow('failed');
  await submit('retry');
  expect(save.mock.calls).toEqual([['first'], ['bad'], ['retry']]);
});

it('clears only the submitted value after the request finishes', () => {
  const acknowledge = clearSubmittedDraft(' first ');
  expect(acknowledge(' first ')).toBe('');
  expect(acknowledge('new draft')).toBe('new draft');
  expect(acknowledge(' first draft')).toBe(' first draft');
  expect(acknowledge('')).toBe('');
});
