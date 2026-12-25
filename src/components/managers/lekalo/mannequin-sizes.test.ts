import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { common_Model } from 'api/proto-http/admin';
import {
  chosenMannequin,
  mannequinChoice,
  mannequinFromProject,
  mannequinKey,
  readMannequin,
  resizeMannequin,
  saveMannequin,
} from './mannequin-sizes';
import { modelPreviewInputFromSavedModelV1 } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-mannequin-model-picker-v1';

const profile = {
  id: 7,
  model: {
    name: 'M',
    gender: 'GENDER_ENUM_MALE',
    bodyMeasurementSchemaVersion: 1,
    measurements: (
      [
        ['HEIGHT', 1720],
        ['ACROSS_SHOULDER', 422],
        ['CHEST', 936],
        ['WAIST', 778],
        ['HIP', 958],
        ['SLEEVE_LENGTH', 595],
        ['INSEAM', 786],
      ] as const
    ).map(([name, valueMm]) => ({
      name: `BODY_MEASUREMENT_NAME_${name}`,
      valueMm,
      metadata: undefined,
    })),
  },
} as unknown as common_Model;
const other = { ...profile, id: 8, model: { ...profile.model, name: 'L' } } as common_Model;
const measurementsOf = (model: common_Model) =>
  Object.fromEntries((model.model?.measurements ?? []).map(({ name, valueMm }) => [name, valueMm]));

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
});

describe('mannequin sizes', () => {
  it('returns the profile itself while nothing is typed', () => {
    expect(resizeMannequin(profile, {})).toBe(profile);
  });

  it('comes back from a project as it was typed', () => {
    const sizes = { BODY_MEASUREMENT_NAME_HEIGHT: 1880, BODY_MEASUREMENT_NAME_INSEAM: 786 };
    const saved = {
      name: 'L',
      measurements: resizeMannequin(other, sizes).model!.measurements!,
      edited: Object.keys(sizes),
    };
    expect(mannequinFromProject(saved, [profile, other], profile)).toEqual({ modelId: 8, sizes });
  });

  it('does not lengthen the legs of an older project', () => {
    const saved = {
      name: 'M',
      measurements: [
        { name: 'BODY_MEASUREMENT_NAME_INSEAM', valueMm: 800 },
        { name: 'BODY_MEASUREMENT_NAME_WAIST', valueMm: 790 },
      ],
    };
    const { sizes } = mannequinFromProject(saved, [profile], profile);
    expect(sizes).toEqual({ BODY_MEASUREMENT_NAME_WAIST: 790 });
  });
});

const sizes = {
  BODY_MEASUREMENT_NAME_HEIGHT: 1880,
  BODY_MEASUREMENT_NAME_WAIST: 735,
  BODY_MEASUREMENT_NAME_HIGH_HIP: 885,
  BODY_MEASUREMENT_NAME_WAIST_TO_HIGH_HIP: 180,
  BODY_MEASUREMENT_NAME_HIP: 980,
  BODY_MEASUREMENT_NAME_THIGH: 530,
  BODY_MEASUREMENT_NAME_INSEAM: 945,
};
const tall = {
  ...profile,
  id: 12,
  model: { ...resizeMannequin(profile, sizes).model, name: 'Tall', gender: 'GENDER_ENUM_FEMALE' },
} as common_Model;

describe('the picked model', () => {
  const key = mannequinKey({ sha256: 'g', archiveId: undefined });

  it('is remembered per garment', () => {
    expect(readMannequin(key)).toBeUndefined();
    saveMannequin(key, mannequinChoice(tall));
    expect(readMannequin(key)).toMatchObject({ modelId: 12, name: 'Tall' });
    expect(readMannequin(mannequinKey({ sha256: 'other', archiveId: undefined }))).toBeUndefined();
  });

  it('gives the same body as its measurements typed over the profile', () => {
    const man = { ...tall, model: { ...tall.model, gender: 'GENDER_ENUM_MALE' } } as common_Model;
    const picked = chosenMannequin(mannequinChoice(man), [man], profile);
    const body = ({ profile, sizes }: ReturnType<typeof chosenMannequin>) =>
      modelPreviewInputFromSavedModelV1(resizeMannequin(profile, sizes));
    const typed = { profile, sizes };
    expect(body(picked)).toEqual(body(typed));
  });

  it('leaves the built-in body as it always was', () => {
    expect(chosenMannequin(mannequinChoice(profile), [tall], profile)).toEqual({
      profile,
      sizes: {},
    });
  });

  it('follows the model when it is measured again', () => {
    const again = resizeMannequin(tall, { BODY_MEASUREMENT_NAME_WAIST: 750 });
    const { sizes } = chosenMannequin(mannequinChoice(tall), [again], profile);
    expect(sizes.BODY_MEASUREMENT_NAME_WAIST).toBe(750);
  });

  it('stands as it was picked when the model is out of reach', () => {
    const { profile: kept, sizes: own } = chosenMannequin(mannequinChoice(tall), [], profile);
    expect(kept).toMatchObject({ id: 12, model: { name: 'Tall', gender: 'GENDER_ENUM_FEMALE' } });
    expect(measurementsOf(resizeMannequin(kept, own))).toEqual(measurementsOf(tall));
  });

  it('never stands on another model that only has the same number', () => {
    const stranger = { ...other, id: 12 } as common_Model;
    const { profile: kept } = chosenMannequin(mannequinChoice(tall), [stranger], profile);
    expect(kept.model?.name).toBe('Tall');
    expect(kept.id).not.toBe(12);
  });

  it('keeps the sizes typed in an older project', () => {
    const saved = {
      name: 'M',
      measurements: resizeMannequin(profile, sizes).model!.measurements!,
      edited: Object.keys(sizes),
    };
    expect(chosenMannequin(saved, [tall], profile)).toEqual({ profile, sizes });
  });

  // The golden board writes such a record itself: it has no login and no list of models.
  it('takes only the given sizes, without a model number and without the list', () => {
    const key = mannequinKey({ sha256: 'board', archiveId: undefined });
    const measurements = Object.entries(sizes).map(([name, valueMm]) => ({ name, valueMm }));
    saveMannequin(key, { name: 'M', measurements, edited: Object.keys(sizes) });
    expect(chosenMannequin(readMannequin(key)!, [], profile)).toEqual({ profile, sizes });
    saveMannequin(key, { name: 'M', measurements: [] });
    expect(chosenMannequin(readMannequin(key)!, [], profile)).toEqual({ profile, sizes: {} });
  });
});
