import { PURPOSE, SECTION } from 'lib/pattern-import/fabrics/scope';
import type { DraftScopeTarget } from 'lib/pattern-import/types';

export const patternSlotKeys = [
  PURPOSE.main,
  PURPOSE.lining,
  PURPOSE.pocketing,
  PURPOSE.interfacing,
  PURPOSE.contrast,
] as const;
export type PatternSlotKey = (typeof patternSlotKeys)[number];

export const shirtPatternSlots: Readonly<Record<PatternSlotKey, DraftScopeTarget>> = {
  [PURPOSE.main]: {
    scopeKey: PURPOSE.main,
    fabricPurpose: PURPOSE.main,
    bomLineKey: '',
    label: 'main',
    isInterlining: false,
    sections: [SECTION.fabric],
  },
  [PURPOSE.lining]: {
    scopeKey: PURPOSE.lining,
    fabricPurpose: PURPOSE.lining,
    bomLineKey: '',
    label: 'lining',
    isInterlining: false,
    sections: [SECTION.lining],
  },
  [PURPOSE.pocketing]: {
    scopeKey: PURPOSE.pocketing,
    fabricPurpose: PURPOSE.pocketing,
    bomLineKey: '',
    label: 'pocketing',
    isInterlining: false,
    sections: [SECTION.fabric],
  },
  [PURPOSE.contrast]: {
    scopeKey: PURPOSE.contrast,
    fabricPurpose: PURPOSE.contrast,
    bomLineKey: '',
    label: 'contrast',
    isInterlining: false,
    sections: [SECTION.fabric],
  },
  [PURPOSE.interfacing]: {
    scopeKey: PURPOSE.interfacing,
    fabricPurpose: PURPOSE.interfacing,
    bomLineKey: '',
    label: 'interfacing',
    isInterlining: true,
    sections: [SECTION.interlining],
  },
};

export function isPatternSlotKey(value: unknown): value is PatternSlotKey {
  return typeof value === 'string' && patternSlotKeys.some((key) => key === value);
}
