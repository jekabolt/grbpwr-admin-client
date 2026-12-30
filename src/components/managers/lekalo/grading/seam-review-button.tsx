import { ChevronRightIcon, Pill } from 'ui';

export const seamReviewLayout = 'flex min-h-8 items-center justify-center gap-2';
export function SeamReviewLabel({
  count,
  expanded,
  details,
}: {
  count: number;
  expanded: boolean;
  details?: boolean;
}) {
  return (
    <>
      {count ? 'Check seams' : details ? 'Fit details' : 'Seams'}
      {!!count && (
        <Pill tone='ink' className='text-current border-current'>
          {count}
        </Pill>
      )}
      <ChevronRightIcon
        width={14}
        height={14}
        className={expanded ? '-rotate-90' : 'rotate-90'}
        aria-hidden
      />
    </>
  );
}
