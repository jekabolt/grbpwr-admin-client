import { useDockBottom } from 'hooks/useDockBottom';
import { zodResolver } from '@hookform/resolvers/zod';
import { adminService } from 'api/api';
import { common_ColorwayFull, ColorwayCostInfo } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { FittingsReadonlyList } from 'components/managers/fittings/components/fittings-readonly-list';
import { ProductCustomsSection, type ProductCustomsHandle } from './customs/customs-section';
import { ROUTES, SECTION } from 'constants/routes';
import { failureClassOfError } from 'components/managers/tech-card/components/useTechCardAutosave';
import { notify } from 'lib/stores/store';
import { useEffect, useRef, useState } from 'react';
import { FieldErrors, useForm } from 'react-hook-form';
import { generatePath, useNavigate } from 'react-router-dom';
import { BackLink, Button, CalloutBox, Section, SectionStack, Text, Form, useDoneFlash } from 'ui';
import { SkuToken } from 'components/managers/tech-card/components/colourway-palette';
import { RenameUsedValueModal } from 'components/managers/tech-card/components/used-value-field';
import {
  COLOURWAY_COLOUR,
  renameAsk,
  type RenameAsk,
} from 'components/managers/tech-card/components/used-values';
import { defaultData, draftProductSchema, ProductFormData, productSchema } from '../utility/schema';
import { BodyFields } from './body-fields';
import { ProductCostSection } from './cost-section';
import { LifecycleControls, StatusBadge } from './lifecycle-controls';
import { MediaAds } from './media-ads';
import { SizeMeasurements } from './size-measurements';
import { StylePicker } from './style-picker';
import { StyleSection } from './style-section';
import { Tags } from './tags';
import { Thumbnail } from './thumbnail';
import {
  buildColorwayUpdateMask,
  buildColorwayWrite,
  developmentDelta,
  mapProductFullToFormData,
} from './utils';

type Props = {
  isEditMode: boolean;
  isAddingProduct: boolean;
  product: common_ColorwayFull | undefined;
  costInfo?: ColorwayCostInfo;
  productId?: string;
  onEditModeChange: (isEditMode: boolean) => void;
  onStockUpdated?: () => void;
};

