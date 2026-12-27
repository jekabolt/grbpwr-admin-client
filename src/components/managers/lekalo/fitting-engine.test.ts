import { describe, expect, it, vi } from 'vitest';

import { requestedFittingEngine, resolveFittingEngine } from './fitting-engine';

describe('fitting engine selection', () => {
  it('uses gpu unless the URL explicitly selects another supported browser engine', () => {
    expect(requestedFittingEngine('')).toBe('gpu');
    expect(requestedFittingEngine('?solver=unknown')).toBe('gpu');
    expect(requestedFittingEngine('?solver=seamstress')).toBe('gpu');
    expect(requestedFittingEngine('?solver=fashioncraft')).toBe('fashioncraft');
    expect(requestedFittingEngine('?solver=browser')).toBe('browser');
    expect(requestedFittingEngine('?solver=gpu')).toBe('gpu');
  });

  it('falls back when WebGPU or its adapter is unavailable', async () => {
    await expect(resolveFittingEngine('gpu', undefined)).resolves.toBe('fashioncraft');
    const missing = { requestAdapter: vi.fn().mockResolvedValue(null) } as unknown as GPU;
    await expect(resolveFittingEngine('gpu', missing)).resolves.toBe('fashioncraft');
    const failed = {
      requestAdapter: vi.fn().mockRejectedValue(new Error('blocked')),
    } as unknown as GPU;
    await expect(resolveFittingEngine('gpu', failed)).resolves.toBe('fashioncraft');
  });

  it('keeps an available gpu and does not probe explicit engines', async () => {
    const available = { requestAdapter: vi.fn().mockResolvedValue({}) } as unknown as GPU;
    await expect(resolveFittingEngine('gpu', available)).resolves.toBe('gpu');
    const unused = { requestAdapter: vi.fn() } as unknown as GPU;
    await expect(resolveFittingEngine('browser', unused)).resolves.toBe('browser');
    expect(unused.requestAdapter).not.toHaveBeenCalled();
  });
});
