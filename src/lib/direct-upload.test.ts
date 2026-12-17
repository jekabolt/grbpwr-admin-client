import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  blobBase64,
  dataUrlBlob,
  DirectError,
  DirectUnavailable,
  presign,
  putToBucket,
  type Ticket,
} from './direct-upload';

/** A fake XHR: each `send` plays the next scripted outcome. */
type Play = 'ok' | 'lost' | 'lost-after-bytes' | number;
function fakeXhr(plays: Play[]) {
  const sent: number[] = [];
  class X {
    status = 0;
    upload: { onprogress?: (e: unknown) => void; onloadend?: () => void } = {};
    onload?: () => void;
    onerror?: () => void;
    ontimeout?: () => void;
    onabort?: () => void;
    open() {}
    setRequestHeader() {}
    abort() {
      this.onabort?.();
    }
    send() {
      const play = plays[sent.length];
      sent.push(1);
      queueMicrotask(() => {
        if (play === 'lost') return this.onerror?.();
        this.upload.onprogress?.({ loaded: 5, total: 10, lengthComputable: true });
        if (play === 'lost-after-bytes') return this.onerror?.();
        this.status = play === 'ok' ? 200 : play;
        this.onload?.();
      });
    }
  }
  vi.stubGlobal('XMLHttpRequest', X);
  return sent;
}

const ticket: Ticket = {
  url: 'https://b/obj',
  headers: { 'Content-Type': 'image/png' },
  token: 't',
};
const body = new Blob(['abc']);

afterEach(() => vi.unstubAllGlobals());

describe('putToBucket', () => {
  it('sends once more when the network eats the PUT', async () => {
    const sent = fakeXhr(['lost-after-bytes', 'ok']);
    await putToBucket(ticket, body);
    expect(sent.length).toBe(2);
  });

  it('never more than twice', async () => {
    const sent = fakeXhr(['lost-after-bytes', 'lost-after-bytes', 'ok']);
    await expect(putToBucket(ticket, body)).rejects.toBeInstanceOf(DirectError);
    expect(sent.length).toBe(2);
  });

  it('no byte ever moved: the bucket refuses this origin, old road', async () => {
    fakeXhr(['lost', 'lost']);
    await expect(putToBucket(ticket, body)).rejects.toBeInstanceOf(DirectUnavailable);
  });

  it('a bucket status is not repeated', async () => {
    const sent = fakeXhr([403]);
    await expect(putToBucket(ticket, body)).rejects.toMatchObject({ status: 403 });
    expect(sent.length).toBe(1);
  });
});

describe('presign', () => {
  it('a missing route closes the direct road', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    await expect(presign('library', { name: 'a', type: '', size: 1 })).rejects.toBeInstanceOf(
      DirectUnavailable,
    );
  });

  it('an answer with no address closes it too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ media: {} })),
    );
    await expect(presign('content', { name: 'a', type: '', size: 1 })).rejects.toBeInstanceOf(
      DirectUnavailable,
    );
  });

  it('a refusal stays a refusal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'too big' }, { status: 413 })),
    );
    await expect(presign('library', { name: 'a', type: '', size: 1 })).rejects.toMatchObject({
      status: 413,
      message: 'too big',
    });
  });
});

describe('data urls', () => {
  it('round-trips base64 bytes', async () => {
    const blob = dataUrlBlob('data:image/png;base64,AAEC/w==');
    expect(blob?.type).toBe('image/png');
    expect(await blobBase64(blob!)).toBe('AAEC/w==');
    expect(dataUrlBlob('nope')).toBeNull();
  });
});
