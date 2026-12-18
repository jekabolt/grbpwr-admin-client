import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { tasksKeys } from './useTasks';

/**
 * ЖИВАЯ ДОСКА. Глобально `refetchOnWindowFocus: false` (`src/index.tsx`), и открытая доска
 * показывала то, что было при открытии: чужой перенос карточки доходил только после перезагрузки.
 *
 * Здесь — свой таймер и свой фокус, а не `refetchInterval` у запроса: перечитывание обязано
 * ПРОПУСКАТЬ такт, пока человек что-то держит, а у React Query нет надёжного способа сказать
 * «не сейчас, но потом снова». Пропускаем, когда:
 *  - карточку тащат или она ещё садится на место (`holdLiveBoard` из доски);
 *  - летит любая запись задач — ответ чтения, начатого до неё, откатил бы оптимистичный перенос;
 *  - фокус в поле ввода — правку в процессе не трогаем;
 *  - вкладка скрыта — при возврате всё равно перечитаем по фокусу.
 *
 * Перечитываются только активные списки задач (доска, счётчики рельса, «моя работа») —
 * `refetchQueries` с `type: 'active'` не трогает списки, которых нет на экране.
 */
const LIVE_EVERY_MS = 45_000;
// Фокус и `visibilitychange` приходят парой; второе событие не должно слать второе чтение.
const FOCUS_GAP_MS = 5_000;

let holds = 0;

/** Пока держатель жив, доска не перечитывается. Возвращает отпускание. */
export function holdLiveBoard(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

/** Держит перечитывание, пока `active`. */
export function useHoldLiveBoard(active: boolean) {
  useEffect(() => (active ? holdLiveBoard() : undefined), [active]);
}

function editing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes(type);
}

export function useLiveBoard(enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return undefined;
    let last = Date.now();

    const refresh = () => {
      if (document.hidden || holds > 0 || editing()) return;
      if (qc.isMutating() > 0) return;
      last = Date.now();
      void qc.refetchQueries({ queryKey: [...tasksKeys.all, 'list'], type: 'active' });
    };
    const onFocus = () => {
      if (Date.now() - last < FOCUS_GAP_MS) return;
      refresh();
    };
    const onVisible = () => {
      if (!document.hidden) onFocus();
    };

    const timer = window.setInterval(refresh, LIVE_EVERY_MS);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [qc, enabled]);
}
