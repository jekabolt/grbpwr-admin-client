import { afterEach, expect, it, vi } from 'vitest';
import { avatarImageUrl } from './avatar-url';

const gateway = 'https://api.example.test';
const path = '/api/auth/avatar/' + 'a'.repeat(64);

afterEach(() => {
  vi.unstubAllEnvs();
});

it('uses the same API proxy for the public PNG only', () => {
  vi.stubEnv('VITE_API_BASE_URL', gateway + '/');
  vi.stubEnv('VITE_SERVER_URL', '');
  expect(avatarImageUrl(gateway + path)).toBe(path);
  for (const src of [
    path,
    gateway + path + '?version=1',
    gateway + '/api/auth/profile',
    gateway + '.other.test' + path,
    'https://example.test' + path,
    gateway + path + '/next',
    'data:image/png;base64,abc',
  ]) {
    expect(avatarImageUrl(src)).toBe(src);
  }
});

it('leaves direct gateway builds and unconfigured clients unchanged', () => {
  vi.stubEnv('VITE_API_BASE_URL', gateway);
  vi.stubEnv('VITE_SERVER_URL', gateway);
  expect(avatarImageUrl(gateway + path)).toBe(gateway + path);
  vi.stubEnv('VITE_API_BASE_URL', '');
  vi.stubEnv('VITE_SERVER_URL', '');
  expect(avatarImageUrl(gateway + path)).toBe(gateway + path);
});
