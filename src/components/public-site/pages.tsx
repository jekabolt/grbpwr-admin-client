import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Button, Input, Section } from 'ui';

import { PatternPlate } from './entry-page';
import receiveRun from './receive-run.webp';
import runPlan from './run-plan.webp';
import { PatternStudy } from './pattern-study';
import { CONTACT } from './site-shell';
import techCard from './tech-card.webp';

const workflow = [
  {
    label: 'Tech card',
    image: techCard,
    alt: 'Tech card for a dust bag with its makes and release checklist',
  },
  {
    label: 'Production run',
    image: runPlan,
    alt: 'Production run with planned quantities and material costs',
  },
  {
    label: 'Batch receipt',
    image: receiveRun,
    alt: 'Production run after the finished batch has been received',
  },
];

export function Landing({ signedIn, children }: { signedIn: boolean; children?: ReactNode }) {
  const [email, setEmail] = useState('');
  const [themeColor] = useState(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-highlightColor').trim(),
  );
  const hero = useRef<HTMLElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  const [atTop, setAtTop] = useState(true);

  useEffect(() => {
    const section = hero.current;
    if (!section) return;
    // Keep the browser tint until the hero has scrolled past the top edge.
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting));
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const syncTop = () => setAtTop(window.scrollY <= 0);
    syncTop();
    window.addEventListener('scroll', syncTop, { passive: true });
    return () => window.removeEventListener('scroll', syncTop);
  }, []);

  function requestNewsletter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = encodeURIComponent(
      `Please send Lekalo Studio newsletter updates to ${email.trim()}.`,
    );
    window.location.href = `mailto:${CONTACT}?subject=Lekalo%20newsletter&body=${body}`;
  }

  return (
    <main>
      <section ref={hero} className='lk-pattern-hero' aria-labelledby='lk-title'>
        {heroVisible && (
          <>
            <meta name='theme-color' content={themeColor} />
            <div className='lk-hero-edge lk-hero-edge-top' aria-hidden='true' />
          </>
        )}
        {atTop && <div className='lk-hero-edge lk-hero-edge-bottom' aria-hidden='true' />}
        <div className='lk-pattern-hero-copy'>
          <h1 id='lk-title'>
            <span>From tech card</span> <span>to production.</span>
          </h1>
          <p>Develop styles, approve samples, and run production in one workspace.</p>
          <div className='lk-pattern-hero-actions'>
            <Button asChild variant='simpleReverse' size='lg'>
              <Link to={signedIn ? '/new' : '/signup'}>Create workspace</Link>
            </Button>
            <Link to='#production-workflow'>
              {children ? 'Explore the sample shirt ↓' : 'See the production run ↓'}
            </Link>
          </div>
        </div>
        <PatternStudy shirtOnly={!!children} />
      </section>
      <div className='lk-pattern-spacer' aria-hidden='true' />
      {children ?? (
        <section
          className='lk-pattern-workflow'
          id='production-workflow'
          aria-labelledby='lk-workflow-title'
        >
          <h2 id='lk-workflow-title'>Inside Lekalo Studio</h2>
          <WorkflowScreens />
        </section>
      )}
      <div className='lk-pattern-spacer' aria-hidden='true' />
      <section className='lk-newsletter' id='newsletter' aria-labelledby='lk-newsletter-title'>
        <div className='lk-newsletter-copy'>
          <h2 id='lk-newsletter-title'>The Lekalo newsletter</h2>
          <p>Product updates and workflow tips for apparel teams.</p>
        </div>
        <form onSubmit={requestNewsletter}>
          <label className='sr-only' htmlFor='newsletter-email'>
            Email address
          </label>
          <div className='lk-newsletter-row'>
            <Input
              name='newsletter-email'
              type='email'
              autoComplete='email'
              placeholder='YOUR EMAIL'
              value={email}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setEmail(event.target.value)}
              required
            />
            <Button variant='main' size='lg' type='submit' aria-describedby='newsletter-action'>
              SUBSCRIBE
            </Button>
          </div>
          <p id='newsletter-action' className='sr-only'>
            Opens an email to Lekalo.
          </p>
        </form>
      </section>
    </main>
  );
}

