import type { common_MediaFull, LibraryFile } from 'api/proto-http/admin';
import { filesService } from 'components/managers/files/api/filesService';
import { uploadLibraryFile } from 'components/managers/tasks/hooks/useTaskAttachmentIntake';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button,
  CheckIcon,
  Close,
  ConfirmationModal,
  CropIcon,
  DotsHorizontalIcon,
  FlipIcon,
  GenericPopover,
  Media,
  Pencil1Icon,
  Pill,
  RotateCounterClockwiseIcon,
  Text,
  TextIcon,
  TrashIcon,
  ViewSwitch,
} from 'ui';
import {
  bakeEdit,
  blankEdit,
  fitAspect,
  FULL,
  isEdited,
  loadImage,
  orientedPreview,
  type Edit,
  type Point,
} from '../utils/intake-edits';
import { useThumbnailStrip } from '../utils/useThumbnailStrip';
import { usePendingFiles, type PreviewItem } from '../utils/usePendingFiles';
import { IntakePaint, type PaintMode } from './intake-paint';
import { Stage } from './intake-stage';

// ПРИЁМНАЯ МОДАЛКА — ЕДИНСТВЕННЫЙ ПУТЬ, КОТОРЫМ ФАЙЛ ИЗВНЕ ПОПАДАЕТ В СЛОТ.
//
// Вставленное по ⌘V и брошенное на слот раньше уезжало в библиотеку МОЛЧА: человек видел результат
// уже прикреплённым, и если в буфере оказался не тот скриншот — файл всё равно лежал в общей
// библиотеке, а слот приходилось чистить руками. Между «пришло» и «легло» нужен один экран:
// посмотреть, что это, обрезать и подтвердить.
//
// ЗАГРУЗКА ПРОИСХОДИТ ЗДЕСЬ, а не в вызывающем. Слот получает готовое `common_MediaFull` — ровно
// то же, что отдаёт выбор из библиотеки, — поэтому у него один-единственный обработчик «положить
// медиа», а не три разных на клик, вставку и бросок.
//
// ── ЧТО ЗДЕСЬ ПОМЕНЯЛОСЬ И ПОЧЕМУ ───────────────────────────────────────────────────────────
//
// Был КОНВЕЙЕР ПО ОДНОМУ ФАЙЛУ: очередь листалась по индексу, каждый кадр грузился прямо в
// модалке, и всё это время окно держало экран — закрыть его во время отправки было нельзя. Второй
// ⌘V в такое окно не проходил вовсе: приёмник гасился, пока модалка открыта.
//
// Стало НАКОПИТЕЛЕМ: сетка миниатюр, кадрирование рядом с ней, одна кнопка на всю пачку. Копить
// можно и за один жест, и за несколько — вторая вставка ДОБАВЛЯЕТ кадр, а не замещает первый.
// После нажатия «upload all» окно сворачивается в пилюлю внизу экрана, и страница снова живая:
// пачка уходит фоном, а форму под ней можно продолжать заполнять.
//
// ОЧЕРЕДЬЮ ВЛАДЕЕТ `usePendingFiles` — тот же движок, что и у полосы загрузки в библиотеке.
// Писать вторую машинерию отправки значило бы завести второе место, где отказ на одном файле
// роняет пачку, а пределы бакета проверяются после отправки, а не до.
//
// ПОЧЕМУ НЕ СВОРАЧИВАЕТСЯ В САМ НИЖНИЙ ЛОТОК БИБЛИОТЕКИ. Лоток внешне делает то же самое, но
// доставляет файлы В БИБЛИОТЕКУ, а приёмка слота обязана донести `common_MediaFull[]` до колбэка
// ЖИВОЙ ФОРМЫ; такого канала у лотка нет. Вдобавок лоток прибит к `--z-dock` (осознанно НИЖЕ
// модалок), а приёмка законно открывается ПОВЕРХ чужого диалога — свернувшись «туда», очередь
// ушла бы под оверлей ровно в тот момент, когда её надо видеть. Поэтому пилюля своя, но того же
// языка и на том же месте, что и свёрнутая полоса загрузки файлов.
//
// ОКНО ПО МАКЕТУ «strip» (одобрен владельцем): один кадр — на всё окно с плашкой инструментов,
// два и больше — большой кадр с рамкой кропа и лента миниатюр. Поворот, зеркало, рисунок и текст
// живут в `intake-edits` дробями повёрнутого кадра и ВПЕКАЮТСЯ в картинку на холсте при отправке;
// оригинал рядом не хранится. «without compression» шлёт байты с `preserveOriginal`.
//
// ВИДЕО НЕ КАДРИРУЕТСЯ. Кроп видео — это перекодирование, которого в браузере здесь нет и не
// планировалось. Ролик уезжает как есть.

