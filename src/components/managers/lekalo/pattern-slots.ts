import { PURPOSE, SECTION } from 'lib/pattern-import/fabrics/scope';
import type { DraftScopeTarget } from 'lib/pattern-import/types';

export const patternSlotKeys = [PURPOSE.main, PURPOSE.lining, PURPOSE.contrast, PURPOSE.interfacing] as const;
export type PatternSlotKey = (typeof patternSlotKeys)[number];

export const shirtPatternSlots: Readonly<Record<PatternSlotKey, DraftScopeTarget>> = {
  [PURPOSE.main]: { scopeKey: PURPOSE.main, fabricPurpose: PURPOSE.main, bomLineKey: '',
    label: 'Main fabric', isInterlining: false, sections: [SECTION.fabric] },
  [PURPOSE.lining]: { scopeKey: PURPOSE.lining, fabricPurpose: PURPOSE.lining, bomLineKey: '',
    label: 'Lining', isInterlining: false, sections: [SECTION.lining] },
  [PURPOSE.contrast]: { scopeKey: PURPOSE.contrast, fabricPurpose: PURPOSE.contrast, bomLineKey: '',
    label: 'Contrast', isInterlining: false, sections: [SECTION.fabric] },
  [PURPOSE.interfacing]: { scopeKey: PURPOSE.interfacing, fabricPurpose: PURPOSE.interfacing, bomLineKey: '',
    label: 'Interlining', isInterlining: true, sections: [SECTION.interlining] },
};

export function isPatternSlotKey(value: unknown): value is PatternSlotKey {
  return typeof value === 'string' && patternSlotKeys.some((key) => key === value);
}