function WorkflowScreens() {
  return (
    <div className='lk-hero-workflow'>
      <ol aria-label='From tech card to batch receipt'>
        {workflow.map(({ label, image, alt }) => (
          <li key={label}>
            <figure>
              <figcaption>{label}</figcaption>
              <img src={image} width={800} height={450} alt={alt} loading='lazy' />
            </figure>
          </li>
        ))}
      </ol>
      <Link to='/help#production-run'>See how a run works</Link>
    </div>
  );
}

const helpTopics = [
  ['account-and-workspaces', 'Account and workspaces'],
  ['tech-card-setup', 'Tech cards'],
  ['production-run', 'Production runs'],
  ['contact-support', 'Contact support'],
] as const;

export function HelpCenter({ signedIn }: { signedIn: boolean }) {
  return (
    <main className='lk-article lk-help'>
      <header className='lk-page-heading'>
        <h1>Help Center</h1>
        <p>Set up your workspace, build a tech card, and track your first production run.</p>
      </header>
      <div className='lk-reading-layout'>
        <nav className='lk-reading-index' aria-label='Help topics'>
          <p>On this page</p>
          <ul>
            {helpTopics.map(([id, name]) => (
              <li key={id}>
                <Link to={`#${id}`}>
                  {name}
                  <span aria-hidden='true'>↘</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className='lk-article-content'>
          <Section title='Account and workspaces' id='account-and-workspaces'>
            <p>
              <Link to={signedIn ? '/new' : '/signup'}>Create a workspace</Link> and confirm your
              email to get started. If you already have an account, <Link to='/login'>log in</Link>{' '}
              and choose a workspace.
            </p>
            <p>
              <Link to='/reset'>Reset your password</Link> if you cannot sign in.
            </p>
          </Section>
          <Section title='Set up a tech card' id='tech-card-setup'>
            <p>
              Create a tech card for each style. Add its flats, measurements, bill of materials, and
              pattern files. Keep fitting notes and sample changes on the card as you develop the
              style.
            </p>
            <p>Use the sign-off and release checklist to see what still needs review.</p>
          </Section>
          <Section title='From tech card to production run' id='production-run'>
            <ol>
              <li>Review the style’s materials, patterns, sizing, and assembly instructions.</li>
              <li>
                Open Production Runs and create a run from the tech card. Set the planned
                quantities.
              </li>
              <li>
                Review the material plan. Issue materials and prepare cutting where the run requires
                it.
              </li>
              <li>Receive the finished batch into stock and record its actual costs.</li>
            </ol>
          </Section>
          <Section title='Contact support' id='contact-support'>
            <p>
              Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. Include your workspace address
              and the step you were on.
            </p>
          </Section>
        </div>
      </div>
    </main>
  );
}

export function OurStory({ signedIn }: { signedIn: boolean }) {
  return (
    <main className='lk-story'>
      <section className='lk-story-hero' aria-labelledby='lk-story-title'>
        <div>
          <h1 id='lk-story-title'>Our Story</h1>
          <p>We built Lekalo around the work of making a garment.</p>
        </div>
        <PatternPlate />
      </section>
      <div className='lk-pattern-spacer' aria-hidden='true' />
      <section className='lk-story-body' aria-label='Why we built Lekalo Studio'>
        <div>
          <h2>One style, many hands</h2>
          <p>
            Making one style means coordinating drawings, patterns, materials, fittings, and a
            production plan. We built Lekalo to keep that work connected as it passes between
            designers, pattern makers, and production teams.
          </p>
        </div>
        <div>
          <h2>From the sample to the floor</h2>
          <p>
            The tech card follows a garment through samples and approvals. Patterns and materials
            feed into cutting and costing, then the production run carries the work through
            quantities and batch receipts.
          </p>
        </div>
        <WorkflowScreens />
        <Button asChild variant='main' size='lg' className='lk-story-cta'>
          <Link to={signedIn ? '/new' : '/signup'}>Create workspace</Link>
        </Button>
      </section>
    </main>
  );
}
