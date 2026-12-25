import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isTrustedFileUrl } from './trusted-file-url';

describe('trusted file URL', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SERVER_URL', 'https://api.beta.lekalo.studio');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(['', '/', '/backend'])('uses HTTPS page origin for API base %s', (base) => {
    vi.stubEnv('VITE_SERVER_URL', base);
    vi.stubGlobal('location', new URL('https://workspace.example/path'));
    expect(isTrustedFileUrl('https://workspace.example/api/p/file')).toBe(true);
    expect(isTrustedFileUrl('https://other.example/api/p/file')).toBe(false);
  });

  it.each([
    'https://files.grbpwr.com/a.pdf',
    'https://grbpwr.fra1.digitaloceanspaces.com/a.pdf',
    'https://api.beta.lekalo.studio/api/p/token',
  ])('accepts a trusted HTTPS host: %s', (url) => {
    expect(isTrustedFileUrl(url)).toBe(true);
  });

  it.each([
    'https://files.grbpwr.com.evil.tld/a.pdf',
    'https://user@files.grbpwr.com/a.pdf',
    'https://@files.grbpwr.com/a.pdf',
    'http://files.grbpwr.com/a.pdf',
    'data:application/pdf;base64,JVBERg==',
    'blob:https://files.grbpwr.com/id',
    'javascript:alert(1)',
  ])('rejects an untrusted URL: %s', (url) => {
    expect(isTrustedFileUrl(url)).toBe(false);
  });
});
