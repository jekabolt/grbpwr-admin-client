import { expect, it } from 'vitest';
import { jpegCanShrink } from './picture-codec';

it('only requests downsampling for large, identifiable baseline and progressive JPEGs', () => {
  const bytes = new Uint8Array([
    255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 8, 8, 0x04, 0xb0, 0x06, 0x40, 3,
  ]);
  const view = new DataView(bytes.buffer);
  expect(jpegCanShrink(view, 512)).toBe(true);
  bytes[9] = 194;
  expect(jpegCanShrink(view, 1024)).toBe(true);
  expect(jpegCanShrink(view, 1280)).toBe(false);
  for (let i = 0; i < bytes.length; i++)
    expect(jpegCanShrink(new DataView(bytes.buffer, 0, i), 512)).toBe(false);
  bytes[5] = 0;
  expect(jpegCanShrink(view, 128)).toBe(false);
});
