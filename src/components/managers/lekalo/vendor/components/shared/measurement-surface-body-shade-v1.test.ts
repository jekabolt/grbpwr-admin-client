import { ShaderChunk, ShaderLib } from 'three';
import { expect, it } from 'vitest';
import { fittedLighting, mannequinOcclusion } from './measurement-surface-body-shade-v1';

it('shares the source across the mannequin and cloth before shadow filtering', () => {
  const { fragmentShader } = ShaderLib.lambert;
  const light = fragmentShader.indexOf('#include <lights_lambert_pars_fragment>');
  expect(light).toBeGreaterThan(0);
  expect(fragmentShader.indexOf('#include <shadowmap_pars_fragment>')).toBeGreaterThan(light);
  for (const chunk of [
    ShaderChunk.lights_lambert_pars_fragment,
    ShaderChunk.lights_physical_pars_fragment,
  ]) {
    const source = fittedLighting(chunk);
    expect(source).toContain('const float fittingSourceRadius =');
    expect(source).toContain(
      'dotNL = fabricCosine( dot( geometryNormal, directLight.direction ) )',
    );
    expect(source).toContain('if (receiveShadow)');
  }
});

const face = [0, 0, 0, 0.02, 0, 0, 0, 0.02, 0];
const up = [0, 0, 1, 0, 0, 1, 0, 0, 1];
const index = Uint16Array.of(0, 1, 2, 3, 5, 4);
const facing = [...up, ...up.map((v) => -v)];
const pair = (gap: number) =>
  Float32Array.from([...face, ...face.map((v, i) => (i % 3 === 2 ? gap : v))]);

it('only shades nearby faces that can see each other', () => {
  const empty = new Float32Array(6);
  expect(mannequinOcclusion(pair(0.01), [...up, ...up], index, 1)).toEqual(empty);
  expect(mannequinOcclusion(pair(0.1), facing, index, 1)).toEqual(empty);
  expect(mannequinOcclusion(pair(0), facing, index, 1)).toEqual(empty);
  const close = mannequinOcclusion(pair(0.01), facing, index, 1);
  const further = mannequinOcclusion(pair(0.03), facing, index, 1);
  for (let i = 0; i < close.length; i++) {
    expect(close[i]).toBeGreaterThan(further[i]!);
    expect(further[i]).toBeGreaterThan(0);
    expect(close[i]).toBeCloseTo(close[(i + 3) % 6]!, 6);
  }
});

it('uses the size of the form and keeps its input geometry intact', () => {
  const positions = pair(0.015);
  const original = positions.slice();
  const base = mannequinOcclusion(positions, facing, index, 1);
  const scaled = mannequinOcclusion(
    positions.map((v) => v * 2),
    facing,
    index,
    2,
  );
  expect(scaled).toEqual(base);
  expect(positions).toEqual(original);
});

it('keeps collapsed and unreferenced points neutral', () => {
  const offset = pair(0.01);
  const empty = new Float32Array(6);
  expect(mannequinOcclusion(offset, facing, index, 0)).toEqual(empty);
  expect(mannequinOcclusion(offset, facing, index, Infinity)).toEqual(empty);
  expect(mannequinOcclusion(offset, facing, [0, 0, 0, 3, 3, 3], 1)).toEqual(empty);
  expect(mannequinOcclusion(offset, facing, [0, 1, 2], 1)).toEqual(empty);
});
