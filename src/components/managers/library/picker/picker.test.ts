import type { common_MediaFull, LibraryItem } from 'api/proto-http/admin';
import { describe, expect, it, vi } from 'vitest';
import { isPublishableType } from '../api/library';
import { fileRef, mediaRef, splitRefs, visualKinds } from './refs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveRefsToMedia, useCopyToMedia } from './use-copy-to-media';

vi.mock('api/api', () => ({ adminService: {} }));

const media = (id: number): common_MediaFull =>
  ({ id, media: { thumbnail: { mediaUrl: `https://cdn/m${id}.jpg` } } }) as common_MediaFull;

const mediaItem = (id: number): LibraryItem =>
  ({ ref: { source: 'LIBRARY_SOURCE_MEDIA', id }, media: media(id) }) as unknown as LibraryItem;

const fileItem = (id: number, name = `f${id}.jpg`): LibraryItem =>
  ({ ref: { source: 'LIBRARY_SOURCE_FILE', id }, name }) as unknown as LibraryItem;

describe('visualKinds (MediaSelector props → kinds)', () => {
  it('defaults: pictures, vectors (a photo slot took an svg on beta), 3D and video', () => {
    expect(visualKinds({})).toEqual([
      'LIBRARY_KIND_IMAGE',
      'LIBRARY_KIND_VECTOR',
      'LIBRARY_KIND_MODEL',
      'LIBRARY_KIND_VIDEO',
    ]);
  });
  it('showVideos=false drops video', () => {
    expect(visualKinds({ showVideos: false })).toEqual([
      'LIBRARY_KIND_IMAGE',
      'LIBRARY_KIND_VECTOR',
      'LIBRARY_KIND_MODEL',
    ]);
  });
  it('allowSvg changes nothing in the list', () => {
    expect(visualKinds({ allowSvg: true, showVideos: false })).toEqual([
      'LIBRARY_KIND_IMAGE',
      'LIBRARY_KIND_VECTOR',
      'LIBRARY_KIND_MODEL',
    ]);
  });
  it('vectorOnly is vectors and nothing else', () => {
    expect(visualKinds({ vectorOnly: true, showVideos: true, allowSvg: false })).toEqual([
      'LIBRARY_KIND_VECTOR',
    ]);
  });
});

describe('splitRefs (task: MEDIA → media ids, FILE → fileIds)', () => {
  it('keeps the order within each side and the loaded media rows', () => {
    const refs = [fileRef(3), mediaRef(10), fileRef(1), mediaRef(11), fileRef(3)];
    const out = splitRefs(refs, [mediaItem(10), fileItem(3)]);
    expect(out.fileIds).toEqual([3, 1]);
    expect(out.mediaIds).toEqual([10, 11]);
    // 11 was held before the window opened: no row, still kept by id.
    expect(out.media.map((m) => m.id)).toEqual([10]);
  });
  it('empty selection', () => {
    expect(splitRefs([], [])).toEqual({ mediaIds: [], fileIds: [], media: [] });
  });
});

