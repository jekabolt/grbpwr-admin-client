import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { common_Model } from 'api/proto-http/admin';
import { modelsNamed, modelSizesState, ModelTiles } from './model-tiles';

const sizes = {
  HEIGHT: 1720,
  ACROSS_SHOULDER: 422,
  CHEST: 936,
  WAIST: 778,
  HIP: 958,
  SLEEVE_LENGTH: 595,
  INSEAM: 786,
};
const model = (id: number, name: string, measured: Record<string, number>) =>
  ({
    id,
    model: {
      name,
      gender: 'GENDER_ENUM_MALE',
      measurements: Object.entries(measured).map(([key, valueMm]) => ({
        name: `BODY_MEASUREMENT_NAME_${key}`,
        valueMm,
      })),
    },
  }) as unknown as common_Model;
const whole = model(1, 'Test whole', sizes);
const { CHEST: _chest, ...chestless } = sizes;
const short = model(2, 'Test short', chestless);
const wrong = model(3, 'Test wrong', { ...sizes, CHEST: 94 });

const tiles = (change: Partial<Parameters<typeof ModelTiles>[0]> = {}) =>
  renderToStaticMarkup(
    <ModelTiles
      models={[whole, short, wrong]}
      modelId={0}
      loading={false}
      failed={false}
      onRetry={() => undefined}
      onPick={() => undefined}
      onCreate={() => undefined}
      onEdit={() => undefined}
      {...change}
    />,
  );

describe('model tiles', () => {
  it('tells missing measurements from impossible ones', () => {
    expect([whole, short, wrong, model(4, 'Empty', {})].map(modelSizesState)).toEqual([
      'complete',
      'missing',
      'wrong',
      'missing',
    ]);
  });

  it('finds a model by any part of its name', () => {
    expect(modelsNamed([whole, short, wrong], ' SHO ')).toEqual([short]);
    expect(modelsNamed([whole, short], '  ')).toEqual([whole, short]);
  });

  it('offers only the models that make a body', () => {
    const html = tiles();
    expect(html).toContain('data-lekalo-model-tiles="ready"');
    expect(html.match(/<button[^>]*title="Test/g)).toHaveLength(1);
    expect(html).toContain('missing measurements');
    expect(html).toContain('check measurements');
    expect(html.indexOf('add model')).toBeLessThan(html.indexOf('Test whole'));
  });

  it('fills the view with one door when there are no models', () => {
    const html = tiles({ models: [] });
    expect(html).toContain('data-lekalo-model-tiles="empty"');
    expect(html).toContain('add model');
    expect(html).not.toContain('search by name');
  });

  it('never calls a slow or failed list empty', () => {
    expect(tiles({ models: [], loading: true })).toContain('data-lekalo-model-tiles="loading"');
    const failed = tiles({ models: [], failed: true });
    expect(failed).toContain('could not load models');
    expect(failed).toContain('retry');
    expect(failed).not.toContain('add model');
  });

  it('can be left only when a model already stands in the view', () => {
    expect(tiles()).not.toContain('keep model');
    expect(tiles({ modelId: 1, onClose: () => undefined })).toContain('keep model');
  });
});
