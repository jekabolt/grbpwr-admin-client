import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from 'ui';
import { Landing } from '../pages';
import { PublicSite } from '../site-shell';
import { PrintPlacement, initialPrint } from './design';
import { FirstPack, useShirtSelection } from './first-pack';
import { Tailor } from './tailor';
import { Moodboard } from './moodboard';
import { PatternImport, FitModels } from './development';
import { TechPack } from './tech-pack';
import { Costing } from './production';
import './preview.css';
import './first-pack.css';

export default function LandingPreview({ signedIn }: { signedIn: boolean }) {
  const shirt = useShirtSelection();
  const { spec } = shirt;
  const [placement, setPlacement] = useState(initialPrint);
  const print = { ...placement, width: spec.width, mark: spec.mark };
  return (
    <PublicSite signedIn={signedIn}>
      <Landing signedIn={signedIn}>
        <div className='lk-preview' id='production-workflow'>
          <strong className='lp-style-name'>SH–01 / Short-sleeve shirt</strong>
          <Moodboard />
          <FirstPack {...shirt} />
          <PatternImport />
          <FitModels />
          <PrintPlacement spec={spec} print={print} onChange={setPlacement} />
          <Tailor />
          <TechPack />
          <Costing />
          <section className='lp-start' id='start' aria-labelledby='start-heading'>
            <h2 id='start-heading'>Start your own style.</h2>
            <div className='lp-actions'>
              <Button size='lg' variant='simpleReverse' asChild>
                <Link to={signedIn ? '/new' : '/signup'}>Create workspace</Link>
              </Button>
              <Link to='/pricing'>View pricing ↗</Link>
            </div>
          </section>
        </div>
      </Landing>
    </PublicSite>
  );
}
