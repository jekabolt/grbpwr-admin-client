import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Toolbar, Button, Text } from 'ui';
import { ListArchive } from './components/archive-list';

export function Archives() {
  const canEdit = usePermissions().canWrite(SECTION.archive);
  const [count, setCount] = useState<{ loaded: number; hasMore: boolean; total?: number }>({
    loaded: 0,
    hasMore: false,
  });

  const handleCount = useCallback((loaded: number, hasMore: boolean, total?: number) => {
    setCount((prev) =>
      prev.loaded === loaded && prev.hasMore === hasMore && prev.total === total
        ? prev
        : { loaded, hasMore, total },
    );
  }, []);

  return (
    <div className='flex flex-col gap-gutter pb-16'>
      <Toolbar layout='page'>
        <div className='flex items-baseline gap-2'>
          <Text variant='uppercase' size='large'>
            timeline
          </Text>
          {count.loaded > 0 && (
            <Text variant='label'>
              {/* A11: show the real backend total once known, not just an
                  approximate "N+ loaded". */}
              {typeof count.total === 'number'
                ? `${count.loaded} of ${count.total}`
                : `${count.loaded}${count.hasMore ? '+' : ''}`}
            </Text>
          )}
        </div>
        {canEdit && (
          <Button size='lg' variant='main' className='uppercase' asChild>
            <Link to={ROUTES.addArchive}>+ create</Link>
          </Button>
        )}
      </Toolbar>

      <ListArchive canEdit={canEdit} onCountChange={handleCount} />
    </div>
  );
}
