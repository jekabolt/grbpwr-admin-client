import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UsedValueGroup } from 'api/proto-http/admin';
import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { Button, Combobox, ConfirmationModal, Row, Text } from 'ui';

import {
  listUsedValues,
  USED_VALUE_MAX,
  usedValueGroups,
  usedValuesKey,
  type RenameAsk,
} from './used-values';

/**
 * Поле свободного слова с подсказкой «уже вводили»: тот же `Combobox`, что у пикеров словарей,
 * только список приходит с сервера по набранному. Фильтр у примитива синхронный, поэтому запрос
 * он узнаёт из вызова `filter`, а ответ приходит следующим рендером; пока ответа нет, стоит
 * прошлый список и набранное слово последним.
 */
export function UsedValueField({
  group,
  name,
  value,
  onChange,
  placeholder,
  readOnly,
  invalid,
  autoFocus,
  className,
}: {
  group: UsedValueGroup;
  name: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  readOnly?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  className?: string;
}): JSX.Element {
  const [asked, setAsked] = useState('');
  const [seen, setSeen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wanted = useRef('');
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const { data } = useQuery({
    queryKey: usedValuesKey(group, asked),
    queryFn: () => listUsedValues(group, asked),
    enabled: seen && !readOnly,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const filter = useCallback(
    (query: string) => {
      const q = query.trim();
      if (wanted.current !== q || !seen) {
        wanted.current = q;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(
          () => {
            setSeen(true);
            setAsked(q);
          },
          q ? 150 : 0,
        );
      }
      return usedValueGroups(data ?? [], query, USED_VALUE_MAX);
    },
    [data, seen],
  );

  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!autoFocus) return;
    root.current?.querySelector<HTMLButtonElement>('[data-combobox-trigger]')?.focus();
  }, [autoFocus]);

  return (
    <div ref={root} className={className}>
      <Combobox
        name={name}
        valueLabel={value}
        placeholder={placeholder}
        filter={filter}
        onSelect={onChange}
        readOnly={readOnly}
        invalid={invalid}
      />
    </div>
  );
}

/** «только здесь / везде» — один вопрос, когда старое написание стоит где-то ещё. */
export function RenameUsedValueModal({
  ask,
  busy,
  onCancel,
  onHere,
  onEverywhere,
}: {
  ask: RenameAsk | null;
  busy?: boolean;
  onCancel: () => void;
  onHere: () => void;
  /** Не задан — у человека нет права менять остальные записи: остаётся «only here». */
  onEverywhere?: () => void;
}): JSX.Element {
  return (
    <ConfirmationModal
      contentData={{ 'data-tech-card-dialog': '' }}
      open={!!ask}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
      onConfirm={onHere}
      title='rename'
      confirmLabel='only here'
      confirmDisabled={busy}
      cancelDisabled={busy}
      closeOnConfirm={false}
      width='sm'
      footerActions={
        onEverywhere && ask ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            disabled={busy}
            data-rename-everywhere=''
            onClick={onEverywhere}
          >
            everywhere · {ask.count}
          </Button>
        ) : undefined
      }
    >
      <div className='flex flex-col' data-rename=''>
        <Row
          label={
            <Text size='micro' variant='label' component='span' className='uppercase'>
              was
            </Text>
          }
          value={<span className='uppercase'>{ask?.from}</span>}
        />
        <Row
          label={
            <Text size='micro' variant='label' component='span' className='uppercase'>
              now
            </Text>
          }
          value={<span className='uppercase'>{ask?.to}</span>}
        />
      </div>
    </ConfirmationModal>
  );
}
