import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { translateFields } = vi.hoisted(() => ({ translateFields: vi.fn() }));
vi.mock('api/api', () => ({ adminService: { TranslateFields: translateFields } }));

import {
  requestTranslations,
  rpcTranslateContext,
  translateViaRpc,
  translationsFromRpc,
} from './translate-transport';

const body = {
  source: { langName: 'English', fields: { f0: 'sleeve' } },
  targets: [{ code: 'fr', langName: 'French' }],
  constraints: {},
  context: 'techpack' as const,
};

function jsonResponse(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('translationsFromRpc', () => {
  it('reads one level deeper: translations[code].fields', () => {
    expect(
      translationsFromRpc({
        translations: {
          fr: { fields: { f0: 'manche', f1: 'col' } },
          de: { fields: { f0: 'Ärmel' } },
        },
      }),
    ).toEqual({ fr: { f0: 'manche', f1: 'col' }, de: { f0: 'Ärmel' } });
  });

  it('drops a language without fields and survives an empty answer', () => {
    expect(translationsFromRpc({ translations: { fr: { fields: undefined } } })).toEqual({});
    expect(translationsFromRpc({ translations: undefined })).toEqual({});
    expect(translationsFromRpc(undefined)).toEqual({});
  });
});

describe('requestTranslations', () => {
  const fetchMock = vi.fn();
  const store = new Map<string, string>();
  beforeEach(() => {
    fetchMock.mockReset();
    translateFields.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('variable unset → the legacy /api/translate with the body as is and the session token', async () => {
    vi.stubEnv('VITE_TRANSLATE_RPC', '');
    store.set('authToken', 'tok');
    expect(translateViaRpc()).toBe(false);
    fetchMock.mockResolvedValue(jsonResponse(200, { translations: { fr: { f0: 'manche' } } }));

    const out = await requestTranslations(body, (s) => `translate ${s}`);

    expect(out).toEqual({ fr: { f0: 'manche' } });
    expect(translateFields).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/translate');
    expect(init).toEqual({
      method: 'POST',
      // The Vercel function refuses (401) a call without a live admin session.
      headers: { 'Content-Type': 'application/json', 'Grpc-Metadata-Authorization': 'Bearer tok' },
      body: JSON.stringify(body),
    });
  });

  it('variable unset → the legacy error text', async () => {
    vi.stubEnv('VITE_TRANSLATE_RPC', '');
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    await expect(requestTranslations(body, (s) => `translate ${s}`)).rejects.toThrow(
      'translate 500',
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(429, { error: 'busy' }));
    await expect(requestTranslations(body, (s) => `translate ${s}`)).rejects.toThrow('busy');
  });

  it("'1' → the RPC with the tech pack context, answer mapped from .fields", async () => {
    vi.stubEnv('VITE_TRANSLATE_RPC', '1');
    translateFields.mockResolvedValue({ translations: { fr: { fields: { f0: 'manche' } } } });

    const out = await requestTranslations(body, (s) => `translate ${s}`);

    expect(out).toEqual({ fr: { f0: 'manche' } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(translateFields).toHaveBeenCalledWith({
      source: body.source,
      targets: body.targets,
      constraints: body.constraints,
      context: 'TRANSLATE_CONTEXT_TECHPACK',
    });
  });

  it("'1' without a context → the RPC leaves it out (shop copy)", async () => {
    vi.stubEnv('VITE_TRANSLATE_RPC', '1');
    translateFields.mockResolvedValue({ translations: {} });
    await requestTranslations({ ...body, context: undefined }, (s) => `translate ${s}`);

    expect(translateFields).toHaveBeenCalledWith({
      source: body.source,
      targets: body.targets,
      constraints: body.constraints,
      context: undefined,
    });
  });
});

describe('rpcTranslateContext', () => {
  it("maps 'techpack' to TECHPACK and nothing to nothing", () => {
    expect(rpcTranslateContext('techpack')).toBe('TRANSLATE_CONTEXT_TECHPACK');
    expect(rpcTranslateContext(undefined)).toBeUndefined();
  });
});
