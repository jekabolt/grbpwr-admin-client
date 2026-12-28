import { common_MediaFull } from 'api/proto-http/admin';
import { MediaSelector } from 'components/managers/media/components/media-selector';
import { useThumbnailStrip } from 'components/managers/media/utils/useThumbnailStrip';
import { useMediaIntake } from 'components/managers/media/utils/useMediaIntake';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import { useUploadMedia } from 'components/managers/media/utils/useUploadMedia';
import {
  MediaViewer,
  type MediaViewerItem,
  mediaFullToViewerItem,
  useMediaViewer,
} from 'components/shared/media-viewer/media-viewer';
import {
  AnnotationDefs,
  CalloutShape,
  leaderTarget,
  simplifyToLimit,
  type ShapePoint,
} from 'components/managers/tech-card/annotation/shapes';
import {
  effectiveCaps,
  type AnnotationKindKey,
} from 'components/managers/tech-card/annotation/kinds';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  AddDoor,
  Button,
  Close,
  ConfirmationModal,
  Media,
  Pin,
  Placeholder,
  Section,
  Select,
  Text,
  Toolbar,
  ViewSwitch,
  type ViewSwitchOption,
} from 'ui';
import { nextEditNumber, type FormCallout } from './edit-rows';
import { FittingFormData } from './schema';
import { type PendingMark, useFittingWorkspace } from './workspace';
import { useScreenFileDrop } from 'lib/file-drop';

type DrawingTool = 'pin' | 'label' | 'dim' | 'arc' | 'polygon' | 'ink';
type ToolSelection = DrawingTool | 'none';

type Gesture = {
  pin?: HTMLButtonElement | null;
  mediaId: number;
  tool: DrawingTool;
  start: ShapePoint;
  points: ShapePoint[];
};

type SwipeGesture = {
  pointerId: number;
  mediaId: number;
  startedAt: number;
  startClientX: number;
  startClientY: number;
  pinPoint?: ShapePoint;
  movingPin?: number;
  openViewer?: boolean;
  moved: boolean;
};

type FrameSize = { width: number; height: number };

const TOOL_OPTIONS: readonly ViewSwitchOption<ToolSelection>[] = [
  { value: 'pin', label: 'Pin' },
  { value: 'label', label: 'Leader' },
  { value: 'dim', label: 'Line' },
  { value: 'arc', label: 'Curve' },
  { value: 'polygon', label: 'Zone' },
  { value: 'ink', label: 'Freehand' },
];

const SAMPLE_DISTANCE = 0.008;
const MIN_DRAG_DISTANCE = 0.02;
const TAP_SLOP = 10;
const SWIPE_DISTANCE = 48;
const SWIPE_MAX_DURATION = 600;

