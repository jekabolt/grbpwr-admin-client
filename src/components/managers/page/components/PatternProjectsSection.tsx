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
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Section, SkeletonBlocks, Tile, Tiles } from 'ui';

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

  return (
    <Section
      title='patterns'
      action={
        <Button variant='underline' size='xs' onClick={() => inputRef.current?.click()}>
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
        <div
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            importFile(event.dataTransfer.files[0]);
          }}
        >
          <Tile
            dashed
            lowercase
            name='+ new'
            sub='drop dxf'
            className='min-h-24 justify-end'
            onClick={() => navigate(`${ROUTES.lekalo}?new=1`)}
          />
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
