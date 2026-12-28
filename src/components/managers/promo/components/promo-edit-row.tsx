import { UseFormReturn } from 'react-hook-form';
import { Button, Text, Form, CheckboxField, InputField } from 'ui';
import { type PromoDraftSchema } from './schema';

type Props = {
  form: UseFormReturn<PromoDraftSchema>;
  onSubmit: (data: PromoDraftSchema) => void;
  onCancel: () => void;
  /** Current allowed state — display-only here; toggled via the table's own column. */
  allowed: boolean;
};

/**
 * H8: inline edit for an existing promo code (discount / dates / free shipping /
 * voucher), pre-filled by the caller. Previously the only way to fix
 * a typo'd discount or extend an expiration was deleting and recreating the code
 * by hand. Submits through usePromo's submitEdit, which now calls the atomic
 * UpdatePromoCode RPC — see useUpdatePromo. That RPC looks the row up by
 * promo.code and only mutates the other fields, so the code itself is shown
 * read-only here — editing it would look up a row under the new code and find none.
 */
export function PromoEditRow({ form, onSubmit, onCancel, allowed }: Props) {
  return (
    <Form {...form}>
      <tr className='bg-bgColor max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:p-2 max-md:[&>td]:min-w-0 max-md:[&>td]:border-0 max-md:[&>td]:px-0 max-md:[&_input]:border-solid max-md:[&_input]:border-borderColor max-md:[&_input]:border max-md:[&>td]:[overflow-wrap:anywhere]'>
        <td className='border border-r border-borderColor px-0 max-md:col-span-2 max-md:justify-self-start'>
          <div className='flex justify-center'>
            <Text variant='inactive' size='small'>
              {allowed ? 'allowed' : 'disabled'}
            </Text>
          </div>
        </td>
        <td className='max-md:col-span-2 border border-r border-borderColor text-center px-2'>
          <Text variant='label' size='micro' className='text-left uppercase md:hidden'>
            code
          </Text>
          <div className='flex justify-center'>
            <Text className='min-w-0 max-md:w-full max-md:text-left max-md:font-bold' size='small'>
              {form.watch('code')}
            </Text>
          </div>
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
            <Button size='lg' variant='secondary' className='w-full' onClick={onCancel}>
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
