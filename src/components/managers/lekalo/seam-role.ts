import { z } from 'zod';

// Side-specific choices keep the sleeve cap out of armhole depth measurements.
export const seamRole = z.enum([
  'armhole-a',
  'armhole-b',
  'neck-a',
  'neck-b',
  'shoulder',
  'underarm',
  'side',
  'inseam',
  'waist',
]);
export type SeamRole = z.infer<typeof seamRole>;
export function roleChoices(a: string, b: string) {
  return [
    { value: '', label: 'No assigned role' },
    { value: 'armhole-a', label: 'Armhole · ' + a + ' / cap · ' + b },
    { value: 'armhole-b', label: 'Armhole · ' + b + ' / cap · ' + a },
    { value: 'neck-a', label: 'Neckline · ' + a + ' / collar · ' + b },
    { value: 'neck-b', label: 'Neckline · ' + b + ' / collar · ' + a },
    { value: 'shoulder', label: 'Shoulder' },
    { value: 'underarm', label: 'Sleeve underarm' },
    { value: 'side', label: 'Side seam' },
    { value: 'inseam', label: 'Trouser inseam' },
    { value: 'waist', label: 'Waist seam' },
  ];
}
