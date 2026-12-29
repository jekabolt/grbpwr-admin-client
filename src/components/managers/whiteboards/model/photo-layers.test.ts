import { expect, it } from 'vitest';
import type { BoardObject } from './objects';
import { photoStacks, photoLayers, type Layer } from './photo-layers';

const independentPhotos = (l: Layer) => photoStacks(l).every((s) => s.length === 1);
const items = Array.from(
  { length: 600 },
  (_, i) =>
    ({
      id: String(i),
      kind: 'image',
      imageSrc: 'wb-image:' + String(i).padStart(36, '0'),
      x: (i % 24) * 166,
      y: Math.floor(i / 24) * 129,
      width: 146,
      height: 109.5,
    }) as BoardObject,
);
const levels = new Map(items.map((o) => [o.id, 128]));
it('keeps individual hits in paint order with a fixed pixel budget', () => {
  const plan = photoLayers(items, levels, new Set());
  const layer = plan.get('0')!;
  expect(layer.photos.map((p) => p.item.id)).toEqual(items.map((o) => o.id));
  expect(layer.w * layer.h).toBeLessThanOrEqual(4 * 1024 * 1024);
  expect(plan.get('599')).toBeNull();
});
it('does not combine across the selection, a crop, an edit, rotation, animated fallback or an unloaded item', () => {
  const scene = items.slice(0, 100);
  scene[13] = { ...scene[13], rotation: 90 };
  scene[28] = { ...scene[28], crop: { x: 0, y: 0, width: 0.5, height: 0.5 } };
  scene[29] = { ...scene[29], imageSrc: 'data:image/gif;base64,abc' };
  scene[30] = { ...scene[30], kind: 'shape' };
  const visible = new Map(levels);
  visible.delete('31');
  visible.set('32', 0);
  const plan = photoLayers(scene, visible, new Set(['50']), '72');
  for (const id of ['13', '28', '29', '30', '31', '32', '50', '72'])
    expect(plan.has(id)).toBe(false);
  expect(plan.get('0')?.photos).toHaveLength(13);
  expect(plan.get('14')?.photos).toHaveLength(14);
  expect(plan.get('33')?.photos).toHaveLength(17);
  expect(plan.get('51')?.photos).toHaveLength(21);
  expect(plan.get('73')?.photos).toHaveLength(27);
});
it('leaves very sparse groups independent and protects detail in close-up', () => {
  expect(
    photoLayers(
      items.slice(0, 24).map((o) => ({ ...o, x: o.x * 100 })),
      levels,
      new Set(),
    ).size,
  ).toBe(0);
  const detail = new Map(items.map((o) => [o.id, 1024]));
  expect(photoLayers(items, detail, new Set()).size).toBe(0);
});
it('shares the pixel budget across short runs without painting through intervening shapes', () => {
  const mixed = items.flatMap((item, i) =>
    i % 10 === 9 ? [item, { ...item, kind: 'shape' as const, id: 'separator' + i }] : [item],
  );
  const plan = photoLayers(mixed, levels, new Set());
  let area = 0;
  for (let i = 0; i < 600; i += 10) {
    const layer = plan.get(String(i))!;
    expect(layer.photos.map((p) => p.item)).toEqual(items.slice(i, i + 10));
    expect(plan.has('separator' + (i + 9))).toBe(false);
    area += layer.w * layer.h;
  }
  expect(area).toBeLessThanOrEqual(4 * 1024 * 1024);
});
it('only lets disjoint photos bypass a missing preview, including subpixel overlaps', () => {
  const initial = photoLayers(items, levels, new Set()).get('0')!;
  expect(independentPhotos(initial)).toBe(true);
  const check = (x: number, y: number) => {
    const a = initial.photos[0];
    return independentPhotos({
      ...initial,
      photos: [{ item: { ...a.item, x, y }, level: 128 }, a],
    });
  };
  expect(check(45, 0)).toBe(false);
  expect(check(146.1, 0)).toBe(false);
  expect(check(0, 109.55)).toBe(false);
  expect(check(0, 120)).toBe(true);
});
it('keeps short rows of medium previews on bounded canvases during a pinch', () => {
  const details = new Map<string, number>();
  const rows = items.slice(0, 24 * 11);
  for (let i = 0; i < rows.length; i++)
    if (i % 24 < 5) details.set(String(i), details.size < 15 ? 128 : 512);
  const plan = photoLayers(rows, details, new Set());
  const sheets = Array.from(plan.values()).filter((v) => v !== null);
  expect(sheets).toHaveLength(11);
  expect(sheets.reduce((n, v) => n + v.w * v.h, 0)).toBeLessThanOrEqual(4 * 1024 * 1024);
  expect(sheets.every((s) => independentPhotos(s))).toBe(true);
  expect(sheets[10].w).toBeGreaterThan(sheets[0].w);
});

it('isolates a touching chain without reversing z order or blocking disjoint copies', () => {
  const initial = photoLayers(items, levels, new Set()).get('0')!;
  const photos = [200, 500, 0, 100, 590, 810].map((x, i) => ({
    item: { ...items[i], x, y: 0 },
    level: 128,
  }));
  expect(photoStacks({ ...initial, photos }).map((g) => g.map((p) => p.item.id))).toEqual([
    ['0', '2', '3'],
    ['1', '4'],
    ['5'],
  ]);
});
