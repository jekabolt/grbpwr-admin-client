import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  loadMakeHumanOpenReferenceBasisV1,
  MAKEHUMAN_OPEN_REFERENCE_BASIS_METADATA_V1,
} from './measurement-open-reference-display-v1';

it('rejects a mismatched model on HTTP and retries with the original file', async () => {
  const bytes = Uint8Array.from(
    readFileSync(MAKEHUMAN_OPEN_REFERENCE_BASIS_METADATA_V1.male.assetPath),
  );
  const damaged = bytes.slice();
  damaged[damaged.length - 1] ^= 1;
  const fetchBasis = vi
    .fn()
    .mockResolvedValueOnce(new Response(damaged))
    .mockResolvedValueOnce(new Response(bytes));
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  vi.stubGlobal('fetch', fetchBasis);
  try {
    await expect(loadMakeHumanOpenReferenceBasisV1('male')).rejects.toThrow(
      'SHA-256 authentication failed',
    );
    const model = await loadMakeHumanOpenReferenceBasisV1('male');
    expect(model.kind).toBe('male');
    expect(model.positionsSourceUnits.length).toBeGreaterThan(0);
    expect(fetchBasis).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
