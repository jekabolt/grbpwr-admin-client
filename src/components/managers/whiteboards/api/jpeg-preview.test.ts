import { expect, it } from 'vitest';
import { previewFrame } from './jpeg-preview';

const frame = [255, 192, 0, 17, 8, 11, 208, 15, 192, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1];
const scan = [255, 218, 0, 12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0];
const jpeg = (...segments: number[][]) =>
  new Uint8Array([255, 216, ...segments.flat(), ...scan]).buffer;

it('accepts ordinary camera JPEGs only after reading through to the scan', () => {
  const size = { width: 4032, height: 3024 };
  const full = jpeg([255, 224, 0, 4, 0, 0], frame);
  expect(previewFrame(full)).toEqual(size);
  const progressive = frame.slice();
  progressive[1] = 194;
  expect(previewFrame(jpeg(progressive))).toEqual(size);
  for (let i = 0; i < full.byteLength; i++) expect(previewFrame(full.slice(0, i))).toBeUndefined();
});

it('keeps orientation, colour-managed and unsupported frames on the native path', () => {
  for (const segment of [
    [255, 225, 0, 4, 1, 18],
    [255, 225, 0, 4, 18, 1],
    [255, 226, 0, 4, 0, 0],
    [255, 238, 0, 4, 0, 0],
  ]) {
    expect(previewFrame(jpeg(segment, frame))).toBeUndefined();
    expect(previewFrame(jpeg(frame, segment))).toBeUndefined();
  }
  expect(previewFrame(jpeg(frame, frame))).toBeUndefined();
  for (const [at, value] of [
    [4, 12],
    [5, 240],
    [7, 240],
    [9, 4],
    [11, 255],
    [14, 255],
    [17, 255],
  ]) {
    const bad = frame.slice();
    bad[at] = value;
    expect(previewFrame(jpeg(bad))).toBeUndefined();
  }
});
