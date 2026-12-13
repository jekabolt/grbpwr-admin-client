import { describe, expect, it } from 'vitest';

import {
  lekaloDoneFileName,
  lekaloEntryScope,
  lekaloEntrySearch,
  readLekaloTechCardEntry,
  type LekaloTechCardEntry,
} from './entry-handoff';

const entry: LekaloTechCardEntry = {
  techCardId: 271,
  cardName: 'SS27-014',
  scopeKey: 'TECH_CARD_BOM_PURPOSE_CONTRAST',
  fabricPurpose: 'TECH_CARD_BOM_PURPOSE_CONTRAST',
  bomLineKey: '',
  isInterlining: false,
  sections: ['TECH_CARD_BOM_SECTION_FABRIC'],
  slotLabel: 'contrast · twill',
  targetRowId: 'pattern-row',
  sourceUrl: 'https://media.example/contrast-v4.dxf',
  sourceName: 'SS27-014 contrast.dxf',
  sourceVersion: 4,
  sourceUploadedAt: '2026-12-13T10:00:00Z',
  openSource: false,
};

describe('tech-card editor handoff', () => {
  it('keeps the card slot binding through the editor URL', () => {
    const reopened = readLekaloTechCardEntry(new URLSearchParams(lekaloEntrySearch(entry)));
    expect(reopened).toEqual(entry);
    expect(lekaloEntryScope(reopened!)).toEqual({
      scopeKey: entry.scopeKey,
      fabricPurpose: entry.fabricPurpose,
      bomLineKey: entry.bomLineKey,
      label: entry.slotLabel,
      isInterlining: false,
      sections: entry.sections,
    });
  });

  it('reuses the slot filename and derives a card filename for an empty slot', () => {
    expect(lekaloDoneFileName(entry)).toBe('SS27-014 contrast.dxf');
    expect(lekaloDoneFileName({ ...entry, sourceName: undefined })).toBe(
      'SS27-014 contrast · twill.dxf',
    );
  });
});
