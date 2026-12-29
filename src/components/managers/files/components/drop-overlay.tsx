import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  hasDraggedFiles,
  pickDroppedFiles,
  resolveFileDrop,
  slotById,
  type ScreenFileDrop,
  useFileDropTargets,
  useScreenFileDrop,
} from 'lib/file-drop';
import { useSnackBarStore } from 'lib/stores/store';
import { Text } from 'ui';
import { MAX_UPLOAD_BYTES } from '../api/filesService';
import { describeDropTarget, swallowsDrag } from '../upload/drop';
import { plural } from '../upload/text';
import { formatBytes } from '../utils/format';

/**
 * БРОСОК ПРИНИМАЕТ ВСЁ ОКНО — НА ЛЮБОМ ЭКРАНЕ.
 *
 * Слой смонтирован один раз в layout, а экраны лишь называют, что они принимают
 * (`lib/file-drop`): кнопку «прикрепить» экрана (`useScreenFileDrop`) и слоты со своим броском
 * (`useFileDropSlot`). Заглушка одна и всегда на весь вьюпорт; на экране, где прикреплять
 * некуда, её нет.
 *
 * Целиться некуда и не надо: пока приёмником была рамка, промах означал, что браузер УХОДИТ ПО
 * ССЫЛКЕ на брошенный файл. Поэтому `dragover`/`drop` гасятся на окне ВСЕГДА, даже где принять
 * нечем: отказаться можно словами, а увести человека со страницы — нельзя. Единственное
 * исключение — простой текст, летящий в поле ввода (`upload/drop.ts`).
 *
 * НЕ МИГАЕТ. Вход и уход считаются слушателями окна в фазе ПЕРЕХВАТА: `dragenter` приходит на
 * каждый элемент под курсором, и слот, глотающий свои события (`stopPropagation`), в фазе
 * всплытия съел бы половину счёта — заглушка снималась бы на каждой рамке. Сама заглушка —
 * `pointer-events-none`: элемент под курсором ловил бы вход и уход на самом себе.
 *
 * Слот под курсором обводится и называется: бросок на него идёт в него (его собственный
 * обработчик), мимо — в кнопку экрана.
 */
type Hover = { label: string; rect: DOMRect } | null;

