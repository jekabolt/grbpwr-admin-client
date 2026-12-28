import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { fileSha256Hex, sha256Hex } from './sha256';

it('identifies the same file bytes on HTTPS and LAN, including a subarray', async () => {
  const part = new Uint8Array([0, 1, 128, 255, 7]).subarray(1, 4);
  const expected = createHash('sha256').update(part).digest('hex');
  const inputs = [part, part.slice().buffer, new Blob([part])];
  for (const data of inputs) expect(await fileSha256Hex(data)).toBe(expected);
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    for (const data of inputs) expect(await fileSha256Hex(data)).toBe(expected);
    expect(await sha256Hex(part)).toBe('');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('propagates a failed read for required file identities', async () => {
  const file = new Blob(['unavailable']);
  vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new Error('file unavailable'));
  await expect(fileSha256Hex(file)).rejects.toThrow('file unavailable');
  expect(await sha256Hex(file)).toBe('');
});
