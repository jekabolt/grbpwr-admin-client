import { type ChangeEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Accordion, Button, DataTable, EmptyCell, Input } from 'ui';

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
    answer: 'Switch to Yearly to see the monthly equivalent and the total for 12 months.',
  },
  {
    question: 'Does yearly billing change my credit allowance?',
    answer:
      'Your selected allowance is still shown per month. The billing period changes the price and when it is paid.',
  },
  {
    question: 'Can I request a different number of credits?',
    answer:
      'Use the slider to compare the available amounts. Contact us for a different allowance.',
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

function PlanEstimate({
  plan,
  yearly,
  requested,
  onSelect,
}: {
  plan: Plan;
  yearly: boolean;
  requested: number;
  onSelect: () => void;
}) {
  const credits = Math.max(plan.min, Math.min(plan.max, requested));
  const monthly = monthlyPrice(plan, credits, yearly);
  const yearlyTotal = monthlyPrice(plan, credits, true) * 12;
  const featured = plan.name === 'Brand';

  return (
    <article className={featured ? 'lk-price-plan lk-price-featured' : 'lk-price-plan'}>
      <div>
        <h2>
          <Button
            className='lk-plan-select'
            aria-label={`${plan.name} default credits`}
            onClick={onSelect}
          >
            {plan.name}
          </Button>
        </h2>
        <p>{plan.purpose}</p>
      </div>
      <div className='lk-price-amount' aria-live='polite'>
        <div className='lk-price-line'>
          <strong>{money.format(monthly)}</strong>
          <span>/ month</span>
        </div>
        <p className='lk-yearly-total' aria-hidden={!yearly}>
          {money.format(yearlyTotal)} billed yearly
        </p>
      </div>
      <p className='lk-price-allowance'>
        {whole.format(credits)} credits / month
        {credits !== requested && <span> · {credits > requested ? 'plan min.' : 'plan max.'}</span>}
      </p>
      <ul aria-label={`${plan.name} features`}>
        {'includes' in plan && <li>Everything in {plan.includes}</li>}
        {plan.features.map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
      <Button asChild variant={featured ? 'main' : 'secondary'} size='lg'>
        <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(`Lekalo ${plan.name} plan`)}`}>
          Ask about {plan.name}
        </a>
      </Button>
    </article>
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
                  From {money.format(monthlyPrice(plan, plan.min, yearly))} / mo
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
  const [billing, setBilling] = useState<BillingPeriod>('Monthly');
  const [milestone, setMilestone] = useState(0);
  const credits = creditMilestones[milestone];

  return (
    <main className='lk-pricing'>
      <div className='lk-price-header'>
        <div>
          <h1>Pricing</h1>
          <p className='lk-price-note'>Example prices</p>
        </div>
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
                  onChange={() => setBilling(period)}
                />
                <span>{period}</span>
              </label>
            ))}
          </div>
          <p className='lk-billing-saving'>Save {yearlyDiscount}% on yearly</p>
        </fieldset>
      </div>
      <div className='lk-price-grid'>
        {plans.map((plan) => (
          <PlanEstimate
            key={plan.name}
            plan={plan}
            yearly={billing === 'Yearly'}
            requested={credits}
            onSelect={() => setMilestone(creditMilestones.indexOf(plan.min))}
          />
        ))}
      </div>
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
          max={creditMilestones.length - 1}
          step={1}
          value={milestone}
          aria-valuetext={`${whole.format(credits)} credits per month`}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            setMilestone(event.target.valueAsNumber)
          }
        />
        <div className='lk-credit-marks' aria-hidden='true'>
          {creditMilestones.map((amount, index) => (
            <span
              key={amount}
              style={{ left: `${(index / (creditMilestones.length - 1)) * 100}%` }}
            >
              {amount / 1000}k
            </span>
          ))}
        </div>
      </div>
      <PricingDetails yearly={billing === 'Yearly'} />
    </main>
  );
}
