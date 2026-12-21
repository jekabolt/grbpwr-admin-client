import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from 'ui';
import { Landing } from '../pages';
import { PublicSite } from '../site-shell';
import { PrintPlacement, initialPrint, type Print } from './design';
import { Moodboard } from './moodboard';
import { PatternImport, FitModels, Fitting } from './development';
import { TechPack, Costing } from './production';
import './preview.css';

const chapters = [
  ['moodboard', 'Moodboard'],
  ['patterns', 'PDF to DXF'],
  ['models', 'Fit models'],
  ['design', '3D print'],
  ['fitting', 'AI Tailor'],
  ['tech-pack', 'Tech packs'],
  ['costing', 'Costing'],
];

export default function LandingPreview({ signedIn }: { signedIn: boolean }) {
  const [print, setPrint] = useState<Print>(initialPrint);
  const [revised, setRevised] = useState(false);
  return (
    <PublicSite home='/dev/landing' signedIn={signedIn}>
      <Landing signedIn={signedIn}>
        <div className='lk-preview' id='production-workflow'>
          <nav aria-label='Explore the sample shirt'>
            <strong>SH–01 / Poplin shirt</strong>
            <div>
              {chapters.map(([id, label]) => (
                <Link key={id} to={'#' + id}>
                  {label}
                </Link>
              ))}
            </div>
          </nav>
          <Moodboard />
          <PatternImport />
          <FitModels />
          <PrintPlacement print={print} onChange={setPrint} />
          <Fitting revised={revised} onChange={setRevised} />
          <TechPack print={print} revised={revised} />
          <Costing />
          <div className='lp-start'>
            <h2>Start your own style.</h2>
            <div className='lp-actions'>
              <Button size='lg' variant='main' asChild>
                <Link to={signedIn ? '/new' : '/signup'}>Create workspace</Link>
              </Button>
              <Link to='/pricing'>View pricing ↗</Link>
            </div>
          </div>
        </div>
      </Landing>
    </PublicSite>
  );
}
