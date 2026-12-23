import { memo } from 'react';
import type { ViewProps } from './frame';
import type { BoardObject } from '../model/objects';
import { StickyView } from './sticky';
import { ShapeView } from './shape';
import { TextView } from './text';
import { SectionView } from './section';
import { DrawingView } from './drawing';
import { CodeView } from './code';
import { TableView } from './table';
import { StampView } from './stamp';
import { CommentView } from './comment';
import { MindmapView } from './mindmap';
import { ImageView } from './image';
import { TimerView } from './timer';
import { LinkView } from './link';
const views = {
  sticky: StickyView,
  shape: ShapeView,
  text: TextView,
  section: SectionView,
  drawing: DrawingView,
  code: CodeView,
  table: TableView,
  stamp: StampView,
  comment: CommentView,
  mindmap: MindmapView,
  image: ImageView,
  timer: TimerView,
  link: LinkView,
};
export const ObjectView = memo(function ObjectView(props: ViewProps) {
  const { item } = props;
  const View = views[item.kind];
  // Views draw square to the board; a turn wraps them all, so picking follows the turned shape.
  return item.rotation ? (
    <g transform={turn(item)}>
      <View {...props} />
    </g>
  ) : (
    <View {...props} />
  );
});

/** SVG transform that turns an object about its centre; empty when it is square to the board. */
export const turn = (o: Pick<BoardObject, 'x' | 'y' | 'width' | 'height' | 'rotation'>) =>
  o.rotation ? `rotate(${o.rotation} ${o.x + o.width / 2} ${o.y + o.height / 2})` : undefined;
