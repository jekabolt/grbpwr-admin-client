export type MeasurementSurfaceFitMapKindV1 = 'strain' | 'pressure';

export const MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1 = {
  strain: {
    minimum: '#2166ac',
    neutral: '#f3f4f6',
    maximum: '#b2182b',
  },
  pressure: {
    minimum: '#f3f4f6',
    neutral: '#f3f4f6',
    maximum: '#b42318',
  },
} as const;
