import { PdfPreview } from 'lib/features/pdf-preview';
import { Text } from 'ui';
import { isSafePatternUrl, resolvePatternUrl, type PvSheet } from './manifest';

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
  return (
    <PdfPreview
      src={url}
      resolve={resolvePatternUrl}
      className='h-[70vh] w-full border border-borderColor bg-bgColor'
      title={sheet.name || sheet.filename || 'pattern (PDF)'}
    />
  );
}
