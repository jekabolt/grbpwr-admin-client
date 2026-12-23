import type { ChangeEvent, FocusEvent, KeyboardEvent } from 'react';
import { Input } from 'ui';
import type { BoardObject } from '../model/objects';
import { Screen, TAG, sectionColors, tagText } from '../objects/section';

/** Renaming in place: the tag becomes a field of the same height. */
export function SectionTitleEditor({
  item,
  save,
  close,
}: {
  item: BoardObject;
  save: (text: string) => void;
  close: () => void;
}) {
  const { stroke } = sectionColors(item);
  return (
    <Screen item={item}>
      <Input
        autoFocus
        name='section-title'
        aria-label='Section name'
        defaultValue={item.text}
        onFocus={(e: FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
        className={`${TAG} min-h-0 w-48 border-0 p-0 px-1.5`}
        style={{ background: stroke, color: tagText(stroke) }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
        onBlur={(e: ChangeEvent<HTMLInputElement>) => {
          const text = e.target.value.trim() || 'Section';
          if (text !== item.text) save(text);
          close();
        }}
      />
    </Screen>
  );
}