export type IntakeKind = 'media' | 'file';

export type MediaIntakeDialogProps = {
  /** Очередь принятых извне файлов. Пустая — модалки нет. */
  files: File[];
  /** Соотношение, с которым открывается кроп. */
  aspect?: number;
  /** Соотношение обязательно: рамка кропа держит его и не снимается. */
  lockAspect?: boolean;
  /** Куда это ляжет. */
  purpose?: string;
  /** Готовое медиа, в том же виде, в каком его отдаёт выбор из библиотеки. */
  onDone: (media: common_MediaFull[], opts: { grouped: boolean }) => void;
  /** Закрыли, ничего не приняв (или бросили остаток очереди). */
  onCancel: () => void;
  /** Очередь изменилась изнутри: убрали строку, доставили пачку, остались отказы. */
  onRemoveFiles: (files: Set<File>) => void;
  /** «⋯ → grouped / ungrouped»: только там, где пачка ложится галереей (текст). */
  grouping?: boolean;
  /** Есть — в подвале выбор «media | file»; «file» кладёт файлы в библиотеку и отдаёт их сюда. */
  onFiles?: (files: LibraryFile[]) => void;
};

function statusPill(item: PreviewItem) {
  switch (item.status) {
    case 'blocked':
      return <Pill tone='warn'>× too big</Pill>;
    case 'error':
      return <Pill tone='warn'>× failed</Pill>;
    case 'sending':
      return (
        <Pill tone='attention' className='motion-safe:animate-pulse'>
          ↑ uploading
        </Pill>
      );
    case 'queued':
      return <Pill tone='attention'>queued</Pill>;
    case 'done':
      return <Pill tone='ok'>✓ done</Pill>;
    default:
      return null;
  }
}

/** Править можно только картинку и только пока она не уехала. */
const canEdit = (item: PreviewItem) =>
  item.type === 'image' &&
  (item.status === 'wait' || item.status === 'error' || item.status === 'blocked');

type View = { key: string; url: string; aspect: number };
const viewKey = (e: Edit | undefined) => `${e?.rot ?? 0}|${e?.flip ? 1 : 0}`;

/** Экранный поворот против часовой: точки, рамка и сам угол — в кадре, который видит человек. */
function turnLeft(e: Edit): Edit {
  const p = ([x, y]: Point): Point => [y, 1 - x];
  const c = e.crop;
  return {
    rot: ((e.rot + (e.flip ? 90 : 270)) % 360) as Edit['rot'],
    flip: e.flip,
    crop: { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w },
    strokes: e.strokes.map((s) => ({ ...s, points: s.points.map(p) })),
    texts: e.texts.map((t) => {
      const [x, y] = p([t.x, t.y]);
      return { ...t, x, y };
    }),
  };
}

function mirror(e: Edit): Edit {
  return {
    ...e,
    flip: !e.flip,
    crop: { ...e.crop, x: 1 - e.crop.x - e.crop.w },
    strokes: e.strokes.map((s) => ({
      ...s,
      points: s.points.map(([x, y]) => [1 - x, y] as Point),
    })),
    texts: e.texts.map((t) => ({ ...t, x: 1 - t.x })),
  };
}

/** One square tool on the picture; a plain function, not a component of its own. */
function tool(
  label: string,
  icon: React.ReactNode,
  onClick: () => void,
  opts: { pressed?: boolean; disabled?: boolean } = {},
) {
  return (
    <Button
      key={label}
      size='sm'
      variant={opts.pressed ? 'main' : 'secondary'}
      aria-label={label}
      title={label}
      aria-pressed={opts.pressed}
      disabled={opts.disabled}
      className='flex size-8 shrink-0 items-center justify-center p-0 [@media(pointer:coarse)]:size-9 md:[@media(pointer:coarse)]:size-11'
      onClick={onClick}
    >
      {icon}
    </Button>
  );
}

