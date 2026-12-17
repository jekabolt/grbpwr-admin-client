import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';

import contours from './shirt-contours.json';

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
  login: {
    title: 'Log in',
    description: 'Open your Lekalo workspace.',
    otherText: 'New to Lekalo?',
    otherLabel: 'Create a workspace',
    otherPath: '/signup',
  },
  signup: {
    title: 'Create a workspace',
    description: 'Set up an account and choose an address for your team.',
    otherText: 'Already have an account?',
    otherLabel: 'Log in',
    otherPath: '/login',
  },
  new: {
    title: 'Create a workspace',
    description: 'Choose a name and a workspace address.',
    otherText: '',
    otherLabel: 'Your workspaces',
    otherPath: '/',
  },
  reset: {
    title: 'Reset your password',
    description: 'Enter the email address you use for Lekalo.',
    otherText: '',
    otherLabel: 'Back to log in',
    otherPath: '/login',
  },
  confirm: {
    title: 'Confirm your email',
    description: 'Use the confirmation code sent to your email address.',
    otherText: '',
    otherLabel: 'Back to log in',
    otherPath: '/login',
  },
};

export function EntryPage({
  mode,
  title,
  description,
  accountAction,
  children,
}: {
  mode: keyof typeof pages;
  title?: string;
  description?: string;
  accountAction?: ReactNode;
  children: ReactNode;
}) {
  const page = pages[mode];
  return (
    <main className='lk-entry' aria-labelledby='lk-entry-title'>
      <div className='lk-entry-layout'>
        <div className='lk-entry-content'>
          <div className='lk-entry-heading'>
            <h1 id='lk-entry-title'>{title ?? page.title}</h1>
            <p>{description ?? page.description}</p>
          </div>
          {children}
          <div className='lk-entry-alternate'>
            {page.otherText && <span>{page.otherText}</span>}
            <Link to={page.otherPath}>{page.otherLabel}</Link>
            {accountAction}
          </div>
        </div>
        <div className='lk-entry-plate' aria-hidden='true'>
          <PatternPlate />
        </div>
      </div>
    </main>
  );
}
