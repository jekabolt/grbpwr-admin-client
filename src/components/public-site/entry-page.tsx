import { type ReactNode } from 'react';
import { Link, NavLink, useSearchParams } from 'react-router-dom';
import { Button } from 'ui';

import contours from './shirt-contours.json';
import { SleeveWalk } from './sleeve-walk';

const back = contours.find((piece) => piece.id === 'back')!;
const collar = contours.find((piece) => piece.id === 'collar')!;

// Both contours are taken from the graded pattern used on the product landing page.
export function PatternPlate() {
  return (
    <svg className='lk-pattern-plate' viewBox='0 0 405 360' aria-hidden='true'>
      <path className='lk-plate-grid' d='M25 25H380V335H25ZM25 180H380M202.5 25V335' />
      <path className='lk-plate-edge' d='M16 25H34M25 16V34M371 335H389M380 326V344' />
      <g transform='translate(198 155) rotate(-13) scale(1.11)'>
        <polygon className='lk-plate-echo' points={back.points[4]} />
        <polygon className='lk-plate-cut' points={back.points[1]} />
        <path className='lk-plate-edge' d='M0-48V50M-5-42l5-6 5 6M-5 44l5 6 5-6' />
      </g>
      <g transform='translate(221 283) rotate(9) scale(.46)'>
        <polygon className='lk-plate-echo' points={collar.points[4]} />
        <polygon className='lk-plate-cut' points={collar.points[1]} />
      </g>
    </svg>
  );
}

const pages = {
  login: { title: 'log in', otherLabel: 'new workspace', otherPath: '/signup' },
  signup: { title: 'new workspace', otherLabel: 'log in', otherPath: '/login' },
  new: { title: 'new workspace', otherLabel: 'workspaces', otherPath: '/' },
  reset: { title: 'reset password', otherLabel: 'log in', otherPath: '/login' },
  confirm: { title: 'confirm email', otherLabel: 'log in', otherPath: '/login' },
  restore: { title: 'restore account', otherLabel: 'log in', otherPath: '/login' },
};

export function EntryPage({
  mode,
  title,
  onBack,
  accountAction,
  firstWorkspace,
  mascot,
  switchMode,
  children,
}: {
  mode: keyof typeof pages;
  title?: string;
  onBack?: () => void;
  accountAction?: ReactNode;
  firstWorkspace?: boolean;
  mascot?: ReactNode;
  switchMode?: boolean;
  children: ReactNode;
}) {
  const page = pages[mode];
  const [params] = useSearchParams();
  // Carry only the explicit motion preview between the two beta forms.
  const preview =
    switchMode &&
    params.get('motion') === 'preview' &&
    window.location.hostname === 'beta.lekalo.studio'
      ? '?motion=preview'
      : '';
  const backInHeading = !!onBack || mode === 'reset' || mode === 'confirm';
  return (
    <main className='lk-entry' aria-labelledby='lk-entry-title'>
      <div
        className='lk-entry-layout'
        data-preview-motion={import.meta.env.DEV || !!preview || undefined}
      >
        <div
          className='lk-entry-content'
          data-mode={mode}
          data-switch-mode={switchMode}
          data-heading-back={backInHeading || undefined}
        >
          <div className='lk-entry-heading'>
            <h1 id='lk-entry-title' className={switchMode ? 'sr-only' : undefined}>
              {switchMode && mode === 'signup' ? 'sign up' : title ?? page.title}
            </h1>
            {onBack ? (
              <Button type='button' className='lk-entry-back' onClick={onBack}>
                <span aria-hidden='true'>←</span> back
              </Button>
            ) : (
              backInHeading && (
                <Link className='lk-entry-back' to={page.otherPath}>
                  <span aria-hidden='true'>←</span> {page.otherLabel}
                </Link>
              )
            )}
            {switchMode && (
              <nav className='lk-entry-modes' aria-label='Account access'>
                <NavLink to={`/login${preview}`}>log in</NavLink>
                <NavLink to={`/signup${preview}`}>sign up</NavLink>
              </nav>
            )}
          </div>
          {children}
          {!switchMode && !backInHeading && (mode !== 'new' || firstWorkspace) && (
            <div className='lk-entry-alternate'>
              {firstWorkspace ? (
                <Link to='/me'>my profile</Link>
              ) : (
                <Link to={page.otherPath}>{page.otherLabel}</Link>
              )}
              {accountAction}
            </div>
          )}
        </div>
        <div className='lk-entry-plate'>
          {mascot ? (
            <div className='lk-entry-guest'>{mascot}</div>
          ) : switchMode ? (
            <SleeveWalk />
          ) : (
            <PatternPlate />
          )}
        </div>
      </div>
    </main>
  );
}
