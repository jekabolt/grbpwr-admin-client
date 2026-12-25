import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  navigableMediaType,
  openMediaInNewTab,
  typedMediaBlob,
  type NavigableMediaType,
} from './media-open';

const PROXY = 'https://api.example.com/api/files/proxy';
const PDF = 'https://files.example.com/b/t/0123/sheet.pdf';
const HERE = { hostname: 'admin.example.com', origin: 'https://admin.example.com' };
const encoder = new TextEncoder();
const ascii = (value: string) => encoder.encode(value);

const passiveFiles: Array<[NavigableMediaType, Uint8Array]> = [
  ['application/pdf', ascii('%PDF-1.7\n')],
  ['image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0])],
  ['image/webp', ascii('RIFF0000WEBP')],
  ['image/gif', ascii('GIF89a')],
  [
    'image/avif',
    new Uint8Array([
      0x00,
      0x00,
      0x00,
      0x18,
      ...ascii('ftyp'),
      ...ascii('avif'),
      0x00,
      0x00,
      0x00,
      0x00,
      ...ascii('avif'),
    ]),
  ],
];

describe('media byte types', () => {
  it.each(passiveFiles)('recognises %s by magic bytes', (type, bytes) => {
    expect(navigableMediaType(bytes)).toBe(type);
  });

  it.each([
    [
      'scripted SVG',
      ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    ],
    ['HTML', ascii('<!doctype html><script>alert(1)</script>')],
    ['HTML with a later PDF marker', ascii('<!doctype html><p>%PDF-1.7</p>')],
    ['empty bytes', new Uint8Array()],
    ['truncated signature', new Uint8Array([0x89, 0x50, 0x4e])],
  ])('rejects %s', (_label, bytes) => {
    expect(navigableMediaType(bytes)).toBeNull();
  });

  it('overrides upstream MIME with the byte-derived type', async () => {
    const pdf = await typedMediaBlob(new Blob([ascii('%PDF-1.7')], { type: 'text/html' }));
    expect(pdf.type).toBe('application/pdf');

    const active = await typedMediaBlob(
      new Blob([ascii('<svg><script>alert(1)</script></svg>')], { type: 'image/png' }),
    );
    expect(active.type).toBe('application/octet-stream');
  });
});

describe('media open', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('localStorage', {
      getItem: () => 'tok',
      setItem: () => {},
      removeItem: () => {},
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_MEDIA_PROXY_URL', PROXY);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('opens a private PDF as a typed blob url, never as its bare url', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(new Response('%PDF-1.7', { status: 200 }));
    const replace = vi.fn();
    const tab = { opener: {}, location: { replace }, close: vi.fn() };
    const open = vi.fn().mockReturnValue(tab);
    vi.stubGlobal('window', { open, location: HERE });
    const made: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      made.push(blob as Blob);
      return 'blob:x';
    });

    await openMediaInNewTab(PDF);

    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(fetchMock.mock.calls[1][0]).toBe(`${PROXY}?url=${encodeURIComponent(PDF)}`);
    expect(replace).toHaveBeenCalledWith('blob:x');
    expect(tab.opener).toBeNull();
    expect(made[0].type).toBe('application/pdf');
  });

  it('downloads active bytes instead of navigating to their blob url', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<!doctype html><script>alert(1)</script>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    const replace = vi.fn();
    const tab = { opener: {}, location: { replace }, close: vi.fn() };
    vi.stubGlobal('window', { open: vi.fn().mockReturnValue(tab), location: HERE });
    const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue(anchor),
      body: { appendChild: vi.fn() },
    });
    const made: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      made.push(blob as Blob);
      return 'blob:download';
    });

    await openMediaInNewTab('https://files.example.com/b/t/0123/attack.html');

    expect(replace).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalled();
    expect(anchor.href).toBe('blob:download');
    expect(anchor.download).toBe('attack.html');
    expect(anchor.click).toHaveBeenCalled();
    expect(made[0].type).toBe('application/octet-stream');
  });

  it('closes the synchronously opened tab after a failed read', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }));
    const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal('window', { open: vi.fn().mockReturnValue(tab), location: HERE });

    await expect(openMediaInNewTab(PDF)).rejects.toThrow('403');
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.replace).not.toHaveBeenCalled();
  });
});
