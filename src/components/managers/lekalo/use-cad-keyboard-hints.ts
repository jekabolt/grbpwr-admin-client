import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';

// A landscape tablet can fit the desktop toolbar but still has no keys to show.
export function useCadKeyboardHints() {
  return useMediaQuery(
    '(min-width: 60rem) and (min-height: 30rem) and (hover: hover) and (pointer: fine)',
  );
}
