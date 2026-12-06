import type { AccessLevel } from 'api/proto-http/admin';
import { BACKEND_SECTION } from 'lib/workspace/features';
import { ACCESS, accessSatisfies } from './hooks';

/** What `usePermissions` knows when it decides one section's access. */
export interface SectionAccessState {
  /** A definitive account was read (not loading, not a first failed read). */
  resolved: boolean;
  isSuper: boolean;
  /** The backend answered with a workspace (teams): unknown keys fail closed. */
  closed: boolean;
  /** The team is suspended: it reads, every write is refused by the server. */
  readOnly: boolean;
  catalog: ReadonlySet<string>;
  grants: ReadonlyMap<string, AccessLevel>;
}

/**
 * Does the account reach `section` at `level`. A list (one menu item over two sections, e.g.
 * files + media) is any-of. A suspended team writes nowhere, a super account included: the
 * server refuses the write (team_read_only), so every write control is off before it is tried.
 */
export function sectionAllowed(
  s: SectionAccessState,
  section: string | readonly string[] | undefined,
  level: AccessLevel = ACCESS.READ,
): boolean {
  if (s.readOnly && level === ACCESS.WRITE) return false;
  if (typeof section !== 'string') {
    return !section?.length || section.some((one) => sectionAllowed(s, one, level));
  }
  if (!section) return true;
  if (!s.resolved || s.isSuper) return true;
  const key = s.closed ? BACKEND_SECTION[section] ?? section : section;
  // Legacy: only gate keys the backend recognises; unknown keys fail open.
  // A workspace: unknown keys fail closed.
  if (s.catalog.size > 0 && !s.catalog.has(key)) return s.closed ? false : true;
  return accessSatisfies(s.grants.get(key), level);
}
