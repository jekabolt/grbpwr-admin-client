import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Button } from 'ui';

import mark from './lekalo-mark.svg';
import lockup from './lekalo-lockup-white.svg';
import './site.css';
import './public-pages.css';

export const CONTACT = 'hello@lekalo.studio';

const HEADER_BOTTOM = 56; // 8px top inset + 48px bar
const SCROLL_TOLERANCE = 8;

// Accumulate small trackpad movements and ignore overscroll at either end of the page.
function useHeaderHidden(menuOpen: boolean) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (menuOpen) {
      setHidden(false);
      return;
    }

    let pivot = window.scrollY;
    let hiding = false;
    const onScroll = () => {
      const bottom = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, bottom));
      pivot = hiding ? Math.max(pivot, y) : Math.min(pivot, y);

      if (y > HEADER_BOTTOM && Math.abs(y - pivot) < SCROLL_TOLERANCE) return;
      const next = y > HEADER_BOTTOM && y > pivot;
      pivot = y;
      if (hiding === next) return;
      hiding = next;
      setHidden(next);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [menuOpen]);

  return !menuOpen && hidden;
}

function SiteHeader({ signedIn, home }: { signedIn: boolean; home: string }) {
  const { pathname, hash } = useLocation();
  const atWorkflow = pathname === home && hash === '#production-workflow';
  const [open, setOpen] = useState(false);
  const [pointerMotion, setPointerMotion] = useState(false);
  const hidden = useHeaderHidden(open);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname, hash]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnDesktop = () => {
      if (!toggle.current?.offsetWidth) {
        setPointerMotion(false);
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', closeOnDesktop);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', closeOnDesktop);
    };
  }, [open]);

  function openWithKeyboard() {
    setOpen(true);
    requestAnimationFrame(() => nav.current?.querySelector('a')?.focus());
  }

  const create = (
    <Link
      to={signedIn ? '/new' : '/signup'}
      className='lk-header-create'
      aria-label='new workspace'
    >
      + new workspace
    </Link>
  );

  return (
    <header className='lk-header' data-hidden={hidden}>
      <nav
        ref={nav}
        aria-label='Main navigation'
        data-motion={pointerMotion}
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
            setOpen(false);
        }}
        onKeyDown={(event) => {
          setPointerMotion(false);
          if (event.target === toggle.current && event.key === 'ArrowDown') {
            event.preventDefault();
            openWithKeyboard();
            return;
          }
          if (!open || event.key !== 'Escape') return;
          setOpen(false);
          toggle.current?.focus();
        }}
      >
        <Button
          ref={toggle}
          type='button'
          className='lk-nav-toggle'
          aria-label='menu'
          aria-expanded={open}
          aria-controls='lk-nav-links'
          onClick={(event: MouseEvent<HTMLButtonElement>) => {
            setPointerMotion(event.detail > 0);
            if (
              event.detail > 0 &&
              window.matchMedia('(prefers-reduced-motion: no-preference)').matches
            ) {
              event.currentTarget.animate(
                [{ scale: '1' }, { scale: '0.92', offset: 0.28 }, { scale: '1' }],
                { duration: 230, easing: 'ease-out' },
              );
            }
            if (!open && event.detail === 0) openWithKeyboard();
            else setOpen(!open);
          }}
        >
          menu <span aria-hidden='true'>↓</span>
        </Button>
        <div id='lk-nav-links' className='lk-nav-links' onClick={() => setOpen(false)}>
          <Link
            to={home + '#production-workflow'}
            aria-current={atWorkflow ? 'location' : undefined}
            onClick={() => {
              if (atWorkflow) document.getElementById('production-workflow')?.scrollIntoView();
            }}
          >
            product
          </Link>
          <NavLink to='/pricing'>pricing</NavLink>
          <NavLink to='/help'>help</NavLink>
          {create}
        </div>
      </nav>
      <Link
        to={home}
        className='lk-mark'
        aria-label='Lekalo Studio home'
        onClick={() => {
          if (pathname === home) window.scrollTo(0, 0);
        }}
      >
        <img src={mark} alt='' width={128} height={128} />
        <span>
          <b>
            lekalo<span className='lk-mark-dot'>.</span>
          </b>
          studio
        </span>
      </Link>
      <div className='lk-account'>
        <NavLink to={signedIn ? '/' : '/login'} end>
          {signedIn ? 'workspaces' : 'log in'}
        </NavLink>
        {create}
      </div>
    </header>
  );
}

function SiteFooter({ home }: { home: string }) {
  return (
    <footer className='lk-footer'>
      <div className='lk-footer-grid'>
        <nav className='lk-footer-group' aria-label='About'>
          <strong>About</strong>
          <ul>
            <li>
              <NavLink to='/pricing'>Pricing</NavLink>
            </li>
            <li>
              <NavLink to='/help'>Help Center</NavLink>
            </li>
            <li>
              <NavLink to='/our-story'>Our Story</NavLink>
            </li>
          </ul>
        </nav>
        <nav className='lk-footer-group' aria-label='Legal'>
          <strong>Legal</strong>
          <ul>
            <li>
              <NavLink to='/terms'>Terms</NavLink>
            </li>
            <li>
              <NavLink to='/privacy'>Privacy</NavLink>
            </li>
          </ul>
        </nav>
        <div className='lk-footer-group'>
          <strong>Connect</strong>
          <ul>
            <li>
              <Link to={home + '#newsletter'}>Newsletter</Link>
            </li>
          </ul>
        </div>
        <div className='lk-footer-group'>
          <strong>Contact</strong>
          <ul>
            <li>
              <a href={`mailto:${CONTACT}`}>
                hello@
                <wbr />
                lekalo.studio
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className='lk-footer-brand'>
        <a className='lk-footer-mark' href='#lk-top' aria-label='Lekalo Studio, back to top'>
          <img src={lockup} width={502} height={112} alt='' />
        </a>
      </div>
    </footer>
  );
}

export function PublicSite({
  children,
  signedIn,
  home = signedIn ? '/overview' : '/',
}: {
  children: ReactNode;
  signedIn: boolean;
  home?: string;
}) {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const title = document.querySelector('.lk-site main h1')?.textContent?.trim();
    document.title = title ? `${title} | Lekalo Studio` : 'Lekalo Studio';
    if (hash && !hash.includes('=')) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash]);

  return (
    <div id='lk-top' className='lk-site'>
      <SiteHeader signedIn={signedIn} home={home} />
      {children}
      <SiteFooter home={home} />
    </div>
  );
}
