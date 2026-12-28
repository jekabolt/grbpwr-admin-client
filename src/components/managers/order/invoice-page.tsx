import { DocumentPreview } from '../print/document-preview';
import { adminService } from 'api/api';
import { getOrderStatusName } from 'components/managers/orders-catalog/components/utility';
import { ROUTES } from 'constants/routes';
import { useQuery } from '@tanstack/react-query';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BackLink,
  Button,
  CalloutBox,
  Chip,
  ChipRow,
  Placeholder,
  Section,
  SectionStack,
  Select,
  Text,
} from 'ui';
import { InvoiceDocument } from './components/invoice-document';

/**
 * invPage v2 — A4 preview + options rail.
 *
 * The old screen was a top toolbar over a full-width card. This is the reference's detail grammar:
 * a centred A4 document (the InvoiceDocument, framed like a page with the modal shadow) beside a
 * right-hand rail of controls — print, and the toggles that change what the sheet says (unit
 * prices, the reverse-charge note, product language). The rail carries `.invoice-toolbar` so it is
 * hidden in print; only `.invoice-doc` reaches the paper. Renders OUTSIDE the app Layout
 * (ProtectedBare in index.tsx), so the document is plain top-level content and printing needs no
 * isolation tricks — same approach as the tech pack print page (see tech-card/print-page).
 */
const PRINT_CSS = `
/* At phone scale WebKit snaps adjacent QR modules together. Keep the print SVG intact. */
@media screen {
  .invoice-doc svg path[shape-rendering="crispEdges"] { shape-rendering: geometricPrecision; }
}
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  html, body { background: #fff !important; }
  .invoice-toolbar { display: none !important; }
  .invoice-doc { border: 0 !important; box-shadow: none !important; max-width: none !important; margin: 0 !important; }
  .invoice-doc > * { max-width: none !important; margin: 0 !important; padding: 0 !important; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

export function OrderInvoicePrint() {
  const { uuid } = useParams<{ uuid: string }>();
  const { dictionary } = useDictionary();

  // Rail state — the document re-renders from these on every toggle. Defaults print the full sheet.
  const [showUnitPrices, setShowUnitPrices] = useState(true);
  const [showVatNote, setShowVatNote] = useState(true);
  const [languageId, setLanguageId] = useState<number | undefined>(undefined);

  const {
    data: orderDetails,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['order-invoice', uuid],
    queryFn: async () => (await adminService.GetOrderByUUID({ orderUuid: uuid || '' })).order,
    enabled: !!uuid,
  });

  const orderStatus = getOrderStatusName(dictionary, orderDetails?.order?.orderStatusId);
  const backTo = uuid ? `${ROUTES.orders}/${uuid}` : ROUTES.orders;

  // Language is offered only when THIS ORDER's items actually carry alternatives to switch
  // between — which is what the dictionary alone cannot tell us. Filtering on `isActive` offered
  // every active language (seven on beta) while every product had exactly one translation, so six
  // of the seven options provably did nothing: InvoiceDocument's pickName found no match for them
  // and fell back to the same name. A control that cannot change anything must not be offered.
  // 'default' is a sentinel, not '' — a Radix Select.Item cannot hold an empty-string value.
  const DEFAULT_LANG = 'default';
  const translatedLanguageIds = new Set(
    (orderDetails?.orderItems ?? [])
      .flatMap((item) => item.translations ?? [])
      .map((t) => t.languageId)
      .filter((id): id is number => id != null),
  );
  const languages = (dictionary?.languages ?? []).filter(
    (l) => l.isActive && l.id != null && translatedLanguageIds.has(l.id),
  );
  const languageItems = [
    { value: DEFAULT_LANG, label: 'default' },
    ...languages.map((l) => ({ value: String(l.id), label: l.name || l.code || String(l.id) })),
  ];
  // The reverse-charge note only exists for a WDT-posted order — hide its toggle otherwise.
  const hasVatNote = orderDetails?.order?.vatRegime === 'wdt';

  return (
    <div className='mx-auto flex max-w-[1180px] flex-col-reverse gap-3 p-3 pb-10 lg:gap-6 lg:p-4 lg:pb-10 lg:flex-row lg:items-start'>
      <style>{PRINT_CSS}</style>

      {/* A4 document preview */}
      <div className='min-w-0 flex-1'>
        {isLoading ? (
          <Placeholder label='loading order…' className='py-20' />
        ) : isError || !orderDetails ? (
          <CalloutBox tone='note' className='flex flex-col items-start gap-3'>
            <Text
              size='micro'
              variant='label'
              tracking='label'
              component='span'
              className='font-bold uppercase'
            >
              order not found
            </Text>
            <BackLink to={ROUTES.orders}>orders</BackLink>
          </CalloutBox>
        ) : (
          <DocumentPreview>
            <div className='invoice-doc mx-auto w-full max-w-[210mm] border border-borderColor bg-white shadow-[var(--shadow-modal)]'>
              <InvoiceDocument
                orderDetails={orderDetails}
                orderStatus={orderStatus}
                dictionary={dictionary}
                showUnitPrices={showUnitPrices}
                showVatNote={showVatNote}
                languageId={languageId}
              />
            </div>
          </DocumentPreview>
        )}
      </div>

      {/* Options rail — print:hidden AND `.invoice-toolbar` so the print CSS strips it either way */}
      <aside className='invoice-toolbar w-full print:hidden lg:sticky lg:top-4 lg:w-[264px] lg:shrink-0'>
        <SectionStack className='max-lg:gap-3 max-lg:[&>section]:space-y-2 max-lg:[&>section]:p-2.5 sm:max-lg:grid sm:max-lg:grid-cols-2'>
          <Section
            title={`invoice #${orderDetails?.order?.id ?? '—'}`}
            action={<BackLink to={backTo}>order</BackLink>}
          >
            <Button
              variant='main'
              size='lg'
              className='w-full uppercase'
              disabled={!orderDetails}
              onClick={() => window.print()}
            >
              save as pdf
            </Button>
            <Text size='micro' variant='label' component='span'>
              choose “save as PDF” as the destination
            </Text>
          </Section>

          <Section title='document options'>
            <ChipRow className='max-lg:[&>*]:flex-1 max-lg:[&>*]:justify-center'>
              <Chip
                selected={showUnitPrices}
                pressed={showUnitPrices}
                onClick={() => setShowUnitPrices((v) => !v)}
              >
                unit prices
              </Chip>
              {hasVatNote && (
                <Chip
                  selected={showVatNote}
                  pressed={showVatNote}
                  onClick={() => setShowVatNote((v) => !v)}
                >
                  vat note
                </Chip>
              )}
            </ChipRow>

            {/* Two or more: with a single translated language, 'default' and that language are the
                same name, so the control would still be a no-op. */}
            {languages.length > 1 && (
              <label className='flex flex-col gap-1'>
                <Text
                  size='micro'
                  variant='label'
                  tracking='label'
                  component='span'
                  className='uppercase'
                >
                  product language
                </Text>
                <Select
                  name='invoice-language'
                  placeholder='default'
                  fullWidth
                  items={languageItems}
                  value={languageId != null ? String(languageId) : DEFAULT_LANG}
                  onValueChange={(v: string) =>
                    setLanguageId(v === DEFAULT_LANG ? undefined : Number(v))
                  }
                />
              </label>
            )}
          </Section>
        </SectionStack>
      </aside>
    </div>
  );
}
