import {
  ColourwayPaletteEditor,
  type PaletteValue,
} from 'components/managers/tech-card/components/colourway-palette';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useFormContext } from 'react-hook-form';
import { Text } from 'ui';

import type { ProductFormData } from '../utility/schema';

// A colourway is its own name (+ translations per storefront language) and a palette of 1…8
// colours (the first one main; each a pantone code or a label, hex for preview). The dictionary
// family is not asked and not sent: the server files the colourway under the family nearest to
// the main colour and keeps it across ordinary saves. One editor for the studio window, the AI
// proposal and this form.
export function ColorFields({ editMode }: { editMode: boolean }) {
  const { dictionary } = useDictionary();
  const { watch, setValue, formState } = useFormContext<ProductFormData>();

  const development = watch('product.development');

  const value: PaletteValue = {
    name: development?.name ?? '',
    rows: development?.colours ?? [],
    nameI18n: development?.nameI18n ?? {},
  };
  const onChange = (next: PaletteValue) => {
    setValue(
      'product.development',
      { name: next.name, colours: next.rows, nameI18n: next.nameI18n },
      { shouldDirty: true, shouldValidate: true },
    );
  };

  const devErrors = formState.errors.product?.development;
  const devError =
    devErrors?.name?.message ?? devErrors?.colours?.message ?? devErrors?.message ?? '';

  return (
    <div className='space-y-3'>
      <ColourwayPaletteEditor
        name='product'
        value={value}
        onChange={onChange}
        languages={dictionary?.languages}
        readOnly={!editMode}
      />
      {editMode && devError && (
        <Text size='small' variant='error' className='normal-case' data-product-colour-error=''>
          {String(devError)}
        </Text>
      )}
    </div>
  );
}
