import { useCallback, useEffect, useRef, useState } from 'react';
import { MannequinDrawing } from '../mannequin-drawing';
import { profiles } from '../mannequin-profiles';
import { StudyGrid } from '../pattern-study';
import { SleeveArt } from './sleeve-art';

export function PatternImport() {
  return (
    <section className='lp-chapter lp-import' id='patterns' aria-labelledby='pattern-heading'>
      <div className='lp-copy'>
        <h2 id='pattern-heading'>Import, draft or generate a pattern.</h2>
        <p>
          Import your own PDF or DXF pattern, draw one from scratch in the editor, or describe your
          garment and let AI Tailor draft the pattern for you.
        </p>
        <p>
          Lekalo’s PDF to DXF converter joins tiled pages into editable pieces. Click the sheets to
          assemble the sleeve, then compare the graded sizes from XS to XL.
        </p>
      </div>
      <SleeveArt />
    </section>
  );
}

export function FitModels() {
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
          visible && <MannequinDrawing profile={profiles[1]} onFailure={fallback} />
        )}
      </div>
      <div className='lp-copy'>
        <h2 id='models-heading'>Check the fit before you cut.</h2>
        <p>
          Build an anatomical mannequin from body measurements. Compare the shirt’s proportions
          across bodies before making a physical sample.
        </p>
      </div>
    </section>
  );
}
