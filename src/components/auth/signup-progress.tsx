import { Stepper } from 'ui';

const stages = ['account', 'workspace', 'verify', 'profile'] as const;

export function SignupProgress({ current }: { current: (typeof stages)[number] }) {
  const index = stages.indexOf(current);
  return (
    <Stepper
      segmented
      aria-label='registration progress'
      className={current === 'profile' ? 'mb-4' : 'mt-4'}
      steps={stages.map((label, i) => ({ label, current: i === index, done: i < index }))}
    />
  );
}
