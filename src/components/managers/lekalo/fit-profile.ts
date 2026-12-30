import type { common_BodyMeasurementName, common_Model } from 'api/proto-http/admin';
import { wsLocal } from 'lib/workspace/storage';
import { parseModelMannequinPoseDocumentV2 } from 'lib/cloth/body/model-mannequin-pose-document-v2';

export const localFitMeasurements = (
  [
    ['BODY_MEASUREMENT_NAME_HEIGHT', 1720],
    ['BODY_MEASUREMENT_NAME_ACROSS_SHOULDER', 422],
    ['BODY_MEASUREMENT_NAME_CHEST', 936],
    ['BODY_MEASUREMENT_NAME_WAIST', 778],
    ['BODY_MEASUREMENT_NAME_HIP', 958],
    ['BODY_MEASUREMENT_NAME_SLEEVE_LENGTH', 595],
    ['BODY_MEASUREMENT_NAME_INSEAM', 786],
  ] satisfies readonly (readonly [common_BodyMeasurementName, number])[]
).map(([name, valueMm]) => ({ name, valueMm, metadata: undefined }));

export const localFitProfile: common_Model = {
  id: 920050,
  createdAt: '2026-12-06T00:00:00Z',
  updatedAt: '2026-12-06T00:00:00Z',
  thumbnail: undefined,
  media: [],
  model: {
    name: 'Lekalo · M',
    comment: 'Local measurement profile',
    gender: 'GENDER_ENUM_MALE',
    bodyMeasurementSchemaVersion: 1,
    measurements: localFitMeasurements,
    defaultSizeIds: [],
    thumbnailId: undefined,
    mediaIds: [],
  },
};

export const poseKey = (modelId: number) => `lekalo:shirt-mannequin-pose:${modelId}`;
export function restoreMannequinPose(modelId: number) {
  try {
    const saved = wsLocal.getItem(poseKey(modelId));
    return saved ? parseModelMannequinPoseDocumentV2(saved) : undefined;
  } catch {
    return undefined;
  }
}
