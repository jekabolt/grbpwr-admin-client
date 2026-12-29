import { describe, it, expect } from 'vitest';
import { changes, applyChanges } from './changes';
import { cacheWindow, spatialIndex } from './spatial';
import { intersects, outline, type BoardObject } from './objects';
import { pictureLevel, pictureLevels } from './picture-levels';

const objects = Array.from(
  { length: 2000 },
  (_, i) =>
    ({
      id: String(i),
      kind: 'sticky',
      x: ((i % 40) - 20) * 180,
      y: (Math.floor(i / 40) - 25) * 160,
      width: i === 1 ? 50000 : 180,
      height: i === 2 ? 50000 : 120,
      rotation: i % 2 ? 70 : 0,
    }) as BoardObject,
);

describe('Whiteboard overview', () => {
  it('matches ordered bounds scans including rotated objects, giant boxes and the active field', () => {
    const query = spatialIndex(objects);
    for (let i = 0; i < 36; i++) {
      const view = {
        x: i * 211 - 4300,
        y: i * 127 - 2000,
        width: i % 3 === 0 ? 1024 : 511,
        height: 512,
      };
      const expectIds = objects
        .filter((o) => intersects(outline(o), view) || o.id === '3')
        .map((o) => o.id);
      expect(query(view, '3').map((o) => o.id)).toEqual(expectIds);
    }
    expect(query({ x: -1e8, y: -1e8, width: 2e8, height: 2e8 })).toBe(objects);
  });
  it('keeps the window stable on short pans and covers fractional negative view edges', () => {
    const area = { x: -721.34, y: -9.1, width: 390, height: 844 };
    for (const zoom of [0.1, 0.45, 1, 1.3, 4]) {
      const window = cacheWindow(area, zoom);
      expect(window.x).toBeLessThanOrEqual(area.x);
      expect(window.y).toBeLessThanOrEqual(area.y);
      expect(window.x + window.width).toBeGreaterThanOrEqual(area.x + area.width);
      expect(window.y + window.height).toBeGreaterThanOrEqual(area.y + area.height);
      expect(cacheWindow({ ...area, x: area.x + 0.25 }, zoom)).toEqual(window);
    }
  });
  it('does not alternate originals and previews across a small pinch', () => {
    expect(pictureLevel(1050, 1024)).toBe(1024);
    expect(pictureLevel(1000, 0)).toBe(0);
    expect(pictureLevel(145, 128)).toBe(128);
    expect(pictureLevel(560, 512)).toBe(512);
  });
  it('reserves detail for visible and selected images and bounds stacked photos', () => {
    const pictures = objects
      .slice(0, 48)
      .map((o) => ({ ...o, kind: 'image' as const, x: 0, y: 0, width: 480, height: 360 }));
    const view = { x: 0, y: 0, width: 390, height: 844 };
    const overview = pictureLevels(pictures, view, 0.1, 3, undefined, new Map());
    expect(new Set(overview.values())).toEqual(new Set([128]));
    const detail = pictureLevels(pictures, view, 1, 3, pictures[0].id, overview);
    expect(detail.get(pictures[0].id)).toBe(1024);
    expect([...detail.values()].filter((n) => n === 1024)).toHaveLength(10);
    expect(pictureLevels(pictures, { ...view, x: 600 }, 1, 2, undefined, detail).size).toBe(0);
  });
  it('keeps detail only on a previously visible edge during a small pinch', () => {
    const photo = { ...objects[0], kind: 'image' as const, x: 392, y: 0, width: 480, height: 360 };
    const view = { x: 0, y: 0, width: 390, height: 844 };
    const before = new Map([[photo.id, 1024]]);
    expect(pictureLevels([photo], view, 1, 2, undefined, before).get(photo.id)).toBe(1024);
    expect(pictureLevels([photo], view, 1, 2, undefined, new Map()).size).toBe(0);
    expect(pictureLevels([photo], { ...view, x: -20 }, 1, 2, undefined, before).size).toBe(0);
  });
  it('uses the smallest adequate picture level and then the original', () => {
    expect([10, 144, 145, 512, 513, 1024, 1153].map((pixels) => pictureLevel(pixels))).toEqual([
      128, 128, 512, 512, 1024, 1024, 0,
    ]);
  });
});
describe('Document edits', () => {
  it('stores a single changed item and short structural edits', () => {
    const next = objects.slice();
    next[100] = { ...next[100], text: 'change' };
    expect(changes(objects, next)).toEqual({ put: [next[100]], remove: [] });
    next.push({ ...next[44], id: 'new' });
    expect(changes(objects, next).order?.ids).toEqual(['new']);
    expect(changes(next, objects).order?.ids).toEqual([]);
  });
  it('restores order and content through mixed insert, delete, move, empty, undo and redo', () => {
    const base = objects.slice(0, 40);
    const versions = [
      base,
      base.slice(7, 24),
      [],
      base.slice().reverse(),
      [...base.slice(4), { ...base[0], text: 'changed' }],
    ];
    for (const from of versions)
      for (const to of versions) {
        const after = applyChanges(from, changes(from, to));
        expect(after).toEqual(to);
        expect(applyChanges(after, changes(after, from))).toEqual(from);
      }
  });
});

it('charges a shared medium rendition once and keeps the budget for distinct sources', () => {
  const keys = Array.from({ length: 48 }, (_, i) => 'wb-image:' + String(i).padStart(36, '0'));
  const photos = Array.from({ length: 144 }, (_, i) => ({
    ...objects[0],
    id: String(i),
    kind: 'image' as const,
    x: 0,
    y: 0,
    width: 146,
    height: 110,
    imageSrc: keys[i % 48],
  }));
  const view = { x: 0, y: 0, width: 390, height: 844 };
  const shared = pictureLevels(
    photos.map((o) => ({ ...o, imageSrc: keys[0] })),
    view,
    0.61,
    2,
    undefined,
    new Map(),
  );
  expect([...shared.values()].filter((x) => x === 512)).toHaveLength(144);
  const distinct = pictureLevels(photos, view, 0.61, 2, '0', new Map());
  expect(distinct.get('0')).toBe(512);
  expect([...distinct.values()].filter((x) => x === 512)).toHaveLength(120);
  for (let i = 0; i < 48; i++) expect(distinct.get(String(i))).toBe(distinct.get(String(i + 48)));
});
