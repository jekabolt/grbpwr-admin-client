import { Button } from 'ui';
import { min, max, useBatchControl, type BatchControl } from './use-batch-control';

export function Amount(props: BatchControl) {
  const { value, onChange } = props;
  const control = useBatchControl(props);
  return (
    <div className='lp-amount'>
      <Button
        aria-label='Remove one shirt'
        disabled={value === min}
        onClick={() => onChange(value - 1)}
      >
        −
      </Button>
      <span {...control} aria-label='Shirts' title='Drag to change the batch size'>
        {value}
      </span>
      <Button
        aria-label='Add one shirt'
        disabled={value === max}
        onClick={() => onChange(value + 1)}
      >
        +
      </Button>
    </div>
  );
}
