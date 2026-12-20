import { describe, expect, it } from 'vitest';

import { acceptInvite, inviteStep } from './join-invited-step';

const INVITE = { slug: 'north-atelier', name: 'north atelier', logoUrl: '' };
const err = (status: number, message = '') => Object.assign(new Error(message), { status });
const HS = async () => ({ id: 'hs1', challenge: 'c'.repeat(64) });

describe("the site's invite page before any click", () => {
  it('shows the card of an invited team (the accept is only the click: acceptInvite)', () => {
    const step = inviteStep('north-atelier', false, {
      data: { invites: [INVITE] } as never,
    });
    expect(step).toEqual({ kind: 'card', invite: INVITE });
  });

  it('waits for the list, then opens the list for a team it is not invited to', () => {
    expect(inviteStep('north-atelier', false, {})).toEqual({ kind: 'wait' });
    expect(inviteStep('stranger', false, { data: { invites: [INVITE] } as never }).kind).toBe(
      'list',
    );
  });

  it('opens the list on a server without invites', () => {
    expect(inviteStep('north-atelier', false, { data: { teams: [] } as never }).kind).toBe('list');
    expect(inviteStep('north-atelier', false, { error: err(404) }).kind).toBe('list');
  });

  it("asks the site's log in for a bridged root and an ended session", () => {
    expect(inviteStep('north-atelier', true, {}).kind).toBe('login');
    expect(inviteStep('north-atelier', false, { error: err(401) }).kind).toBe('login');
  });

  it('opens the list with no team in the address', () => {
    expect(inviteStep('', false, { data: { invites: [INVITE] } as never }).kind).toBe('list');
  });
});

describe('join on the card', () => {
  it('accepts with a hand-shake of its own and goes into the team', async () => {
    const sent: { teamSlug?: string; challenge?: string }[] = [];
    const api = {
      AcceptMyInvite: async (r: { teamSlug?: string; challenge?: string }) => {
        sent.push(r);
        return { url: '', code: 'c0de', team: INVITE };
      },
    };
    const r = await acceptInvite('north-atelier', api as never, HS);
    expect(sent).toEqual([{ teamSlug: 'north-atelier', challenge: 'c'.repeat(64) }]);
    expect(r.kind).toBe('go');
    expect(r.kind === 'go' && r.url).toContain('north-atelier');
  });

  it("goes to the site's log in when the root is list-only or gone", async () => {
    const refuse = (e: Error) => ({
      AcceptMyInvite: async () => {
        throw e;
      },
    });
    expect((await acceptInvite('x', refuse(err(400, 'full_sign_in')) as never, HS)).kind).toBe(
      'login',
    );
    expect((await acceptInvite('x', refuse(err(401)) as never, HS)).kind).toBe('login');
    expect((await acceptInvite('x', refuse(err(403, 'no access')) as never, HS)).kind).toBe('list');
  });
});
