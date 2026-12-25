import type { TeamMember } from 'api/proto-http/admin';
import type { ReactNode } from 'react';
import { Text } from 'ui';
import { specialtiesWord } from './model';
import { END_CELL, PersonIdentity } from './person-parts';

// One line of the people block: who · specialties · access · three dots. The line does
// not open; everything an editor changes lives behind the dots. A line with nothing behind them
// (yours, or anyone's for a reader) keeps an empty cell, so the right column stays one vertical.

export const PEOPLE_LINE =
  'grid min-h-9 min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-hairline py-0.5 max-md:min-h-11 max-md:gap-2 max-md:py-0 [&+&]:border-t';

export function PersonLine({
  member,
  specialties,
  phrase,
  after,
  menu,
}: {
  member: TeamMember;
  specialties?: string[];
  /** `admin`, the zones on, or `team` */
  phrase: string;
  /** green `sent` / `saved` after a password write, or the red word of a refused one */
  after?: { word: string; bad: boolean };
  /** the dots; none = an empty cell */
  menu?: ReactNode;
}) {
  const specialtyList = specialtiesWord(specialties);
  return (
    <div className={PEOPLE_LINE}>
      {specialtyList ? (
        <div className='grid min-w-0 items-center gap-x-4 gap-y-1 py-1.5 @2xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @2xl:py-0'>
          <PersonIdentity member={member} />
          <Text component='span' variant='label' className='pl-7 wrap-anywhere @2xl:pl-0'>
            {specialtyList}
          </Text>
        </div>
      ) : (
        <PersonIdentity member={member} />
      )}
      <Text component='span' variant='label' className='whitespace-nowrap text-right'>
        {phrase}
        {after && (
          <span
            className={after.bad ? 'ml-2 text-error' : 'ml-2 text-success'}
            role={after.bad ? 'alert' : 'status'}
          >
            {after.word}
          </span>
        )}
      </Text>
      {menu ?? <span className={END_CELL} />}
    </div>
  );
}