export function ProductForm({
  isEditMode = false,
  isAddingProduct = false,
  product,
  costInfo,
  productId,
  onEditModeChange,
  onStockUpdated,
}: Props) {
  const saveBarRef = useRef<HTMLDivElement>(null);
  useDockBottom(saveBarRef, []);
  const saved = useDoneFlash();
  // A refused save stands in the save bar until the next attempt.
  const [formError, setFormError] = useState<string | null>(null);
  const [isFormChanged, setIsFormChanged] = useState(false);
  const [mediaClearKey, setMediaClearKey] = useState(0);
  const editMode = isEditMode || isAddingProduct;
  const navigate = useNavigate();
  const { canWrite, canReadCosting, canWriteCosting } = usePermissions();
  // Lets the main Save flush a dirty customs block (its country of origin is entered once in Details
  // and must stay in sync with the shipping-label customs record) — see handleSubmit.
  const customsRef = useRef<ProductCustomsHandle>(null);

  const initialValues =
    product && !isAddingProduct ? mapProductFullToFormData(product) : defaultData;

  // #65: a DRAFT colourway (and every create) validates with the lenient schema — partial prices, no
  // media/translation/size completeness gate — so it can be created and completed incrementally.
  // Publish (server-side) is the real completeness check. An ACTIVE/HIDDEN colourway keeps the strict
  // schema so a live product can't be saved back into an incomplete state.
  const isDraftColorway = product?.colorway?.status === 'COLORWAY_LIFECYCLE_STATUS_DRAFT';
  const activeSchema = isAddingProduct || isDraftColorway ? draftProductSchema : productSchema;

  const form = useForm<ProductFormData>({
    resolver: zodResolver(activeSchema),
    defaultValues: initialValues,
    mode: 'onTouched',
  });

  useEffect(() => {
    setIsFormChanged(form.formState.isDirty);
  }, [form.formState.isDirty]);

  useEffect(() => {
    if (product && !isAddingProduct) {
      const values = mapProductFullToFormData(product);
      form.reset({ ...form.getValues(), sizeMeasurements: values.sizeMeasurements });
    }
  }, [product]);

  // R2/R4 write decomposition: this form owns only the colourway (merch/media/prices/tags/
  // translations/cost). Style facts save through <StyleSection/> (UpdateStyle) and the size chart /
  // stock / variants through <SizeMeasurements/>, each under its own optimistic lock.
  // A changed name whose old spelling stands elsewhere asks once: only here, or everywhere.
  const [rename, setRename] = useState<{ ask: RenameAsk; data: ProductFormData } | null>(null);
  const [renaming, setRenaming] = useState(false);

  async function handleSubmit(data: ProductFormData) {
    if (isAddingProduct && !data.product.development.name.trim()) {
      setFormError('name the colourway');
      return;
    }
    if (!isAddingProduct) {
      const ask = await renameAsk(
        COLOURWAY_COLOUR,
        initialValues.product.development.name,
        data.product.development.name,
      );
      if (ask) {
        setRename({ ask, data });
        return;
      }
    }
    await persist(data);
  }

  async function answerRename(everywhere: boolean) {
    if (!rename || renaming) return;
    setRenaming(true);
    try {
      await persist(rename.data, everywhere ? rename.ask : undefined);
    } finally {
      setRenaming(false);
      setRename(null);
    }
  }

  async function persist(data: ProductFormData, everywhere?: RenameAsk) {
    const loaded = isAddingProduct ? undefined : initialValues;
    const common = buildColorwayWrite(data, loaded);
    setFormError(null);
    try {
      if (isAddingProduct) {
        // A colourway attaches to an existing style — there is no CreateStyle RPC (a style is a tech
        // card). Copy mode prefills styleId from the source; a from-scratch add needs it entered.
        const styleId = data.styleId ? parseInt(data.styleId, 10) : NaN;
        if (!styleId || Number.isNaN(styleId)) {
          setFormError('enter the style id');
          return;
        }
        const res = await adminService.CreateColorway({ styleId, ...common });
        setIsFormChanged(false);
        form.reset(data, { keepValues: true });
        if (res.colorwayId) {
          // Open the fresh DRAFT so the operator can add variants, the size chart, then publish.
          navigate(generatePath(ROUTES.singleProduct, { id: String(res.colorwayId) }));
        } else {
          setMediaClearKey((k) => k + 1);
        }
        return;
      }

      const colorwayId = product?.colorway?.id;
      if (colorwayId == null) {
        setFormError('missing colourway id');
        return;
      }
      // T45: a palette, once given, holds at least one colour — the server refuses an empty list
      // under the mask, and silently keeping the stored palette would contradict the screen.
      if (
        (loaded?.product.development.colours.length ?? 0) > 0 &&
        developmentDelta(data, loaded).colours.length === 0
      ) {
        setFormError('keep at least one colour');
        return;
      }
      await adminService.UpdateColorway({
        colorwayId,
        expectedColorwayVersion: product?.colorway?.lockVersion,
        updateMask: buildColorwayUpdateMask(data, loaded),
        ...common,
      });
      // Country of origin is entered once in Details and persisted down TWO paths: merchandising +
      // top-level countryCode (via UpdateColorway above) and the separate customs record (its own
      // SetColorwayCustoms RPC, used for international shipping labels). The customs block has its own
      // Save an operator can forget now that the input is merged into one — so the main Save flushes
      // it here when it is dirty, using the same shared country. Non-fatal: a customs failure must
      // never undo the colourway save, so it is caught and surfaced as its own toast.
      let customsFlushError: string | null = null;
      try {
        await customsRef.current?.flushIfDirty();
      } catch (customsErr) {
        customsFlushError = customsErr instanceof Error ? customsErr.message : 'unknown error';
      }
      // This colourway already carries the new name; «everywhere» rewrites the other places. A
      // failure there never undoes the save above — it is said on its own.
      if (everywhere) {
        try {
          await adminService.RenameUsedValue({
            group: COLOURWAY_COLOUR,
            from: everywhere.from,
            to: everywhere.to,
          });
        } catch (renameErr) {
          notify({
            sev: 'warn',
            subject: `PRODUCT ${colorwayId}`,
            text: 'renamed only here',
            bad: 'rename failed',
            detail: renameErr instanceof Error ? renameErr.message : 'unknown error',
          });
        }
      }
      setIsFormChanged(false);
      form.reset(data, { keepValues: true });
      saved.flash();
      if (customsFlushError) {
        notify({
          sev: 'warn',
          subject: `PRODUCT ${colorwayId}`,
          text: 'customs not saved',
          bad: 'customs failed',
          detail: customsFlushError,
        });
      }
      onEditModeChange(false);
      onStockUpdated?.();
    } catch (e) {
      const err = e as Error & { status?: number };
      // gRPC ABORTED (stale optimistic lock) surfaces as HTTP 409 through the gateway.
      const message =
        err?.status === 409
          ? 'changed since you loaded it — reload'
          : err instanceof Error
            ? err.message
            : 'save failed';
      if (failureClassOfError(e) === 'transient') {
        notify({
          sev: 'error',
          subject: isAddingProduct ? 'PRODUCT' : `PRODUCT ${product?.colorway?.id ?? ''}`.trim(),
          text: isAddingProduct ? 'not created' : 'not saved',
          bad: 'network',
          detail: message,
          ...(isAddingProduct ? {} : { action: { label: 'retry', onClick: () => submitForm() } }),
        });
      } else {
        setFormError(message);
      }
      console.error('Colorway save error', e);
    }
  }

  const getFirstErrorMessage = (errs: Record<string, unknown>): string | undefined => {
    for (const value of Object.values(errs)) {
      if (
        value &&
        typeof value === 'object' &&
        'message' in value &&
        typeof (value as { message: unknown }).message === 'string'
      ) {
        return (value as { message: string }).message;
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = getFirstErrorMessage(value as Record<string, unknown>);
        if (nested) return nested;
      }
    }
    return undefined;
  };

  const handleFormError = (errors: FieldErrors<ProductFormData>) => {
    const message =
      getFirstErrorMessage(errors as Record<string, unknown>) ?? 'fix the form errors';
    setFormError(message);
  };

  const display = product?.colorway?.display;
  const headerTitle = isAddingProduct
    ? 'new product'
    : `[${product?.colorway?.id ?? productId ?? ''}] ${display?.merchandising?.brand ?? ''} ${
        display?.translations?.[0]?.name ?? ''
      }`.trim();

  const handleCancel = () => {
    if (isAddingProduct) {
      navigate(ROUTES.product);
      return;
    }
    form.reset(initialValues);
    setIsFormChanged(false);
    onEditModeChange(false);
  };

  const submitForm = () => form.handleSubmit(handleSubmit, handleFormError)();

  const sectionNavItems = [
    { id: 'sec-media', label: 'media', show: true },
    { id: 'sec-details', label: 'details', show: true },
    {
      id: 'sec-model',
      label: 'model',
      show: !isAddingProduct && product?.colorway?.styleId != null,
    },
    { id: 'sec-cost', label: 'cost', show: canReadCosting || canWriteCosting },
    { id: 'sec-sizes', label: 'sizes & stock', show: true },
    { id: 'sec-fittings', label: 'fittings', show: !!productId },
    { id: 'sec-customs', label: 'customs', show: !!productId },
  ]
    .filter((i) => i.show)
    .map(({ id, label }) => ({ id, label }));

  return (
    <Form {...form}>
      <form
        className='flex flex-col gap-6 px-2 pt-2 pb-24 lg:px-6'
        onSubmit={form.handleSubmit(handleSubmit, handleFormError)}
      >
        {/* Header — identity + status */}
        <div className='flex flex-wrap items-center justify-between gap-3 border-b border-borderColor pb-3'>
          <div className='flex flex-wrap items-center gap-3'>
            <BackLink to={ROUTES.product}>products</BackLink>
            <Text variant='uppercase' size='large'>
              {headerTitle || 'product'}
            </Text>
            <StatusBadge status={product?.colorway?.status} />
            {/* T45: the SKU colour token — minted by the server on create, immutable, read-only. */}
            {!isAddingProduct && (
              <SkuToken token={product?.colorway?.skuColorToken} data-product-token='' />
            )}
            {!editMode && (
              <Text variant='inactive' size='small'>
                view only
              </Text>
            )}
          </div>
        </div>

        {/* R6: stored lifecycle — publish/hide/unhide/archive act on the persisted colourway,
            independent of the form's edit state. Only for existing (saved) colourways. */}
        {productId && !isAddingProduct && product?.colorway?.id != null && (
          <LifecycleControls
            colorwayId={product.colorway.id}
            status={product.colorway.status}
            lockVersion={product.colorway.lockVersion}
            canWrite={canWrite(SECTION.products)}
            onChanged={onStockUpdated}
          />
        )}

        {/* Costing gap, surfaced at the point of action: an uncosted colorway can't produce
            margin/economics and drags down store-wide cost coverage in analytics. */}
        {canReadCosting &&
          !isAddingProduct &&
          (!costInfo?.costPrice?.value || Number(costInfo.costPrice.value) <= 0) && (
            <CalloutBox tone='warning'>
              <Text size='small'>
                No unit cost set for this colorway — margin, contribution and profit cannot be
                computed for it, and it lowers store-wide cost coverage in analytics.{' '}
                <a href='#sec-cost' className='underline'>
                  Set a cost
                </a>{' '}
                in the Cost section below.
              </Text>
            </CalloutBox>
          )}

        <SectionNav items={sectionNavItems} />

        <SectionStack>
          <SectionStack row>
            <Section title='media' id='sec-media' className='w-full lg:w-1/2'>
              <div className='flex flex-row gap-5'>
                <Thumbnail
                  product={product}
                  control={form.control}
                  variant='primary'
                  editMode={editMode}
                />
                <Thumbnail
                  product={product}
                  control={form.control}
                  variant='secondary'
                  editMode={editMode}
                />
              </div>
              <MediaAds
                product={product}
                control={form.control}
                clearKey={mediaClearKey}
                editMode={editMode}
              />
            </Section>

            <Section title='details' id='sec-details' className='w-full lg:w-1/2'>
              {isAddingProduct && <StylePicker name='styleId' disabled={!editMode} />}
              <BodyFields
                editMode={editMode}
                isAddingProduct={isAddingProduct}
                styleId={product?.colorway?.styleId}
              />
              <Tags isAddingProduct={isAddingProduct} isEditMode={isEditMode} editMode={editMode} />
            </Section>
          </SectionStack>

          {/* R4: style facts (brand, season, collection, gender, fit, categories, composition, care,
              model-wears) are shared by every colourway of the style and save through UpdateStyle under
              their own optimistic lock — isolated here so a blocked season change (frozen siblings) does
              not fail the colourway save. Shown outside editMode too (read-only) so model-wears stays
              visible without entering edit — not gated on editMode the way the rest of this form is;
              <StyleSection/> derives its own canEdit from the editMode prop instead. Never shown in
              add-mode: there is no created colourway yet for this section's own Save to attach to. */}
          {!isAddingProduct && product?.colorway?.styleId != null && (
            <div id='sec-model' className='scroll-mt-20'>
              <StyleSection
                styleId={product.colorway.styleId}
                lockVersion={product.colorway.lockVersion}
                canWrite={canWrite(SECTION.products)}
                editMode={editMode}
                onChanged={onStockUpdated}
              />
            </div>
          )}

          {(canReadCosting || canWriteCosting) && (
            <Section title='cost' id='sec-cost'>
              <ProductCostSection
                editMode={editMode}
                costInfo={costInfo}
                productId={productId}
                lockVersion={product?.colorway?.lockVersion}
                isAddingProduct={isAddingProduct}
                onCostSynced={onStockUpdated}
              />
            </Section>
          )}

          <Section title='sizes & stock' id='sec-sizes'>
            <SizeMeasurements
              editMode={editMode}
              productId={productId ? Number(productId) : undefined}
              styleId={product?.colorway?.styleId}
              lockVersion={product?.colorway?.lockVersion}
              variants={product?.variants}
              onStockUpdated={onStockUpdated}
            />
          </Section>

          {productId && (
            <Section title='fittings' id='sec-fittings'>
              <FittingsReadonlyList productId={Number(productId)} />
            </Section>
          )}

          {productId && (
            <Section title='customs' id='sec-customs'>
              <ProductCustomsSection
                ref={customsRef}
                productId={Number(productId)}
                canWrite={canWrite(SECTION.products)}
                isLive={product?.colorway?.status === 'COLORWAY_LIFECYCLE_STATUS_ACTIVE'}
              />
            </Section>
          )}
        </SectionStack>
      </form>

      {/* Sticky action bar */}
      <div
        ref={saveBarRef}
        className='fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-borderColor bg-bgColor px-3 py-2 print:hidden'
      >
        {formError ? (
          <CalloutBox tone='error' className='min-w-0'>
            <Text size='micro' component='span' role='alert'>
              <b>not saved</b> · {formError}
            </Text>
          </CalloutBox>
        ) : (
          <Text variant='inactive' size='small'>
            {editMode && isFormChanged ? 'unsaved changes' : ' '}
          </Text>
        )}
        {canWrite(SECTION.products) && (
          <div className='flex items-center gap-2'>
            {!editMode ? (
              <Button
                type='button'
                variant='main'
                size='lg'
                className='uppercase cursor-pointer'
                done={saved.on}
                onClick={() => onEditModeChange(true)}
              >
                edit
              </Button>
            ) : (
              <>
                <Button
                  type='button'
                  variant='secondary'
                  size='lg'
                  className='uppercase cursor-pointer'
                  onClick={handleCancel}
                >
                  cancel
                </Button>
                <Button
                  type='button'
                  variant='main'
                  size='lg'
                  className='uppercase cursor-pointer'
                  disabled={(isEditMode && !isFormChanged) || form.formState.isSubmitting}
                  loading={form.formState.isSubmitting}
                  onClick={submitForm}
                >
                  {isAddingProduct ? 'create' : 'save'}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <RenameUsedValueModal
        ask={rename?.ask ?? null}
        busy={renaming}
        onCancel={() => setRename(null)}
        onHere={() => void answerRename(false)}
        onEverywhere={canWrite(SECTION.products) ? () => void answerRename(true) : undefined}
      />
    </Form>
  );
}

// Sticky in-page nav for the long product editor — jumps to each independently-saving section
// (P3 #16). Only lists the sections actually rendered for this colourway.
function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  if (items.length < 2) return null;
  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <nav className='sticky top-0 z-30 -mx-2 flex flex-wrap gap-2 border-b border-borderColor bg-bgColor px-2 py-2 lg:-mx-6 lg:px-6 print:hidden'>
      {items.map((it) => (
        <Button
          key={it.id}
          type='button'
          size='sm'
          variant='secondary'
          className='uppercase'
          onClick={() => jump(it.id)}
        >
          {it.label}
        </Button>
      ))}
    </nav>
  );
}
