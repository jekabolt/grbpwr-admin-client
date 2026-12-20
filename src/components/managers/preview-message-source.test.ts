import type { RefObject } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useArchivePreview } from './archive/components/use-archive-preview';
import { useHeroPreview } from './hero/components/useHeroPreview';

vi.mock('react', () => ({
  useCallback: <T>(callback: T) => callback,
  useEffect: (effect: () => void | (() => void)) => {
    effect();
  },
  useRef: <T>(value: T) => ({ current: value }),
}));

type MessageListener = (event: MessageEvent) => void;

describe('preview message source', () => {
  let listener: MessageListener;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      addEventListener: vi.fn((type: string, handler: MessageListener) => {
        if (type === 'message') listener = handler;
      }),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('useHeroPreview refuses the right origin from another window', () => {
    const previewWindow = { postMessage: vi.fn() } as unknown as Window;
    const iframeRef = {
      current: { contentWindow: previewWindow },
    } as unknown as RefObject<HTMLIFrameElement | null>;
    const onBlockClick = vi.fn();
    useHeroPreview({
      iframeRef,
      hero: {} as Parameters<typeof useHeroPreview>[0]['hero'],
      storefrontOrigin: 'https://shop.example.com',
      onBlockClick,
    });

    listener({
      origin: 'https://shop.example.com',
      source: {} as Window,
      data: { type: 'hero-block-click', index: 2 },
    } as MessageEvent);
    expect(onBlockClick).not.toHaveBeenCalled();

    listener({
      origin: 'https://shop.example.com',
      source: previewWindow,
      data: { type: 'hero-block-click', index: 2 },
    } as MessageEvent);
    expect(onBlockClick).toHaveBeenCalledWith(2);
  });

  it('useArchivePreview refuses the right origin from another window', () => {
    const previewWindow = { postMessage: vi.fn() } as unknown as Window;
    const iframeRef = {
      current: { contentWindow: previewWindow },
    } as unknown as RefObject<HTMLIFrameElement | null>;
    const onBlockClick = vi.fn();
    useArchivePreview({
      iframeRef,
      archive: {} as Parameters<typeof useArchivePreview>[0]['archive'],
      storefrontOrigin: 'https://shop.example.com',
      onBlockClick,
    });

    listener({
      origin: 'https://shop.example.com',
      source: {} as Window,
      data: { type: 'archive-block-click', index: 3 },
    } as MessageEvent);
    expect(onBlockClick).not.toHaveBeenCalled();

    listener({
      origin: 'https://shop.example.com',
      source: previewWindow,
      data: { type: 'archive-block-click', index: 3 },
    } as MessageEvent);
    expect(onBlockClick).toHaveBeenCalledWith(3);
  });
});
