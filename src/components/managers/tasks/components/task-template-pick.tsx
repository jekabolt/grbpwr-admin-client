import { useState } from 'react';
import { Button, Close, Text } from 'ui';
import type { TaskTemplate } from '../api/tasksService';
import { useDeleteTaskTemplate, useTaskTemplates } from '../hooks/useTaskTemplates';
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
  const { data: templates } = useTaskTemplates();
  const remove = useDeleteTaskTemplate();
  if (!templates?.length && !value) return null;
  const pick = (t: TaskTemplate | undefined) => {
    onChange(t);
    setOpen(false);
  };
  return (
    <PickerSheet
      phone={phone}
      open={open}
      onOpenChange={setOpen}
      title='template'
      trigger={
        <Button
          type='button'
          variant='underline'
          size='xs'
          aria-label='template'
          className={
            value
              ? 'min-h-11 whitespace-nowrap text-textColor lg:[@media(pointer:fine)]:min-h-0'
              : 'min-h-11 whitespace-nowrap text-labelColor hover:text-textColor lg:[@media(pointer:fine)]:min-h-0'
          }
        >
          {value ? value.name : 'template'} ▾
        </Button>
      }
    >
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
            <span className='truncate'>{t.name}</span>
            <Text size='control' variant='label' component='span' className='shrink-0'>
              {templateMeta(t)}
            </Text>
          </OptionRow>
          <Close
            size='sm'
            aria-label={`remove template ${t.name}`}
            className='mx-3 md:mx-1'
            disabled={remove.isPending}
            onClick={() => {
              if (t.id === value?.id) onChange(undefined);
              remove.mutate(t.id);
            }}
          />
        </div>
      ))}
    </PickerSheet>
  );
}
