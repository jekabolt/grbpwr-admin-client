import { useState } from 'react';
import { Button, Input, Select } from 'ui';
import { groupMembers, linkedIds, type MemberKind } from './groups';
import type { PieceGrading } from './operations';

export function GroupEditor({
  model,
  onAssign,
  onDetach,
}: {
  model: PieceGrading;
  onAssign: (name: string, members: Map<string, MemberKind>) => void;
  onDetach: () => void;
}) {
  const { sheet, fixture, workspace } = model;
  const [name, setName] = useState(sheet.group ?? '');
  const [add, setAdd] = useState(new Map<string, MemberKind>());
  const [leaving, setLeaving] = useState(false);
  const title = (id: string) => fixture.pieceDisplayNames.get(id) ?? id;
  const current = groupMembers(model);
  const known = new Set(current.flatMap((s) => linkedIds(workspace, s.pieceId)));
  return (
    <>
      {!sheet.constant && (
        <Input
          aria-label='Size group name'
          className='max-w-40'
          value={name}
          maxLength={64}
          placeholder='Group name'
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <span>
        {[...known].map(title).join(' + ')} · {sheet.sizes.join(' / ')}
      </span>
      {sheet.group && (
        <Button
          size='xs'
          type='button'
          variant='secondary'
          onClick={() => (leaving ? onDetach() : setLeaving(true))}
        >
          {leaving ? 'CONFIRM DETACH' : 'DETACH'}
        </Button>
      )}
      {leaving ? (
        <>
          <span>
            {sheet.constant
              ? 'Return to the working size only.'
              : 'Keep all current outlines and rules.'}
          </span>
          <Button size='xs' type='button' variant='secondary' onClick={() => setLeaving(false)}>
            CANCEL
          </Button>
        </>
      ) : (
        !sheet.constant && (
          <>
            <Button
              size='xs'
              type='button'
              disabled={!name.trim() || (name.trim() === sheet.group && !add.size)}
              onClick={() => onAssign(name, add)}
            >
              {sheet.group ? 'UPDATE GROUP' : 'CREATE GROUP'}
            </Button>
            <div className='w-full text-labelColor'>
              GRADED · Keep measured sizes, copy the piece’s own base into new rows. FIXED · One cut
              for all sizes.
            </div>
            {fixture.pieces.map(({ pieceId: id }) => {
              if (known.has(id)) return null;
              const ids = linkedIds(workspace, id);
              if (ids.length > 1 && id > ids[1]) return null;
              const assigned = workspace.grading?.sheets.find(
                (s) => ids.includes(s.pieceId) && s.group,
              )?.group;
              return (
                <label key={id} className='flex items-center gap-1'>
                  {ids.map(title).join(' + ')}
                  <Select
                    native
                    className='max-w-36'
                    aria-label={'Group member ' + id}
                    disabled={!!assigned}
                    value={add.get(id) ?? ''}
                    onChange={(e) => {
                      const next = new Map(add);
                      if (e.target.value) next.set(id, e.target.value as MemberKind);
                      else next.delete(id);
                      setAdd(next);
                    }}
                  >
                    <option value=''>{assigned ?? 'SKIP'}</option>
                    <option value='graded'>GRADED</option>
                    {ids.length === 1 && <option value='fixed'>FIXED</option>}
                  </Select>
                </label>
              );
            })}
          </>
        )
      )}
    </>
  );
}
