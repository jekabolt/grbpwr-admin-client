import { Link } from 'react-router-dom';
import { Button } from 'ui';

export function CategoryButton({
  href,
  children,
  disabled = false,
  variant = 'default',
}: {
  href: string;
  children: React.ReactNode;
  disabled?: boolean;
  variant?: 'default' | 'underline';
}) {
  return (
    <Button
      asChild={!disabled}
      variant={variant}
      size='sm'
      className='inline-flex min-w-8 shrink-0 items-center justify-center whitespace-nowrap hover:underline'
      disabled={disabled}
    >
      {disabled ? <>{children}</> : <Link to={href}>{children}</Link>}
    </Button>
  );
}
