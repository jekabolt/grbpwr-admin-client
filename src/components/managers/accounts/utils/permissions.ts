import { AccessLevel } from 'api/proto-http/admin';
import { SECTION, SIDE_BAR_ITEMS } from 'constants/routes';
import { currentHost, isLekaloHost } from 'lib/host';
import { BACKEND_SECTION, featureOn, localBoardPreview } from 'lib/workspace/features';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { useMemo } from 'react';
import { ACCESS, accessSatisfies, useAccountSections, useCurrentAccount } from './hooks';

// usePermissions resolves the calling account's effective access so the panel can
// decide which sections to show.
//
// Fail-open by design: while the account or the section catalog is still loading —
// or when the backend predates RBAC and the call errors — every section is shown.
// A section is gated only once we have a definitive non-super account AND the section
// key is one the backend actually publishes in ListAccountSections. Wrong key guesses
// therefore fail open rather than hiding legitimate navigation. The backend remains the
// real enforcement boundary; this only tidies the UI.
//
// Teams (design §8): once the backend answers with a workspace, gating closes — an unknown key
// is refused, the client's old key names are mapped to the backend's (BACKEND_SECTION), and a
// nav item whose team feature is off is not a landing page. With no workspace (a backend before
// teams) everything above stays exactly as it was.
export function usePermissions() {
  const { data: accountData, isLoading: accountLoading } = useCurrentAccount();
  const { data: sectionsData } = useAccountSections();
  const { workspace, gate } = useWorkspace();
  const closed = gate === 'gated';

  const account = accountData?.account;
  const isSuper = account?.isSuper ?? false;

  const catalog = useMemo(
    () => new Set((sectionsData?.sections ?? []).map((s) => s.key).filter(Boolean) as string[]),
    [sectionsData],
  );

  const grants = useMemo(() => {
    const map = new Map<string, AccessLevel>();
    (account?.permissions ?? []).forEach((p) => {
      if (p.section) map.set(p.section, p.access ?? ACCESS.NONE);
    });
    return map;
  }, [account]);

  // We only start gating once we have a definitive account that is not super. An account read
  // ONCE stays definitive: a later refetch that fails keeps its data (TanStack v5 sets isError
  // beside it), and reading that as «unknown» failed the whole screen open on a network blip —
  // every locked control unlocked, its edits refused by the server on every save (25.09 CL-C m1).
  // No account at all — still loading, or the first read failed — is still fail-open, as above.
  const resolved = !accountLoading && !!account;

  const hasSection = useMemo(
    () =>
      (section?: string | readonly string[], level: AccessLevel = ACCESS.READ): boolean => {
        // A list (one menu item over two sections, e.g. files + media) is any-of.
        if (typeof section !== 'string') {
          return !section?.length || section.some((s) => hasSection(s, level));
        }
        if (!section) return true;
        if (!resolved || isSuper) return true;
        if (
          localBoardPreview &&
          section === SECTION.whiteboards &&
          closed &&
          catalog.has(SECTION.tasks) &&
          !catalog.has(section) &&
          !grants.has(section)
        ) {
          return accessSatisfies(grants.get(SECTION.tasks), level);
        }
        const key = closed ? BACKEND_SECTION[section] ?? section : section;
        // Legacy: only gate keys the backend recognises; unknown keys fail open.
        // A workspace: unknown keys fail closed.
        if (catalog.size > 0 && !catalog.has(key)) return closed ? false : true;
        return accessSatisfies(grants.get(key), level);
      },
    [resolved, isSuper, catalog, grants, closed],
  );

  // First navigable section the account can read, in sidebar order. Used to land
  // scoped accounts on a page they can actually open instead of the analytics home.
  // A super-only item has no section, so `hasSection` alone would call it readable and land an
  // account with no other grant on a page that bounces it to /me; it counts for supers only.
  const homeRoute = useMemo(() => {
    const team = currentHost().kind === 'team';
    const item = SIDE_BAR_ITEMS.find(
      (it) =>
        !(team && it.legacyOnly) &&
        (isSuper || !it.superOnly) &&
        featureOn(workspace, it.feature) &&
        hasSection(it.section, ACCESS.READ),
    );
    return item?.route ?? null;
  }, [hasSection, isSuper, workspace]);

  return {
    account,
    isSuper,
    isLoading: accountLoading,
    resolved,
    hasSection,
    homeRoute,
    canRead: (section?: string) => hasSection(section, ACCESS.READ),
    /** Is a nav item drawn: super-only rule, team feature, and read access. */
    canSee: (item: {
      section?: string | readonly string[];
      superOnly?: boolean;
      feature?: string | readonly string[];
      legacyOnly?: boolean;
    }) =>
      gate !== 'missing' &&
      !(item.legacyOnly && currentHost().kind === 'team') &&
      !(gate === 'loading' && isLekaloHost()) &&
      (isSuper || !item.superOnly) &&
      featureOn(workspace, item.feature) &&
      hasSection(item.section, ACCESS.READ),
    workspaceGate: gate,
    canWrite: (section?: string) => hasSection(section, ACCESS.WRITE),
    canManageAccounts: hasSection(SECTION.accounts, ACCESS.READ),
    canManageAccountsWrite: hasSection(SECTION.accounts, ACCESS.WRITE),
    // Costing is field-shaping, not a screen gate: canReadCosting decides whether
    // cost/margin widgets are shown at all (hide them when false — never render a
    // fake €0.00), canWriteCosting whether cost inputs / cost-writing actions are
    // enabled. Backend nulls the fields regardless; this only tidies the UI.
    canReadCosting: hasSection(SECTION.costing, ACCESS.READ),
    canWriteCosting: hasSection(SECTION.costing, ACCESS.WRITE),
    sections: sectionsData?.sections ?? [],
  };
}
