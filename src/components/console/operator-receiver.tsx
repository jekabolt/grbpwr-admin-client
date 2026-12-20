import { clearHash } from 'components/auth/api-error';
import { AuthSheet, SheetFoot, SheetForm, SheetSubmit, TeamSide } from 'components/auth/sheet';
import { currentHost, workspacePath } from 'lib/host';
import { useEffect, useState } from 'react';
import { Loader } from 'ui';
import { exchangeOperator } from './operator-entry';

let pending: Promise<boolean> | undefined;
export default function OperatorReceiver() {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let active = true;
    if (!pending) {
      const hash = window.location.hash;
      clearHash();
      pending = exchangeOperator(hash).catch(() => false);
    }
    void pending.then((ok) => {
      if (!active) return;
      if (ok) window.location.replace(workspacePath('/main'));
      else setExpired(true);
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <AuthSheet side={<TeamSide name={currentHost().slug} />}>
      <SheetForm
        title='log in'
        note={expired ? 'link expired' : undefined}
        noteTone={expired ? 'warn' : 'mut'}
      >
        {expired ? (
          <SheetFoot>
            <SheetSubmit onClick={() => window.location.replace(workspacePath('/main'))}>
              log in
            </SheetSubmit>
          </SheetFoot>
        ) : (
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        )}
      </SheetForm>
    </AuthSheet>
  );
}
