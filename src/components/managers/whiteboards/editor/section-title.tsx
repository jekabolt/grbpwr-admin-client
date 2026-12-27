import { useRef, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react';
import { Input } from 'ui';
import type { BoardObject } from '../model/objects';
import { worldToScreen, type Camera } from '../model/camera';

/** Keep the field in screen coordinates even when the section is tiny or partly offscreen. */
export function SectionTitleEditor({
  item,
  camera,
  save,
  close,
}: {
  item: BoardObject;
  camera: Camera;
  save: (text: string) => void;
  close: () => void;
}) {
  const { x, y } = worldToScreen(camera, item);
  const above = !item.sectionId && camera.zoom >= 1 / 3;
  const cancelled = useRef(false);
  return (
    <Input
      autoFocus
      name='section-title'
      aria-label='Section name'
      defaultValue={item.text}
      onFocus={(e: FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
      className='absolute z-10 w-56 max-w-[calc(100%-1rem)]'
      enterKeyHint='done'
      style={{
        left: `clamp(8px, ${x}px, calc(100% - 14rem - 8px))`,
        top: `clamp(4.5rem, ${above ? y - 52 : y + 8}px, calc(100% - 10rem))`,
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.preventDefault();
        cancelled.current = e.key === 'Escape';
        e.currentTarget.blur();
      }}
      onBlur={(e: ChangeEvent<HTMLInputElement>) => {
        const text = e.target.value.trim() || 'Section';
        if (!cancelled.current && text !== item.text) save(text);
        close();
      }}
    />
  );
}
