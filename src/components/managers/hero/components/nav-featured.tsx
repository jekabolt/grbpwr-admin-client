import { common_ArchiveList, common_MediaFull } from 'api/proto-http/admin';
import { common_HeroFullWithTranslations } from 'api/proto-http/frontend';
import { useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { Button, GroupLabel, Text, InputField } from 'ui';
import { TranslationField } from 'components/shared/translation/translation-field';
import { MediaPreviewWithSelector } from '../../media/components/media-preview-with-selector';
import { ArchivePicker, useCanPickArchive } from './archive-picker';
import { HeroSchema } from './schema';

type MediaUrlsState = {
  men: string;
  women: string;
};

interface GenderSectionProps {
  gender: 'men' | 'women';
  hero?: common_HeroFullWithTranslations;
  onOpenArchivePicker?: (gender: 'men' | 'women') => void;
}

function GenderSection({ gender, hero, onOpenArchivePicker }: GenderSectionProps) {
  const { watch, setValue } = useFormContext<HeroSchema>();
  const [mediaUrls, setMediaUrls] = useState<MediaUrlsState>({ men: '', women: '' });
  const selectedArchiveId =
    gender === 'men'
      ? watch('navFeatured.men.featuredArchiveId')
      : watch('navFeatured.women.featuredArchiveId');

  useEffect(() => {
    if (hero?.navFeatured?.[gender]?.media?.media?.thumbnail?.mediaUrl) {
      setMediaUrls((prev) => ({
        ...prev,
        [gender]: hero.navFeatured?.[gender]?.media?.media?.thumbnail?.mediaUrl,
      }));
    }
  }, [hero, gender]);

  const saveMedia = (selectedMedia: common_MediaFull[]) => {
    if (selectedMedia.length > 0) {
      const media = selectedMedia[0];
      setValue(`navFeatured.${gender}.mediaId`, media.id || 0);
      setMediaUrls((prev) => ({
        ...prev,
        [gender]: media.media?.thumbnail?.mediaUrl || '',
      }));
    }
  };

  return (
    <div className='w-full flex flex-col gap-4'>
      <GroupLabel flush>{gender}</GroupLabel>
      <div className='flex flex-col lg:flex-row gap-4'>
        <div className='w-full lg:w-1/4'>
          <MediaPreviewWithSelector
            mediaUrl={mediaUrls[gender]}
            aspectRatio={['1:1']}
            allowMultiple={false}
            showVideos={false}
            alt={`${gender} media preview`}
            purpose={`${gender} media`}
            onSaveMedia={saveMedia}
          />
        </div>
        <div className='w-full flex flex-col gap-4'>
          <InputField name={`navFeatured.${gender}.featuredTag`} label='tag' />
          {(onOpenArchivePicker || !!selectedArchiveId) && (
            <div className='flex items-center w-full border border-borderColor justify-between px-2 py-1'>
              <Text variant='uppercase'>
                {selectedArchiveId ? `archive id: ${selectedArchiveId}` : 'no archive selected'}
              </Text>
              {onOpenArchivePicker && (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='ui-menu-row uppercase'
                  onClick={() => onOpenArchivePicker(gender)}
                >
                  select
                </Button>
              )}
            </div>
          )}

          <TranslationField
            label='explore text'
            fieldPrefix={`navFeatured.${gender}.translations`}
            fieldName='exploreText'
            maxLength={25}
          />
        </div>
      </div>
    </div>
  );
}

export function NavFeatured({ hero }: { hero?: common_HeroFullWithTranslations }) {
  const { setValue, watch } = useFormContext<HeroSchema>();
  const canPickArchive = useCanPickArchive();
  const [openArchivePicker, setOpenArchivePicker] = useState<'men' | 'women' | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(true);
  const values = watch();
  const genders: ('men' | 'women')[] = ['men', 'women'];

  const handleSaveArchiveSelection = (
    selectedArchive: common_ArchiveList[],
    type: 'men' | 'women',
  ) => {
    if (selectedArchive.length > 0) {
      setValue(`navFeatured.${type}.featuredArchiveId`, selectedArchive[0].id || 0);
    } else {
      setValue(`navFeatured.${type}.featuredArchiveId`, 0);
    }
  };

  return (
    <div className='space-y-6'>
      <GroupLabel
        flush
        action={
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='uppercase'
            onClick={() => setIsCollapsed((prev) => !prev)}
          >
            {isCollapsed ? 'expand' : 'collapse'}
          </Button>
        }
      >
        navigation featured
      </GroupLabel>

      {!isCollapsed && (
        <div className='flex flex-col gap-10'>
          {genders.map((gender) => (
            <GenderSection
              hero={hero}
              key={gender}
              gender={gender}
              onOpenArchivePicker={canPickArchive ? setOpenArchivePicker : undefined}
            />
          ))}
        </div>
      )}

      <ArchivePicker
        open={canPickArchive && !!openArchivePicker}
        onClose={() => setOpenArchivePicker(null)}
        onSave={(selectedArchive) => {
          if (openArchivePicker) {
            handleSaveArchiveSelection(selectedArchive, openArchivePicker);
          }
          setOpenArchivePicker(null);
        }}
        selectedArchiveId={
          openArchivePicker === 'men'
            ? values.navFeatured?.men?.featuredArchiveId || 0
            : values.navFeatured?.women?.featuredArchiveId || 0
        }
      />
    </div>
  );
}
