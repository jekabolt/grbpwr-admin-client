import { PointerSensor, PointerSensorOptions, TouchSensor, useSensor } from '@dnd-kit/core';

// Touch has its own hold delay. The mouse/pen distance threshold would steal a scroll first.
class MousePointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: (event: React.PointerEvent, options: PointerSensorOptions) =>
        event.nativeEvent.pointerType !== 'touch' &&
        PointerSensor.activators[0].handler(event, options),
    },
  ];
}

// A second finger can land outside the card or even outside the board.
export function watchExtraTouches(cancel: () => void) {
  function onTouch(event: TouchEvent) {
    if (event.touches.length > 1) cancel();
  }
  window.addEventListener('touchstart', onTouch, { capture: true, passive: true });
  return () => window.removeEventListener('touchstart', onTouch, true);
}

class SingleTouchSensor extends TouchSensor {
  constructor(props: ConstructorParameters<typeof TouchSensor>[0]) {
    // dnd-kit checks touch count only at activation. Cancel on the original
    // target so the sensor also clears its hold timer and drag listeners.
    const stop = watchExtraTouches(() => {
      props.event.target?.dispatchEvent(new Event('touchcancel'));
    });
    super({
      ...props,
      onCancel() {
        stop();
        props.onCancel();
      },
      onEnd() {
        stop();
        props.onEnd();
      },
    });
  }
}

export function useTaskPointerSensors(distance: number) {
  const pointer = useSensor(MousePointerSensor, { activationConstraint: { distance } });
  const touch = useSensor(SingleTouchSensor, {
    activationConstraint: { delay: 250, tolerance: 8 },
  });
  return [pointer, touch] as const;
}
