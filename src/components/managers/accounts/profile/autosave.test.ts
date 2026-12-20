import { normalUsername, refusalOf } from 'components/welcome/model';
import { describe, expect, it, vi } from 'vitest';
import { type Names, type Outcome, ProfileAutosave, syncedInput, storedValue } from './autosave';

const START: Names = { firstName: 'mira', lastName: 'k', username: 'mira.k' };

type Req = { firstName: string; lastName: string; publicUsername: string };

/** A server whose answers the test releases by hand, in any order it likes. */
function server() {
  const calls: { req: Req; ok: () => void; no: (m: string) => void }[] = [];
  const avatars: string[] = [];
  const api = {
    updateProfile: vi.fn(
      (req: Req) =>
        new Promise<unknown>((resolve, reject) => {
          calls.push({ req, ok: () => resolve({}), no: (m) => reject(new Error(m)) });
        }),
    ),
    setAvatar: vi.fn(async (r: { avatar: string }) => {
      avatars.push(r.avatar);
      return {};
    }),
  };
  return { api, calls, avatars };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function make(start: Names = START, latest?: () => Names | null) {
  const s = server();
  const done: Outcome[] = [];
  const session = { who: 'uid-a' };
  const q = new ProfileAutosave(start, s.api, {
    who: () => session.who,
    latest,
    normalUsername,
    isFinal: (m) => refusalOf(m).field !== '',
    errorText: (e) => (e instanceof Error ? e.message : ''),
    onDone: (o) => done.push(o),
  });
  return { ...s, q, done, session };
}

describe('autosave · leaving a field', () => {
  it('writes only a changed value, the way the server stores it', async () => {
    const t = make();
    expect(t.q.commit('firstName', 'mira')).toBeNull();
    expect(t.q.commit('firstName', '  mira ')).toBeNull();
    expect(t.q.commit('username', '@Mira.K')).toBeNull();

    const p = t.q.commit('firstName', ' Mira ');
    expect(p).not.toBeNull();
    await settle();
    expect(t.calls[0].req).toEqual({ firstName: 'Mira', lastName: 'k', publicUsername: 'mira.k' });
    t.calls[0].ok();
    expect(await p).toEqual({ field: 'firstName', ok: true, value: 'Mira' });
    expect(t.q.current.firstName).toBe('Mira');
  });

  it('blur after Enter with nothing new typed sends nothing again', async () => {
    const t = make();
    const p = t.q.commit('lastName', 'kolesnikova');
    expect(t.q.commit('lastName', 'kolesnikova')).toBeNull();
    await settle();
    t.calls[0].ok();
    await p;
    expect(t.q.commit('lastName', 'kolesnikova')).toBeNull();
    expect(t.api.updateProfile).toHaveBeenCalledTimes(1);
  });
});

describe('autosave · a refusal', () => {
  it('keeps the old saved value and does not resend the same refused value', async () => {
    const t = make();
    const p = t.q.commit('username', 'taken.one');
    await settle();
    t.calls[0].no('username_taken');
    const o = await p;
    expect(o?.ok).toBe(false);
    expect(o && !o.ok ? refusalOf(o.message).note : '').toBe('username taken');
    expect(t.q.current.username).toBe('mira.k');
    // the next blur with the same text: nothing; a changed text: sent
    expect(t.q.commit('username', 'taken.one')).toBeNull();
    expect(t.q.commit('username', 'free.one')).not.toBeNull();
  });

  it('a refusal that is not about the value is retried on the next blur', async () => {
    const t = make();
    const p = t.q.commit('firstName', 'Mira');
    await settle();
    t.calls[0].no('unavailable');
    await p;
    expect(t.q.current.firstName).toBe('mira');
    expect(t.q.commit('firstName', 'Mira')).not.toBeNull();
  });

  it('a refused field never rides along with the next field', async () => {
    const t = make();
    const a = t.q.commit('username', 'taken.one');
    const b = t.q.commit('firstName', 'Mira');
    await settle();
    t.calls[0].no('username_taken');
    await a;
    await settle();
    expect(t.calls[1].req).toEqual({ firstName: 'Mira', lastName: 'k', publicUsername: 'mira.k' });
    t.calls[1].ok();
    await b;
  });
});

describe('autosave · leaving the page', () => {
  it('writes what is typed and valid, drops the invalid', async () => {
    const t = make();
    const out = t.q.flush(
      { firstName: 'Mira', lastName: 'k', username: 'no' },
      (f, v) => f !== 'username' || v.length >= 3,
    );
    expect(out).toHaveLength(1);
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].req.firstName).toBe('Mira');
    expect(t.calls[0].req.publicUsername).toBe('mira.k');
  });

  it('nothing changed: nothing sent', () => {
    const t = make();
    expect(t.q.flush({ ...START }, () => true)).toHaveLength(0);
    expect(t.api.updateProfile).not.toHaveBeenCalled();
  });
});

