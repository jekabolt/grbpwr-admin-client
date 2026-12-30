import { useEffect, useMemo, useState } from 'react';
import { Select, ViewSwitch } from 'ui';
import type { common_Model } from 'api/proto-http/admin';
import { modelFormRevisionKeyV1 } from 'components/managers/model/components/schema';
import { resolveModelOpenReferencePreviewInputV1 } from 'components/managers/model/components/model-open-reference-preview-input-v1';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1 as Body,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import {
  modelPreviewInputFromSavedModelV1,
  PatternImportDxfPhaseECadMannequinModelPickerViewV1 as ModelHost,
  usePatternImportDxfPhaseECadMannequinPoseSessionV1 as usePose,
} from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-mannequin-model-picker-v1';
import { localFitProfile, restoreMannequinPose } from '../fit-profile';
import type { FitEntry, FitAssignment } from './comparison';

export type FitCatalog = {
  models: readonly common_Model[];
  activeId?: number;
  loading?: boolean;
  error?: boolean;
};

function label(profile: common_Model) {
  return profile.model?.name?.trim() || 'Model ' + profile.id;
}

// The regular display preview can fill missing measurements with a reference body.
// A size comparison must have the complete measurements of the assigned profile.
function profileIssue(profile: common_Model) {
  const result = resolveModelOpenReferencePreviewInputV1(
    modelPreviewInputFromSavedModelV1(profile),
  );
  if (result.ok) return;
  const missing = result.diagnostics
    .filter((d) => d.severity === 'error')
    .map((d) =>
      d.canonicalKey
        ?.replace(/Mm$/, '')
        .replace(/([A-Z])/g, ' $1')
        .toLowerCase(),
    )
    .filter(Boolean);
  return missing.length
    ? 'Check ' + [...new Set(missing)].join(', ') + '.'
    : 'Incomplete mannequin measurements.';
}

function useFitSlot(
  profile: common_Model | undefined,
  catalog: FitCatalog | undefined,
  current: Body | null,
  defaultTorso: boolean,
  bySize: boolean,
) {
  const id = profile?.id;
  const issue = useMemo(() => profile && profileIssue(profile), [profile]);
  const revision = useMemo(() => profile && modelFormRevisionKeyV1(profile), [profile]);
  const remote = bySize && !!id && id !== catalog?.activeId && !issue;
  const saved = useMemo(() => (remote ? restoreMannequinPose(id) : undefined), [remote, id]);
  const pose = usePose(remote ? id : 0, saved);
  const key =
    remote && revision && pose.binding
      ? JSON.stringify([revision, pose.binding.canonicalKey])
      : undefined;
  const [loaded, setLoaded] = useState<{ key: string; body: Body | null }>();
  const body =
    issue || (!profile && (bySize || catalog))
      ? null
      : remote
        ? loaded?.key === key
          ? loaded?.body ?? null
          : null
        : current;
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    setDelayed(false);
    if (body || !profile || issue) return;
    const timer = window.setTimeout(() => setDelayed(true), 30000);
    return () => window.clearTimeout(timer);
  }, [body, profile, issue]);
  return {
    profile,
    name: profile && label(profile),
    preparing: !!profile && !issue && !body && !delayed && !pose.error,
    revision,
    body,
    useDefaultTorso: remote
      ? id === localFitProfile.id && pose.binding?.dirty === false
      : defaultTorso,
    issue:
      issue ??
      (body
        ? undefined
        : !profile
          ? 'Choose a mannequin.'
          : delayed || pose.error
            ? 'Mannequin unavailable. Check its pose and measurements.'
            : 'Preparing mannequin…'),
    // Keep the actual pose session alive when View closes or a single size is shown.
    // Unmounting the host revokes the owned input and any dependent calculation.
    host:
      key && profile && id ? (
        <div key={key} inert aria-hidden='true' className='sr-only'>
          <ModelHost
            models={[profile]}
            modelId={id}
            sizeName={() => ''}
            onModelChange={() => {}}
            poseBinding={pose.binding}
            poseEditingMode={false}
            poseLoading={pose.loading}
            poseError={pose.error}
            onDisplayedBodyInputV1={(input) => setLoaded({ key, body: input })}
            ownsFittingPlacement
            hideModelPicker
          />
        </div>
      ) : null,
  };
}

