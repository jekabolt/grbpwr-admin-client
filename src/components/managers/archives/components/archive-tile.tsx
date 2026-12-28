import type { common_ArchiveList } from 'api/proto-http/admin';
import { Media, Placeholder, Tile } from 'ui';

export function archiveLabel(archive: common_ArchiveList) {
  return (
    archive.translations?.find((t) => t.heading)?.heading ||
    archive.tag ||
    archive.slug ||
    `entry #${archive.id}`
  );
}

export function ArchiveTile({
  archive,
  selected,
  onClick,
}: {
  archive: common_ArchiveList;
  selected?: boolean;
  onClick?: () => void;
}) {
  const image = archive.thumbnail?.media;
  const src = image?.thumbnail?.mediaUrl || image?.fullSize?.mediaUrl;
  const label = archiveLabel(archive);
  const caption = [
    onClick && archive.id ? '#' + archive.id : '',
    archive.tag !== label && archive.tag,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Tile
      className='hover:border-textColor'
      name={label}
      title={label}
      sub={caption}
      onClick={onClick}
      selected={selected}
      pressed={selected}
      media={
        <div className='aspect-[4/5] w-full overflow-hidden'>
          {src ? (
            <Media
              src={src}
              alt=''
              pixelPreview={image?.pixelPreview}
              blurhash={image?.blurhash}
              aspectRatio='auto'
              fit='cover'
            />
          ) : (
            <Placeholder className='h-full w-full' aria-hidden />
          )}
        </div>
      }
    />
  );
}
