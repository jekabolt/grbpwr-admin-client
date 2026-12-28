// Модальная обёртка просмотра DXF для авторизованных экранов. Тело живёт в dxf-sheet-view.tsx:
// его же показывает публичный вьюер выкроек (/p/:token), только токены размеров там строятся из
// манифеста карты, а здесь — из словаря (useDictionarySizeTokens, за авторизацией).
import { useMemo, type ReactNode } from 'react';
import { ConfirmationModal } from 'ui';
import { DxfSheetView } from './dxf-sheet-view';
import { useDictionarySizeTokens } from './use-block-sizes';
import { type NestingFile } from './use-nesting';

export function DxfSheetViewer({
  files,
  title,
  onClose,
}: {
  files: NestingFile[] | null; // null = закрыт
  title?: string;
  onClose: () => void;
}) {
  const dictTokens = useDictionarySizeTokens();

  return (
    <ConfirmationModal
      contentData={{ 'data-tech-card-dialog': '' }}
      open={files != null}
      onOpenChange={(o: boolean) => {
        if (!o) onClose();
      }}
      onConfirm={onClose}
      title={title || 'pattern (DXF)'}
      width='lg'
      hideActions
    >
      <DxfSheetView files={files} dictTokens={dictTokens} />
    </ConfirmationModal>
  );
}

/**
 * Лист деталей в окне файла (library, окно выбора, вложения, «open» во весь экран): тот же вид,
 * что в тех-карте, во всю высоту середины окна. Файл, где деталей нет, показывает `fallback`
 * (линейный dxf-viewer).
 */
export function DxfSheetBody({
  url,
  name,
  fallback,
}: {
  url: string;
  name: string;
  fallback: ReactNode;
}) {
  const dictTokens = useDictionarySizeTokens();
  const files = useMemo(() => [{ name, url }], [name, url]);
  return <DxfSheetView files={files} dictTokens={dictTokens} tall='fill' fallback={fallback} />;
}
