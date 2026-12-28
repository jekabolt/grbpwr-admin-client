import { useDockBottom } from 'hooks/useDockBottom';
import { zodResolver } from '@hookform/resolvers/zod';
import { adminService } from 'api/api';
import { UpdateSettingsRequest } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { failureClassOfError } from 'components/managers/tech-card/components/useTechCardAutosave';
import { notify } from 'lib/stores/store';
import { firstErrorSummary, flattenFieldErrors, revealField } from 'utils/field-errors';
import { useMemo, useRef, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import {
  Toolbar,
  Button,
  CalloutBox,
  ConfirmationModal,
  Section,
  Text,
  ToggleSwitch,
  Form,
  InputField,
  ToggleField,
  useDoneFlash,
} from 'ui';
import { TranslationField } from 'components/shared/translation/translation-field';
import { CarrierPrices } from './components/carrier-prices';
import { PaymentFeesEditor } from './components/payment-fees-editor';
import {
  defaultSettings,
  SettingsSchema,
  settingsSchema,
  transformDictionaryToSettings,
} from './utility/schema';

export function Settings() {
  const { dictionary, refetch } = useDictionary();
  const saved = useDoneFlash();
  // A refused save stands in the save bar until the next attempt.
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const { canWrite, canRead } = usePermissions();
  const saveBarRef = useRef<HTMLDivElement>(null);
  useDockBottom(saveBarRef, [canWrite(SECTION.settings)]);

  const initialValues = useMemo(
    () => (dictionary ? transformDictionaryToSettings(dictionary) : defaultSettings),
    [dictionary],
  );

  const form = useForm<SettingsSchema>({
    resolver: zodResolver(settingsSchema),
    values: initialValues,
  });

  const paymentMethods = form.watch('paymentMethods');
  const baseCurrency = dictionary?.baseCurrency || 'EUR';
  const isDirty = form.formState.isDirty;

  // "is prod" is an environment switch, not a cosmetic toggle: it moves checkout between the
  // live Stripe account and the test one (see the description rendered next to it below). Stage
  // the flip behind a confirmation instead of applying it straight from the switch, since it
  // sits in the same grid as purely cosmetic toggles and is easy to flip by accident.
  const [pendingIsProd, setPendingIsProd] = useState<boolean | null>(null);
  const confirmIsProdChange = () => {
    if (pendingIsProd !== null) {
      form.setValue('isProd', pendingIsProd, { shouldDirty: true });
    }
    setPendingIsProd(null);
  };

  const handleSave = async (data: SettingsSchema) => {
    setFormError(null);
    try {
      setIsLoading(true);
      await adminService.UpdateSettings(data as UpdateSettingsRequest);
      saved.flash();
      await refetch();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to update settings';
      if (failureClassOfError(error) === 'refused') setFormError(msg);
      else
        notify({
          sev: 'error',
          subject: 'SETTINGS',
          text: 'not saved',
          detail: msg,
          action:
            failureClassOfError(error) === 'transient'
              ? { label: 'retry', onClick: () => void handleSave(data) }
              : undefined,
        });
    } finally {
      setIsLoading(false);
    }
  };

  // Without this the Save button was simply dead on any validation failure — no toast, no scroll,
  // nothing. The announcement banner made that reachable in normal use (see settingsSchema), but a
  // silent submit is the wrong behaviour regardless of which field is at fault.
  const onInvalid = (errors: FieldErrors<SettingsSchema>) => {
    const flat = flattenFieldErrors(errors);
    const first = flat[0];
    if (first) revealField(first.path);
    setFormError(firstErrorSummary(errors) || 'check the fields with errors');
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSave, onInvalid)}
        className='flex flex-col gap-gutter pb-24'
      >
        <Toolbar layout='page'>
          <Text variant='uppercase' size='large'>
            settings
          </Text>
          <div className='flex items-center gap-2'>
            <Text variant='inactive' size='small'>
              base currency
            </Text>
            <span className='border border-borderColor px-1.5 py-0.5'>
              <Text variant='uppercase'>{baseCurrency}</Text>
            </span>
          </div>
        </Toolbar>

        <Section title='general'>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <ToggleField name='siteAvailable' label='site available' />
            <ToggleField name='bigMenu' label='big menu' />
            <div className='flex flex-col gap-1'>
              <ToggleSwitch
                checked={!!form.watch('isProd')}
                onCheckedChange={(checked) => setPendingIsProd(checked)}
                label='is prod'
              />
              <Text variant='inactive' size='small'>
                environment switch — on charges real cards via live Stripe, off uses test Stripe
                (CARD_TEST) and takes no real payment
              </Text>
            </div>
            <div className='flex items-center gap-3'>
              <Text variant='inactive'>max order quantity</Text>
              <InputField
                name='maxOrderItems'
                type='text'
                className='w-24'
                keyboardRestriction={/\d/}
                valueAsNumber
              />
            </div>
          </div>
        </Section>

        <ConfirmationModal
          open={pendingIsProd !== null}
          onOpenChange={(open) => !open && setPendingIsProd(null)}
          onConfirm={confirmIsProdChange}
          title={pendingIsProd ? 'switch to live stripe?' : 'switch to test stripe?'}
          confirmLabel={pendingIsProd ? 'go live' : 'switch to test'}
        >
          <Text size='small' className='max-w-xs'>
            {pendingIsProd
              ? 'This moves checkout onto the PRODUCTION Stripe account (CARD) — customers will be charged real money once you save.'
              : 'This moves checkout onto the TEST Stripe account (CARD_TEST) — real cards will stop being charged once you save.'}
          </Text>
        </ConfirmationModal>

        {canRead(SECTION.techCards) && (
          <Section
            title='currency / FX rates'
            question='Costing FX rates fold multi-currency tech-card BOM lines into the base currency and power the per-currency margin view. Shared across every tech card.'
          >
            <Text variant='label' size='small'>
              Base currency is {baseCurrency}. FX rates update automatically every day from the ECB
              euro reference rates — there&apos;s nothing to enter by hand.
            </Text>
          </Section>
        )}

        <Section title='payment methods'>
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
            {paymentMethods?.map((method, index) => (
              <ToggleField
                key={method.paymentMethod || index}
                name={`paymentMethods.${index}.allow`}
                label={method.paymentMethod
                  ?.replace('PAYMENT_METHOD_NAME_ENUM_', '')
                  .replace(/_/g, ' ')}
              />
            ))}
          </div>
        </Section>

        <Section
          title='processing fees'
          question='estimated fee per payment method — feeds contribution margin for non-Stripe methods'
        >
          <PaymentFeesEditor
            methods={(paymentMethods ?? []).map((m) => m.paymentMethod ?? '')}
            baseCurrency={baseCurrency}
          />
        </Section>

        <Section title='announce'>
          <InputField name='announce.link' label='link' />
          <TranslationField label='text' fieldPrefix='announce.translations' fieldName='text' />
        </Section>

        <Section
          title='complimentary shipping'
          question='threshold per currency above which shipping is free'
        >
          <CarrierPrices basePath='complimentaryShippingPrices' />
        </Section>
      </form>

      {canWrite(SECTION.settings) && (
        <div
          ref={saveBarRef}
          className='fixed inset-x-0 bottom-0 z-40 flex flex-col gap-1 border-t border-borderColor bg-bgColor px-2.5 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] md:flex-row md:items-center md:justify-between md:gap-3 md:[&>button]:ml-auto'
        >
          {formError ? (
            <CalloutBox tone='error' className='min-w-0'>
              <Text size='micro' component='span' role='alert'>
                <b>not saved</b> · {formError}
              </Text>
            </CalloutBox>
          ) : (
            isDirty && (
              <Text variant='inactive' size='small'>
                unsaved changes
              </Text>
            )
          )}
          <Button
            type='button'
            size='lg'
            variant='main'
            className='uppercase cursor-pointer'
            disabled={isLoading || !isDirty}
            loading={isLoading}
            done={saved.on}
            onClick={() => form.handleSubmit(handleSave)()}
          >
            save
          </Button>
        </div>
      )}
    </Form>
  );
}
