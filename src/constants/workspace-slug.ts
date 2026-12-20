import { RESERVED_SLUGS } from './reserved-slugs.generated';

/** Existing workspaces that predate the reserved-name rule. */
export const GRANDFATHERED_WORKSPACES = ['grbpwr'] as const;

const WORKSPACE_SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export function isWorkspaceSlug(value: string): boolean {
  return WORKSPACE_SLUG.test(value) && !value.includes('--');
}

export function isWorkspaceAddress(value: string): boolean {
  return (
    isWorkspaceSlug(value) &&
    (!RESERVED_SLUGS.includes(value) ||
      GRANDFATHERED_WORKSPACES.some((workspace) => workspace === value))
  );
}
