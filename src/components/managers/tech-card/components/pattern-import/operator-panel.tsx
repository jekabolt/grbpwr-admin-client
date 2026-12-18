import './operator-panel.css';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from 'ui';

/** Header contents for the inspector Panel's aside slot. */
export function PanelCount({
  children,
  notes,
  ...props
}: ComponentProps<'span'> & { notes?: ReactNode }) {
  return (
    <>
      <span role='status' {...props}>
        {children}
      </span>
      {notes}
    </>
  );
}

export function OperatorQuestion(props: ComponentProps<'div'>) {
  return <div data-ask-zone='' {...props} />;
}

export function AnswerStatus(props: ComponentProps<'div'>) {
  return <div role='status' {...props} />;
}

export function QuestionRow({
  children,
  status,
  ...props
}: ComponentProps<typeof Button> & { status: ReactNode }) {
  return (
    <Button variant='simpleReverse' {...props}>
      <span className='flex w-full min-w-0 items-baseline justify-between gap-3 text-left'>
        <span className='min-w-0'>{children}</span>
        <span className='shrink-0'>{status}</span>
      </span>
    </Button>
  );
}

export function PanelSections<K extends string>({
  items,
  open,
  onChange,
  className,
}: {
  items: readonly {
    key: K;
    label: ReactNode;
    value?: ReactNode;
    disabled?: boolean;
    failed?: boolean;
    ask?: string;
  }[];
  open: K | null;
  onChange: (section: K | null) => void;
  className: string;
}) {
  return (
    <div className={className} data-panel-sections=''>
      {items.map(({ key, label, value, disabled, failed, ask }) => (
        <Button
          key={key}
          variant='simpleReverse'
          data-failed={failed || undefined}
          data-ask={ask}
          size='xs'
          disabled={disabled}
          aria-expanded={!disabled && open === key}
          onClick={() => onChange(open === key ? null : key)}
        >
          <small>{label}</small>
          <span>{value}</span>
        </Button>
      ))}
    </div>
  );
}
