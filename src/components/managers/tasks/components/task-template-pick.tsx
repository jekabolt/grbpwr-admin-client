import { useState } from 'react';
import { Button, Close, Loader, Text } from 'ui';
import type { TaskTemplate } from '../api/tasksService';
import { useDeleteTaskTemplate, useTaskTemplates } from '../hooks/useTaskTemplates';
import { LoadError } from 'components/shared/load-error';
import { OptionRow, PickerSheet } from './task-form-shell';

/** «7 tasks · 21d» — объём дерева шаблона. */
export function templateMeta(t: Pick<TaskTemplate, 'taskCount' | 'spanDays'>): string {
  return [
    `${t.taskCount} ${t.taskCount === 1 ? 'task' : 'tasks'}`,
    t.spanDays ? `${t.spanDays}d` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Шаблон в строке новой задачи (вариант A макета шаблонов, «ок» владельца 18.12,
 * https://claude.ai/artifact/LuRCexYpaoahaXbYYxwatu): серое слово ▾ рядом с доской; в списке
 * «no template», шаблоны с объёмом и × для удаления. Нет шаблонов — слова нет.
 */
export function TemplatePick({
  phone,
  value,
  onChange,
}: {
  phone: boolean;
  value: TaskTemplate | undefined;
  onChange: (t: TaskTemplate | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const { data: templates, isError, isFetching, refetch } = useTaskTemplates();
  const remove = useDeleteTaskTemplate();
  if (!templates?.length && !value && !isError && !open) return null;
  const pick = (t: TaskTemplate | undefined) => {
    onChange(t);
    setOpen(false);
  };
  return (
    <PickerSheet
      phone={phone}
      open={open}
      onOpenChange={(next) => {
        if (!remove.isPending) setOpen(next);
      }}
      title='template'
      trigger={
        <Button
          type='button'
          variant='underline'
          size='xs'
          aria-label='template'
          title={value?.name}
          className={
            value
              ? 'ui-menu-row flex min-h-8 min-w-0 items-center gap-1 text-textColor'
              : 'ui-menu-row flex min-h-8 min-w-0 items-center gap-1 text-labelColor hover:text-textColor'
          }
        >
          <span className='truncate'>{value ? value.name : 'template'}</span> ▾
        </Button>
      }
    >
      {isError ? (
        <LoadError subject='templates' retry={refetch} />
      ) : isFetching && !templates ? (
        <Loader label='loading templates' />
      ) : null}
      <div inert={remove.isPending}>
        <OptionRow selected={!value} onClick={() => pick(undefined)}>
          no template
        </OptionRow>
        {(templates ?? []).map((t) => (
          <div
            key={t.id}
            className='flex min-w-0 items-center border-b border-hairline last:border-b-0'
          >
            <OptionRow
              selected={t.id === value?.id}
              onClick={() => pick(t)}
              className='min-w-0 flex-1 border-b-0'
            >
              <span className='min-w-0 whitespace-normal [overflow-wrap:anywhere]'>{t.name}</span>
              <Text size='control' variant='label' component='span' className='shrink-0'>
                {templateMeta(t)}
              </Text>
            </OptionRow>
            {remove.isPending && remove.variables === t.id ? (
              <Loader label='deleting template' />
            ) : (
              <Close
                aria-label={`remove template ${t.name}`}
                className='mx-1 [@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1'
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate(t.id, {
                    onSuccess: () => {
                      if (t.id === value?.id) onChange(undefined);
                    },
                  });
                }}
              />
            )}
          </div>
        ))}
      </div>
    </PickerSheet>
  );
}
