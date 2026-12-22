import { useState } from 'react';
import { Amount } from './controls';
import { FabricMarker } from './fabric-marker';
import './costing.css';

const numbers = new Intl.NumberFormat('en-GB');
const euros = (amount: number) => '€' + numbers.format(amount);
const metresPerShirt = 1.5;
const poplinPerMetre = 8;
const sewingAndTrims = 14;
const perShirt = metresPerShirt * poplinPerMetre + sewingAndTrims;

export function Costing() {
  const [quantity, setQuantity] = useState(100);
  return (
    <section className='lp-chapter lp-cost' id='costing' aria-labelledby='cost-heading'>
      <div className='lp-copy'>
        <h2 id='cost-heading'>What will the batch cost?</h2>
        <p>
          One SH–01 shirt takes {metresPerShirt} m of poplin. Pull the fabric left to add shirts, or
          roll it back to make fewer.
        </p>
        <div className='lp-batch'>
          <div className='lp-shirts'>
            Shirts
            <Amount value={quantity} onChange={setQuantity} />
          </div>
          <div className='lp-estimate' aria-live='polite' aria-atomic='true'>
            <div>
              Fabric needed
              <strong>{numbers.format(quantity * metresPerShirt) + ' m'}</strong>
            </div>
            <div>
              Batch cost
              <strong>{euros(quantity * perShirt)}</strong>
            </div>
          </div>
        </div>
        <small>
          {euros(perShirt)} per shirt includes poplin at {euros(poplinPerMetre)}/m and{' '}
          {euros(sewingAndTrims)} for sewing and trims.
        </small>
      </div>
      <FabricMarker value={quantity} onChange={setQuantity} />
    </section>
  );
}
