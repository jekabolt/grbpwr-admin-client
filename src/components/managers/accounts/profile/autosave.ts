// The `profile` tab saves itself (owner 20.12: «нужен либо авто сейв…»; the orchestrator chose
// autosave). No React here: the queue the identity block drives, so its rules are testable.
//
// - A name field is written when it is left (blur) or on Enter, only when its value changed.
// - One write at a time, in order. Each write sends the three names the server holds plus the one
//   being written, so two fields changed one after the other both arrive, and a refused field never
//   rides along with the next one.
// - A refused value stays in its field (the block keeps the input); the saved value stays the old
//   one. The same value is not sent again on the next blur when the refusal was about the value
//   itself (`username taken`); a refusal that was not (`try again`) is retried.
// - The avatar is written on pick / remove, through the same queue.
// - The queue belongs to the person signed in when it was made: when the session is someone else's
//   (another tab logged out and in), nothing more is sent, queued or not.
// - The names sent alongside are the freshest the page knows (the profile cache), not the ones of
//   the moment the page opened.

export type NameField = 'firstName' | 'lastName' | 'username';
export type Names = Record<NameField, string>;
export type SaveField = NameField | 'avatar';

export const NAME_FIELDS: NameField[] = ['firstName', 'lastName', 'username'];

export interface AutosaveCalls {
  updateProfile: (r: {
    firstName: string;
    lastName: string;
    publicUsername: string;
  }) => Promise<unknown>;
  setAvatar: (r: { avatar: string }, monsterId?: number) => Promise<unknown>;
}

export type Outcome =
  | { field: SaveField; ok: true; value: string }
  | { field: SaveField; ok: false; value: string; message: string; dropped?: true };

export interface AutosaveOptions {
  /** `@Mira.K` → `mira.k`. */
  normalUsername: (u: string) => string;
  /** A refusal about the value itself (not worth sending the same value again). */
  isFinal: (message: string) => boolean;
  /** The server's words for a failed call. */
  errorText: (e: unknown) => string;
  /** Every finished write, in order. */
  onDone: (o: Outcome) => void;
  /** Who is signed in now (the session's person); '' = no one. */
  who: () => string;
  /** The freshest names the page knows (the profile cache); null = none. */
  latest?: () => Names | null;
}

/** What the server would store for what is typed: names trimmed, the username normalised. */
export function storedValue(f: NameField, v: string, normal: (u: string) => string): string {
  return f === 'username' ? normal(v) : v.trim();
}

/**
 * After the profile comes back from the server, a field shows the new saved value only when the
 * person is not in it and it held the old saved value: what they typed since is never replaced.
 */
export function syncedInput(
  input: string,
  oldSaved: string,
  newSaved: string,
  focused: boolean,
  stored: (v: string) => string,
): string {
  if (focused || stored(input) !== oldSaved) return input;
  return newSaved;
}

export class ProfileAutosave {
  private saved: Names;
  /** The last value asked for, per field (queued or saved): a repeat of it is not sent. */
  private wanted: Names;
  /** The last value refused for a reason of its own, per field. */
  private refused: Partial<Names> = {};
  /** The last value the server took, per field, since the queue was made / reset. */
  private written: Partial<Names> = {};
  /** The last value the server took, per field, for `saved` (kept across a refetch). */
  private lastOk: Partial<Names> = {};
  /** The last picture asked for and the last the server took ('' = removed). */
  private wantedAvatar: string | undefined;
  private lastOkAvatar: string | undefined;
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private readonly owner: string;
  private dead = false;

  constructor(
    saved: Names,
    private readonly api: AutosaveCalls,
    private readonly opts: AutosaveOptions,
  ) {
    this.saved = { ...saved };
    this.wanted = { ...saved };
    this.owner = opts.who();
  }

  /** Still the person the queue was made for; once not, never again. */
  private mine(): boolean {
    if (!this.dead && (!this.owner || this.opts.who() !== this.owner)) this.dead = true;
    return !this.dead;
  }

