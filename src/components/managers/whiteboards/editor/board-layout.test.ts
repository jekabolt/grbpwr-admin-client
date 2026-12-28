import { describe, expect, it } from 'vitest';
import { worldToScreen } from '../model/camera';
import { propertyPosition, revealInsertion } from './board-layout';

describe('whiteboard chrome', () => {
  it.each([320, 390, 820, 1280])(
    'keeps new text properties visible at both edges of a %ipx board',
    (width) => {
      const bar = { width: Math.min(width - 16, 419), height: 54 };
      const area = { x: 8, y: 116, width: width - 16, height: 350 };
      for (const x of [44, width - 65]) {
        const pos = propertyPosition({ x, y: 280, width: 76, height: 52 }, bar, area, 12);
        expect(pos.x - bar.width / 2).toBeGreaterThanOrEqual(8);
        expect(pos.x + bar.width / 2).toBeLessThanOrEqual(width - 8);
      }
    },
  );
  it('leaves room for the hit area of a curved connector label above the bounding box', () => {
    const pos = propertyPosition(
      { x: 100, y: 328, width: 156, height: 110 },
      { width: 356, height: 54 },
      { x: 8, y: 134, width: 804, height: 920 },
      24,
      { y: 288, height: 40 },
    );
    expect(pos.y + 54).toBeLessThanOrEqual(264);
  });
  it('places controls beside a note on a short screen', () => {
    const pos = propertyPosition(
      { x: 302, y: 75, width: 240, height: 240 },
      { width: 144, height: 42 },
      { x: 8, y: 66, width: 828, height: 233 },
      24,
    );
    expect(pos.x - 72).toBeGreaterThan(542);
    expect(pos.y + 42).toBeLessThan(299);
  });
  it.each([
    { width: 384, height: 128 },
    { width: 240, height: 240 },
  ])(
    'reveals a tapped $width px object above the dock without changing its world position',
    (size) => {
      const area = { x: 20, y: 176, width: 280, height: 273 };
      const item = { x: 0, y: 0, ...size };
      const camera = revealInsertion({ x: -160, y: -284, zoom: 1 }, item, area);
      const origin = worldToScreen(camera, item);
      expect(origin.x).toBeGreaterThanOrEqual(area.x - 0.01);
      expect(origin.y).toBeGreaterThanOrEqual(area.y);
      expect(origin.x + size.width * camera.zoom).toBeLessThanOrEqual(300.01);
      expect(origin.y + size.height * camera.zoom).toBeLessThanOrEqual(449.01);
      expect(camera.zoom).toBeCloseTo(Math.min(1, area.width / size.width));
    },
  );
  it('leaves a visible insertion and zoom untouched', () => {
    const camera = { x: -100, y: -200, zoom: 0.75 };
    expect(
      revealInsertion(
        camera,
        { x: 20, y: 40, width: 240, height: 240 },
        { x: 20, y: 126, width: 350, height: 600 },
      ),
    ).toBe(camera);
  });
});