export function useFitBodies(
  pair: readonly FitEntry[],
  catalog: FitCatalog | undefined,
  current: Body | null,
  mannequinName: string,
  defaultTorso: boolean,
  running: boolean,
  reset: () => void,
  initial?: FitAssignment,
) {
  const [bySize, setBySize] = useState(initial?.bySize ?? false);
  const [assigned, setAssigned] = useState(
    () => initial?.assigned ?? new Map<string, number>([['M', localFitProfile.id!]]),
  );
  const models = catalog?.models ?? [];
  const selected = pair.map(({ size }) =>
    models.find(
      (model) => !!model.id && model.id === (bySize ? assigned.get(size) : catalog?.activeId),
    ),
  );
  const duplicate = bySize && !!selected[0] && selected[0] === selected[1];
  const first = useFitSlot(selected[0], catalog, current, defaultTorso, bySize);
  const second = useFitSlot(
    duplicate ? undefined : selected[1],
    catalog,
    current,
    defaultTorso,
    bySize,
  );
  const slots = [first, second];
  const missing = bySize && models.length < 2;
  const message = !bySize
    ? catalog && !selected[0]
      ? 'Current mannequin is unavailable.'
      : first.issue
    : missing
      ? catalog?.loading
        ? 'Loading mannequins…'
        : catalog?.error
          ? 'Could not load saved mannequins.'
          : 'Add a second profile in Models or select One mannequin.'
      : duplicate
        ? 'Choose different mannequins or use One mannequin.'
        : slots
            .map((slot, i) =>
              slot.issue && pair[i] ? pair[i].size + ' · ' + slot.issue : undefined,
            )
            .filter(Boolean)
            .join(' ');
  return {
    bySize,
    assigned,
    slots,
    message,
    controls: (
      <>
        <ViewSwitch
          label='Mannequins'
          className='[@media(pointer:coarse)]:[&_[role=radio]]:min-h-11'
          disabled={running}
          value={bySize ? 'sizes' : 'one'}
          options={[
            { value: 'one', label: 'One mannequin' },
            { value: 'sizes', label: 'By size' },
          ]}
          onChange={(next) => {
            if ((next === 'sizes') !== bySize) {
              reset();
              setBySize(next === 'sizes');
            }
          }}
        />
        {bySize ? (
          pair.map(({ size }, i) => (
            <label key={size} className='flex items-center gap-2 text-control'>
              {size}
              <Select
                native
                aria-label={'Mannequin for ' + size}
                className='w-auto max-w-48'
                disabled={running}
                value={selected[i]?.id ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  reset();
                  setAssigned((prev) => new Map(prev).set(size, id));
                }}
              >
                <option value=''>Choose mannequin</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id} disabled={selected[1 - i]?.id === m.id}>
                    {label(m)}
                  </option>
                ))}
              </Select>
            </label>
          ))
        ) : (
          <span>{mannequinName}</span>
        )}
      </>
    ),
  };
}

// Obtain a fresh projection at the start of each run, even for an already displayed model.
export function fittingInput(slot: ReturnType<typeof useFitSlot>) {
  const { body, profile, revision, useDefaultTorso } = slot;
  if (!body) return;
  const projection = projectCurrentModelDisplayedTriangleBodyInputV1(body);
  if (
    !projection ||
    (profile &&
      (projection.identity.modelId !== 'tech-card-base-model:' + profile.id ||
        projection.identity.modelContentRevision !== revision))
  )
    return;
  const { bodyPositionsM, bodyTriangles } = projection;
  const { identity, hashes } = projection;
  return {
    body,
    useDefaultTorso,
    shape: { bodyPositionsM, bodyTriangles },
    mannequin: JSON.stringify([
      identity.modelId,
      identity.modelContentRevision,
      identity.bodyBuildFingerprint,
    ]),
    pose: JSON.stringify([
      identity.poseDocumentCanonicalKey,
      hashes.bodyPositionsFloat32LeSha256,
      hashes.bodyTrianglesUint32LeSha256,
    ]),
  };
}
