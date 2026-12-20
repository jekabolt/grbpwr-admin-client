import { type ChangeEvent, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Accordion, BackLink, Button, DataTable, EmptyCell, Input } from 'ui';

import { CONTACT } from './site-shell';

const plans = [
  {
    name: 'Solo',
    purpose: 'Write tech packs',
    group: 'Tech packs',
    rate: 40,
    min: 500,
    max: 4000,
    features: ['Tech cards and flats', 'Bill of materials', 'Tech pack PDF'],
  },
  {
    name: 'Brand',
    purpose: 'Develop and fit styles',
    group: 'Product development',
    includes: 'Solo',
    rate: 60,
    min: 500,
    max: 4000,
    features: ['Patterns and colorways', 'Samples and fitting rounds'],
  },
  {
    name: 'Studio',
    purpose: 'Run production',
    group: 'Production',
    includes: 'Brand',
    rate: 220,
    min: 1000,
    max: 8000,
    features: ['Cutting and material stock', 'Costing and production runs'],
  },
] as const;

const billingPeriods = ['Monthly', 'Yearly'] as const;
const yearlyDiscount = 40;
const creditMilestones = [500, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
const creditPacks = [1000, 2500, 5000];
const whole = new Intl.NumberFormat('en-GB');
const money = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const faqs = [
  {
    question: 'How much is billed on a yearly plan?',
    answer:
      'Choose Yearly to see the monthly equivalent. The plan setup shows the full yearly estimate.',
  },
  {
    question: 'Does yearly billing change my credit allowance?',
    answer:
      'Your selected allowance is still shown per month. The billing period changes the price and when it is paid.',
  },
  {
    question: 'Can I request a different number of credits?',
    answer:
      'Choose a plan to see its available allowances. Contact us if you need a different amount.',
  },
  {
    question: 'Can I add credits for just one project?',
    answer:
      'Ask for a one-time top-up quote in Credit Add-ons and tell us how many credits you need.',
  },
];

type Plan = (typeof plans)[number];
type BillingPeriod = (typeof billingPeriods)[number];

function monthlyPrice(plan: Plan, credits: number, yearly: boolean) {
  return (plan.rate * credits * (yearly ? 100 - yearlyDiscount : 100)) / (plan.min * 100);
}

const planSlug = (plan: Plan) => plan.name.toLowerCase();
const billingSearch = (billing: BillingPeriod) => (billing === 'Yearly' ? 'billing=yearly' : '');

function BillingSwitch({
  billing,
  onChange,
}: {
  billing: BillingPeriod;
  onChange: (billing: BillingPeriod) => void;
}) {
  return (
    <fieldset className='lk-billing'>
      <legend className='sr-only'>Billing period</legend>
      <div className='lk-billing-options'>
        {billingPeriods.map((period) => (
          <label key={period}>
            <Input
              id={`lk-billing-${period.toLowerCase()}`}
              name='lk-billing'
              type='radio'
              value={period}
              checked={billing === period}
              className='sr-only'
              onChange={() => onChange(period)}
            />
            <span>{period}</span>
          </label>
        ))}
      </div>
      <p className='lk-billing-saving'>Save {yearlyDiscount}% with yearly billing</p>
    </fieldset>
  );
}

const planRail = [plans[plans.length - 1], ...plans, plans[0]];

function PlanOffer({
  plan,
  billing,
  centered,
  mirror,
}: {
  plan: Plan;
  billing: BillingPeriod;
  centered: boolean;
  mirror: boolean;
}) {
  const yearly = billing === 'Yearly';
  const monthly = monthlyPrice(plan, plan.min, yearly);
  const featured = plan.name === 'Brand';
  const query = billingSearch(billing);

  return (
    <article
      className={featured ? 'lk-price-plan lk-price-featured' : 'lk-price-plan'}
      aria-label={mirror ? undefined : `${plan.name} plan`}
      aria-hidden={mirror || undefined}
      data-mirror={mirror || undefined}
      data-centered={centered}
    >
      <div>
        <h2>{plan.name}</h2>
        <p>{plan.purpose}</p>
      </div>
      <div className='lk-price-amount'>
        <p className='lk-price-line'>
          <strong>{money.format(monthly)}</strong>
          <span>/ month</span>
        </p>
        <p className='lk-price-billed'>{yearly ? 'Billed yearly' : 'Billed monthly'}</p>
      </div>
      <p className='lk-price-allowance'>{whole.format(plan.min)} credits / month</p>
      <ul aria-label={`${plan.name} features`}>
        {'includes' in plan && <li>Everything in {plan.includes}</li>}
        {plan.features.map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
      {mirror ? (
        <span className='lk-plan-mirror-action'>Choose {plan.name}</span>
      ) : (
        <Button asChild variant={featured ? 'main' : 'secondary'} size='lg'>
          <Link to={`/pricing/${planSlug(plan)}${query ? `?${query}` : ''}`}>
            Choose {plan.name}
          </Link>
        </Button>
      )}
    </article>
  );
}

function centerPlan(rail: HTMLDivElement, index: number, behavior: ScrollBehavior) {
  const card = rail.children[index] as HTMLElement | undefined;
  if (!card || rail.scrollWidth <= rail.clientWidth) return;
  rail.scrollTo({ left: card.offsetLeft + (card.offsetWidth - rail.clientWidth) / 2, behavior });
}

function PlanDeck({ billing, initial }: { billing: BillingPeriod; initial: number }) {
  const railRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef(initial);
  const [current, setCurrent] = useState(initial);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    let settleTimer: number;
    const centerCurrent = () => centerPlan(rail, currentRef.current + 1, 'instant');
    const onScroll = () => {
      if (rail.scrollWidth <= rail.clientWidth) return;
      const center = rail.scrollLeft + rail.clientWidth / 2;
      let nearest = 0;
      let distance = Number.POSITIVE_INFINITY;
      Array.from(rail.children).forEach((child, index) => {
        const card = child as HTMLElement;
        const delta = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
        if (delta < distance) {
          nearest = index;
          distance = delta;
        }
      });
      const planIndex = (nearest + plans.length - 1) % plans.length;
      if (planIndex !== currentRef.current) {
        currentRef.current = planIndex;
        setCurrent(planIndex);
      }
      window.clearTimeout(settleTimer);
      // When a swipe ends on a repeated edge, move to its matching real card.
      if (nearest === 0 || nearest === planRail.length - 1) {
        settleTimer = window.setTimeout(centerCurrent, 140);
      }
    };
    centerCurrent();
    const resize = new ResizeObserver(centerCurrent);
    resize.observe(rail);
    rail.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      resize.disconnect();
      rail.removeEventListener('scroll', onScroll);
      window.clearTimeout(settleTimer);
    };
  }, []);

  return (
    <section className='lk-plan-deck' aria-label='Plans'>
      <div className='lk-price-grid' id='lk-price-cards' ref={railRef}>
        {planRail.map((plan, index) => (
          <PlanOffer
            key={`${plan.name}-${index}`}
            billing={billing}
            plan={plan}
            centered={current === index - 1}
            mirror={index === 0 || index === planRail.length - 1}
          />
        ))}
      </div>
      <div className='lk-plan-pagination' role='group' aria-label='Scroll to a plan'>
        {plans.map((plan, index) => (
          <Button
            key={plan.name}
            type='button'
            aria-label={`Show ${plan.name}`}
            aria-controls='lk-price-cards'
            aria-current={current === index ? 'true' : undefined}
            onClick={() => {
              if (!railRef.current) return;
              const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
              centerPlan(railRef.current, index + 1, reduced ? 'instant' : 'smooth');
            }}
          >
            <span aria-hidden='true' />
          </Button>
        ))}
      </div>
    </section>
  );
}