export function FileDropLayer() {
  const targets = useFileDropTargets();
  const [dragging, setDragging] = useState(false);
  const [count, setCount] = useState(0);
  const [hover, setHover] = useState<Hover>(null);
  const depth = useRef(0);
  const hoverEl = useRef<Element | null>(null);

  useEffect(() => {
    const reset = () => {
      depth.current = 0;
      hoverEl.current = null;
      setDragging(false);
      setCount(0);
      setHover(null);
    };

    const onEnter = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      depth.current += 1;
      // До отпускания `files` пуст, а `items` уже перечислены — число отсюда и остаётся оценкой.
      setCount(Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === 'file').length);
      setDragging(true);
    };
    // Уход НЕ проверяет типы: пустой `types` на `dragleave` залип бы счётчик на весь сеанс.
    // Лишний декремент безопасен — он зажат нулём.
    const onLeave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) reset();
    };
    const onOverCapture = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      const slot = e.target instanceof Element ? e.target.closest('[data-file-drop]') : null;
      if (slot === hoverEl.current) return;
      hoverEl.current = slot;
      setHover(
        slot
          ? { label: slot.getAttribute('data-file-drop') || '', rect: slot.getBoundingClientRect() }
          : null,
      );
    };
    // Всплытие: сюда доходит то, что не принял слот (он гасит своё сам и останавливает событие).
    const onOver = (e: DragEvent) => {
      // Местный приёмник (ряд, плитка) уже ответил сам — его ответ и остаётся.
      if (e.defaultPrevented) return;
      if (!swallowsDrag(describeDropTarget(e.target), e.dataTransfer?.types)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect =
          hasDraggedFiles(e.dataTransfer) && resolveFileDrop() ? 'copy' : 'none';
      }
    };
    const onDrop = (e: DragEvent) => {
      // Бросок уже принят местным приёмником, который не остановил всплытие: второй раз не берём.
      if (e.defaultPrevented) return;
      // Тем же предикатом, что и `dragover`: погашенный `dragover` при отпущенном `drop` — это и
      // есть уход по адресу.
      const swallow = swallowsDrag(describeDropTarget(e.target), e.dataTransfer?.types);
      if (swallow) e.preventDefault();
      if (!swallow || !hasDraggedFiles(e.dataTransfer) || !e.dataTransfer) return;

      const say = useSnackBarStore.getState().showMessage;
      const hit = e.target instanceof Element ? e.target.closest('[data-file-drop-id]') : null;
      const slot = slotById(hit?.getAttribute('data-file-drop-id') ?? null);
      const to = resolveFileDrop();
      if (!slot && !to) return;
      if (!slot && to?.kind === 'slots') {
        say('drop onto a slot', 'error');
        return;
      }
      if (!slot && to?.kind === 'screen' && to.target.onDataTransfer) {
        to.target.onDataTransfer(e.dataTransfer);
        return;
      }
      const { files, folders } = pickDroppedFiles(e.dataTransfer);
      // ПАПКА — НЕ ФАЙЛ: в `files` она лежит пустым File и уходила бы строкой-призраком.
      if (folders.length) say(`folder skipped: ${folders.join(', ')}`, 'error');
      if (!files.length) return;
      if (slot) {
        slot.onFiles(files);
        return;
      }
      if (!to || to.kind === 'slots') return;
      if (to.kind === 'slot') {
        to.target.onFiles(files);
        return;
      }
      // Каждый файл — верхнему приёмнику, который его берёт (dxf — импорту, csv — таблице).
      const chain: ScreenFileDrop[] = [to.target, ...to.others];
      const routed = new Map<ScreenFileDrop, File[]>();
      const refused: string[] = [];
      files.forEach((file) => {
        const t = chain.find((c) => !c.accepts || c.accepts(file));
        if (!t) refused.push(file.name);
        else routed.set(t, [...(routed.get(t) ?? []), file]);
      });
      if (refused.length) say(`not taken here: ${refused.join(', ')}`, 'error');
      routed.forEach((list, t) => t.onFiles(list));
    };

    window.addEventListener('dragenter', onEnter, true);
    window.addEventListener('dragleave', onLeave, true);
    window.addEventListener('dragover', onOverCapture, true);
    // Сброс — в перехвате: слот, принявший бросок, остановит всплытие, и заглушка бы залипла.
    window.addEventListener('drop', reset, true);
    window.addEventListener('dragend', reset, true);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter, true);
      window.removeEventListener('dragleave', onLeave, true);
      window.removeEventListener('dragover', onOverCapture, true);
      window.removeEventListener('drop', reset, true);
      window.removeEventListener('dragend', reset, true);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  void targets; // re-render on register/unregister: the label below reads the live registry
  const to = dragging ? resolveFileDrop() : null;
  if (!to) return null;

  const files = count ? `${count} ${plural(count, 'file')}` : 'files';
  const where = hover
    ? hover.label
    : to.kind === 'slots'
      ? 'drop onto a slot'
      : to.kind === 'screen'
        ? [to.target, ...to.others]
            .map((t) => t.label)
            .filter(Boolean)
            .join(' · ')
        : to.target.label;
  const lines = !hover && to.kind === 'screen' ? to.target.lines ?? [] : [];

  return createPortal(
    <div
      aria-hidden
      className='pointer-events-none fixed inset-0 z-[var(--z-toast)] flex items-center justify-center bg-dropScrim'
    >
      <div className='absolute inset-2 border-2 border-bgColor' />
      {hover && (
        <div
          className='absolute border-2 border-bgColor'
          style={{
            left: hover.rect.left,
            top: hover.rect.top,
            width: hover.rect.width,
            height: hover.rect.height,
          }}
        />
      )}
      <div className='relative flex flex-col items-center gap-1 px-4 text-center text-bgColor'>
        <Text size='stat' component='p' variant='uppercase' tracking='section'>
          let go — {files}
        </Text>
        {where && (
          <Text size='micro' component='p'>
            {where}
          </Text>
        )}
        {lines.map((line) => (
          <Text key={line} size='micro' component='p'>
            {line}
          </Text>
        ))}
        {(to.kind !== 'screen' || to.target.uploads !== false) && (
          <Text size='micro' component='p' className='opacity-75'>
            up to {formatBytes(MAX_UPLOAD_BYTES)} per file
          </Text>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Приёмник раздела файлов: кнопка «загрузить» этого экрана. Темы пачки не спрашиваются — пачка
 * наследует ВСЕ выбранные чипы холста, и заглушка называет их ДО отпускания.
 */
export function FilesDropOverlay({
  enabled,
  topicLabels,
  landingNote,
  onFiles,
}: {
  enabled: boolean;
  /** Что унаследует пачка: имена выбранных чипов холста. Пусто — «unsorted». */
  topicLabels: string[];
  /**
   * Что НЕ унаследует пачка: загрузка ставит темы и не ставит роль, поэтому в проекте пачка
   * ложится в приёмную кучу. Умолчать — дать увидеть, как файл «загрузился» и исчез из выдачи.
   */
  landingNote?: string;
  onFiles: (files: File[]) => void;
}) {
  useScreenFileDrop({
    enabled,
    onFiles,
    label: topicLabels.length ? `topics: ${topicLabels.join(', ')}` : 'unsorted',
    lines: landingNote ? [landingNote] : [],
  });
  return null;
}
