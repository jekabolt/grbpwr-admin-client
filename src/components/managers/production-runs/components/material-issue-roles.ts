import type { common_TechCardBomItem } from 'api/proto-http/admin';
import { sectionShort } from 'components/managers/tech-card/components/bom-purpose-labels';
import {
  derivePieceLayerRole,
  pieceLayerRoleLabel,
} from 'components/managers/tech-card/components/piece-layer-role';
import { printKindLabel } from 'components/managers/print/labels';

type RoleSource = Pick<common_TechCardBomItem, 'id' | 'name' | 'section' | 'purpose' | 'kind'>;

export type MaterialIssueRoles = {
  byBomItemId: ReadonlyMap<number, string>;
  rewrite: (text: string) => string;
};

/** Factory-paper role from the card's closed English purpose/kind/section vocabularies. */
export function materialIssueRole(item: RoleSource): string {
  const layer = derivePieceLayerRole(item.section, item.purpose);
  return (
    pieceLayerRoleLabel(layer) || printKindLabel(item.kind) || sectionShort(item.section) || 'slot'
  );
}

/**
 * Material-plan prose comes from the backend and may quote the card's free-text slot name. Replace
 * only those known role tokens; article and colourway names remain operator-owned proper names.
 */
export function materialIssueRoles(items: readonly RoleSource[]): MaterialIssueRoles {
  const byBomItemId = new Map<number, string>();
  const replacementByName = new Map<string, string>();

  for (const item of items) {
    const role = materialIssueRole(item);
    const id = Number(item.id ?? 0);
    if (id > 0) byBomItemId.set(id, role);
    const name = item.name?.trim() ?? '';
    if (name && !replacementByName.has(name)) replacementByName.set(name, role);
  }

  const replacements = [...replacementByName].sort(([left], [right]) => right.length - left.length);
  return {
    byBomItemId,
    rewrite: (text) =>
      replacements.reduce(
        (result, [stored, english]) => result.replaceAll(`"${stored}"`, `"${english}"`),
        text,
      ),
  };
}
