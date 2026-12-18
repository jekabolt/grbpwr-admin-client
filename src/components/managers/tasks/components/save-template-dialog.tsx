import { useEffect, useRef, useState } from 'react';
import { notify } from 'lib/stores/store';
import { ConfirmationModal, Input } from 'ui';
import { useSaveTaskTemplate, useTaskTemplates } from '../hooks/useTaskTemplates';
import { templateMeta } from './task-template-pick';

/**
 * «save as template…» из меню «⋯» задачи (макет шаблонов, «ок» владельца 18.12,
 * https://claude.ai/artifact/LuRCexYpaoahaXbYYxwatu): имя → шаблон из задачи с подзадачами и
 * чеклистами. Имя уже занято — кнопка «replace» и объём того шаблона.
 */
export function SaveTemplateDialog({
  open,
  onOpenChange,
  taskId,
  defaultName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskId: number;
  defaultName: string;
}) {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { data: templates } = useTaskTemplates(open);
  const save = useSaveTaskTemplate();

  useEffect(() => {
    if (open) setName(defaultName.slice(0, 64));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = name.trim();
  const existing = templates?.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
  const canSave = !!trimmed && !save.isPending;

  const submit = async () => {
    if (!canSave) return;
    try {
      const { template } = await save.mutateAsync({ taskId, name: trimmed });
      onOpenChange(false);
      notify({
        sev: 'ok',
        subject: 'TEMPLATE',
        text: `${template.name} · ${templateMeta(template)}`,
      });
    } catch {
      /* тост показывает мутация */
    }
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={submit}
      title='save as template'
      confirmLabel={existing ? 'replace' : 'save'}
      confirmDisabled={!canSave}
      closeOnConfirm={false}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.select();
      }}
      sheet
      width='sm'
    >
      <div className='flex min-w-0 flex-col gap-2'>
        <Input
          ref={inputRef}
          name='template-name'
          aria-label='template name'
          placeholder='name'
          autoComplete='off'
          maxLength={64}
          className='min-h-11'
          value={name}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit();
          }}
        />
        {existing && <span className='text-control text-labelColor'>{templateMeta(existing)}</span>}
      </div>
    </ConfirmationModal>
  );
}
