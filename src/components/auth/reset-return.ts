import { checkSlug } from './slug';

/**
 * The `team` of an owner-sent reset link (`/reset#token=…&team=<slug>`): the team whose login the
 * page returns to once the password is saved. Same form as the server's `ResetReturn` (a team
 * address, no double dash); anything else is dropped and the page keeps the root `/login`.
 * Only the slug is taken, never a URL: the address is built by `teamUrl`, a subdomain of this site.
 */
export function resetReturn(raw: string | null | undefined): string {
  const team = raw ?? '';
  return checkSlug(team).status === 'free' && !team.includes('--') ? team : '';
}
