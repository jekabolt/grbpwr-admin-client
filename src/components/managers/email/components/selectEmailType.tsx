import {
  EmailBlockType,
  EMAIL_BLOCK_TYPE_DESCRIPTIONS,
  EMAIL_BLOCK_TYPE_GROUPS,
  emailBlockTypes,
} from 'constants/email-campaign';
import { BlockTypePicker, type BlockPickerProps } from 'components/shared/block-type-picker';
import React, { FC } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { makeEmptyBlock } from './schema';

interface SelectEmailTypeProps extends BlockPickerProps {
  /** useFieldArray append for the target block list (top-level body or a column). */
  append: (value: ReturnType<typeof makeEmptyBlock>) => void;
  /** Optional ref map used to scroll a newly-added top-level block into view. */
  entityRefs?: React.MutableRefObject<{ [uid: string]: HTMLDivElement | null }>;
  /** Called with the new block's uid after it is added (open its editor / close the menu). */
  onAdded?: (uid: string) => void;
  /** Block types to hide (e.g. TWO_COLUMN inside a column picker to bar nesting). */
  excludeTypes?: EmailBlockType[];
}

const options = emailBlockTypes.map((type) => ({
  ...type,
  description: EMAIL_BLOCK_TYPE_DESCRIPTIONS[type.value],
}));
export const SelectEmailType: FC<SelectEmailTypeProps> = ({
  append,
  entityRefs,
  onAdded,
  excludeTypes = [],
  ...dialog
}) => {
  const addBlock = (type: EmailBlockType) => {
    const uid = uuidv4();
    append(makeEmptyBlock(type, uid));
    onAdded?.(uid);
    if (entityRefs)
      requestAnimationFrame(() => entityRefs.current[uid]?.scrollIntoView({ block: 'nearest' }));
  };
  return (
    <BlockTypePicker
      {...dialog}
      groups={EMAIL_BLOCK_TYPE_GROUPS}
      options={options.filter((type) => !excludeTypes.includes(type.value))}
      onAdd={addBlock}
    />
  );
};
