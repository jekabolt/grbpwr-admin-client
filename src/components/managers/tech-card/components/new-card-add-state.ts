export function newCardAddBusyProps(busy: boolean) {
  return { disabled: busy, loading: busy, loadingType: 'overlay' as const };
}
