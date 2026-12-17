import { useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { MAX_IMAGE_BYTES } from 'components/managers/media/utils/useUploadMedia';
import { useSnackBarStore } from 'lib/stores/store';
import { useCallback } from 'react';
import { create } from 'zustand';
import { invalidateLibrary } from './useLibraryMutations';

/**
 * ═══ ПОВОРОТ НА МЕСТЕ, БЕЗ ОЖИДАНИЯ (owner, 05.12) ═══════════════════════════════════════════════
 *
 * Повёрнутый снимок встаёт на место старого (`ReplaceMediaPicture`: тот же id, та же папка, имя,
 * цвет и теги), а не ложится копией. Ждать сервер не нужно: просмотрщик закрывается сразу, плитка
 * показывает запечённую картинку с полосой загрузки, пока сервер не ответит; потом список
 * перечитывается и плитка берёт серверную картинку. Отказ — плитка возвращается к старой, тост.
 *
 * Состояние вне компонентов: просмотрщик страницы библиотеки живёт рядом с сеткой, а не в ней,
 * и закрывается раньше, чем приходит ответ.
 */
interface PendingPictures {
  /** media id → the baked data URL shown on its tile until the server answers. */
  pending: Record<number, string>;
}

const usePendingStore = create<PendingPictures>(() => ({ pending: {} }));

const setPending = (id: number, dataUrl: string | null) =>
  usePendingStore.setState((s) => {
    const next = { ...s.pending };
    if (dataUrl) next[id] = dataUrl;
    else delete next[id];
    return { pending: next };
  });

/** The baked picture standing in for this media while its replacement uploads. */
export function usePendingPicture(mediaId?: number): string | undefined {
  return usePendingStore((s) => (mediaId ? s.pending[mediaId] : undefined));
}

/** Every pending picture, for a viewer list that should open on the turned one. */
export function usePendingPictures(): Record<number, string> {
  return usePendingStore((s) => s.pending);
}

function dataUrlBytes(dataUrl: string): number {
  return Math.floor(((dataUrl.split('base64,')[1] ?? '').length * 3) / 4);
}

/** Resolves once the browser has the new thumbnail, so the swap does not flash the blur. */
function preload(src?: string): Promise<void> {
  if (!src) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

/** One media at a time: a second turn starts from the first one's bytes, so it must land after it. */
const chains = new Map<number, Promise<void>>();

export function useReplacePicture() {
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();

  return useCallback(
    (mediaId: number, dataUrl: string) => {
      if (dataUrlBytes(dataUrl) > MAX_IMAGE_BYTES) {
        showMessage('Image rejected — it must be no larger than ≈28 MB.', 'error');
        return;
      }
      setPending(mediaId, dataUrl);
      const run = (chains.get(mediaId) ?? Promise.resolve()).then(async () => {
        try {
          const res = await adminService.ReplaceMediaPicture({ mediaId, rawB64Image: dataUrl });
          await preload(res.media?.media?.thumbnail?.mediaUrl);
          await invalidateLibrary(qc);
          // Cards, fittings and models that show this id read it again when they open.
          void qc.invalidateQueries({ refetchType: 'none' });
        } catch (e) {
          showMessage(e instanceof Error ? e.message : 'could not save the picture', 'error');
        } finally {
          if (usePendingStore.getState().pending[mediaId] === dataUrl) setPending(mediaId, null);
        }
      });
      chains.set(mediaId, run);
      void run.finally(() => {
        if (chains.get(mediaId) === run) chains.delete(mediaId);
      });
    },
    [qc, showMessage],
  );
}

/** A viewer list that opens a turned photo on its baked bytes while the upload runs. */
export function withPendingPictures<
  T extends { src: string; thumbnail?: string; meta?: { id?: number } },
>(items: T[], pending: Record<number, string>): T[] {
  return items.map((item) => {
    const baked = item.meta?.id ? pending[item.meta.id] : undefined;
    return baked ? { ...item, src: baked, thumbnail: baked } : item;
  });
}
