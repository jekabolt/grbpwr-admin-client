import type { AdminPermission, AdminSectionInfo, TeamMember } from 'api/proto-http/admin';
import { type Level, levelsOf, permissionsOf, roleWord } from './model';

// Two zones instead of a none / read / write grid (owner, 19.12): a `team` person either has a
// zone (every section of it on write) or does not (none). Tasks, files and media belong to
// everyone; money (analytics, accounting) only to an admin, and `accounts` is never granted here,
// so a zone write leaves those sections as they were. Section keys are the server's (rbac.go).

export const ZONES = ['workshop', 'shop'] as const;
export type Zone = (typeof ZONES)[number];

/** Every `team` person writes here; no toggle. */
export const SHARED_SECTIONS = ['tasks', 'files', 'content'] as const;

export const ZONE_SECTIONS: Record<Zone, readonly string[]> = {
  workshop: [
    'dictionaries',
    'models',
    'fittings',
    'tech_cards',
    'inventory',
    'production',
    'costing',
  ],
  shop: [
    'products',
    'promo',
    'hero',
    'archive',
    'email_campaigns',
    'orders',
    'fulfillment',
    'settings',
    'support',
    'membership',
  ],
};

const keysOf = (sections: AdminSectionInfo[]) => new Set(sections.map((s) => s.key ?? ''));

/** The zone's sections this team can grant (a team without a shop has no shop sections). */
const zoneKeys = (zone: Zone, sections: AdminSectionInfo[]) => {
  const have = keysOf(sections);
  return ZONE_SECTIONS[zone].filter((k) => have.has(k));
};

/** The zones this team offers: a team without a shop has only `workshop`. */
export const teamZones = (sections: AdminSectionInfo[]): Zone[] =>
  ZONES.filter((z) => zoneKeys(z, sections).length > 0);

/**
 * A zone is on only when every one of its sections is on write. Old grids may hold a mix
 * (some read, some none): that reads off, and the first click makes the zone whole.
 */
export function zoneOn(m: TeamMember, zone: Zone, sections: AdminSectionInfo[]): boolean {
  if (m.role === 'owner') return true;
  const keys = zoneKeys(zone, sections);
  if (!keys.length) return false;
  const levels = levelsOf(m, sections);
  return keys.every((k) => levels[k] === 'write');
}

/** The line's quiet word: `admin`; else the zones on (`workshop · shop`); else `team`. */
export function zoneWord(m: TeamMember, sections: AdminSectionInfo[]): string {
  if (m.role === 'owner') return roleWord('owner');
  const on = teamZones(sections).filter((z) => zoneOn(m, z, sections));
  return on.length ? on.join(' · ') : roleWord('member');
}

/** The levels after one click: the zone whole on write (on) or gone (off); shared kept on write. */
export function withZone(
  m: TeamMember,
  zone: Zone,
  on: boolean,
  sections: AdminSectionInfo[],
): Record<string, Level> {
  const levels = levelsOf(m, sections);
  const have = keysOf(sections);
  for (const k of SHARED_SECTIONS) if (have.has(k)) levels[k] = 'write';
  for (const k of zoneKeys(zone, sections)) levels[k] = on ? 'write' : 'none';
  return levels;
}

/** The full grant set SetTeamMemberAccess takes for one zone click. */
export const zonePermissions = (
  m: TeamMember,
  zone: Zone,
  on: boolean,
  sections: AdminSectionInfo[],
): AdminPermission[] => permissionsOf(withZone(m, zone, on, sections));

/** The zone's own grants before a click, so a refusal brings back only them. */
export function zoneGrants(m: TeamMember, zone: Zone): AdminPermission[] {
  const keys = new Set(ZONE_SECTIONS[zone]);
  return (m.permissions ?? []).filter((p) => keys.has(p.section ?? ''));
}

/**
 * Undo one refused click: the zone's sections go back to `was`, everything else stays as it is
 * now (a neighbour click on the other zone may have landed meanwhile).
 */
export function restoreZone(m: TeamMember, zone: Zone, was: AdminPermission[]): AdminPermission[] {
  const keys = new Set(ZONE_SECTIONS[zone]);
  return [...(m.permissions ?? []).filter((p) => !keys.has(p.section ?? '')), ...was];
}
