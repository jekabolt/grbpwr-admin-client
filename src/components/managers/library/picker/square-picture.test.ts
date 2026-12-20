import type { AccessLevel, LibraryItem } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';
import type { FeatureGate } from 'lib/workspace/features';
import {
  fitInside,
  pictureDoorOf,
  pictureUrlOf,
  SQUARE_PICTURE_KINDS,
  toSquarePicture,
} from './square-picture';

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('fitInside', () => {
  it('fits the long side, keeps the ratio', () => {
    expect(fitInside(4000, 2000, 1024)).toEqual({ w: 1024, h: 512 });
    expect(fitInside(600, 1200, 512)).toEqual({ w: 256, h: 512 });
  });
  it('never upscales a small picture', () => {
    expect(fitInside(300, 200, 1024)).toEqual({ w: 300, h: 200 });
  });
  it('a picture with no size (an odd decode) gets the full square', () => {
    expect(fitInside(0, 0, 768)).toEqual({ w: 768, h: 768 });
  });
});

describe('pictureUrlOf', () => {
  it('media: the full size first, then the compressed one', () => {
    const item = {
      media: {
        media: {
          fullSize: { mediaUrl: 'https://cdn/full.png' },
          compressed: { mediaUrl: 'https://cdn/c.webp' },
          thumbnail: { mediaUrl: 'https://cdn/t.webp' },
        },
      },
    } as unknown as LibraryItem;
    expect(pictureUrlOf(item)).toBe('https://cdn/full.png');
    const noFull = {
      media: { media: { compressed: { mediaUrl: 'https://cdn/c.webp' } } },
    } as unknown as LibraryItem;
    expect(pictureUrlOf(noFull)).toBe('https://cdn/c.webp');
  });
  it('file: the inline url, else the download url', () => {
    expect(pictureUrlOf({ file: { url: 'u', downloadUrl: 'd' } } as unknown as LibraryItem)).toBe(
      'u',
    );
    expect(pictureUrlOf({ file: { downloadUrl: 'd' } } as unknown as LibraryItem)).toBe('d');
  });
  it('nothing to read: empty', () => {
    expect(pictureUrlOf(undefined)).toBe('');
    expect(pictureUrlOf({} as LibraryItem)).toBe('');
  });
});

describe('toSquarePicture', () => {
  it('a PNG of at most 1 MB keeps its own bytes', async () => {
    const bytes = new Uint8Array([...PNG_HEAD, 1, 2, 3]);
    const got = await toSquarePicture(new Blob([bytes], { type: 'image/png' }));
    expect(got?.base64).toBe(btoa(String.fromCharCode(...bytes)));
    expect(got?.preview.startsWith('blob:')).toBe(true);
  });
});

describe('SQUARE_PICTURE_KINDS', () => {
  it('lists raster pictures only', () => {
    expect(SQUARE_PICTURE_KINDS).toEqual(['LIBRARY_KIND_IMAGE']);
  });
});

describe('pictureDoorOf', () => {
  type Grants = Partial<Record<'files' | 'media', 'read' | 'write'>>;
  const features =
    (keys: string[]) =>
    (gate: FeatureGate): boolean =>
      typeof gate === 'string' ? keys.includes(gate) : gate.some((k) => keys.includes(k));
  const grants =
    (g: Grants) =>
    (section: readonly string[] | string, level: AccessLevel): boolean =>
      (typeof section === 'string' ? [section] : section).some((one) => {
        const have = g[one as keyof Grants];
        return level === 'ACCESS_LEVEL_WRITE' ? have === 'write' : !!have;
      });
  const all = features(['files', 'media']);

  it('a team editor with the media right uploads into the public media doors', () => {
    expect(pictureDoorOf('team', all, grants({ media: 'write' }))).toBe('auto');
    expect(pictureDoorOf('team', all, grants({ media: 'write', files: 'write' }))).toBe('auto');
  });
  it('the files right alone keeps the picture as a library file', () => {
    expect(pictureDoorOf('team', all, grants({ files: 'write' }))).toBe('document');
    expect(pictureDoorOf('team', all, grants({ media: 'read', files: 'write' }))).toBe('document');
  });
  it('a person who may only look keeps the plain file', () => {
    expect(pictureDoorOf('team', all, grants({ media: 'read', files: 'read' }))).toBeNull();
  });
  it('no library right — the plain file', () => {
    expect(pictureDoorOf('team', all, grants({}))).toBeNull();
  });
  it('a team without the library — the plain file', () => {
    expect(pictureDoorOf('team', features([]), grants({ media: 'write' }))).toBeNull();
    expect(pictureDoorOf('team', features(['files']), grants({ media: 'write' }))).toBeNull();
  });
  it('outside a team address — the plain file', () => {
    const can = grants({ media: 'write', files: 'write' });
    expect(pictureDoorOf('legacy', all, can)).toBeNull();
    expect(pictureDoorOf('root', all, can)).toBeNull();
    expect(pictureDoorOf('console', all, can)).toBeNull();
  });
});
