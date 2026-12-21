import { MODEL_GUIDED_MEASUREMENT_PREVIEW_REFERENCE_V1 } from 'components/managers/model/components/model-guided-measurement-preview-input-v1';

export const profiles = [
  { name: 'female', heightMm: 1640 },
  {
    name: 'neutral',
    heightMm: MODEL_GUIDED_MEASUREMENT_PREVIEW_REFERENCE_V1.BODY_MEASUREMENT_NAME_HEIGHT,
  },
  { name: 'male', heightMm: 1840 },
] as const;

export type Profile = (typeof profiles)[number];

// Allow for the toes at full tilt. The largest radius of the 400-unit reference models is 210.
export const viewport = { width: 540, height: 424, centreX: 214, centreY: 212 };
