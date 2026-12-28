import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { FileTopic } from 'api/proto-http/admin';
import { publicFilePageUrl } from 'components/file-share-viewer/link';
import { useDxfThumbBackfill } from '../hooks/useDxfThumbBackfill';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { isPublishableType } from 'components/managers/library/api/library';
import { useLibraryMutations } from 'components/managers/library/hooks/useLibraryMutations';
import { copyFailureWord } from 'components/managers/library/picker/use-copy-to-media';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  FileContentViewer,
  type FileContentControls,
} from 'components/managers/tasks/task-detail/file-view/file-content-viewer';
import {
  bytesFromBase64,
  decodeText,
  taskFileViewOf,
} from 'components/managers/tasks/task-detail/file-view/file-view';
import { MediaViewer, useMediaViewer } from 'components/shared/media-viewer/media-viewer';
import { notePath, SECTION } from 'constants/routes';
import { useFilesWritable } from 'lib/stores/files-mode';
import { useSnackBarStore } from 'lib/stores/store';
import {
  Button,
  Chip,
  ChipRow,
  Close,
  ConfirmationModal,
  CopyIcon,
  GenericPopover,
  Input,
  Text,
  TrashIcon,
} from 'ui';
import { ACCESS_LEVEL_TITLE, accessService, asAccessLevel } from '../api/accessService';
import {
  isProjectTopic,
  useFileRoles,
  useFileTasks,
  useFilesMutations,
  useLibraryFile,
  useLibraryFileContent,
} from '../hooks/useFiles';
import { MarkdownView } from '../note/markdown-view';
import { LIVE_TARGET, textOffsetAt } from '../note/text-offset';
import { extensionOf, formatBytes, previewExpected } from '../utils/format';
import { RebuildPreview } from './gallery-states';
import {
  DxfQuickViewModal,
  DxfView,
  isDxfFile,
} from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import { isMarkdownNote, isReadablePdf } from '../utils/reader-find';
import { FailureText } from './failure-text';
import { ACCESS_GRID, AccessKey, AccessValue, FileAccessSection } from './file-access-section';
import { FilePdfPreview } from './file-pdf-preview';
import { FileReaderModal } from './file-reader';
import { LibrarySheetViewer } from './library-sheet-viewer';
import { ProjectArchiveMark } from './topic-chips';

type ProjectRole = { id: number; name: string; role?: { roleId: number; roleName: string } };

function ProjectRoleRow({
  row,
  saving,
  phone,
  onPick,
}: {
  row: ProjectRole;
  saving: boolean;
  phone: boolean;
  onPick: (projectTopicId: number, roleId: number) => void;
}) {
  const rolesQuery = useFileRoles(row.id, false, row.id > 0);
  const roles = rolesQuery.data?.roles ?? [];
  const known = roles.some((role) => Number(role.id) === row.role?.roleId);

  return (
    <div className='flex flex-wrap items-center gap-1.5'>
      <Text size='micro' variant='label' component='span' className='uppercase'>
        {row.name}
      </Text>
      <ChipRow>
        <Chip
          selected={!row.role?.roleId}
          pressed={!row.role?.roleId}
          disabled={saving}
          className={phone ? 'min-h-11' : undefined}
          onClick={() => onPick(row.id, 0)}
        >
          without role
        </Chip>
        {roles.map((role) => {
          const roleId = Number(role.id);
          const selected = row.role?.roleId === roleId;
          return (
            <Chip
              key={roleId}
              selected={selected}
              pressed={selected}
              disabled={saving}
              className={phone ? 'min-h-11' : undefined}
              onClick={() => onPick(row.id, selected ? 0 : roleId)}
            >
              {role.name}
            </Chip>
          );
        })}
        {!!row.role?.roleId && rolesQuery.isFetched && !known && (
          <Chip
            selected
            pressed
            title='archived role'
            className={phone ? 'min-h-11' : undefined}
            onClick={() => onPick(row.id, 0)}
          >
            {row.role.roleName || 'archived'}
          </Chip>
        )}
        {rolesQuery.isFetched && roles.length === 0 && !row.role?.roleId && (
          <Text size='micro' variant='label' component='span'>
            no roles
          </Text>
        )}
      </ChipRow>
    </div>
  );
}

