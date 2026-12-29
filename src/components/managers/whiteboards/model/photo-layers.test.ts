import { expect, it } from 'vitest';
import type { BoardObject } from './objects';
import { photoLayers } from './photo-layers';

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
