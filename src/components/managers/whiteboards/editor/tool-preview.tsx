import { useId, useMemo } from 'react';
import { type Point } from '../model/camera';
import {
  boardPaints,
  createObject,
  isConnector,
  TAPE_WIDTH,
  type ObjectKind,
} from '../model/objects';
import { stampContent } from '../model/stamps';
import { ObjectView } from '../objects/board-object';
import { TapePattern } from '../objects/drawing';
import type { DockStyle } from './tool-dock';
import type { Tool } from './use-camera';

export function placementKind(tool: Tool) {
  switch (tool) {
    case 'ellipse':
      return 'shape';
    case 'timer':
    case 'mindmap':
    case 'stamp':
    case 'comment':
    case 'code':
    case 'sticky':
    case 'shape':
    case 'text':
      return tool;
    default:
      return null;
  }
}

// A click and its preview share the same origin, size, shape and paint.
export function placement(
  kind: ObjectKind,
  point: Point,
  author: string,
  dock: DockStyle,
  shape = dock.shape,
  centered = false,
) {
  const item = createObject(kind, point, author);
  if (kind === 'sticky') item.color = dock.sticky;
  if (kind === 'shape') {
    item.shape = shape;
    if (dock.shapeFill !== boardPaints.White) item.fill = dock.shapeFill;
  }
  if (kind === 'stamp') Object.assign(item, stampContent(dock.stamp));
  if (centered || kind === 'stamp') {
    item.x -= item.width / 2;
    item.y -= item.height / 2;
  }
  return item;
}

export function ToolPreview({
  tool,
  at,
  dock,
  author,
  zoom,
  centered = false,
}: {
  tool: Tool;
  at: Point;
  dock: DockStyle;
  author: string;
  zoom: number;
  centered?: boolean;
}) {
  const id = useId();
  // Only the outer transform follows the mouse. Never add a preview to the document.
  const item = useMemo(() => {
    const kind = tool === 'section' ? tool : placementKind(tool);
    if (!kind) return null;
    const draft = placement(
      kind,
      { x: 0, y: 0 },
      author,
      dock,
      tool === 'ellipse' ? 'Ellipse' : dock.shape,
      centered,
    );

    if (kind === 'code') draft.text = '</>';
    if (kind === 'comment') draft.text = 'Comment';
    return draft;
  }, [tool, dock, author, centered]);
  if (tool === 'hand' || tool === 'select') return null;
  if (tool === 'text')
    return (
      <g
        pointerEvents='none'
        aria-hidden
        data-tool-preview='text'
        transform={`translate(${at.x} ${at.y})`}
      >
        <path
          d='M-3 -13H3M0 -13V13M-3 13H3'
          strokeWidth={1.5 / zoom}
          className='stroke-highlightColor'
        />
        <text x={7} y={8} fontSize={24} className='fill-textColor/40'>
          Type here
        </text>
      </g>
    );
  return (
    <g
      aria-hidden
      pointerEvents='none'
      data-tool-preview={tool}
      transform={`translate(${at.x} ${at.y})`}
      opacity={0.55}
    >
      {item && <ObjectView item={item} selected={false} editing={false} preview />}
      {tool === 'marker' && <circle r={dock.marker.strokeWidth / 2} fill={dock.marker.stroke} />}
      {tool === 'highlighter' && (
        <rect
          x={-3}
          y={-dock.highlighter.strokeWidth / 2}
          width={6}
          height={dock.highlighter.strokeWidth}
          fill={dock.highlighter.stroke}
        />
      )}
      {tool === 'tape' && (
        <>
          <defs>
            <TapePattern id={id} tape={dock.tape} />
          </defs>
          <rect
            x={-TAPE_WIDTH / 4}
            y={-TAPE_WIDTH / 2}
            width={TAPE_WIDTH / 2}
            height={TAPE_WIDTH}
            fill={`url(#${id})`}
          />
        </>
      )}
      {isConnector(tool) && (
        <circle
          r={4 / zoom}
          className='fill-bgColor stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {tool === 'eraser' && (
        <circle
          r={8 / zoom}
          className='fill-bgColor stroke-textColor'
          vectorEffect='non-scaling-stroke'
        />
      )}
    </g>
  );
}
