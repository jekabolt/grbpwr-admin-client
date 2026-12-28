import { UseFormReturn, useWatch } from 'react-hook-form';
import { Button, Text, Form, CheckboxField, InputField } from 'ui';
import { emptyPromoDraft, type PromoDraftSchema } from './schema';
import { useExistingPromoCodes } from './usePromoQuery';

type Props = {
  form: UseFormReturn<PromoDraftSchema>;
  onSubmit: (data: PromoDraftSchema) => void;
  onCancel: () => void;
};

// H5: random, readable-enough candidate code (base36 avoids ambiguous-looking
// separators); collision is astronomically unlikely but still checked live below.
function generatePromoCode(): string {
  return `PROMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export function PromoCreateRow({ form, onSubmit, onCancel }: Props) {
  const code = useWatch({ control: form.control, name: 'code' });
  const { data: existingCodes } = useExistingPromoCodes();
  const normalizedCode = code?.trim().toUpperCase();
  const isDuplicate = !!normalizedCode && !!existingCodes?.has(normalizedCode);

  return (
    <Form {...form}>
      <tr className='bg-bgColor max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:p-2 max-md:[&>td]:min-w-0 max-md:[&>td]:border-0 max-md:[&>td]:px-0 max-md:[&_input]:border-solid max-md:[&_input]:border-borderColor max-md:[&_input]:border max-md:[&>td]:[overflow-wrap:anywhere]'>
        {/* H18: "Allowed" used to render as a checkbox here but was always
            disabled+hardcoded true on submit regardless of what it showed — a
            new code is always created allowed, so this is a static label, not a
            dead control pretending to be live. */}
        <td className='max-md:hidden border border-r border-borderColor px-0'>
          <div className='flex justify-center'>
            <Text variant='inactive' size='small'>
              new
            </Text>
          </div>
        </td>
        <td className='max-md:col-span-2 border border-r border-borderColor text-center px-2'>
          <Text variant='label' size='micro' className='text-left uppercase md:hidden'>
            code
          </Text>
          <div className='flex items-center gap-1 max-md:[&>div]:min-w-0 max-md:[&>div]:flex-1'>
            <InputField
              name='code'
              label='Code'
              srLabel
              placeholder='promo code'
              className='w-full text-center md:border-none'
            />
            {/* H5: was a bare hand-typed input with no generate action and no
                uniqueness feedback before submit. */}
            <Button
              type='button'
              size='lg'
              variant='main'
              className='shrink-0 whitespace-nowrap px-1.5'
              onClick={() =>
                form.setValue('code', generatePromoCode(), {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              generate
            </Button>
          </div>
          {isDuplicate && (
            <Text variant='error' size='small'>
              code already exists
            </Text>
          )}
        </td>
        <td className='border border-r border-borderColor px-2'>
          <Text variant='label' size='micro' className='uppercase md:hidden'>
            start
          </Text>
          <InputField
            name='start'
            type='date'
            label='Start'
            srLabel
            className='w-full text-center md:border-none'
          />
        </td>
        <td className='border border-r border-borderColor px-2'>
          <Text variant='label' size='micro' className='uppercase md:hidden'>
            expiration
          </Text>
          <InputField
            name='expiration'
            type='date'
            label='Expiration'
            srLabel
            className='w-full text-center md:border-none'
          />
        </td>
        <td className='max-md:col-span-2 border border-r border-borderColor px-2'>
          <Text variant='label' size='micro' className='uppercase md:hidden'>
            discount
          </Text>
          <div className='flex items-center justify-center gap-1 max-md:[&>div]:min-w-0 max-md:[&>div]:flex-1'>
            <InputField
              name='discount'
              type='number'
              label='discount'
              srLabel
              min={0}
              max={100}
              className='w-full text-center md:border-none'
            />
            <span>%</span>
          </div>
        </td>
        <td
          className='border border-r border-borderColor px-0 max-md:flex max-md:items-center max-md:justify-between max-md:gap-1'
          title='Free shipping: the order ships at no cost to the customer when this code is applied.'
        >
          <Text variant='label' size='micro' className='uppercase md:hidden'>
            free shipping
          </Text>
          <div className='flex justify-center'>
            <CheckboxField name='freeShipping' />
          </div>
        </td>
        <td
          className='border border-r border-borderColor px-0 max-md:flex max-md:items-center max-md:justify-between max-md:gap-1'
          title="Voucher: marks the code as a voucher — it's labeled 'voucher' on the order and invoice instead of a standard promo code."
        >
          <Text variant='label' size='micro' className='uppercase md:hidden'>
            voucher
          </Text>
          <div className='flex justify-center'>
            <CheckboxField name='voucher' />
          </div>
        </td>
        <td className='max-md:col-span-2 border border-r border-borderColor' colSpan={2}>
          <div className='flex justify-center gap-1'>
            <Button
              size='lg'
              variant='secondary'
              className='w-full'
              onClick={() => {
                onCancel();
                form.reset(emptyPromoDraft);
              }}
            >
              CANCEL
            </Button>
            <Button
              size='lg'
              variant='main'
              className='w-full'
              onClick={form.handleSubmit(onSubmit)}
            >
              SAVE
            </Button>
          </div>
        </td>
      </tr>
    </Form>
  );
}