  /** The values the server holds, as far as this page knows. */
  get current(): Names {
    return { ...this.saved };
  }

  get busy(): boolean {
    return this.pending > 0;
  }

  /** A fresh profile from the server. Ignored while writes are queued: the last one refetches. */
  reset(saved: Names): boolean {
    if (this.pending) return false;
    this.saved = { ...saved };
    this.wanted = { ...saved };
    this.refused = {};
    this.written = {};
    return true;
  }

  /** Would leaving the field with this text send a write? */
  wouldSend(f: NameField, typed: string): boolean {
    if (this.dead) return false;
    const v = storedValue(f, typed, this.opts.normalUsername);
    return v !== this.wanted[f] && v !== this.refused[f];
  }

  /** Leave a field (blur / Enter): queue a write when the value changed. */
  commit(f: NameField, typed: string): Promise<Outcome> | null {
    if (!this.mine() || !this.wouldSend(f, typed)) return null;
    const value = storedValue(f, typed, this.opts.normalUsername);
    this.wanted[f] = value;
    return this.enqueue(f, value, async () => {
      // the freshest names known, except a field this queue wrote since (the cache may lag)
      const body: Names = { ...this.saved, ...(this.opts.latest?.() ?? {}), ...this.written };
      body[f] = value;
      await this.api.updateProfile({
        firstName: body.firstName,
        lastName: body.lastName,
        publicUsername: body.username,
      });
      this.saved[f] = value;
      this.written[f] = value;
      this.lastOk[f] = value;
      delete this.refused[f];
    });
  }

  /** A new picture (base64) or '' to remove it. */
  avatar(base64: string, monsterId?: number): Promise<Outcome> | null {
    if (!this.mine()) return null;
    this.wantedAvatar = base64;
    return this.enqueue('avatar', base64, async () => {
      await this.api.setAvatar({ avatar: base64 }, monsterId);
      this.lastOkAvatar = base64;
    });
  }

  /**
   * The block goes away (another tab, another page): write what is typed and valid, drop the
   * rest. No question is asked anywhere.
   */
  flush(typed: Names, valid: (f: NameField, v: string) => boolean): Promise<Outcome>[] {
    const out: Promise<Outcome>[] = [];
    if (!this.mine()) return out;
    for (const f of NAME_FIELDS) {
      if (!valid(f, typed[f])) continue;
      const p = this.commit(f, typed[f]);
      if (p) out.push(p);
    }
    return out;
  }

  /**
   * `saved` beside a field: only while what is in it is what the server took last, and no newer
   * write of it is queued.
   */
  savedShown(f: NameField, typed: string): boolean {
    const v = storedValue(f, typed, this.opts.normalUsername);
    return this.lastOk[f] === v && this.wanted[f] === v && this.saved[f] === v;
  }

  /** `saved` under the avatar: the picture shown is the one the server took, none newer queued. */
  avatarSavedShown(shown: string | undefined): boolean {
    return shown !== undefined && this.lastOkAvatar === shown && this.wantedAvatar === shown;
  }

  private enqueue(field: SaveField, value: string, write: () => Promise<unknown>) {
    this.pending++;
    const run = this.chain.then(async (): Promise<Outcome> => {
      // checked again at the moment of sending: the session may have changed while it waited
      if (!this.mine()) {
        this.pending--;
        return { field, ok: false, value, message: '', dropped: true };
      }
      try {
        await write();
        return { field, ok: true, value };
      } catch (e) {
        const message = this.opts.errorText(e);
        if (field !== 'avatar') {
          // the field is saved as before; a newer value queued behind this one keeps its place
          if (this.wanted[field] === value) this.wanted[field] = this.saved[field];
          if (this.opts.isFinal(message)) this.refused[field] = value;
        }
        return { field, ok: false, value, message };
      } finally {
        this.pending--;
      }
    });
    const done = run.then((o) => {
      this.opts.onDone(o);
      return o;
    });
    this.chain = done.then(
      () => undefined,
      () => undefined,
    );
    return done;
  }
}
