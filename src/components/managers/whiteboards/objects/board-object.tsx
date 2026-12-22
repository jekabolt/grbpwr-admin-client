import { memo } from 'react';
import type { ViewProps } from './frame';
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
  const View = views[props.item.kind];
  return <View {...props} />;
});
