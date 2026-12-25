import { describe, expect, it, vi } from 'vitest';
import type { LibraryItem } from 'components/managers/library/api/types';
import { arrangePictures, boardPicture, pairRules, boardAsset, gradedDxf } from './image';
import { createObject } from '../model/objects';

vi.mock('api/api', () => ({ adminService: {} }));

describe('whiteboard media', () => {
  it('recognises DXF without treating a grading file as an image', () => {
    const item = (fileName: string) => ({ file: { fileName } }) as LibraryItem;
    expect(boardPicture(item('Trousers.DXF'))).toBe(true);
    expect(boardPicture(item('Trousers.rul'))).toBe(false);
    expect(boardPicture(item('Trousers.pdf'))).toBe(false);
    expect(boardPicture({ kind: 'LIBRARY_KIND_IMAGE' } as LibraryItem)).toBe(true);
  });

  it('pairs multiple DXF and RUL files independently of order and rejects ambiguous sets', () => {
    const item = (fileName: string) => ({ file: { fileName } }) as LibraryItem;
    const front = item('Front.DXF'),
      back = item('back.dxf'),
      a = item('FRONT.rul'),
      b = item('Back.RUL');
    expect(boardAsset(b)).toBe(true);
    const { rules, error } = pairRules([b, front, a, back]);
    expect(error).toBe('');
    expect(rules.get(front)).toBe(a);
    expect(rules.get(back)).toBe(b);
    expect(pairRules([a]).error).toContain('FRONT.rul');
    expect(pairRules([a, front, item('front.DXF')]).error).toBeTruthy();
    expect(pairRules([a, front, item('front.RUL')]).error).toBeTruthy();
    expect(pairRules([front]).error).toBe('');
  });

  it('does not silently insert a base size on invalid grading', async () => {
    await expect(
      gradedDxf(new File(['broken'], 'a.dxf'), new File(['broken'], 'a.rul')),
    ).rejects.toThrow();
  });

  it('centres one picture and wraps a batch in selection order without overlap', () => {
    const center = { x: -3000, y: 500 };
    const pictures = Array.from({ length: 12 }, (_, i) => ({
      ...createObject('image', center, 'test'),
      width: 100 + i,
      height: 120 - i,
    }));
    expect(arrangePictures([pictures[0]!], center)[0]).toMatchObject({ x: -3050, y: 440 });
    const original = arrangePictures([pictures[0]!], center);
    expect(arrangePictures([pictures[0]!], center, original)[0]).toMatchObject({
      x: -3026,
      y: 464,
    });
    expect(original[0]).toMatchObject({ x: -3050, y: 440 });
    const result = arrangePictures(pictures, center);
    expect(result.map((p) => p.id)).toEqual(pictures.map((p) => p.id));
    expect(result[4]!.y).toBeGreaterThan(result[0]!.y + result[0]!.height);
    for (const [i, p] of result.entries())
      for (const q of result.slice(i + 1)) {
        expect(q.x >= p.x + p.width || q.y >= p.y + p.height).toBe(true);
      }
  });
});