export function FileCardModal({
  id,
  topics,
  projects,
  writable,
  onClose,
}: {
  id: number;
  topics: FileTopic[];
  projects: FileTopic[];
  writable: boolean;
  onClose: () => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const { data, isLoading, error, refetch } = useLibraryFile(id);
  const { updateFile, deleteFile, setRoles } = useFilesMutations();
  const { showMessage } = useSnackBarStore();
  const { canRead, canWrite } = usePermissions();
  const sheetWritable = useFilesWritable(canWrite(SECTION.files));
  const { copyToMedia } = useLibraryMutations();
  const file = data?.file;
  useDxfThumbBackfill(
    useMemo(() => [file], [file]),
    writable,
  );
  const navigate = useNavigate();
  const location = useLocation();
  const viewer = useMediaViewer();

  const [name, setName] = useState('');
  // Esc in the name row puts the old name back; the blur that follows must not save it.
  const renameCancelled = useRef(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [topicSearch, setTopicSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [accessUrl, setAccessUrl] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [failure, setFailure] = useState<{ e: unknown; fallback: string }>();
  const [reading, setReading] = useState(false);
  const [madePublic, setMadePublic] = useState(false);
  const [fullView, setFullView] = useState(false);

  const note = isMarkdownNote(file?.fileName ?? '', file?.contentType ?? undefined);
  const readable = isReadablePdf(file?.fileName ?? '', file?.contentType ?? undefined);
  const fileView = taskFileViewOf(file?.fileName, file?.contentType);
  const sheetFullView = fileView === 'sheet' || fileView === 'delimited';
  const previewable =
    !!file &&
    (fileView === 'sheet' ||
      fileView === 'delimited' ||
      fileView === 'html' ||
      fileView === 'text');
  const contentQuery = useLibraryFileContent(id, previewable);
  const noteSource = useMemo(() => {
    const content = contentQuery.data?.content;
    if (!note || content === undefined || contentQuery.data?.tooLarge) return undefined;
    try {
      return decodeText(bytesFromBase64(content));
    } catch {
      return undefined;
    }
  }, [contentQuery.data, note]);

  const fileExtension = extensionOf(file?.fileName ?? '').toLowerCase();
  // A .dxf opens in the drawing viewer — from «open» and from its picture.
  const dxfUrl = file && isDxfFile(file) ? file.downloadUrl || file.url || '' : '';
  const [dxfOpen, setDxfOpen] = useState(false);
  const imagePreview =
    !!file?.previewUrl &&
    (!!file.contentType?.startsWith('image/') ||
      ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg'].includes(fileExtension));
  // A video plays right in the window; «open» takes it to the viewer, full screen.
  const video = !!file?.url && viewerKindOf(file) === 'video';
  const viewerItems = useMemo(() => {
    if (file && video && file.url) {
      return [
        {
          src: file.url,
          thumbnail: file.previewUrl || undefined,
          type: 'video' as const,
          alt: file.fileName ?? '',
        },
      ];
    }
    if (!file || !imagePreview || !file.previewUrl) return [];
    // A .dxf comes typed `image/vnd.dxf`: its picture is the drawn preview, never the file.
    const original =
      !!file.url && !!file.contentType?.startsWith('image/') && fileExtension !== 'dxf';
    return [
      {
        src: original ? file.url! : file.previewUrl,
        thumbnail: file.previewUrl,
        alt: file.fileName ?? '',
      },
    ];
  }, [file, imagePreview, video]);

  const { data: fileTasks } = useFileTasks(id, canRead(SECTION.tasks));
  const tasks = fileTasks?.tasks ?? [];
  const heldByTasks = tasks.length;
  const firstTaskId = Number(tasks[0]?.taskId ?? 0);
  const firstTaskTitle = (tasks[0]?.title ?? '').trim();

  const carried = useMemo(() => (file?.topics ?? []) as FileTopic[], [file]);
  const merge = (dictionary: FileTopic[], want: (topic: FileTopic) => boolean) => {
    const merged = dictionary.slice();
    carried.forEach((topic) => {
      if (!merged.some((entry) => Number(entry.id) === Number(topic.id)) && want(topic)) {
        merged.push(topic);
      }
    });
    return merged;
  };
  const projectIds = useMemo(() => {
    const ids = new Set(projects.map((project) => Number(project.id)));
    (file?.roles ?? []).forEach((role) => ids.add(Number(role.projectTopicId)));
    carried.forEach((topic) => {
      if (isProjectTopic(topic)) ids.add(Number(topic.id));
    });
    return ids;
  }, [carried, file, projects]);
  const projectChips = merge(projects, (topic) => projectIds.has(Number(topic.id)));
  const topicChips = merge(topics, (topic) => !projectIds.has(Number(topic.id)));
  const selectedProjects = projectChips.filter((topic) => selected.includes(Number(topic.id)));
  const selectedTopics = topicChips.filter((topic) => selected.includes(Number(topic.id)));

  const inProjects = useMemo(() => {
    const roleOf = new Map<number, { roleId: number; roleName: string }>();
    (file?.roles ?? []).forEach((role) => {
      roleOf.set(Number(role.projectTopicId), {
        roleId: Number(role.roleId ?? 0),
        roleName: role.roleName ?? '',
      });
    });
    return carried
      .filter((topic) => projectIds.has(Number(topic.id)))
      .map((topic) => ({
        id: Number(topic.id),
        name: topic.name ?? '',
        role: roleOf.get(Number(topic.id)),
      }));
  }, [carried, file, projectIds]);

  const normalizedTopicSearch = topicSearch.trim().toLowerCase();
  const shownTopics = normalizedTopicSearch
    ? topicChips.filter((topic) => (topic.name ?? '').toLowerCase().includes(normalizedTopicSearch))
    : topicChips;
  const canCreateTopic =
    writable &&
    !!normalizedTopicSearch &&
    !topicChips.some((topic) => (topic.name ?? '').trim().toLowerCase() === normalizedTopicSearch);

  useEffect(() => {
    if (!file) return;
    setName(file.fileName ?? '');
    setSelected((file.topics ?? []).map((topic) => Number(topic.id)));
    setTopicSearch('');
    setMenuOpen(false);
    setAccessUrl(undefined);
    setMadePublic(false);
    // The form resets only when another file opens, not on background revalidation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  useEffect(() => {
    setName(file?.fileName ?? '');
  }, [file?.fileName]);

  useEffect(() => {
    return () => {
      if (!phone) return;
      window.requestAnimationFrame(() => {
        if (
          document.body.style.pointerEvents === 'none' &&
          !document.querySelector('[role="dialog"]')
        ) {
          document.body.style.removeProperty('pointer-events');
        }
      });
    };
  }, [phone]);

  // Every edit saves at once: the server's own topic set is the base, never a staged draft.
  const serverTopicIds = () => (file?.topics ?? []).map((topic) => Number(topic.id));
  const commit = async (
    patch: { fileName?: string; topicIds?: number[]; newTopics?: string[] },
    fallback: string,
  ) => {
    if (!file) return;
    setFailure(undefined);
    try {
      await updateFile.mutateAsync({
        id,
        fileName: patch.fileName ?? file.fileName ?? '',
        topicIds: patch.topicIds ?? serverTopicIds(),
        newTopics: patch.newTopics ?? [],
      });
      const fresh = await refetch();
      const saved = fresh.data?.file;
      if (saved) {
        setSelected((saved.topics ?? []).map((topic) => Number(topic.id)));
        setName(saved.fileName ?? '');
      } else {
        showMessage('refresh needed', 'error');
      }
    } catch (saveError) {
      setFailure({ e: saveError, fallback });
      setSelected(serverTopicIds());
      setName(file.fileName ?? '');
    }
  };

  const toggleTopic = (topicId: number) => {
    const next = selected.includes(topicId)
      ? selected.filter((value) => value !== topicId)
      : [...selected, topicId];
    setSelected(next);
    void commit({ topicIds: next }, "couldn't save");
  };

  const addSearchedTopic = () => {
    const value = topicSearch.trim();
    if (!canCreateTopic || !value) return;
    setTopicSearch('');
    void commit({ topicIds: selected, newTopics: [value] }, "couldn't add topic");
  };

  const applyRole = async (projectTopicId: number, roleId: number) => {
    setFailure(undefined);
    try {
      await setRoles.mutateAsync({ fileIds: [id], projectTopicId, roleId });
      await refetch();
    } catch (roleError) {
      setFailure({ e: roleError, fallback: "couldn't change role" });
    }
  };

  const saveName = () => {
    if (renameCancelled.current) return;
    const next = name.trim();
    if (!next || next === (file?.fileName ?? '')) {
      setName(file?.fileName ?? '');
      return;
    }
    setName(next);
    void commit({ fileName: next }, "couldn't rename");
  };

  // «back» и «save» заметки возвращают сюда же — в эту модалку с той же папкой (владелец 17.12).
  const openNote = () =>
    navigate(notePath(id), { state: { back: location.pathname + location.search } });

  /** Двойной щелчок по тексту заметки — то же, что «open» (страница заметки сразу в правке), и
   * каретка встаёт туда, куда щёлкнули (владелец 17.12). */
  const editNoteAt = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
    if (e.target.closest(LIVE_TARGET)) return;
    const caretText = textOffsetAt(e.currentTarget, e.clientX, e.clientY);
    window.getSelection()?.removeAllRanges();
    navigate(notePath(id), {
      state: { back: location.pathname + location.search, caretText },
    });
  };

  const remove = async () => {
    setFailure(undefined);
    try {
      await deleteFile.mutateAsync(id);
      setConfirmDelete(false);
      onClose();
    } catch (deleteError) {
      setFailure({ e: deleteError, fallback: "couldn't delete" });
      setConfirmDelete(false);
    }
  };

  const accessLevel = asAccessLevel(file?.accessLevel) ?? 'team';
  // A private picture / video becomes a public media row; the file stays (D7). Only the default
  // level reads `private`: a narrower level keeps its own word.
  const publishable =
    !!file && canWrite(SECTION.media) && isPublishableType(file.contentType ?? undefined);
  const published = madePublic || (file?.publicMediaId ?? 0) > 0;
  const accessWord = published
    ? 'public'
    : publishable && accessLevel === 'team'
      ? 'private'
      : ACCESS_LEVEL_TITLE[accessLevel];
  const makePublic = async () => {
    try {
      await copyToMedia.mutateAsync({ fileId: id });
      setMadePublic(true);
    } catch (publishError) {
      showMessage(copyFailureWord(publishError), 'error');
    }
  };

  const copyKnownLink = async () => {
    try {
      const url =
        accessUrl ||
        publicFilePageUrl((await accessService.get(id)).access?.link?.url) ||
        undefined;
      if (!url) {
        showMessage('link unavailable', 'error');
        return;
      }
      setAccessUrl(url);
      await navigator.clipboard.writeText(url);
      showMessage('link copied', 'success');
    } catch {
      showMessage('copy failed', 'error');
    }
  };

  // The preview takes every pixel the header, the filed line and the foot leave.
  const previewBox = 'flex min-h-40 flex-1 flex-col';
  const filePlate = file ? (
    <div
      className={`${previewBox} items-center justify-center gap-0.5 border-b border-borderColor bg-pageBg`}
    >
      <Text component='span' className='max-w-full break-all px-3 text-center font-bold'>
        {file.fileName || extensionOf(file.fileName || '')}
      </Text>
      <Text size='micro' variant='label' component='span'>
        {formatBytes(Number(file.sizeBytes ?? 0))}
      </Text>
      {/* Превью у такого типа бывает, но его нет: старый .dxf, залитый до отрисовки деталей,
          или сбой отрисовки. Перестройка тем же кодом, что при загрузке. */}
      {!file.previewUrl && previewExpected(file.contentType ?? undefined, file.fileName ?? '') && (
        <RebuildPreview file={file} writable={writable} />
      )}
    </div>
  ) : null;

  const touch = phone ? 'min-h-11' : '';
  // `Button asChild` renders an <a>: without its own flex box the label sits on the top edge.
  const barButton = `!inline-flex items-center justify-center whitespace-nowrap ${touch}`;

  // Sheet tabs are quiet words on one line that scrolls sideways; the full view adds its close.
  const renderPreviewControls = (
    full: boolean,
    { tabs, activeTab, onTabChange, note: rowsNote }: FileContentControls,
  ) => {
    const hasTabs = tabs.length > 1;
    if (!full && !hasTabs && !rowsNote) return null;
    return (
      <div className='flex min-h-9 shrink-0 items-center gap-2 border-b border-hairline px-3'>
        <div className='flex min-w-0 flex-1 flex-nowrap items-center gap-4 overflow-x-auto'>
          {hasTabs &&
            tabs.map((tab) => {
              const active = tab.index === activeTab;
              return (
                <Button
                  key={tab.name}
                  size='xs'
                  variant='underline'
                  aria-pressed={active}
                  className={`shrink-0 !px-0 whitespace-nowrap underline-offset-2 ${
                    active ? 'text-textColor' : '!no-underline text-labelColor'
                  } ${phone ? 'min-h-11' : 'min-h-8'}`}
                  onClick={() => onTabChange(tab.index)}
                >
                  {tab.name}
                </Button>
              );
            })}
        </div>
        {rowsNote && (
          <Text size='micro' variant='label' component='span' className='shrink-0'>
            {rowsNote}
          </Text>
        )}
        {full && (
          <Close
            className={`${phone ? 'size-11 p-3.5' : ''} shrink-0`}
            onClick={() => setFullView(false)}
          />
        )}
      </div>
    );
  };

  const chipsBusy = !writable || updateFile.isPending;

  const projectsEditor = (
    <div className='flex flex-col gap-2'>
      <ChipRow>
        {projectChips.map((project) => {
          const projectId = Number(project.id);
          const selectedProject = selected.includes(projectId);
          return (
            <Chip
              key={projectId}
              selected={selectedProject}
              pressed={selectedProject}
              disabled={chipsBusy}
              className={phone ? 'min-h-11' : undefined}
              onClick={() => toggleTopic(projectId)}
            >
              {project.name}
              <ProjectArchiveMark project={project} />
            </Chip>
          );
        })}
        {!projectChips.length && (
          <Text size='micro' variant='label' component='span'>
            none
          </Text>
        )}
      </ChipRow>
      {inProjects
        .filter((project) => selected.includes(project.id))
        .map((project) => (
          <ProjectRoleRow
            key={project.id}
            row={project}
            saving={setRoles.isPending}
            phone={phone}
            onPick={applyRole}
          />
        ))}
    </div>
  );

  const chipTouch = `normal-case tracking-normal ${phone ? 'min-h-11' : ''}`;
  // Typed text → the matching topics not on the file yet, and «+ new» when nothing matches exactly.
  const topicDoors = normalizedTopicSearch
    ? shownTopics.filter((topic) => !selected.includes(Number(topic.id))).slice(0, 8)
    : [];
  const addTopicFromSearch = () => {
    const exact = topicDoors.find(
      (topic) => (topic.name ?? '').trim().toLowerCase() === normalizedTopicSearch,
    );
    if (exact) {
      setTopicSearch('');
      toggleTopic(Number(exact.id));
    } else if (canCreateTopic) addSearchedTopic();
  };
  const topicsEditor = (
    <>
      {selectedTopics.length > 0 && (
        <ChipRow>
          {selectedTopics.map((topic) => (
            <Chip
              key={Number(topic.id)}
              className={chipTouch}
              onRemove={chipsBusy ? undefined : () => toggleTopic(Number(topic.id))}
            >
              {topic.name}
            </Chip>
          ))}
        </ChipRow>
      )}
      {writable && (
        <Input
          name='topicSearch'
          value={topicSearch}
          placeholder='+ topic'
          aria-label='add topic'
          className={phone ? 'min-h-11' : undefined}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setTopicSearch(event.target.value)}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            addTopicFromSearch();
          }}
        />
      )}
      {(topicDoors.length > 0 || canCreateTopic) && (
        <ChipRow>
          {topicDoors.map((topic) => (
            <Chip
              key={Number(topic.id)}
              dashed
              disabled={chipsBusy}
              className={chipTouch}
              onClick={() => {
                setTopicSearch('');
                toggleTopic(Number(topic.id));
              }}
            >
              + {topic.name}
            </Chip>
          ))}
          {canCreateTopic && (
            <Chip
              dashed
              disabled={updateFile.isPending}
              className={chipTouch}
              onClick={addSearchedTopic}
            >
              + {topicSearch.trim()}
            </Chip>
          )}
        </ChipRow>
      )}
      {!writable && !selectedTopics.length && (
        <Text size='micro' variant='label' component='span'>
          none
        </Text>
      )}
    </>
  );

  const projectsWord = selectedProjects.map((project) => project.name).join(', ');
  const topicsWord = selectedTopics.map((topic) => topic.name).join(', ');
  const iconButton = `flex shrink-0 items-center justify-center ${phone ? 'size-11' : 'size-8'}`;

  // The menu is one label table (owner, variant 3 · table of
  // https://claude.ai/artifact/MVnyyP7mUtLeq5kBRQyw2P): name, topics and access share one label
  // column; the name is edited in its row, make public and delete close the table.
  const menu = file ? (
    <div className='flex flex-col'>
      <div className={ACCESS_GRID}>
        <AccessKey phone={phone}>name</AccessKey>
        <AccessValue phone={phone}>
          {writable ? (
            <Input
              name='fileName'
              value={name}
              aria-label='file name'
              className={`${phone ? 'min-h-11' : ''} border-transparent hover:border-borderColor focus:border-borderColor`}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                renameCancelled.current = false;
                setName(event.target.value);
              }}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  renameCancelled.current = true;
                  setName(file.fileName ?? '');
                }
              }}
              onBlur={saveName}
            />
          ) : (
            <Text component='span' className='break-all'>
              {file.fileName}
            </Text>
          )}
        </AccessValue>
        {projectChips.length > 0 && (
          <>
            <AccessKey phone={phone}>projects</AccessKey>
            <AccessValue phone={phone}>{projectsEditor}</AccessValue>
          </>
        )}
        <AccessKey phone={phone}>topics</AccessKey>
        <AccessValue phone={phone}>{topicsEditor}</AccessValue>
        {!writable && (
          <>
            <AccessKey phone={phone}>access</AccessKey>
            <AccessValue phone={phone}>
              <div className='flex items-center gap-2'>
                <Text component='span'>{accessWord}</Text>
                {accessLevel === 'link' && (
                  <Button
                    variant='simpleReverse'
                    type='button'
                    aria-label='copy link'
                    title='copy link'
                    onClick={copyKnownLink}
                    className={`${iconButton} ml-auto text-labelColor hover:text-textColor`}
                  >
                    <CopyIcon />
                  </Button>
                )}
              </div>
            </AccessValue>
          </>
        )}
        {heldByTasks > 0 && firstTaskId > 0 && (
          <>
            <AccessKey phone={phone}>{heldByTasks > 1 ? `tasks ${heldByTasks}` : 'task'}</AccessKey>
            <AccessValue phone={phone}>
              <Button asChild size='xs' variant='underline' className='self-start normal-case'>
                <Link to={`/tasks/${firstTaskId}`} target='_blank' rel='noopener noreferrer'>
                  {firstTaskTitle || 'task'}
                </Link>
              </Button>
            </AccessValue>
          </>
        )}
      </div>
      {writable && (
        <FileAccessSection
          file={file}
          writable={writable}
          phone={phone}
          onLinkChange={setAccessUrl}
        />
      )}
      {((publishable && !published) || (writable && heldByTasks === 0)) && (
        <div
          className={`ui-command-strip flex items-center gap-2 ${phone ? 'min-h-11' : 'min-h-10'}`}
        >
          {publishable && !published && (
            <Button
              size='xs'
              variant='underline'
              className={touch}
              disabled={copyToMedia.isPending}
              onClick={() => void makePublic()}
            >
              {copyToMedia.isPending ? 'making public…' : 'make public'}
            </Button>
          )}
          {writable && heldByTasks === 0 && (
            <Button
              variant='simpleReverse'
              type='button'
              aria-label='delete'
              title='delete'
              disabled={deleteFile.isPending}
              onClick={() => {
                setMenuOpen(false);
                setConfirmDelete(true);
              }}
              className={`${iconButton} -mr-2 ml-auto text-error hover:text-textColor disabled:text-borderColor`}
            >
              <TrashIcon />
            </Button>
          )}
        </div>
      )}
    </div>
  ) : null;

  // `open` does one thing per type; it is hidden when the file has nothing to open into.
  const openAction = dxfUrl
    ? () => setDxfOpen(true)
    : note
      ? openNote
      : readable
        ? () => setReading(true)
        : previewable
          ? () => setFullView(true)
          : imagePreview || video
            ? () => viewer.openAt(0)
            : undefined;
  const openHref = !openAction && file?.url ? file.url : undefined;

  const filed = [
    ['projects', projectsWord],
    ['topics', topicsWord],
  ].filter(([, value]) => !!value);

  let preview: ReactNode = filePlate;
  if (file && dxfUrl) {
    // The tech card's pieces sheet; a drawing that is not a pattern keeps the line viewer.
    preview = (
      <div className={`${previewBox} border-b border-borderColor`}>
        <DxfView url={dxfUrl} fileName={file.fileName ?? undefined} className='min-h-0 flex-1' />
      </div>
    );
  } else if (file && video) {
    preview = (
      <div className={`${previewBox} border-b border-borderColor bg-pageBg`}>
        <video
          src={file.url}
          poster={file.previewUrl || undefined}
          controls
          playsInline
          preload='metadata'
          className='size-full min-h-0 flex-1 object-contain'
        />
      </div>
    );
  } else if (file && note && noteSource !== undefined) {
    preview = (
      <div
        className={`${previewBox} overflow-y-auto overscroll-contain border-b border-borderColor px-3 py-2`}
      >
        {noteSource.trim() ? (
          <div onDoubleClick={writable ? editNoteAt : undefined}>
            <MarkdownView source={noteSource} />
          </div>
        ) : (
          <Text size='micro' variant='label'>
            empty
          </Text>
        )}
      </div>
    );
  } else if (file && previewable) {
    preview = (
      <div className={`${previewBox} border-b border-borderColor`}>
        <FileContentViewer
          file={file}
          content={contentQuery.data?.content}
          tooLarge={contentQuery.data?.tooLarge}
          isLoading={contentQuery.isLoading}
          isError={contentQuery.isError}
          isFetching={contentQuery.isFetching}
          onRetry={() => contentQuery.refetch()}
          bodyClassName='min-h-0 flex-1 overflow-auto bg-bgColor'
          renderControls={(controls) => renderPreviewControls(false, controls)}
        />
      </div>
    );
  } else if (file && readable && file.url) {
    preview = (
      <FilePdfPreview
        url={file.url}
        urlsExpireAt={file.urlsExpireAt ?? null}
        fallback={filePlate}
        className='min-h-40 flex-1'
        onOpen={() => setReading(true)}
      />
    );
  } else if (file && imagePreview) {
    preview = (
      <Button
        type='button'
        variant='default'
        aria-label='open picture'
        onClick={() => viewer.openAt(0)}
        className={`${previewBox} !flex w-full cursor-zoom-in items-center justify-center overflow-hidden border-b border-borderColor bg-pageBg`}
      >
        <img src={file.previewUrl} alt='' className='size-full min-h-0 object-contain' />
      </Button>
    );
  }

  return (
    <ConfirmationModal
      open
      onOpenChange={(open) => {
        if (open) return;
        onClose();
      }}
      onConfirm={onClose}
      title={file?.fileName || 'file'}
      width='lg'
      hideActions
      hideHeader
      fullScreen={phone}
    >
      {isLoading ? (
        <div className='flex items-center justify-between gap-2'>
          <Text size='micro' variant='label'>
            loading…
          </Text>
          <Close className={phone ? 'size-11 p-3.5' : undefined} onClick={onClose} />
        </div>
      ) : !file ? (
        <div className='flex items-center gap-2'>
          <Text size='micro' variant='error'>
            {Number.isFinite(id) && id > 0 ? (
              <FailureText e={error} fallback='file unavailable' />
            ) : (
              'broken link'
            )}
          </Text>
          <Button size='sm' variant='secondary' onClick={() => refetch()}>
            retry
          </Button>
          <Button size='sm' variant='secondary' onClick={onClose}>
            close
          </Button>
        </div>
      ) : (
        <div
          className={`${phone ? 'h-full' : '-m-stack h-[calc(90dvh-2px)]'} flex min-h-0 flex-col bg-bgColor`}
        >
          <div
            className={`flex shrink-0 items-center gap-2 border-b border-borderColor bg-bgColor px-3 ${
              phone ? 'pt-[env(safe-area-inset-top)]' : 'py-1.5'
            }`}
          >
            <Text
              component='span'
              title={name || file.fileName || ''}
              className={`${phone ? 'min-h-11' : 'min-h-8'} flex min-w-0 flex-1 items-center font-bold`}
            >
              <span className='truncate'>{name || file.fileName}</span>
            </Text>
            <GenericPopover
              open={menuOpen}
              onOpenChange={(open) => {
                // A click outside closes the menu before the name field can blur: save it here.
                if (!open) saveName();
                setMenuOpen(open);
              }}
              noTail
              className={phone ? 'w-90 max-w-[calc(100vw-1rem)]' : 'w-80'}
              triggerProps={{
                'aria-label': 'more',
                className: `flex shrink-0 items-center justify-center ${phone ? 'size-11' : 'size-8'}`,
              }}
              contentProps={{
                align: 'end',
                sideOffset: 4,
                // The name row is the first field: focusing it on open would raise the phone
                // keyboard and select the name under a stray keystroke.
                onOpenAutoFocus: (event) => event.preventDefault(),
              }}
              openElement={
                <Text component='span' aria-hidden className='leading-none'>
                  ⋯
                </Text>
              }
            >
              {menu}
            </GenericPopover>
            <Close className={`${phone ? 'size-11 p-3.5' : ''} shrink-0`} onClick={onClose} />
          </div>

          {filed.length > 0 && (
            <Text
              size='micro'
              variant='label'
              tracking='label'
              className='flex shrink-0 flex-wrap gap-x-1.5 px-3 pt-2 uppercase'
            >
              {filed.map(([label, value], index) => (
                <span key={label} className='flex gap-1.5'>
                  {index > 0 && <span>·</span>}
                  <span>
                    {label} <span className='text-textColor'>{value}</span>
                  </span>
                </span>
              ))}
            </Text>
          )}

          <div className={`flex min-h-0 flex-1 flex-col ${filed.length > 0 ? 'pt-2' : ''}`}>
            {preview}
          </div>

          {failure && (
            <div className='mx-3 mt-2 shrink-0 border border-error px-stack py-2'>
              <Text size='micro'>
                <FailureText e={failure.e} fallback={failure.fallback} />
              </Text>
            </div>
          )}

          <div
            className={`flex shrink-0 items-center gap-2 border-t border-borderColor bg-bgColor px-3 pt-2 ${
              phone ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))]' : 'pb-2'
            }`}
          >
            {openAction ? (
              <Button size='sm' variant='underline' className={barButton} onClick={openAction}>
                open
              </Button>
            ) : openHref ? (
              <Button asChild size='sm' variant='underline' className={barButton}>
                <a href={openHref} target='_blank' rel='noopener noreferrer'>
                  open
                </a>
              </Button>
            ) : null}
            <div className='ml-auto'>
              {file.downloadUrl ? (
                <Button asChild size='sm' variant='main' className={barButton}>
                  <a href={file.downloadUrl}>download</a>
                </Button>
              ) : (
                <Button size='sm' variant='main' disabled className={barButton}>
                  download
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {fullView && file && sheetFullView && (
        <LibrarySheetViewer
          file={file}
          writable={sheetWritable}
          onClose={() => setFullView(false)}
        />
      )}

      {previewable && file && !sheetFullView && (
        <ConfirmationModal
          open={fullView}
          onOpenChange={setFullView}
          onConfirm={() => setFullView(false)}
          title={file.fileName || 'file'}
          hideActions
          hideHeader
          fullScreen
        >
          <div className='flex h-full flex-col bg-bgColor pt-[env(safe-area-inset-top)]'>
            <FileContentViewer
              file={file}
              content={contentQuery.data?.content}
              tooLarge={contentQuery.data?.tooLarge}
              isLoading={contentQuery.isLoading}
              isError={contentQuery.isError}
              isFetching={contentQuery.isFetching}
              onRetry={() => contentQuery.refetch()}
              bodyClassName='min-h-0 flex-1 overflow-auto bg-bgColor pb-[env(safe-area-inset-bottom)]'
              renderControls={(controls) => renderPreviewControls(true, controls)}
            />
          </div>
        </ConfirmationModal>
      )}

      {reading && <FileReaderModal id={id} onClose={() => setReading(false)} />}
      {viewerItems.length > 0 && (
        <MediaViewer
          items={viewerItems}
          index={viewer.index}
          open={viewer.open}
          onOpenChange={viewer.onOpenChange}
          onIndexChange={viewer.onIndexChange}
        />
      )}

      <DxfQuickViewModal
        url={dxfOpen && dxfUrl ? dxfUrl : null}
        fileName={file?.fileName ?? undefined}
        fullScreen
        onClose={() => setDxfOpen(false)}
      />

      <ConfirmationModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onConfirm={remove}
        title='delete file'
        confirmLabel={deleteFile.isPending ? 'deleting…' : 'delete'}
        confirmDisabled={deleteFile.isPending}
        closeOnConfirm={false}
        width='sm'
      >
        <Text>File and bytes disappear.</Text>
      </ConfirmationModal>
    </ConfirmationModal>
  );
}
