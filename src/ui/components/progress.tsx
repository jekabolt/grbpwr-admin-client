import { cn } from 'lib/utility';

/** Use a percentage for measurable work. Omit it while the duration is unknown. */
export function Progress({
  value,
  className,
  reverse = false,
  label = value == null ? 'Loading' : 'Progress',
}: {
  value?: number;
  className?: string;
  reverse?: boolean;
  label?: string;
}) {
  const pct = value == null ? undefined : Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className={cn(
        'h-1 w-full overflow-hidden',
        reverse ? 'bg-bgColor/20' : 'bg-hairline',
        className,
      )}
      role='progressbar'
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn(
          'h-full',
          reverse ? 'bg-bgColor' : 'bg-textColor',
          pct === undefined
            ? 'w-1/3 animate-[toastShuttle_1.2s_linear_infinite] motion-reduce:mx-auto motion-reduce:animate-none'
            : 'transition-[width] duration-200 motion-reduce:transition-none',
        )}
        style={pct === undefined ? undefined : { width: `${pct}%` }}
      />
    </div>
  );
}