describe('autosave · races', () => {
  it('one write at a time; two fields changed in a row both arrive', async () => {
    const t = make();
    const a = t.q.commit('firstName', 'Mira');
    const b = t.q.commit('lastName', 'Kolesnikova');
    await settle();
    expect(t.calls).toHaveLength(1);
    t.calls[0].ok();
    await a;
    await settle();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].req).toEqual({
      firstName: 'Mira',
      lastName: 'Kolesnikova',
      publicUsername: 'mira.k',
    });
    t.calls[1].ok();
    await b;
    expect(t.q.current).toEqual({ firstName: 'Mira', lastName: 'Kolesnikova', username: 'mira.k' });
    expect(t.done.map((o) => o.field)).toEqual(['firstName', 'lastName']);
  });

  it('a newer value of the same field queued behind a refused one keeps its place', async () => {
    const t = make();
    const a = t.q.commit('username', 'taken.one');
    const b = t.q.commit('username', 'free.one');
    await settle();
    t.calls[0].no('username_taken');
    await a;
    await settle();
    t.calls[1].ok();
    await b;
    expect(t.q.current.username).toBe('free.one');
    expect(t.q.commit('username', 'free.one')).toBeNull();
  });

  it('a profile refetched while writes are queued is not taken', async () => {
    const t = make();
    const a = t.q.commit('firstName', 'Mira');
    expect(t.q.reset({ ...START })).toBe(false);
    await settle();
    t.calls[0].ok();
    await a;
    expect(t.q.reset({ firstName: 'Mira', lastName: 'k', username: 'mira.k' })).toBe(true);
  });

  it('the answer to an old write does not replace what was typed since', () => {
    const stored = (v: string) => storedValue('firstName', v, normalUsername);
    // typed `Mir` after the write of `Mira` left: the refetch brings `Mira`
    expect(syncedInput('Mir', 'mira', 'Mira', false, stored)).toBe('Mir');
    // still in the field: never touched
    expect(syncedInput('mira', 'mira', 'Mira', true, stored)).toBe('mira');
    // untouched field: shows the new saved value
    expect(syncedInput('mira ', 'mira', 'Mira', false, stored)).toBe('Mira');
  });

  it('the avatar goes through the same line, after the names', async () => {
    const t = make();
    const a = t.q.commit('firstName', 'Mira');
    const b = t.q.avatar('BASE64');
    await settle();
    expect(t.avatars).toEqual([]);
    t.calls[0].ok();
    await a;
    await b;
    expect(t.avatars).toEqual(['BASE64']);
  });
});

describe('autosave · bound to the person', () => {
  it('a write queued under A is not sent once the tab is B; leaving sends nothing either', async () => {
    const t = make();
    const a = t.q.commit('firstName', 'Mira'); // in flight under A
    const b = t.q.commit('lastName', 'Kolesnikova'); // queued under A
    await settle();
    expect(t.calls).toHaveLength(1);
    t.session.who = 'uid-b'; // another tab logged out and in as B
    t.calls[0].ok();
    await a;
    const o = await b;
    expect(o).toMatchObject({ ok: false, dropped: true });
    // the block goes away with text typed under A
    expect(
      t.q.flush({ firstName: 'X', lastName: 'Y', username: 'zzz.z' }, () => true),
    ).toHaveLength(0);
    expect(t.q.avatar('BASE64')).toBeNull();
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.avatars).toEqual([]);
  });

  it('A → signed out → A again is still not this queue: nothing sent', async () => {
    const t = make();
    t.session.who = '';
    expect(t.q.commit('firstName', 'Mira')).toBeNull();
    t.session.who = 'uid-a';
    expect(t.q.commit('firstName', 'Mira')).toBeNull();
    expect(t.api.updateProfile).not.toHaveBeenCalled();
  });
});

describe('autosave · `saved` is the value, not the field', () => {
  it('shown only while the field holds the value the server took and nothing newer is queued', async () => {
    const t = make();
    const a = t.q.commit('firstName', 'Mira');
    expect(t.q.savedShown('firstName', 'Mira')).toBe(false); // not answered yet
    await settle();
    t.calls[0].ok();
    await a;
    expect(t.q.savedShown('firstName', 'Mira')).toBe(true);
    expect(t.q.savedShown('firstName', 'Mir')).toBe(false); // typed on
    const b = t.q.commit('firstName', 'Mirabel');
    expect(t.q.savedShown('firstName', 'Mirabel')).toBe(false); // queued, not taken
    await settle();
    t.calls[1].no('name_too_long');
    await b;
    expect(t.q.savedShown('firstName', 'Mirabel')).toBe(false); // refused is never `saved`
  });
});

describe('autosave · the names sent alongside', () => {
  it('are the freshest the page knows, not the ones it opened with', async () => {
    let cache: Names | null = { ...START, lastName: 'kolesnikova' }; // another tab wrote it
    const t = make(START, () => cache);
    const a = t.q.commit('firstName', 'Mira');
    await settle();
    expect(t.calls[0].req).toEqual({
      firstName: 'Mira',
      lastName: 'kolesnikova',
      publicUsername: 'mira.k',
    });
    t.calls[0].ok();
    await a;
    // the cache still holds the old first name: this queue's own write wins over it
    cache = { ...START, lastName: 'kolesnikova' };
    const b = t.q.commit('username', 'mira.kk');
    await settle();
    expect(t.calls[1].req.firstName).toBe('Mira');
    t.calls[1].ok();
    await b;
  });
});

describe('autosave · `saved` under the avatar is the picture, not the square', () => {
  it('A, then B before A is answered: A done — not shown; B done — shown', async () => {
    let release: (() => void)[] = [];
    const t = make();
    t.api.setAvatar.mockImplementation(
      (r: { avatar: string }) =>
        new Promise<Record<string, never>>((resolve) => {
          t.avatars.push(r.avatar);
          release.push(() => resolve({}));
        }),
    );
    const a = t.q.avatar('A');
    const b = t.q.avatar('B');
    await settle();
    release[0]();
    await a;
    expect(t.q.avatarSavedShown('B')).toBe(false);
    await settle();
    release[1]();
    await b;
    expect(t.q.avatarSavedShown('B')).toBe(true);
    expect(t.q.avatarSavedShown('A')).toBe(false);
    release = [];
  });
});
