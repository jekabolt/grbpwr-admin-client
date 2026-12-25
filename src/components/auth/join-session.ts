import { authService } from 'api/api';
import { pageRootToken } from 'api/auth-headers';
import type { ListMyTeamsResponse } from 'api/proto-http/auth';
import { blockedRequest, endAccount } from 'api/session';
import { isTokenExpired } from 'components/login/protectedRoute';

// Validate the account before the receiver removes the fragment. A refused account
// reloads the same link signed out, including when a server revocation precedes exp.
export async function joinAccount(): Promise<ListMyTeamsResponse | null> {
  const token = pageRootToken();
  if (!token) return null;
  if (isTokenExpired(token)) {
    endAccount();
    return blockedRequest;
  }
  return authService.ListMyTeams({});
}