describe('resolveRefsToMedia', () => {
  it('keeps the first origin when two files and a media tile share one id', async () => {
    const out = await resolveRefsToMedia(
      [fileRef(1), fileRef(2), mediaRef(7), mediaRef(8)],
      [mediaItem(7), mediaItem(8)],
      { copy: async () => ({ media: media(7), existed: true }), cache: new Map() },
    );
    expect(out.media.map((m) => m.id)).toEqual([7, 8]);
    expect(out.origins).toEqual([fileRef(1), mediaRef(8)]);
  });

  it('shares an in-flight copy across taps and discards results after close', async () => {
    const copy = vi.fn(async (id: number) => ({ media: media(id + 10), existed: false }));
    let picker!: ReturnType<typeof useCopyToMedia>;
    function Probe() {
      picker = useCopyToMedia(copy);
      return null;
    }
    const client = new QueryClient();
    renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)));
    const first = picker.resolve([fileRef(1)], [fileItem(1)]);
    const second = picker.resolve([fileRef(1), fileRef(2)], [fileItem(1), fileItem(2)]);
    expect(await first).toBeUndefined();
    expect((await second)?.map((m) => m.id)).toEqual([11, 12]);
    expect(copy.mock.calls).toEqual([[1], [2]]);
    const closed = picker.resolve([fileRef(3)], [fileItem(3)]);
    picker.cancel();
    expect(await closed).toBeUndefined();
    client.clear();
  });

  it('copies FILE refs sequentially, keeps the order of selection', async () => {
    const calls: number[] = [];
    let running = 0;
    const copy = vi.fn(async (fileId: number) => {
      running += 1;
      expect(running).toBe(1);
      calls.push(fileId);
      await Promise.resolve();
      running -= 1;
      return { media: media(100 + fileId), existed: false };
    });
    const refs = [fileRef(2), mediaRef(5), fileRef(1)];
    const out = await resolveRefsToMedia(refs, [fileItem(2), mediaItem(5), fileItem(1)], {
      copy,
      cache: new Map(),
    });
    expect(calls).toEqual([2, 1]);
    expect(out.media.map((m) => m.id)).toEqual([102, 5, 101]);
    expect(out.origins).toEqual(refs);
    expect(out.copied).toBe(2);
    expect(out.failed).toEqual([]);
  });

  it('a failure drops only that ref and names it', async () => {
    const copy = vi.fn(async (fileId: number) => {
      if (fileId === 2) throw new Error('rpc error: not_copyable');
      return { media: media(100 + fileId), existed: false };
    });
    const out = await resolveRefsToMedia(
      [fileRef(1), fileRef(2), fileRef(3)],
      [fileItem(1), fileItem(2, 'scan.pdf'), fileItem(3)],
      { copy, cache: new Map() },
    );
    expect(out.media.map((m) => m.id)).toEqual([101, 103]);
    expect(out.failed).toEqual([{ ref: fileRef(2), name: 'scan.pdf', word: 'not a picture' }]);
  });

  it('an unknown failure says «not copied»', async () => {
    const copy = vi.fn(async () => {
      throw new Error('boom');
    });
    const out = await resolveRefsToMedia([fileRef(4)], [fileItem(4)], { copy, cache: new Map() });
    expect(out.failed[0].word).toBe('not copied');
    expect(out.media).toEqual([]);
  });

  it('never copies a file twice: cache and held rows answer first', async () => {
    const copy = vi.fn(async (fileId: number) => ({ media: media(100 + fileId), existed: true }));
    const cache = new Map<number, common_MediaFull>();
    await resolveRefsToMedia([fileRef(1)], [fileItem(1)], { copy, cache });
    const again = await resolveRefsToMedia([fileRef(1), fileRef(2)], [], {
      copy,
      cache,
      known: new Map([['f:2', media(202)]]),
    });
    expect(copy).toHaveBeenCalledTimes(1);
    expect(again.media.map((m) => m.id)).toEqual([101, 202]);
    expect(again.copied).toBe(0);
  });

  it('a held MEDIA ref the browser has not loaded passes through from known', async () => {
    const copy = vi.fn();
    const out = await resolveRefsToMedia([mediaRef(7), mediaRef(8)], [], {
      copy,
      cache: new Map(),
      known: new Map([['m:7', media(7)]]),
    });
    expect(out.media.map((m) => m.id)).toEqual([7]);
    expect(copy).not.toHaveBeenCalled();
  });
});

describe('isPublishableType', () => {
  it('takes the pictures and video the server copies', () => {
    expect(isPublishableType('image/jpeg')).toBe(true);
    expect(isPublishableType('IMAGE/PNG; charset=binary')).toBe(true);
    expect(isPublishableType('image/svg+xml')).toBe(true);
    expect(isPublishableType('video/mp4')).toBe(true);
    expect(isPublishableType('image/gif')).toBe(true);
  });
  it('refuses documents, avif, models and empty types', () => {
    expect(isPublishableType('application/pdf')).toBe(false);
    expect(isPublishableType('image/avif')).toBe(false);
    expect(isPublishableType('model/gltf-binary')).toBe(false);
    expect(isPublishableType(undefined)).toBe(false);
  });
});
