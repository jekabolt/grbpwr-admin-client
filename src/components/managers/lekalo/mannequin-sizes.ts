import { z } from 'zod';
import type { common_BodyMeasurementName, common_Model } from 'api/proto-http/admin';
import { wsLocal } from 'lib/workspace/storage';
import type { ShirtFixture } from './fixture';

type Name = common_BodyMeasurementName;
type Measurement = Readonly<{ name?: string; valueMm?: number }>;

/** The built-in profile carries an inseam its body never followed, so only a given one reshapes the legs. */
const inseam: Name = 'BODY_MEASUREMENT_NAME_INSEAM';

export type MannequinSizes = Readonly<Partial<Record<Name, number>>>;

const choiceSchema = z.object({
  modelId: z.number().int().positive().optional(),
  name: z.string().min(1),
  gender: z.string().optional(),
  measurements: z.array(z.object({ name: z.string(), valueMm: z.number().positive() })),
  edited: z.array(z.string()).optional(),
});

/**
 * The model picked for a garment, with its measurements as they were then: the model itself may be
 * out of reach later. Projects saved before models could be picked have no `modelId`.
 */
export type MannequinChoice = Readonly<{
  modelId?: number;
  name: string;
  gender?: string;
  measurements: readonly Measurement[];
  edited?: readonly string[];
}>;

/** One mannequin serves every size of a pattern, so the key leaves the garment size out. */
export const mannequinKey = (fixture: Pick<ShirtFixture, 'sha256' | 'archiveId'>) =>
  `lekalo:shirt-mannequin:1:${fixture.sha256}:${fixture.archiveId ?? ''}`;

export function readMannequin(key: string): MannequinChoice | undefined {
  try {
    return choiceSchema.safeParse(JSON.parse(wsLocal.getItem(key) ?? 'null')).data;
  } catch {
    return undefined;
  }
}

export function saveMannequin(key: string, choice: MannequinChoice) {
  try {
    wsLocal.setItem(key, JSON.stringify(choiceSchema.parse(choice)));
  } catch {
    // The choice still holds for this visit and travels with the project file.
  }
}

export const resizesMannequin = (sizes: MannequinSizes) => Object.keys(sizes).length > 0;

export function resizeMannequin(profile: common_Model, sizes: MannequinSizes): common_Model {
  if (!profile.model || !resizesMannequin(sizes)) return profile;
  const kept = (profile.model.measurements ?? []).filter(
    ({ name }) => !name || sizes[name] === undefined,
  );
  const typed = Object.entries(sizes).map(([name, valueMm]) => ({
    name: name as Name,
    valueMm,
    metadata: undefined,
  }));
  return { ...profile, model: { ...profile.model, measurements: [...kept, ...typed] } };
}

/** Projects saved before `edited` existed never had their inseam on the body. */
export function mannequinFromProject(
  saved: Readonly<{
    name: string;
    measurements: readonly Measurement[];
    edited?: readonly string[];
  }>,
  profiles: readonly common_Model[],
  fallback: common_Model,
) {
  const profile = profiles.find(({ model }) => model?.name === saved.name) ?? fallback;
  const current = new Map(
    profile.model?.measurements?.map(({ name, valueMm }) => [name as string, valueMm]),
  );
  const sizes = Object.fromEntries(
    saved.measurements.flatMap(({ name, valueMm }) =>
      name &&
      valueMm &&
      (saved.edited?.includes(name) || (name !== inseam && current.get(name) !== valueMm))
        ? [[name, valueMm]]
        : [],
    ),
  ) as MannequinSizes;
  return { modelId: profile.id ?? fallback.id!, sizes };
}

export const mannequinChoice = ({ id, model }: common_Model): MannequinChoice => ({
  modelId: id,
  name: model?.name || 'Model',
  gender: model?.gender,
  measurements: (model?.measurements ?? []).filter(({ valueMm }) => valueMm),
});

/** Everything measured on a real model shapes the body, the legs too. */
const ownSizes = ({ model }: common_Model) =>
  Object.fromEntries(
    (model?.measurements ?? []).flatMap(({ name, valueMm }) =>
      name && valueMm ? [[name, valueMm]] : [],
    ),
  ) as MannequinSizes;

/** The picked model as it is now, or as it was picked when it is not in the list. */
export function chosenMannequin(
  choice: MannequinChoice,
  catalog: readonly common_Model[],
  builtIn: common_Model,
): Readonly<{ profile: common_Model; sizes: MannequinSizes }> {
  const profiles = [builtIn, ...catalog];
  if (choice.modelId === undefined) {
    const { modelId, sizes } = mannequinFromProject(choice, profiles, builtIn);
    return { profile: profiles.find(({ id }) => id === modelId) ?? builtIn, sizes };
  }
  const named = profiles.filter(({ model }) => model?.name === choice.name);
  const listed = named.find(({ id }) => id === choice.modelId) ?? named[0];
  if (listed === builtIn) return { profile: builtIn, sizes: {} };
  if (listed) return { profile: listed, sizes: ownSizes(listed) };
  const taken = profiles.some(({ id }) => id === choice.modelId);
  const profile = {
    ...builtIn,
    id: taken ? builtIn.id! + 1 : choice.modelId,
    model: {
      ...builtIn.model,
      name: choice.name,
      gender: choice.gender ?? builtIn.model?.gender,
      measurements: choice.measurements.map((entry) => ({ ...entry, metadata: undefined })),
    },
  } as common_Model;
  return { profile, sizes: ownSizes(profile) };
}
