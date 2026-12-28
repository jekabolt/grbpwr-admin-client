import { useEffect, useRef, useState } from 'react';
import { notify } from 'lib/stores/store';
import { ConfirmationModal, Input, Loader } from 'ui';
import { useSaveTaskTemplate, useTaskTemplates } from '../hooks/useTaskTemplates';
import { useSingleSubmit } from '../hooks/useSingleSubmit';
import { LoadError } from 'components/shared/load-error';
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
  const { data: templates, isFetching, isError, refetch } = useTaskTemplates(open);
  const save = useSaveTaskTemplate();

  useEffect(() => {
    if (open) setName(defaultName.slice(0, 64));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = name.trim();
  const existing = templates?.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
  // The API replaces matching names. Never offer SAVE until the name check has completed.
  const canSave = !!trimmed && !!templates && !isFetching && !isError && !save.isPending;

  const submit = useSingleSubmit(async () => {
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
  });

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(next) => !save.isPending && onOpenChange(next)}
      preventOutsideDismiss={name !== defaultName.slice(0, 64)}
      cancelDisabled={save.isPending}
      confirmLoading={save.isPending}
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
          placeholder='template name'
          autoComplete='off'
          maxLength={64}
          disabled={save.isPending}
          value={name}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit();
          }}
        />
        {isFetching ? (
          <Loader label='checking template name' />
        ) : isError ? (
          <LoadError subject='templates' retry={refetch} />
        ) : existing ? (
          <span className='text-control text-labelColor'>{templateMeta(existing)}</span>
        ) : null}
      </div>
    </ConfirmationModal>
  );
}
