import { PdfPreview } from 'lib/features/pdf-preview';
import { Text } from 'ui';
import { isSafePatternUrl, type PvSheet } from './manifest';

export function PdfSheet({ sheet }: { sheet: PvSheet }) {
  const url = (sheet.view_url ?? '').trim();
  // Пустая ссылка и ссылка не той формы — один и тот же тупик для читателя, но разные
  // причины, и вторая означает, что серверу нечего было подставить (см. isSafePatternUrl).
  if (!url || !isSafePatternUrl(url)) {
    return (
      <Text size='micro' variant='label' component='p'>
        the sheet has no file link
      </Text>
    );
  }
  // The token route streams the checked file. A redirect to storage would need bucket CORS.
  const source = new URL(url);
  source.searchParams.set('mode', 'pdf');
  return (
    <PdfPreview
      src={source.href}
      className='h-[70vh] w-full border border-borderColor bg-bgColor'
      title={sheet.name || sheet.filename || 'pattern (PDF)'}
    />
  );
}