function ComparePlans({ yearly }: { yearly: boolean }) {
  return (
    <section className='lk-price-section' id='compare-plans' aria-labelledby='lk-compare-heading'>
      <h2 id='lk-compare-heading'>Compare Plans</h2>
      <DataTable className='lk-compare'>
        <caption className='sr-only'>Features and credit ranges by plan</caption>
        <thead>
          <tr>
            <th scope='col'>Features</th>
            {plans.map((plan) => (
              <th key={plan.name} scope='col'>
                {plan.name}
                <span className='lk-compare-rate'>
                  From <span>{money.format(monthlyPrice(plan, plan.min, yearly))}/mo</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope='row'>Credits per month</th>
            {plans.map((plan) => (
              <td key={plan.name}>
                {whole.format(plan.min)}
                <wbr />–{whole.format(plan.max)}
              </td>
            ))}
          </tr>
        </tbody>
        {plans.map(({ group, features }, level) => (
          <tbody key={group}>
            <tr data-group=''>
              <th scope='rowgroup' colSpan={plans.length + 1}>
                {group}
              </th>
            </tr>
            {features.map((feature) => (
              <tr key={feature}>
                <th scope='row'>{feature}</th>
                {plans.map(({ name }, index) => (
                  <td key={name}>
                    <span aria-hidden='true'>{index >= level ? '✓' : <EmptyCell />}</span>
                    <span className='sr-only'>{index >= level ? 'Included' : 'Unavailable'}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </DataTable>
    </section>
  );
}

function PricingDetails({ yearly }: { yearly: boolean }) {
  return (
    <div className='lk-price-details'>
      <ComparePlans yearly={yearly} />
      <section
        className='lk-price-section'
        id='credit-add-ons'
        aria-labelledby='lk-add-ons-heading'
      >
        <h2 id='lk-add-ons-heading'>Credit Add-ons</h2>
        <p>Need more credits for a project? Ask about a one-time top-up.</p>
        <ul className='lk-credit-packs'>
          {creditPacks.map((pack) => (
            <li key={pack}>
              <p>
                <strong>{whole.format(pack)}</strong> credits
              </p>
              <Button asChild variant='secondary' size='lg'>
                <a
                  aria-label={`Ask for a quote for ${whole.format(pack)} credits`}
                  href={`mailto:${CONTACT}?subject=${encodeURIComponent(`Lekalo credit top-up: ${whole.format(pack)} credits`)}`}
                >
                  Ask for a quote
                </a>
              </Button>
            </li>
          ))}
        </ul>
      </section>
      <section className='lk-price-section' id='how-credits-work' aria-labelledby='lk-how-heading'>
        <h2 id='lk-how-heading'>How Credits Work</h2>
        <dl className='lk-credit-guide'>
          <div>
            <dt>Monthly allowance</dt>
            <dd>
              Choose a credit allowance for your plan. Paying yearly changes the price, while the
              allowance stays monthly.
            </dd>
          </div>
          <div>
            <dt>Usage</dt>
            <dd>Fabric renders and 3D generation use credits. The cost depends on the task.</dd>
          </div>
          <div>
            <dt>One-time top-ups</dt>
            <dd>
              <a href='#credit-add-ons'>Request a credit add-on</a> when a project needs more.
            </dd>
          </div>
        </dl>
      </section>
      <section className='lk-price-section' id='pricing-faqs' aria-labelledby='lk-faq-heading'>
        <h2 id='lk-faq-heading'>FAQs</h2>
        <div className='lk-pricing-faqs'>
          {faqs.map(({ question, answer }) => (
            <Accordion key={question} className='lk-pricing-faq' title={question}>
              <p>{answer}</p>
            </Accordion>
          ))}
        </div>
        <Link className='lk-pricing-help' to='/help'>
          Visit Help Center
        </Link>
      </section>
    </div>
  );
}

export function Pricing() {
  const [search, setSearch] = useSearchParams();
  const billing = search.get('billing') === 'yearly' ? 'Yearly' : 'Monthly';
  const requested = plans.findIndex((plan) => planSlug(plan) === search.get('plan'));

  function changeBilling(period: BillingPeriod) {
    setSearch(
      (current) => {
        const next = new URLSearchParams(current);
        if (period === 'Yearly') next.set('billing', 'yearly');
        else next.delete('billing');
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }

  return (
    <main className='lk-pricing'>
      <header className='lk-price-header'>
        <div>
          <h1>Pricing</h1>
          <p className='lk-price-note'>Example prices</p>
        </div>
        <BillingSwitch billing={billing} onChange={changeBilling} />
      </header>
      <PlanDeck billing={billing} initial={requested < 0 ? 1 : requested} />
      <PricingDetails yearly={billing === 'Yearly'} />
    </main>
  );
}

function PlanSetup({ plan, startingBilling }: { plan: Plan; startingBilling: BillingPeriod }) {
  const [billing, setBilling] = useState(startingBilling);
  const [units, setUnits] = useState(0);
  const allowances = creditMilestones.filter((amount) => amount >= plan.min && amount <= plan.max);
  const credits = allowances[units];
  const monthly = monthlyPrice(plan, credits, billing === 'Yearly');
  const yearly = billing === 'Yearly';
  const billed = money.format(yearly ? monthly * 12 : monthly);
  const back = new URLSearchParams(billingSearch(billing));
  back.set('plan', planSlug(plan));
  const subject = encodeURIComponent(`Lekalo ${plan.name} plan`);
  const body = encodeURIComponent(
    `I'd like a quote for the ${plan.name} plan.\r\n${billing} billing\r\n${whole.format(credits)} credits per month`,
  );

  return (
    <main className='lk-pricing lk-plan-setup'>
      <BackLink className='lk-plan-back' to={`/pricing?${back}`}>
        Back to plans
      </BackLink>
      <header className='lk-plan-heading'>
        <h1>{plan.name} plan</h1>
        <p>Choose your billing period and monthly credits.</p>
      </header>
      <div className='lk-plan-setup-grid'>
        <section className='lk-plan-configuration' aria-label='Configure your plan'>
          <BillingSwitch billing={billing} onChange={setBilling} />
          <div className='lk-price-credits'>
            <div className='lk-credit-label'>
              <label htmlFor='lk-credit-slider'>Credits per month</label>
              <output htmlFor='lk-credit-slider'>{whole.format(credits)}</output>
            </div>
            <Input
              name='lk-credit-slider'
              className='lk-credit-range'
              type='range'
              min={0}
              max={allowances.length - 1}
              step={1}
              value={units}
              aria-valuetext={`${whole.format(credits)} credits per month`}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setUnits(event.target.valueAsNumber)
              }
            />
            <div className='lk-credit-marks' aria-hidden='true'>
              {allowances.map((amount, index) => (
                <span key={amount} style={{ left: `${(index / (allowances.length - 1)) * 100}%` }}>
                  {amount / 1000}k
                </span>
              ))}
            </div>
          </div>
        </section>
        <section className='lk-plan-summary' aria-label='Plan summary'>
          <h2>Example estimate</h2>
          <div className='lk-price-amount' aria-live='polite'>
            <p className='lk-price-line'>
              <strong>{money.format(monthly)}</strong>
              <span>/ month</span>
            </p>
            <p>
              {billed} billed {yearly ? 'yearly' : 'monthly'}
            </p>
          </div>
          <Button asChild variant='main' size='lg'>
            <a href={`mailto:${CONTACT}?subject=${subject}&body=${body}`}>Request a quote</a>
          </Button>
          <p className='sr-only'>Opens an email with your plan details.</p>
        </section>
      </div>
    </main>
  );
}

export function PricingPlan() {
  const { plan: slug } = useParams();
  const [search] = useSearchParams();
  const plan = plans.find((candidate) => planSlug(candidate) === slug);
  if (!plan) return <Navigate to='/pricing' replace />;
  return (
    <PlanSetup
      key={plan.name}
      plan={plan}
      startingBilling={search.get('billing') === 'yearly' ? 'Yearly' : 'Monthly'}
    />
  );
}
