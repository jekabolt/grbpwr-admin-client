import type { createAuthServiceClient } from './proto-http/auth';

export type RequestScope =
  | 'root'
  | 'workspace'
  | 'console'
  | 'public'
  | 'receiver'
  | 'device'
  | 'join'
  | 'profileReturn';

// The generated client is the exhaustive method list. A new auth RPC requires
// a conscious choice here, even when it carries no credentials.
export const authScopes = {
  Login: 'public',
  Create: 'workspace',
  Delete: 'workspace',
  ChangePassword: 'workspace',
  SignUp: 'receiver',
  JoinLinkInfo: 'receiver',
  JoinTeam: 'join',
  ConfirmJoinCode: 'receiver',
  CheckTeamSlug: 'public',
  VerifyEmail: 'public',
  ResendVerification: 'public',
  SignIn: 'public',
  IssueHandoff: 'root',
  ExchangeHandoff: 'receiver',
  ExchangeOperatorEntry: 'receiver',
  SignOut: 'device',
  RefreshTeamSession: 'workspace',
  RequestPasswordReset: 'public',
  ResetPassword: 'public',
  GetInvite: 'public',
  AcceptInvite: 'public',
  ListMyTeams: 'root',
  EnterWorkspace: 'root',
  AcceptMyInvite: 'root',
  CreateTeam: 'root',
  GetSignInOptions: 'public',
  ExchangeSignInCode: 'public',
  GetTeamCard: 'public',
  IssueRootSignInCode: 'workspace',
  SetTeamLogo: 'workspace',
  RequestAccountRestore: 'public',
  RestoreAccount: 'public',
  GetMyProfile: 'root',
  UpdateMyProfile: 'root',
  SetMyAvatar: 'root',
  ChangeMyPassword: 'root',
  AddMyEmail: 'root',
  ConfirmMyEmail: 'root',
  ListMySessions: 'root',
  RevokeMySession: 'root',
  RevokeMyOtherSessions: 'root',
  StartGoogleLink: 'profileReturn',
  UnlinkMyGoogle: 'root',
  DeleteMyAccount: 'root',
  FinishTeamEntry: 'workspace',
  OperatorSetupMail: 'public',
  OperatorSetupConfirm: 'public',
  OperatorVerify: 'public',
} satisfies Record<keyof ReturnType<typeof createAuthServiceClient>, RequestScope>;

export function requestScope(meta?: { service: string; method: string }): RequestScope {
  switch (meta?.service) {
    case 'AuthService': {
      const key = meta.method as keyof typeof authScopes;
      if (!Object.hasOwn(authScopes, key)) throw new Error('unclassified auth method');
      return authScopes[key];
    }
    case 'PlatformService':
      return 'console';
    case 'FrontendService':
      return 'public';
    case 'AdminService':
    case undefined:
      return 'workspace';
    default:
      throw new Error('unclassified service');
  }
}
