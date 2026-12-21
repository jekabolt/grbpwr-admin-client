import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from 'ui';
import { Shirt, type Print } from './design';
import { Amount, Options } from './controls';

const operations = [
  {
    id: '04',
    title: 'Attach pocket',
    instructions:
      'Turn the edges under. Stitch 2 mm from the sides and bottom. Reinforce both top corners.',
    zone: [55, 31, 16, 19],
    shape: 'M30 7H130V103H30ZM30 22H130',
    seam: 'M35 23V98H125V23',
  },
  {
    id: '09',
    title: 'Set in sleeve',
    instructions: 'Match the sleeve cap notches to the armhole. Sew with a 10 mm seam allowance.',
    zone: [70, 25, 11, 8],
    shape: 'M14 12Q18 89 71 96M83 96C94 34 121 28 148 15',
    seam: 'M20 12Q24 82 72 90M89 96C99 40 122 34 148 21',
  },
  {
    id: '14',
    title: 'Attach cuff',
    instructions:
      'Fold the pleats toward the placket. Align the sleeve edge with the cuff and sew a 10 mm seam.',
    zone: [83, 81, 14, 12],
    shape: 'M15 5L28 63H132L145 5M27 72H133V100H27ZM70 32L82 63H69Z',
    seam: 'M29 57H131M29 78H131',
  },
];

export function TechPack({ print, revised }: { print: Print; revised: boolean }) {
  const [mode, choose] = useState(0);
  const [index, select] = useState(0);
  const op = operations[index];
  const [x, y, w, h] = op.zone;
  return (
    <section className='lp-document' id='tech-pack' aria-labelledby='pack-heading'>
      <div className='lp-intro'>
        <h2 id='pack-heading'>What the factory gets.</h2>
        <p>
          Start with a flat, measurements and materials to request a sample. Add graded patterns and
          illustrated sewing operations when you’re ready for production.
        </p>
      </div>
      <div className='lp-page'>
        <div className='lp-line lp-titlebar'>
          <strong>SH–01 / Poplin shirt / Rev. {revised ? '02' : '01'}</strong>
          <Options
            label='Tech pack detail'
            items={['Tech pack', 'Production tech pack']}
            selected={mode}
            choose={choose}
          />
        </div>
        <div className='lp-spread'>
          <div className='lp-front'>
            <div className='lp-drawing'>
              <Shirt print={print} drawing />
              {mode === 1 && (
                <div
                  className='lp-zone'
                  style={{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }}
                >
                  <span>{op.id}</span>
                </div>
              )}
            </div>
          </div>
          {mode === 0 ? (
            <div className='lp-spec'>
              <h3>Sample specification / M</h3>
              <dl>
                {[
                  ['Shell', 'Cotton poplin · 125 g/m²'],
                  ['Colour', 'Sky blue'],
                  ['Half chest', '62 cm'],
                  ['Sleeve with cuff', revised ? '58 cm' : '63 cm'],
                  [print.left ? 'Left front print' : 'Right front print', print.width + ' mm'],
                  ['Print centre (X, Y)', print.x + ' mm, ' + print.y + ' mm'],
                ].map(([label, value]) => (
                  <div className='lp-line' key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <Button className='lp-text' variant='underline' onClick={() => choose(1)}>
                Explore sewing operations →
              </Button>
            </div>
          ) : (
            <div className='lp-spec'>
              <h3>Assembly / Selected operations</h3>
              <div className='lp-ops'>
                {operations.map(({ id, title }, i) => (
                  <Button key={id} aria-pressed={i === index} onClick={() => select(i)}>
                    <span>{id}</span>
                    {title}
                  </Button>
                ))}
              </div>
              <div className='lp-seam' aria-live='polite'>
                <svg viewBox='0 0 160 110' aria-label={op.title + ' seam detail'} role='img'>
                  <path d={op.shape} />
                  <path d={op.seam} strokeDasharray='4 3' />
                </svg>
                <p>{op.instructions}</p>
              </div>
              <small>Single needle / Lockstitch 301</small>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' });
const metres = (v: number) => Number(v.toFixed(2)) + ' m';
export function Costing() {
  const [quantity, setQuantity] = useState(100);
  const [length, setLength] = useState(1.8);
  const [price, setPrice] = useState(8);
  // Calculate the batch before rounding the displayed cost of a single shirt.
  const lengthCm = Math.round(length * 100);
  const fabric = lengthCm * Math.round(price * 100);
  const total = (lengthCm * quantity) / 100;
  const unit = fabric + (12 + 2) * 10000;
  return (
    <section className='lp-chapter lp-cost' id='costing' aria-labelledby='cost-heading'>
      <div className='lp-copy'>
        <h2 id='cost-heading'>What will the batch cost?</h2>
        <p>
          Plan a production run against the fabric you have in stock. Change the quantity,
          consumption or price per metre to estimate your material needs and direct costs.
        </p>
        <div className='lp-tools'>
          <Amount
            label='Batch size'
            unit='shirts'
            min={1}
            max={100000}
            step={1}
            value={quantity}
            onChange={setQuantity}
          />
          <Amount
            label='Fabric per shirt'
            unit='m'
            min={0.01}
            max={100}
            step={0.01}
            value={length}
            onChange={setLength}
          />
          <Amount
            label='Fabric price'
            unit='€/m'
            min={0}
            max={10000}
            step={0.01}
            value={price}
            onChange={setPrice}
          />
        </div>
      </div>
      <div className='lp-receipt'>
        <h3>SH–01 / Run estimate</h3>
        <dl aria-live='polite'>
          <div className='lp-line'>
            <dt>Fabric required</dt>
            <dd>{metres(total)}</dd>
          </div>
          <div className='lp-line'>
            <dt>In stock</dt>
            <dd>182 m</dd>
          </div>
          <div className='lp-line'>
            <dt>{total > 182 ? 'Order at least' : 'After cutting'}</dt>
            <dd>{metres(Math.abs(total - 182))}</dd>
          </div>
          <div className='lp-line'>
            <dt>Fabric per shirt</dt>
            <dd>{money.format(fabric / 10000)}</dd>
          </div>
          <div className='lp-line'>
            <dt>Sewing + trims per shirt</dt>
            <dd>€12 + €2</dd>
          </div>
          <div className='lp-line'>
            <dt>One shirt</dt>
            <dd>{money.format(unit / 10000)}</dd>
          </div>
          <div className='lp-line lp-total'>
            <dt>{quantity} shirts</dt>
            <dd>{money.format((unit * quantity) / 10000)}</dd>
          </div>
        </dl>
        <small>Sample rates. Excludes freight, tax and overheads.</small>
        <Link to='/help#production-run'>See how a run works ↗</Link>
      </div>
    </section>
  );
}
