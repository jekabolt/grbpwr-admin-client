// The answer of a log in for a deleted account (no token, `accountDeletedUntil`): the restore sheet
// is bound to the login that was SENT, not to what the field holds when the answer comes back —
// the fields are closed while the call is on its way, and this is the second lock.

export interface DeletedLogin {
  login: string;
  until: string;
}

export function deletedLoginOf(
  sent: string,
  answer: { token?: string; accountDeletedUntil?: string },
): DeletedLogin | null {
  if (answer.token || !answer.accountDeletedUntil || !sent) return null;
  return { login: sent, until: answer.accountDeletedUntil };
}
