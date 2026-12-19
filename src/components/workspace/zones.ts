import type { AdminPermission, AdminSectionInfo, TeamMember } from 'api/proto-http/admin';
import { type Level, levelsOf, permissionsOf, roleWord } from './model';

// Two zones instead of a none / read / write grid (owner, 19.12; mockup v7.4): a `team` person
// has a zone (its sections on write) or not (none). Tasks, files and media belong to everyone;
// `dictionaries` serves both zones; money (analytics, accounting) is admin only and `accounts`
// is never granted here, so a zone write leaves those as they were. Keys are the server's (rbac.go).

export const ZONES = ['workshop', 'shop'] as const;
export type Zone = (typeof ZONES)[number];

/** Every `team` person writes here; no toggle. */
export const SHARED_SECTIONS = ['tasks', 'files', 'content'] as const;

/** Written when either zone is on, none when both are off. */
export const BOTH_ZONES = 'dictionaries';

/** Each zone's own sections (without `dictionaries`). */
export const ZONE_SECTIONS: Record<Zone, readonly string[]> = {
  workshop: ['models', 'fittings', 'tech_cards', 'inventory', 'production', 'costing'],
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

/** A zone shows on when the person writes in at least one of its own sections. */
export function zoneOn(m: TeamMember, zone: Zone, sections: AdminSectionInfo[]): boolean {
  if (m.role === 'owner') return true;
  const levels = levelsOf(m, sections);
  return zoneKeys(zone, sections).some((k) => levels[k] === 'write');
}

/** Old rights: a zone shown off that still reads somewhere (grey `read` until the first click). */
export function zoneReads(m: TeamMember, zone: Zone, sections: AdminSectionInfo[]): boolean {
  if (m.role === 'owner' || zoneOn(m, zone, sections)) return false;
  const levels = levelsOf(m, sections);
  return zoneKeys(zone, sections).some((k) => levels[k] === 'read');
}

/** The line's quiet word: `admin`; else the zones on (`workshop · shop`); else `team`. */
export function zoneWord(m: TeamMember, sections: AdminSectionInfo[]): string {
  if (m.role === 'owner') return roleWord('owner');
  const on = teamZones(sections).filter((z) => zoneOn(m, z, sections));
  return on.length ? on.join(' · ') : roleWord('member');
}

/**
 * The levels after one click: the clicked zone whole (write or none), shared on write,
 * `dictionaries` on write while a zone is on; the other zone stays as saved.
 */
export function withZone(
  m: TeamMember,
  zone: Zone,
  on: boolean,
  sections: AdminSectionInfo[],
): Record<string, Level> {
  const levels = levelsOf(m, sections);
  const have = keysOf(sections);
  const other = teamZones(sections).some((z) => z !== zone && zoneOn(m, z, sections));
  for (const k of SHARED_SECTIONS) if (have.has(k)) levels[k] = 'write';
  const keys = zoneKeys(zone, sections);
  for (const k of keys) levels[k] = on ? 'write' : 'none';
  if (have.has(BOTH_ZONES))
    levels[BOTH_ZONES] = (on && keys.length > 0) || other ? 'write' : 'none';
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
const ownKeys = (zone: Zone) => new Set(ZONE_SECTIONS[zone]);
const writes = (ps: AdminPermission[], keys: Set<string>) =>
  ps.some((p) => keys.has(p.section ?? '') && p.access === 'ACCESS_LEVEL_WRITE');

/** The zone's own grants and `dictionaries` before a click, so a refusal brings back only them. */
export function zoneGrants(m: TeamMember, zone: Zone): AdminPermission[] {
  const keys = new Set([...ownKeys(zone), BOTH_ZONES]);
  return (m.permissions ?? []).filter((p) => keys.has(p.section ?? ''));
}

/**
 * Undo one refused click: the zone's sections go back to `was`, everything else stays as it is
 * now (a neighbour click on the other zone may have landed meanwhile and keeps `dictionaries`).
 */
export function restoreZone(m: TeamMember, zone: Zone, was: AdminPermission[]): AdminPermission[] {
  const own = ownKeys(zone);
  const now = m.permissions ?? [];
  const others = ZONES.filter((z) => z !== zone).some((z) => writes(now, ownKeys(z)));
  const drop = (p: AdminPermission) =>
    own.has(p.section ?? '') || (!others && p.section === BOTH_ZONES);
  const back = was.filter((p) => own.has(p.section ?? '') || (!others && p.section === BOTH_ZONES));
  return [...now.filter((p) => !drop(p)), ...back];
}
