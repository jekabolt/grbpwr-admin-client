import { Button, TrashIcon } from 'ui';

export function TechPackDeleteButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type='button'
      variant='default'
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className='inline-grid size-8 shrink-0 place-items-center text-labelColor hover:bg-error/8 hover:text-error focus-visible:outline-offset-0 disabled:hover:bg-transparent disabled:hover:text-labelColor'
    >
      <TrashIcon width={16} height={16} aria-hidden />
    </Button>
  );
}