export function MediaIntakeDialog({
  files,
  aspect,
  lockAspect = false,
  purpose,
  onDone,
  onCancel,
  onRemoveFiles,
  grouping = false,
  onFiles,
}: MediaIntakeDialogProps) {
  const engine = usePendingFiles();
  const { previews, pendingFiles } = engine;
  const { showMessage } = useSnackBarStore();
  const [collapsed, setCollapsed] = useState(false);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [views, setViews] = useState<Record<string, View>>({});
  const [selId, setSelId] = useState<string | null>(null);
  const [cropOn, setCropOn] = useState(false);
  const [paint, setPaint] = useState<PaintMode | null>(null);
  const [verbatim, setVerbatim] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const [kind, setKind] = useState<IntakeKind>('media');
  const [baking, setBaking] = useState(false);
  const [filing, setFiling] = useState(0);
  // A metadata request can fail after upload. Retry the lookup without uploading again.
  const uploadedIds = useRef(new WeakMap<File, number>());
  const [fileFailures, setFileFailures] = useState<Set<File>>(new Set());
  /** Файлы, уже отданные движку. Диф по личности объекта: одинаковые скриншоты — разные File. */
  const seenRef = useRef<Set<File>>(new Set());
  /** Отправку начинали. Без флага доставка сработала бы на пустой пачке ещё до нажатия. */
  const startedRef = useRef(false);
  const groupedRef = useRef(grouped);
  groupedRef.current = grouped;

  const open = files.length > 0;

  // СВЕРКА, А НЕ СБРОС: вторая вставка ДОБАВЛЯЕТ кадр, а замещение в слоте на одну картинку
  // убирает старую строку вместе с её правками.
  useEffect(() => {
    const want = new Set(files);
    const gone = previews.reduce<number[]>((acc, _, index) => {
      if (!want.has(pendingFiles[index])) acc.push(index);
      return acc;
    }, []);
    if (gone.length) {
      gone.forEach((index) => seenRef.current.delete(pendingFiles[index]));
      engine.removeFile(gone);
    }

    const fresh = files.filter((f) => !seenRef.current.has(f));
    if (fresh.length) {
      fresh.forEach((f) => seenRef.current.add(f));
      engine.addFiles(fresh);
    }
    if (!files.length) {
      seenRef.current = new Set();
      startedRef.current = false;
      setSelId(null);
      setFileFailures(new Set());
      setCollapsed(false);
      setPaint(null);
      setCropOn(false);
      setEdits({});
      setViews((prev) => {
        Object.values(prev).forEach((v) => v.url.startsWith('blob:') && URL.revokeObjectURL(v.url));
        return {};
      });
      if (engine.previews.length) engine.removeFile(engine.previews.map((_, i) => i));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  // ПОВЁРНУТЫЙ КАДР ДЛЯ ЭКРАНА — маленький blob на каждый поворот; без поворота — сам оригинал.
  useEffect(() => {
    let alive = true;
    previews.forEach((item) => {
      if (item.type !== 'image') return;
      const e = edits[item.id];
      const key = viewKey(e);
      if (views[item.id]?.key === key) return;
      const turned = !!e && (e.rot !== 0 || e.flip);
      const job = turned ? orientedPreview(item.url, e.rot, e.flip) : Promise.resolve(item.url);
      job
        .then((url) =>
          loadImage(url).then((img) => ({ url, aspect: img.naturalWidth / img.naturalHeight })),
        )
        .then(({ url, aspect: a }) => {
          if (!alive) {
            if (url !== item.url) URL.revokeObjectURL(url);
            return;
          }
          setViews((prev) => {
            const old = prev[item.id];
            if (old && old.url !== item.url && old.url !== url) URL.revokeObjectURL(old.url);
            return { ...prev, [item.id]: { key, url, aspect: a } };
          });
          // Первая встреча с кадром: рамка по пропорции слота, если она обязательна.
          setEdits((prev) => {
            const cur = prev[item.id];
            if (!cur) {
              const crop = lockAspect && aspect ? fitAspect(aspect, a) : { ...FULL };
              return { ...prev, [item.id]: { ...blankEdit(), crop } };
            }
            if (lockAspect && aspect)
              return { ...prev, [item.id]: { ...cur, crop: fitAspect(aspect, a) } };
            return prev;
          });
        })
        .catch(() => undefined);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previews, edits]);

  const tally = useMemo(() => {
    const count = (status: PreviewItem['status']) =>
      previews.filter((item) => item.status === status).length;
    const blocked = count('blocked');
    return {
      all: previews.length,
      wait: count('wait'),
      queued: count('queued'),
      sending: count('sending'),
      done: count('done'),
      error: count('error'),
      blocked,
      can: previews.length - blocked,
    };
  }, [previews]);

  const live = tally.queued + tally.sending > 0 || filing > 0;
  const sendable = tally.wait + tally.error;

  // РАСЧЁТ С ВЛАДЕЛЬЦЕМ — ОДНИМ ВЫЗОВОМ НА ПАЧКУ.
  useEffect(() => {
    if (!startedRef.current || live) return;
    const done = previews
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.status === 'done');
    if (!done.length) return;

    const media = done.map(({ item }) => item.media).filter((m): m is common_MediaFull => !!m);
    const doneFiles = new Set(done.map(({ index }) => pendingFiles[index]));

    engine.removeFile(done.map(({ index }) => index));
    if (media.length) onDone(media, { grouped: groupedRef.current });
    onRemoveFiles(doneFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previews, live]);

  const selIndex = Math.max(
    0,
    previews.findIndex((item) => item.id === selId),
  );
  const sel = previews[selIndex] as PreviewItem | undefined;
  const selEdit = sel ? edits[sel.id] : undefined;
  const selView = sel ? views[sel.id] : undefined;
  const single = previews.length === 1;
  const { activeRef } = useThumbnailStrip(!paint && !collapsed && !single ? sel?.id : undefined);
  const retryFiles =
    kind === 'file' &&
    pendingFiles.length > 0 &&
    pendingFiles.every((file) => fileFailures.has(file));
  const editable = !!sel && canEdit(sel) && kind === 'media' && !!selEdit && !!selView;

  const patchEdit = (id: string, fn: (e: Edit) => Edit) =>
    setEdits((prev) => (prev[id] ? { ...prev, [id]: fn(prev[id]) } : prev));

  function dropAt(index: number) {
    const file = pendingFiles[index];
    if (selIndex === index) {
      setSelId((previews[index + 1] ?? previews[index - 1])?.id ?? null);
    }
    engine.removeFile(index);
    onRemoveFiles(new Set([file]));
  }

  // ОТПРАВКА: сначала впекаются правки (поворот, зеркало, кроп, рисунок, текст), потом пачка
  // уходит тем же движком. Строки без правок едут своими байтами.
  async function uploadMedia() {
    if (!sendable || baking) return;
    setBaking(true);
    try {
      const jobs = previews
        .map((item, index) => ({ item, index }))
        .filter(
          ({ item }) => canEdit(item) && item.status !== 'blocked' && isEdited(edits[item.id]),
        );
      for (const { item, index } of jobs) {
        // eslint-disable-next-line no-await-in-loop
        const data = await bakeEdit(item.url, item.mime, edits[item.id], verbatim ? 1 : 0.92);
        // eslint-disable-next-line no-await-in-loop
        await engine.setCroppedUrl(index, data);
      }
    } catch (e) {
      showMessage(e instanceof Error ? e.message : 'the picture did not bake', 'error');
      setBaking(false);
      return;
    }
    setBaking(false);
    engine.setVerbatim(verbatim);
    startedRef.current = true;
    setPaint(null);
    setCollapsed(true);
    engine.handleUploadAll();
  }

  // «file»: файлы уходят в библиотеку как есть и возвращаются вызывающему плитками.
  async function uploadFiles() {
    if (!onFiles || filing) return;
    const batch = [...pendingFiles];
    setFiling(batch.length);
    setCollapsed(true);
    const got: LibraryFile[] = [];
    const failed = new Set<File>();
    const delivered = new Set<File>();
    for (const f of batch) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const id = uploadedIds.current.get(f) ?? (await uploadLibraryFile(f));
        uploadedIds.current.set(f, id);
        // eslint-disable-next-line no-await-in-loop
        const { file } = await filesService.getFile(id);
        if (file) {
          got.push(file);
          delivered.add(f);
        } else failed.add(f);
      } catch {
        failed.add(f);
      }
      setFiling((n) => Math.max(0, n - 1));
    }
    if (got.length) onFiles(got);
    setFileFailures(failed);
    if (failed.size)
      showMessage(`${failed.size} of ${batch.length} could not be attached`, 'error');
    setFiling(0);
    onRemoveFiles(delivered);
    setCollapsed(false);
  }

  function handleOpenChange(next: boolean) {
    if (next) return;
    if (baking) return;
    if (live) {
      setCollapsed(true);
      return;
    }
    onCancel();
  }

  if (!open) return null;

  // ── СВЁРНУТО: пилюля внизу, страница живая (см. шапку файла) ───────────────────────────────
  if (collapsed) {
    const label = filing
      ? `uploading ${filing} files`
      : live
        ? `uploading ${tally.done} of ${tally.can}${purpose ? ` · ${purpose}` : ''}`
        : tally.error
          ? `${tally.error} failed — show the upload (${tally.all})`
          : tally.blocked
            ? `${tally.blocked} too big — show the upload (${tally.all})`
            : `show the upload (${tally.all})`;
    return createPortal(
      // `pointer-events-auto` — не косметика: под чужим модальным слоем Radix body не кликается.
      <div
        className='pointer-events-auto fixed left-1/2 z-[var(--z-toast)] -translate-x-1/2'
        style={{ bottom: 'calc(var(--dock-bottom-h, 0px) + 10px)' }}
      >
        <Button size='sm' variant='main' disabled={!!filing} onClick={() => setCollapsed(false)}>
          {label}
        </Button>
      </div>,
      document.body,
    );
  }

  // ── РАЗВЁРНУТО ────────────────────────────────────────────────────────────────────────────

  const turn = () => sel && patchEdit(sel.id, turnLeft);
  const flip = () => sel && patchEdit(sel.id, mirror);
  const frameOn = single ? cropOn || lockAspect : true;

  const tools = editable &&
    sel && [
      single &&
        tool('crop', <CropIcon />, () => setCropOn((v) => !v), {
          pressed: frameOn,
          disabled: lockAspect,
        }),
      tool('rotate', <RotateCounterClockwiseIcon />, turn),
      tool('flip', <FlipIcon />, flip),
      tool('draw', <Pencil1Icon />, () => setPaint('draw')),
      tool('text', <TextIcon />, () => setPaint('text')),
    ];

  const stage = sel && (
    <Stage
      src={sel.type === 'image' ? selView?.url ?? sel.url : sel.url}
      video={sel.type === 'video'}
      aspect={selView?.aspect ?? (sel.width && sel.height ? sel.width / sel.height : 1)}
      edit={kind === 'media' && canEdit(sel) ? selEdit : undefined}
      frame={frameOn && editable}
      ratio={lockAspect ? aspect : undefined}
      onCrop={(crop) => patchEdit(sel.id, (e) => ({ ...e, crop }))}
      maxHeight={single ? 'max(100px, 90dvh - 205px)' : 'max(100px, 90dvh - 275px)'}
    >
      {kind === 'file'
        ? fileFailures.has(pendingFiles[selIndex]) && (
            <div className='absolute left-2 top-2'>
              <Pill tone='warn'>failed</Pill>
            </div>
          )
        : statusPill(sel) && <div className='absolute left-2 top-2'>{statusPill(sel)}</div>}
    </Stage>
  );

  const note =
    kind === 'file'
      ? ''
      : sel?.status === 'blocked' && sel.blockers?.length
        ? sel.blockers.join(' · ')
        : sel?.status === 'error'
          ? sel.error
          : '';

  const menu = (
    <GenericPopover
      noTail
      triggerProps={{ 'aria-label': 'options' }}
      openElement={
        <span className='flex size-8 items-center justify-center [@media(pointer:coarse)]:size-11'>
          <DotsHorizontalIcon />
        </span>
      }
      contentProps={{ align: 'end' }}
    >
      <div className='flex flex-col gap-1'>
        {(
          [
            ['with compression', !verbatim, () => setVerbatim(false)],
            ['without compression', verbatim, () => setVerbatim(true)],
            ...(grouping && previews.length > 1 && kind === 'media'
              ? ([
                  ['grouped', grouped, () => setGrouped(true)],
                  ['ungrouped', !grouped, () => setGrouped(false)],
                ] as const)
              : []),
          ] as const
        ).map(([label, on, act]) => (
          <Button
            key={label}
            size='sm'
            variant={on ? 'main' : 'secondary'}
            aria-pressed={on}
            className='flex min-h-8 items-center justify-between gap-4 [@media(pointer:coarse)]:min-h-11'
            onClick={act}
          >
            {label}
            <span className={on ? '' : 'invisible'}>
              <CheckIcon />
            </span>
          </Button>
        ))}
      </div>
    </GenericPopover>
  );

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={handleOpenChange}
      title={previews.length + ' ' + (kind === 'file' ? (single ? 'file' : 'files') : 'media')}
      width='lg'
      preventOutsideDismiss
      onEscapeKeyDown={(e) => {
        if (paint) {
          e.preventDefault();
          setPaint(null);
        }
      }}
      headerActions={kind === 'media' ? menu : undefined}
      fullScreen={!!paint}
      hideHeader={!!paint}
      hideActions={!!paint}
      footerHint={
        !paint && onFiles ? (
          <ViewSwitch
            label='upload as'
            value={kind}
            options={KINDS}
            onChange={setKind}
            disabled={live || baking}
          />
        ) : undefined
      }
      cancelDisabled={live || baking}
      confirmLoading={live || baking}
      confirmDisabled={kind === 'file' ? !pendingFiles.length : !sendable}
      confirmLabel={
        retryFiles
          ? `retry (${pendingFiles.length})`
          : kind === 'media' && tally.error > 0 && !tally.wait
            ? `retry (${tally.error})`
            : single || kind === 'file'
              ? 'upload'
              : `upload (${sendable})`
      }
      onConfirm={() => void (kind === 'file' ? uploadFiles() : uploadMedia())}
      closeOnConfirm={false}
    >
      <div className={cn('relative min-w-0', paint && 'h-full')}>
        {!paint && (
          <>
            {stage}
            {(editable || single) && (
              <div className='ui-command-strip mt-2 flex flex-wrap justify-center gap-1'>
                {tools}
                {single &&
                  sel &&
                  tool('remove', <TrashIcon />, () => dropAt(0), {
                    disabled: baking || sel.status === 'sending',
                  })}
              </div>
            )}
            {note && (
              <Text size='micro' component='p' className='mt-1 text-center text-error'>
                {note}
              </Text>
            )}
            {!single && (
              <div className='mt-2 flex gap-1.5 overflow-x-auto pb-1' role='list'>
                {previews.map((item, index) => {
                  const v = views[item.id];
                  return (
                    <div
                      role='listitem'
                      key={item.id}
                      ref={item.id === sel?.id ? activeRef : undefined}
                      className='flex shrink-0 items-center border border-hairline'
                    >
                      <Button
                        variant='surface'
                        aria-label={item.name}
                        aria-current={item.id === sel?.id}
                        onClick={() => setSelId(item.id)}
                        className={cn(
                          'block size-14 overflow-hidden border bg-pageBg p-0',
                          item.id === sel?.id
                            ? 'border-2 border-textColor'
                            : 'border-transparent hover:border-textColor',
                        )}
                      >
                        <Media
                          src={v?.url ?? item.url}
                          alt={item.name}
                          type={item.type}
                          aspectRatio='1/1'
                          fit='cover'
                        />
                      </Button>
                      <Close
                        aria-label={`remove ${item.name}`}
                        disabled={baking || item.status === 'sending'}
                        onClick={() => dropAt(index)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        {paint && sel && selEdit && selView && (
          <IntakePaint
            key={`${sel.id}-${paint}`}
            src={selView.url}
            aspect={selView.aspect}
            edit={selEdit}
            mode={paint}
            onCancel={() => setPaint(null)}
            onDone={(ink) => {
              patchEdit(sel.id, (e) => ({ ...e, ...ink }));
              setPaint(null);
            }}
          />
        )}
      </div>
    </ConfirmationModal>
  );
}

const KINDS = [
  { value: 'media' as const, label: 'media' },
  { value: 'file' as const, label: 'file' },
];
