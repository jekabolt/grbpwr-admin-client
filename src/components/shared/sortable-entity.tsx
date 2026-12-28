import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CSSProperties, ReactNode } from 'react';

interface SortableRenderProps {
  setNodeRef: (el: HTMLElement | null) => void;
  style: CSSProperties;
  dragHandleProps: Record<string, any>;
  isDragging: boolean;
}

interface SortableEntityProps {
  uid: string;
  disabled?: boolean;
  children: (props: SortableRenderProps) => ReactNode;
}

// Keep the row in the sortable layout when its drag handle is disabled.
export function SortableEntity({ uid, disabled = false, children }: SortableEntityProps) {
  const { setNodeRef, transform, transition, isDragging, attributes, listeners } = useSortable({
    id: uid,
    disabled,
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : undefined,
    zIndex: isDragging ? 10 : undefined,
    position: isDragging ? 'relative' : undefined,
  };

  return (
    <>
      {children({
        setNodeRef,
        style,
        dragHandleProps: { ...attributes, ...listeners },
        isDragging,
      })}
    </>
  );
}
