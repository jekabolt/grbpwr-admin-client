import type { common_TechCardBomItem } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';

import { materialIssueRoles } from './material-issue-roles';

describe('production-run material issue roles', () => {
  it('prints closed English role labels instead of stored Cyrillic names', () => {
    const items = [
      {
        id: 11,
        name: 'Основная ткань',
        section: 'TECH_CARD_BOM_SECTION_FABRIC',
        purpose: 'TECH_CARD_BOM_PURPOSE_MAIN',
      },
      {
        id: 12,
        name: 'Основная молния',
        section: 'TECH_CARD_BOM_SECTION_HARDWARE',
        kind: 'TECH_CARD_BOM_KIND_ZIPPER',
      },
    ] as common_TechCardBomItem[];

    const roles = materialIssueRoles(items);

    expect(roles.byBomItemId.get(11)).toBe('main material');
    expect(roles.byBomItemId.get(12)).toBe('zipper');
    expect(
      roles.rewrite(
        'the wastage percent of slot "Основная ткань" is not applied; check slot "Основная молния"',
      ),
    ).toBe('the wastage percent of slot "main material" is not applied; check slot "zipper"');
  });
});
