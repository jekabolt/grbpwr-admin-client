import { cn } from 'lib/utility';
import { CSSProperties, ReactNode } from 'react';

// Bold plain-language takeaway line that opens a block (the picker's .verdict).
export function Verdict({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('mb-stack font-bold text-textColor', className)}>{children}</p>;
}

// Muted footnote under a variant (.muted).
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mt-1.5 text-micro uppercase tracking-wide text-labelColor', className)}>
      {children}
    </div>
  );
}

// Strong balance-check strip (.chk) — the A=L+E / debits=credits / cash-matches assertion.
export function CheckStrip({
  tone = 'ok',
  label,
  value,
  className,
}: {
  tone?: 'ok' | 'bad';
  label: ReactNode;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mt-2 flex items-center justify-between gap-stack border p-stack font-bold',
        tone === 'ok' ? 'border-success text-success' : 'border-error text-error',
        className,
      )}
    >
      <span>{label}</span>
      <span className='tabular-nums'>{value}</span>
    </div>
  );
}

// Checklist row (.check-row) — a filled box when done, a hollow "·" box when pending.
export function CheckRow({ done, children }: { done?: boolean; children: ReactNode }) {
  return (
    <div className='flex items-center gap-2 py-1'>
      <span
        className={cn(
          'inline-flex h-[15px] w-[15px] flex-none items-center justify-center border border-textColor text-micro leading-none',
          done && 'bg-textColor text-bgColor',
        )}
      >
        {done ? '✓' : '·'}
      </span>
      <span>{children}</span>
    </div>
  );
}

// Two-column T-account frame (.tacct) with column + line helpers.
export function TAccount({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 border border-borderColor', className)}>{children}</div>
  );
}
export function TColumn({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className='border-r border-borderColor last:border-r-0'>
      <h4 className='border-b border-borderColor bg-pageBg px-stack py-1 text-micro font-bold uppercase tracking-wide text-labelColor'>
        {title}
      </h4>
      {children}
    </div>
  );
}
export function TLine({
  label,
  value,
  total,
  sub,
}: {
  label: ReactNode;
  value?: ReactNode;
  total?: boolean;
  sub?: boolean;
}) {
  if (sub) {
    return (
      <div className='border-b border-borderColor bg-pageBg/40 px-stack py-1 text-micro uppercase tracking-wide text-labelColor'>
        {label}
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex justify-between gap-stack px-stack py-1',
        total ? 'border-t border-textColor font-bold' : 'border-b border-borderColor',
      )}
    >
      <span>{label}</span>
      <span className='tabular-nums'>{value}</span>
    </div>
  );
}

// Waterfall (.wf) — a running-total story. Each row: label, a bar positioned by left/width %, value.
export function Waterfall({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col', className)}>{children}</div>;
}
// Stacked bar (.stack) — "where each € goes". Segments carry a shade (grayscale data-viz ramp, plus
// var(--color-success) for the kept-profit slice); a legend renders beneath.
export type StackSegment = { label: string; pct: number; shade: string };
export function StackedBar({ segments }: { segments: StackSegment[] }) {
  return (
    <>
      <div className='flex h-8.5 border border-textColor'>
        {segments.map((s, i) => (
          <div
            key={i}
            className='flex h-full items-center justify-center overflow-hidden whitespace-nowrap text-micro text-bgColor'
            style={{ width: `${clampPct(s.pct)}%`, background: s.shade }}
          >
            {s.pct >= 8 ? s.label : ''}
          </div>
        ))}
      </div>
      <div className='mt-2 flex flex-wrap gap-stack text-control text-labelColor'>
        {segments.map((s, i) => (
          <span key={i}>
            <i
              className='mr-1 inline-block h-2.5 w-2.5 align-middle'
              style={{ background: s.shade } as CSSProperties}
            />
            {s.label} {s.pct}%
          </span>
        ))}
      </div>
    </>
  );
}

// Grayscale ramp for stacked-bar cost segments (kept-profit uses the success token instead).
export const STACK_SHADES = ['#333333', '#666666', '#8a8a8a', '#b0b0b0', '#c9c9c9'];
export const STACK_PROFIT = 'var(--color-success)';

export function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}
