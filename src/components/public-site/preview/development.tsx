import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import { MannequinDrawing } from '../mannequin-drawing';
import { profiles } from '../mannequin-profiles';
import { StudyGrid } from '../pattern-study';
import { Options } from './controls';
import { SleeveArt } from './sleeve-art';
import first from './sample-01.webp';
import second from './sample-02.webp';
import trace from './trace.json';

const sizes = ['XS', 'S', 'M', 'L', 'XL'];

export function PatternImport() {
  return (
    <section className='lp-chapter lp-import' id='patterns' aria-labelledby='pattern-heading'>
      <div className='lp-copy'>
        <h2 id='pattern-heading'>Import PDF and DXF patterns.</h2>
        <p>
          Open DXF files directly or bring in a PDF pattern. Lekalo’s PDF to DXF converter aligns
          the pages and joins the outlines into editable pattern pieces.
        </p>
      </div>
      <SleeveArt />
    </section>
  );
}

export function FitModels() {
  const [index, select] = useState(1);
  const [failed, setFailed] = useState(false);
  const [visible, show] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          show(true);
          observer.disconnect();
        }
      },
      { rootMargin: '350px' },
    );
    if (board.current) observer.observe(board.current);
    return () => observer.disconnect();
  }, []);
  return (
    <section className='lp-chapter lp-models' id='models' aria-labelledby='models-heading'>
      <div className='lk-study-stage' ref={board}>
        <svg className='lk-study-canvas' viewBox='0 0 540 384' aria-hidden='true'>
          <StudyGrid />
        </svg>
        {failed ? (
          <span className='lk-study-loading'>3D preview unavailable</span>
        ) : (
          visible && <MannequinDrawing key={index} profile={profiles[index]} onFailure={fallback} />
        )}
      </div>
      <div className='lp-copy'>
        <h2 id='models-heading'>Check the fit before you cut.</h2>
        <p>
          Build an anatomical mannequin from body measurements. Compare the shirt’s proportions
          across bodies before making a physical sample.
        </p>
        <div className='lp-tools'>
          <Options
            label='Reference model height'
            items={profiles.map((p) => p.heightMm / 10 + ' cm')}
            selected={index}
            choose={(i) => {
              select(i);
              setFailed(false);
            }}
          />
          <small>Drag to rotate. Select a line to read the chest, waist or hip measurement.</small>
        </div>
      </div>
    </section>
  );
}

export function Fitting({
  revised,
  onChange,
}: {
  revised: boolean;
  onChange: (accepted: boolean) => void;
}) {
  const [size, selectSize] = useState(2);
  const [round, selectRound] = useState(0);
  const [preview, setPreview] = useState(false);
  const [resolved, resolve] = useState(false);
  const edited = preview || revised;
  const length = 55 + size;
  // Illustrative grade: move the cuff seam only, leaving the sleeve cap untouched.
  const contour = (index: number, shorten: boolean) =>
    trace.sizes[index].map(([x, y]) => [x - (shorten && x > 480 ? 50 : 0), y].join(',')).join(' ');
  return (
    <section className='lp-chapter lp-fitting' id='fitting' aria-labelledby='fit-heading'>
      <div className='lp-copy'>
        <h2 id='fit-heading'>Turn fitting notes into pattern edits.</h2>
        <p>
          Pin a comment to the first sample. Review AI Tailor’s suggested cut line, check the grade
          from XS to XL and compare the cuffs at the next fitting.
        </p>
        <div className='lp-note'>
          <span>Mia / Design · Note 01</span>“Shorten both sleeves by 5 cm. Keep the cuffs as they
          are.”
        </div>
        <div className='lp-cad'>
          <div className='lp-line'>
            <span>AI Tailor / {revised ? 'Draft 02' : 'Demo'}</span>
            <strong aria-live='polite'>
              Sleeve {sizes[size]} · {length}
              {edited ? ' → ' + (length - 5) : ''} cm
            </strong>
          </div>
          <svg viewBox='-10 45 735 465' role='img' aria-label='Graded sleeve and separate cuff'>
            {sizes.map((name, i) => (
              <polygon key={name} points={contour(i, edited)} opacity='.32' />
            ))}
            {edited && <polygon points={contour(size, false)} strokeDasharray='5 4' />}
            <polygon className='lp-selected' points={contour(size, edited)} />
            <path d='M100 282H450m-14 -12 14 12-14 12M114 270l-14 12 14 12M56 379l16 -10M65 391l16 -10M65 180l16 10M627 149H687V415H627ZM657 149V415' />
            {edited && <path className='lp-change' d={'M' + (515 + size * 10) + ' 174v217'} />}
          </svg>
          <Options
            label='Inspect graded sleeve'
            items={sizes}
            selected={size}
            choose={selectSize}
          />
          <div className='lp-line'>
            Length excludes the 6 cm cuff.{edited && ' Dashed line shows the original cut.'}
          </div>
        </div>
        <div className='lp-actions'>
          {!revised ? (
            <Button
              variant='simpleReverse'
              size='lg'
              onClick={() => (preview ? onChange(true) : setPreview(true))}
            >
              {preview ? 'Apply to draft' : 'Preview AI edit'} ↗
            </Button>
          ) : (
            <Button
              variant='simpleReverse'
              size='lg'
              onClick={() => (round ? resolve(!resolved) : selectRound(1))}
            >
              {!round ? 'Review sample 02' : resolved ? 'Reopen note' : 'Resolve note'}
            </Button>
          )}
          {edited && (
            <Button
              variant='underline'
              onClick={() => {
                setPreview(false);
                onChange(false);
                resolve(false);
                selectRound(0);
              }}
            >
              {revised ? 'Reset demo' : 'Discard edit'}
            </Button>
          )}
        </div>
      </div>
      <div className='lp-sample'>
        <img
          loading='lazy'
          src={round ? second : first}
          alt={
            round
              ? 'Revised sleeves ending at the wrist'
              : 'Original long sleeves covering the hands'
          }
          width={1122}
          height={1402}
        />
        <div className='lp-photo-label'>SH–01 / Sample 0{round + 1} · M</div>
        <div className='lp-pin' data-round={round}>
          <b>01</b>
          <span>{resolved ? 'Resolved' : round ? 'Check cuff position' : 'Sleeves too long'}</span>
        </div>
        <Options
          label='Compare fitting rounds'
          items={['Sample 01', 'Sample 02']}
          selected={round}
          choose={selectRound}
        />
      </div>
    </section>
  );
}
