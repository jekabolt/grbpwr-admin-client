import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { useLibraryUpload } from './use-library-upload';

const h = vi.hoisted(() => {
  const row = { id: 'row', status: 'lost', fileId: 0, progress: 0 };
  const retry = vi.fn(() => {
    row.status = 'done';
    row.fileId = 67;
  });
  const enqueue = vi.fn(() => [row.id]);
  const dismiss = vi.fn();
  const move = vi.fn();
  const media = vi.fn();
  return { row, retry, enqueue, dismiss, move, media };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('lib/stores/store', () => ({ useSnackBarStore: () => ({ showMessage: vi.fn() }) }));
vi.mock('lib/stores/upload-queue', () => ({
  useUploadQueueStore: {
    getState: () => ({
      enqueue: h.enqueue,
      retry: h.retry,
      dismiss: h.dismiss,
      queue: { rows: [h.row] },
    }),
    subscribe: () => () => {},
  },
}));
vi.mock('../api/library', () => ({
  moveLibraryItems: h.move,
  uploadFileName: (file: File) => file.name,
}));
vi.mock('../hooks/useLibraryMutations', () => ({ invalidateLibrary: vi.fn() }));
vi.mock('components/managers/media/utils/useUploadMedia', () => ({ uploadMediaInput: h.media }));
vi.mock('./route', () => ({
  engineOf: (_: File, as: string) => (as === 'document' ? 'file' : 'media'),
}));

function start(as: 'document' | 'auto') {
  let job!: ReturnType<typeof useLibraryUpload>;
  function Probe() {
    job = useLibraryUpload({ folderId: 55, as });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
  return job;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  h.row.status = 'lost';
  h.row.fileId = 0;
});

it('retries the same queue row only once and keeps the original folder', async () => {
  const job = start('document');
  expect(await job.upload([new File(['test'], 'a.txt')])).toEqual([]);
  const refs = [{ source: 'file', id: 67 }];
  expect(await Promise.all([job.retry('u1'), job.retry('u1')])).toEqual([refs, []]);
  expect(h.move).toHaveBeenCalledWith(refs, 55);
  expect(h.retry).toHaveBeenCalledTimes(1);
  expect(h.enqueue).toHaveBeenCalledTimes(1);
});
it('does not resubmit oversized or dismissed files', async () => {
  const job = start('document');
  h.row.status = 'big';
  await job.upload([new File(['test'], 'a.txt')]);
  expect(await job.retry('u1')).toEqual([]);
  job.dismiss('u1');
  expect(h.dismiss).toHaveBeenCalledWith('row');
  h.row.status = 'lost';
  await job.upload([new File(['test'], 'b.txt')]);
  job.dismiss();
  expect(await job.retry('u2')).toEqual([]);
  expect(h.retry).not.toHaveBeenCalled();
});
it('repeats a temporary media failure without publishing a private file', async () => {
  const job = start('auto');
  h.media.mockRejectedValueOnce({ status: 503 }).mockResolvedValueOnce({ id: 42 });
  await job.upload([new File(['test'], 'a.jpg')]);
  expect(await job.retry('u1')).toEqual([{ source: 'media', id: 42 }]);
  expect(h.enqueue).not.toHaveBeenCalled();
  expect(h.media).toHaveBeenCalledTimes(2);
});
