import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import {
  displayPatternProjectTitle,
  listPatternProjects,
  patternProjectKeys,
} from 'components/managers/lekalo/project-store';
import { stageLekaloImport } from 'components/managers/lekalo/entry-handoff';
import { formatTechCardDate } from 'components/managers/tech-cards/components/utils';
import { ROUTES } from 'constants/routes';
import { useScreenFileDrop } from 'lib/file-drop';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AddDoor, Button, Section, SkeletonBlocks, Tile, Tiles } from 'ui';

export function PatternsHome() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const projects = useQuery({
    queryKey: patternProjectKeys.all,
    queryFn: () => listPatternProjects(adminService, { limit: 5 }),
  });

  const importFile = (file: File | undefined) => {
    if (!file || !file.name.toLowerCase().endsWith('.dxf')) return;
    const entry = stageLekaloImport(file);
    navigate(`${ROUTES.lekalo}?entry=${encodeURIComponent(entry)}`);
  };
  useScreenFileDrop({
    enabled: true,
    label: 'import dxf',
    onFiles: (files) => importFile(files.find((f) => f.name.toLowerCase().endsWith('.dxf'))),
  });

  return (
    <Section
      title='patterns'
      action={
        <Button
          variant='underline'
          size='xs'
          className='[@media(pointer:coarse)]:min-h-11'
          onClick={() => inputRef.current?.click()}
        >
          import dxf
        </Button>
      }
    >
      <input
        ref={inputRef}
        hidden
        type='file'
        accept='.dxf,application/dxf,application/x-dxf'
        onChange={(event) => {
          importFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <Tiles min={148}>
        <div>
          <AddDoor
            shape='tile'
            className='min-h-24 w-full'
            onClick={() => navigate(`${ROUTES.lekalo}?new=1`)}
          >
            new<span className='block text-nano'>drop dxf</span>
          </AddDoor>
        </div>
        {projects.isLoading && <SkeletonBlocks count={3} className='contents' />}
        {projects.isError && <Tile lowercase name='load failed' />}
        {projects.data?.map((project) => (
          <Tile
            key={project.id}
            lowercase
            name={displayPatternProjectTitle(project.title)}
            sub={formatTechCardDate(project.updatedAt)}
            title={displayPatternProjectTitle(project.title)}
            className='min-h-24 justify-end'
            onClick={() => navigate(`${ROUTES.lekalo}?project=${encodeURIComponent(project.id!)}`)}
          />
        ))}
      </Tiles>
    </Section>
  );
}
