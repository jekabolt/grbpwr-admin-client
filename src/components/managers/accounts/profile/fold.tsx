import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { cn } from 'lib/utility';
import './fold.css';

export function ProfileFold({
  id,
  open,
  keepMounted = false,
  bodyClassName,
  children,
}: {
  id?: string;
  open: boolean;
  keepMounted?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);

  useLayoutEffect(() => {
    const frame = panel.current!;
    if (open) {
      setPresent(true);
      // Measure the natural height, including late arrivals like the device list.
      const content = body.current!;
      const measure = () => {
        frame.style.height = content.getBoundingClientRect().height + 'px';
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(content);
      return () => observer.disconnect();
    }

    // Leave the outgoing rows in place until the height transition completes.
    // Reopening mid-flight cancels the cleanup, not the browser's reversal.
    frame.style.height = '0px';
    if (keepMounted) return;
    let cancelled = false;
    const transitions = frame.getAnimations();
    if (!transitions.length) setPresent(false);
    else
      void Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => {
        if (!cancelled) setPresent(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, keepMounted]);

  return (
    <div
      ref={panel}
      id={id}
      role={id ? 'region' : undefined}
      aria-labelledby={id ? id + '-heading' : undefined}
      inert={!open}
      aria-hidden={!open}
      className={cn('profile-fold', id && 'mx-5 max-[22rem]:mx-4 sm:mx-6')}
    >
      <div ref={body} className={cn('profile-fold-body', bodyClassName)}>
        {(keepMounted || open || present) && children}
      </div>
    </div>
  );
}