const numberFromDecimal = (value?: string): number => {
  const parsed = Number((value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

const pointFromDecimal = (point: { x?: string; y?: string }): ShapePoint => ({
  x: clampUnit(numberFromDecimal(point.x)),
  y: clampUnit(numberFromDecimal(point.y)),
});

const pointToDecimal = (point: ShapePoint) => ({
  x: point.x.toFixed(4),
  y: point.y.toFixed(4),
});

const distance = (a: ShapePoint, b: ShapePoint): number => Math.hypot(b.x - a.x, b.y - a.y);

/** The mockup's one-drag curve, stored as the three on-curve points the shared renderer expects. */
function curveFrom(start: ShapePoint, end: ShapePoint): ShapePoint[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return [
    start,
    {
      x: clampUnit((start.x + end.x) / 2 + dy * 0.175),
      y: clampUnit((start.y + end.y) / 2 - dx * 0.175),
    },
    end,
  ];
}

function updateGesture(gesture: Gesture, point: ShapePoint): Gesture {
  if (gesture.tool === 'polygon' || gesture.tool === 'ink') {
    const last = gesture.points[gesture.points.length - 1];
    if (!last || distance(last, point) <= SAMPLE_DISTANCE) return gesture;
    return { ...gesture, points: [...gesture.points, point] };
  }
  if (gesture.tool === 'arc') {
    return { ...gesture, points: curveFrom(gesture.start, point) };
  }
  return { ...gesture, points: [gesture.start, point] };
}

function completedMark(gesture: Gesture): PendingMark | null {
  const first = gesture.points[0];
  const last = gesture.points[gesture.points.length - 1];
  if (!first || !last) return null;

  if (gesture.tool === 'polygon' || gesture.tool === 'ink') {
    if (gesture.points.length <= 4) return null;
  } else if (distance(first, last) <= MIN_DRAG_DISTANCE) {
    return null;
  }

  // A leader has one target point plus a separately stored label/marker position. Keeping the
  // drag's second point out of `points` is required by the shared LABEL wire shape (exactly one
  // anchor); rendering still shows the complete start-to-end gesture.
  const points =
    gesture.tool === 'label'
      ? [first]
      : gesture.tool === 'polygon'
        ? simplifyToLimit(gesture.points, 20)
        : gesture.tool === 'ink'
          ? simplifyToLimit(gesture.points, 200)
          : gesture.points;
  const marker = gesture.tool === 'label' ? last : first;

  return {
    mediaId: gesture.mediaId,
    kind: gesture.tool,
    posX: marker.x.toFixed(3),
    posY: marker.y.toFixed(3),
    points: points.map(pointToDecimal),
  };
}

function pinMark(mediaId: number, point: ShapePoint): PendingMark {
  return {
    mediaId,
    kind: 'pin',
    posX: point.x.toFixed(3),
    posY: point.y.toFixed(3),
    points: [],
  };
}

function mediaUrls(media?: common_MediaFull): string[] {
  const urls = [
    media?.media?.fullSize?.mediaUrl,
    media?.media?.compressed?.mediaUrl,
    media?.media?.thumbnail?.mediaUrl,
  ].filter((url): url is string => !!url);
  return [...new Set(urls)];
}

function thumbnailUrl(media?: common_MediaFull): string {
  return media?.media?.thumbnail?.mediaUrl || media?.media?.fullSize?.mediaUrl || '';
}

function markerOf(mark: {
  kind?: string;
  posX?: string;
  posY?: string;
  points?: { x?: string; y?: string }[];
}): ShapePoint {
  if ((mark.kind ?? 'pin') === 'pin' || mark.kind === 'label' || mark.kind === 'multi') {
    return {
      x: clampUnit(numberFromDecimal(mark.posX)),
      y: clampUnit(numberFromDecimal(mark.posY)),
    };
  }
  const first = mark.points?.[0];
  return first
    ? pointFromDecimal(first)
    : {
        x: clampUnit(numberFromDecimal(mark.posX)),
        y: clampUnit(numberFromDecimal(mark.posY)),
      };
}

function focusComposer() {
  requestAnimationFrame(() => {
    const composer = document.querySelector<HTMLElement>('[data-fitting-composer]');
    composer?.focus();
  });
}

function isTextEntry(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.tagName === 'SELECT' ||
    element.isContentEditable
  );
}

function StageImage({ urls, alt, onLoad }: { urls: string[]; alt: string; onLoad: () => void }) {
  const [urlIndex, setUrlIndex] = useState(0);
  const urlKey = urls.join('|');

  useEffect(() => setUrlIndex(0), [urlKey]);

  const src = urls[urlIndex] ?? '';
  if (!src) {
    return (
      <Placeholder
        aspect='3/4'
        dashed
        label='photo unavailable'
        className='max-h-[62vh] w-124 max-w-full md:max-h-[min(70vh,calc(var(--spacing)*165))]'
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      onLoad={({ currentTarget: image }) => {
        // The annotation frame must follow the actual pixels, including small uploads.
        if (image.naturalHeight && image.naturalWidth) {
          image.style.setProperty(
            '--photo-ratio',
            String(image.naturalWidth / image.naturalHeight),
          );
        }
        onLoad();
      }}
      onError={() => setUrlIndex((current) => Math.min(current + 1, urls.length))}
      className='block h-auto w-[calc(var(--photo-ratio)*clamp(10rem,100svh-27rem,62svh))] max-w-full select-none md:w-[calc(var(--photo-ratio)*clamp(12rem,100svh-29rem,41.25rem))]'
    />
  );
}

function DrawingShape({
  mark,
  frameSize,
  hot,
  pending,
}: {
  mark: {
    kind?: string;
    posX?: string;
    posY?: string;
    points?: { x?: string; y?: string }[];
    color?: string;
    dashed?: boolean;
    filled?: boolean;
    caps?: string;
  };
  frameSize: FrameSize;
  hot?: boolean;
  pending?: boolean;
}) {
  const kind = mark.kind ?? 'pin';
  if (kind === 'pin') return null;

  const normalPoints = (mark.points ?? []).map(pointFromDecimal);
  const points = normalPoints.map((point) => ({
    x: point.x * frameSize.width,
    y: point.y * frameSize.height,
  }));
  const marker = markerOf(mark);
  const markerPx = { x: marker.x * frameSize.width, y: marker.y * frameSize.height };
  const caps = effectiveCaps(kind, mark.caps);
  const shapeLabel =
    kind === 'label' || kind === 'multi' ? markerPx : leaderTarget(kind, points, caps) ?? markerPx;

  return (
    <g className={hot ? 'text-error' : pending ? 'text-warning' : undefined}>
      <CalloutShape
        kind={kind}
        pts={points}
        label={shapeLabel}
        color={hot || pending ? '' : mark.color}
        dashed={pending || !!mark.dashed}
        filled={!!mark.filled}
        caps={mark.caps}
        halo
      />
    </g>
  );
}

const PHOTO_TILE = 'aspect-[3/4] w-18 shrink-0 max-[23.5rem]:w-[calc((100%-1.5rem)/4)]';

function PhotoThumbnail({
  media,
  index,
  current,
  activeRef,
  onSelect,
  onRemove,
}: {
  media?: common_MediaFull;
  index: number;
  current: boolean;
  activeRef?: React.Ref<HTMLDivElement>;
  onSelect: () => void;
  onRemove?: () => void;
}) {
  const url = thumbnailUrl(media);
  return (
    <div ref={activeRef} className={cn('relative', PHOTO_TILE)}>
      <Button
        type='button'
        aria-label={`photo ${index + 1}`}
        aria-current={current ? 'true' : undefined}
        onClick={onSelect}
        className={cn(
          'relative block h-full w-full overflow-hidden border bg-pageBg',
          current ? 'border-textColor outline outline-1 outline-textColor' : 'border-borderColor',
        )}
      >
        {url ? (
          <Media
            type='image'
            src={url}
            alt=''
            pixelPreview={media?.media?.pixelPreview}
            blurhash={media?.media?.blurhash}
            aspectRatio='auto'
            fit='cover'
          />
        ) : (
          <Close
            asChild
            aria-hidden='true'
            className='pointer-events-none flex h-full w-full text-borderColor no-underline hover:no-underline'
          />
        )}
        <Text
          component='span'
          size='nano'
          className='absolute left-0 top-0 bg-textColor px-1 py-0.5 leading-none text-bgColor'
        >
          {index + 1}
        </Text>
      </Button>
      {current && onRemove && (
        <Close
          aria-label={`remove photo ${index + 1}`}
          onClick={onRemove}
          className='absolute right-1 top-1 bg-bgColor bg-clip-content'
        />
      )}
    </div>
  );
}

/** Photos workspace: one active fitting photo, its marks, drawing tools, and the stored filmstrip. */
export function PhotoStage() {
  const { control, getValues, setValue } = useFormContext<FittingFormData>();
  const mediaIds = useWatch({ control, name: 'mediaIds' }) ?? [];
  const callouts = (useWatch({ control, name: 'callouts' }) ?? []) as FormCallout[];
  const {
    readOnly,
    saveNow,
    mediaById,
    addPicked,
    changeRequests,
    currentMediaId,
    setCurrentMediaId,
    hotNumber,
    setHotNumber,
    pendingMark,
    setPendingMark,
  } = useFittingWorkspace();
  const [tool, setTool] = useState<DrawingTool | null>(() =>
    window.matchMedia('(min-width: 768px)').matches ? 'pin' : null,
  );
  const [movingPin, setMovingPin] = useState<number | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const swipeRef = useRef<SwipeGesture | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const { activeRef: activeThumbnailRef, reveal } = useThumbnailStrip(currentMediaId);
  const [frameSize, setFrameSize] = useState<FrameSize>({ width: 0, height: 0 });
  const [removeId, setRemoveId] = useState<number | null>(null);
  const viewer = useMediaViewer();
  const uploadMedia = useUploadMedia({ silent: true });

  const viewerPhotos = useMemo(
    () =>
      mediaIds.flatMap((mediaId) => {
        const media = mediaById.get(mediaId);
        return media ? [{ mediaId, item: mediaFullToViewerItem(media) }] : [];
      }),
    [mediaById, mediaIds],
  );

  const openPhotoViewer = useCallback(
    (mediaId: number) => {
      const index = viewerPhotos.findIndex((photo) => photo.mediaId === mediaId);
      if (index >= 0) viewer.openAt(index);
    },
    [viewer, viewerPhotos],
  );

  const setLiveGesture = useCallback((next: Gesture | null) => {
    gestureRef.current = next;
    setGesture(next);
  }, []);

  const selectPhoto = useCallback(
    (mediaId: number) => {
      setLiveGesture(null);
      setCurrentMediaId(mediaId);
      setHotNumber(null);
    },
    [setCurrentMediaId, setHotNumber, setLiveGesture],
  );

  const navigatePhoto = useCallback(
    (direction: -1 | 1) => {
      if (mediaIds.length < 2) return;
      const currentIndex = mediaIds.indexOf(currentMediaId);
      const nextIndex =
        currentIndex < 0 ? 0 : (currentIndex + direction + mediaIds.length) % mediaIds.length;
      selectPhoto(mediaIds[nextIndex]);
    },
    [currentMediaId, mediaIds, selectPhoto],
  );

  useEffect(() => {
    if (mediaIds.length === 0) {
      if (currentMediaId !== 0) setCurrentMediaId(0);
      return;
    }
    if (!mediaIds.includes(currentMediaId)) setCurrentMediaId(mediaIds[0]);
  }, [currentMediaId, mediaIds, setCurrentMediaId]);

  const measureFrame = useCallback(() => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    setFrameSize({ width: rect.width, height: rect.height });
  }, []);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    measureFrame();
    const observer = new ResizeObserver(measureFrame);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [currentMediaId, measureFrame]);

  useLayoutEffect(() => {
    setMovingPin(null);
  }, [currentMediaId]);

  const addMedia = useCallback(
    (items: common_MediaFull[]) => {
      const valid = Array.from(
        new Map(items.filter((item) => item.id).map((item) => [item.id, item])).values(),
      );
      if (!valid.length) return;
      addPicked(valid);

      const existing = getValues('mediaIds') ?? [];
      const fresh = valid
        .map((item) => item.id)
        .filter((id): id is number => id != null && !existing.includes(id));
      if (fresh.length) {
        setValue('mediaIds', [...existing, ...fresh], { shouldDirty: true });
      }
      const nextCurrent = fresh[0] ?? valid[0]?.id;
      if (nextCurrent === currentMediaId) reveal();
      if (nextCurrent != null) selectPhoto(nextCurrent);
    },
    [addPicked, currentMediaId, getValues, reveal, selectPhoto, setValue],
  );

  const replacePhoto = async (dataUrl: string, item: MediaViewerItem) => {
    const sourceId = item.meta?.id ?? 0;
    const before = getValues('mediaIds') ?? [];
    const targetIndex = before.indexOf(sourceId);
    if (!sourceId || targetIndex < 0) throw new Error('slot changed');

    const uploaded = await uploadMedia.mutateAsync(dataUrl);
    const newId = uploaded.id;
    if (!newId) throw new Error('upload failed');

    const latest = getValues('mediaIds') ?? [];
    if (latest[targetIndex] !== sourceId) throw new Error('slot changed');

    if (sourceId !== newId && latest.includes(newId))
      throw new Error('Photo already in this fitting');
    addPicked([uploaded]);
    const nextIds = latest.slice();
    nextIds[targetIndex] = newId;
    setValue('mediaIds', nextIds, { shouldDirty: true });

    const existingCallouts = (getValues('callouts') ?? []) as FormCallout[];
    const nextCallouts = existingCallouts.map((callout) =>
      callout.mediaId === sourceId ? { ...callout, mediaId: newId } : callout,
    );
    if (nextCallouts.some((callout, index) => callout !== existingCallouts[index]))
      setValue('callouts', nextCallouts, { shouldDirty: true });
    if (pendingMark?.mediaId === sourceId) setPendingMark({ ...pendingMark, mediaId: newId });
    if (currentMediaId === sourceId) selectPhoto(newId);
  };

  const pasteIntake = useMediaIntake({
    enabled: false,
    accept: 'image',
    purpose: 'fitting photos',
    onMedia: addMedia,
  });
  usePasteFiles({ claims: !readOnly, accepts: !readOnly, accept: 'image' }, pasteIntake.openFiles);
  // A drop anywhere in the window adds photos, like ⌘V (lib/file-drop).
  useScreenFileDrop({
    enabled: !readOnly,
    label: 'fitting photos',
    onFiles: pasteIntake.openFiles,
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLiveGesture(null);
        setPendingMark(null);
        return;
      }
      if (event.defaultPrevented || isTextEntry(event.target) || mediaIds.length < 2) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      navigatePhoto(event.key === 'ArrowLeft' ? -1 : 1);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mediaIds.length, navigatePhoto, setLiveGesture, setPendingMark]);

  const currentMedia = mediaById.get(currentMediaId);
  const currentUrls = useMemo(() => mediaUrls(currentMedia), [currentMedia]);
  const indexed = callouts.map((callout, index) => ({ callout, index }));
  const currentCallouts = indexed.filter(
    ({ callout }) => currentMediaId > 0 && callout.mediaId === currentMediaId,
  );
  // Removing a photo keeps its notes. Offer them in the same selector, but never
  // draw them on a replacement photo until the user chooses a position.
  const unplaced =
    readOnly || !currentMediaId
      ? []
      : indexed.filter(
          ({ callout }) => !callout.mediaId && (!callout.kind || callout.kind === 'pin'),
        );
  const pins = [...currentCallouts, ...unplaced].map(({ callout, index }) => ({
    number: callout.number ?? index + 1,
    kind: callout.kind || 'pin',
    note: callout.note,
    placed: !!callout.mediaId,
  }));
  const selectedPin = pins.find((pin) => pin.number === hotNumber);
  const moving =
    !readOnly && movingPin !== null && pins.some((p) => p.number === movingPin && p.kind === 'pin');
  const pendingNumber = nextEditNumber(callouts, changeRequests);

  const gestureMark = gesture ? completedMarkForPreview(gesture) : null;
  const visiblePending =
    gestureMark ?? (pendingMark?.mediaId === currentMediaId ? pendingMark : null);

  const pointFromPointer = useCallback((event: React.PointerEvent): ShapePoint | null => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return null;
    return {
      x: clampUnit((event.clientX - rect.left) / rect.width),
      y: clampUnit((event.clientY - rect.top) / rect.height),
    };
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!currentMediaId || (event.pointerType === 'mouse' && event.button !== 0)) return;
    // A leader, line or curve may start at an existing marker. Capture the drag
    // on the photo but keep a tap on the marker available for selection.
    const pin = (event.target as Element).closest('button');
    if (pin && (readOnly || moving || !tool || tool === 'pin')) return;
    const point = pointFromPointer(event);
    if (!point) return;

    const opensViewer = !moving && (readOnly || tool === null);
    const tracksPinSwipe = event.pointerType === 'touch' && tool === 'pin';
    if (moving || opensViewer || tracksPinSwipe) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      swipeRef.current = {
        pointerId: event.pointerId,
        mediaId: currentMediaId,
        startedAt: event.timeStamp,
        startClientX: event.clientX,
        startClientY: event.clientY,
        pinPoint: moving || tracksPinSwipe ? point : undefined,
        movingPin: moving ? movingPin : undefined,
        openViewer: opensViewer,
        moved: false,
      };
      return;
    }

    if (readOnly || tool === null) return;
    event.preventDefault();
    if (tool === 'pin') {
      setPendingMark(pinMark(currentMediaId, point));
      focusComposer();
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setLiveGesture({ mediaId: currentMediaId, tool, start: point, points: [point], pin });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (swipe?.pointerId === event.pointerId) {
      if (
        Math.hypot(event.clientX - swipe.startClientX, event.clientY - swipe.startClientY) >
        TAP_SLOP
      )
        swipe.moved = true;
      event.preventDefault();
      return;
    }
    const active = gestureRef.current;
    if (!active) return;
    const point = pointFromPointer(event);
    if (!point) return;
    event.preventDefault();
    setLiveGesture(updateGesture(active, point));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (swipe?.pointerId === event.pointerId) {
      swipeRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      const dx = event.clientX - swipe.startClientX;
      const dy = event.clientY - swipe.startClientY;
      const isSwipe =
        mediaIds.length > 1 &&
        event.timeStamp - swipe.startedAt <= SWIPE_MAX_DURATION &&
        Math.abs(dx) >= SWIPE_DISTANCE &&
        Math.abs(dx) > Math.abs(dy) * 2;
      if (isSwipe) {
        navigatePhoto(dx < 0 ? 1 : -1);
        return;
      }
      if (swipe.moved || Math.hypot(dx, dy) > TAP_SLOP) return;
      if (swipe.movingPin != null) {
        if (
          !moving ||
          swipe.movingPin !== movingPin ||
          !swipe.pinPoint ||
          currentMediaId !== swipe.mediaId
        )
          return;
        const next = pinMark(swipe.mediaId, swipe.pinPoint);
        const current = (getValues('callouts') ?? []) as FormCallout[];
        const index = current.findIndex(
          (mark, i) =>
            (mark.number ?? i + 1) === movingPin &&
            (mark.mediaId === swipe.mediaId || !mark.mediaId) &&
            (!mark.kind || mark.kind === 'pin'),
        );
        if (index < 0) return;
        setValue(
          'callouts',
          current.map((mark, i) =>
            i === index
              ? { ...mark, mediaId: swipe.mediaId, posX: next.posX, posY: next.posY }
              : mark,
          ),
          { shouldDirty: true },
        );
        setMovingPin(null);
        setHotNumber(swipe.movingPin);
        saveNow();
        return;
      }
      if (swipe.openViewer) {
        openPhotoViewer(swipe.mediaId);
      } else if (swipe.pinPoint) {
        setPendingMark(pinMark(swipe.mediaId, swipe.pinPoint));
        focusComposer();
      }
      return;
    }

    const active = gestureRef.current;
    if (!active) return;
    const point = pointFromPointer(event);
    const finalGesture = point ? updateGesture(active, point) : active;
    const mark = completedMark(finalGesture);
    setLiveGesture(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!mark) {
      if (active.pin && point && distance(active.start, point) <= MIN_DRAG_DISTANCE) {
        active.pin.click();
      }
      return;
    }
    setPendingMark(mark);
    focusComposer();
  };

  const handlePointerCancel = () => {
    swipeRef.current = null;
    setLiveGesture(null);
  };

  const removePhoto = useCallback(
    (mediaId: number) => {
      const previous = getValues('mediaIds') ?? [];
      const removedIndex = previous.indexOf(mediaId);
      const nextMediaIds = previous.filter((id) => id !== mediaId);
      setValue('mediaIds', nextMediaIds, { shouldDirty: true });

      const current = (getValues('callouts') ?? []) as FormCallout[];
      const nextCallouts = current.map((callout) =>
        callout.mediaId === mediaId
          ? {
              ...callout,
              mediaId: 0,
              posX: '',
              posY: '',
              kind: 'pin' as const,
              points: [],
              dashed: false,
              filled: false,
              caps: undefined,
            }
          : callout,
      );
      if (nextCallouts.some((callout, index) => callout !== current[index])) {
        setValue('callouts', nextCallouts, { shouldDirty: true });
      }
      if (pendingMark?.mediaId === mediaId) setPendingMark(null);

      if (currentMediaId === mediaId) {
        const fallbackIndex = Math.min(Math.max(removedIndex, 0), nextMediaIds.length - 1);
        selectPhoto(nextMediaIds[fallbackIndex] ?? 0);
      }
      setRemoveId(null);
      saveNow();
    },
    [
      currentMediaId,
      getValues,
      pendingMark?.mediaId,
      saveNow,
      selectPhoto,
      setPendingMark,
      setValue,
    ],
  );

  const requestRemove = (mediaId: number) => {
    if (callouts.some((callout) => callout.mediaId === mediaId)) setRemoveId(mediaId);
    else removePhoto(mediaId);
  };

  const affectedNotes = callouts.filter((callout) => callout.mediaId === removeId).length;

  const handleToolChange = (next: ToolSelection) => {
    setMovingPin(null);
    if (next === 'none') return;
    if (tool !== next && window.matchMedia('(height < 30rem)').matches) {
      frameRef.current?.scrollIntoView({ block: 'nearest' });
    }
    setTool((current) => (current === next ? null : next));
  };

  return (
    <>
      <Section title='Photos' className='min-w-0 lg:flex-[1.5]'>
        <Toolbar className='flex-nowrap overflow-x-auto max-md:border-0 max-md:p-0 md:flex-wrap md:overflow-x-visible'>
          <ViewSwitch
            value={tool ?? 'none'}
            options={TOOL_OPTIONS}
            onChange={handleToolChange}
            label='drawing tool'
            disabled={readOnly}
            columns={3}
            className='w-full min-[25rem]:grid-cols-6 [&>span]:justify-center [&>span]:px-1'
          />
        </Toolbar>
        {!!pins.length && (
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <Select
              name='fitting-mark'
              aria-label='Select mark'
              placeholder='Select mark'
              className='min-w-0 flex-1'
              itemClassName='[overflow-wrap:anywhere]'
              value={selectedPin ? String(selectedPin.number) : ''}
              items={pins.map(({ number, note, kind, placed }) => ({
                value: String(number),
                label: '#' + number + (placed ? ' · ' : ' · No photo · ') + (note || kind),
              }))}
              onValueChange={(v) => {
                setMovingPin(null);
                setHotNumber(Number(v));
              }}
            />
            {!readOnly && (moving || selectedPin?.kind === 'pin') && (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className='min-h-8'
                onClick={() => setMovingPin(moving ? null : hotNumber)}
              >
                {moving ? 'cancel move' : selectedPin?.placed ? 'move pin' : 'place pin'}
              </Button>
            )}
            {moving && (
              <Text component='p' role='status' size='micro' className='basis-full'>
                Tap this photo to place pin #{movingPin}.
              </Text>
            )}
          </div>
        )}

        <div className='-mx-block flex min-h-0 items-center justify-center bg-pageBg md:mx-0'>
          {currentMediaId ? (
            <div
              ref={frameRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              className={cn(
                'relative inline-block max-w-full scroll-my-16 [@media(max-height:30rem)]:scroll-mt-26 [@media(max-height:30rem)]:scroll-mb-14 select-none leading-none',
                // No tool: the photo is a zoom target and the page still scrolls over it.
                readOnly || tool === null
                  ? 'cursor-zoom-in touch-pan-y'
                  : 'cursor-crosshair touch-none',
              )}
            >
              <StageImage urls={currentUrls} alt='fitting photo' onLoad={measureFrame} />
              {frameSize.width > 0 && frameSize.height > 0 && (
                <svg
                  viewBox={`0 0 ${frameSize.width} ${frameSize.height}`}
                  preserveAspectRatio='none'
                  aria-hidden='true'
                  className='pointer-events-none absolute inset-0 h-full w-full overflow-visible'
                >
                  <defs>
                    <AnnotationDefs />
                  </defs>
                  {currentCallouts.map(({ callout, index }) => (
                    <DrawingShape
                      key={`${callout.number ?? 0}:${index}`}
                      mark={callout}
                      frameSize={frameSize}
                      hot={(callout.number ?? 0) === hotNumber}
                    />
                  ))}
                  {visiblePending && (
                    <DrawingShape mark={visiblePending} frameSize={frameSize} pending />
                  )}
                </svg>
              )}

              {currentCallouts.map(({ callout, index }) => {
                const marker = markerOf(callout);
                const number = callout.number ?? index + 1;
                return (
                  <Pin
                    key={`pin:${number}:${index}`}
                    x={marker.x * 100}
                    y={marker.y * 100}
                    label={number}
                    highlighted={number === hotNumber}
                    title={`edit ${number}`}
                    onMouseEnter={() => setHotNumber(number)}
                    onMouseLeave={() => setHotNumber(null)}
                    onClick={() => {
                      setMovingPin(null);
                      setHotNumber(number);
                    }}
                  />
                );
              })}
              {visiblePending && (
                <span className='[&>span]:!bg-warning'>
                  <Pin
                    x={markerOf(visiblePending).x * 100}
                    y={markerOf(visiblePending).y * 100}
                    label={pendingNumber}
                    title='pending mark'
                  />
                </span>
              )}
            </div>
          ) : (
            <Text size='micro' variant='label'>
              no photo
            </Text>
          )}
        </div>

        <div className='flex gap-2 overflow-x-auto p-0.5'>
          {mediaIds.map((mediaId, index) => (
            <PhotoThumbnail
              key={mediaId}
              media={mediaById.get(mediaId)}
              index={index}
              current={mediaId === currentMediaId}
              activeRef={mediaId === currentMediaId ? activeThumbnailRef : undefined}
              onSelect={() => {
                selectPhoto(mediaId);
                // The strip can sit below the fold on a short phone.
                frameRef.current?.scrollIntoView({ block: 'nearest' });
              }}
              onRemove={readOnly ? undefined : () => requestRemove(mediaId)}
            />
          ))}
          {!readOnly && (
            <MediaSelector
              label='add fitting photo'
              purpose='fitting photos'
              returnFocusWithoutScroll
              aspectRatio={['Custom']}
              allowMultiple
              showVideos={false}
              saveSelectedMedia={addMedia}
              trigger={
                <AddDoor shape='tile' className={cn(PHOTO_TILE, 'max-md:order-first')}>
                  photo
                </AddDoor>
              }
            />
          )}
        </div>
      </Section>

      {pasteIntake.dialog}

      <MediaViewer
        items={viewerPhotos.map((photo) => photo.item)}
        {...viewer}
        onReplace={readOnly ? undefined : replacePhoto}
      />

      <ConfirmationModal
        open={removeId != null}
        onOpenChange={(open) => !open && setRemoveId(null)}
        title='Remove photo?'
        confirmLabel='Remove photo'
        cancelLabel='Keep photo'
        onConfirm={() => removeId != null && removePhoto(removeId)}
        onCancel={() => setRemoveId(null)}
        width='sm'
      >
        <Text>
          {affectedNotes === 1 ? 'One note will stay' : `${affectedNotes} notes will stay`} in the
          list. Drawings and pin positions on this photo will be removed.
        </Text>
      </ConfirmationModal>
    </>
  );
}

function completedMarkForPreview(gesture: Gesture): PendingMark {
  const first = gesture.points[0] ?? gesture.start;
  const last = gesture.points[gesture.points.length - 1] ?? first;
  const marker = gesture.tool === 'label' ? last : first;
  const points = gesture.tool === 'label' ? [first] : gesture.points;
  return {
    mediaId: gesture.mediaId,
    kind: gesture.tool as AnnotationKindKey,
    posX: marker.x.toFixed(3),
    posY: marker.y.toFixed(3),
    points: points.map(pointToDecimal),
  };
}
