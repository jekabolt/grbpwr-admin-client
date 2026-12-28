import { Chip, ChipRow, CheckIcon } from 'ui';
import { LANGUAGES } from 'constants/constants';

type Props = {
  selectedLanguageId: number;
  isLanguageFilled: (languageId: number) => boolean;
  onLanguageChange: (languageId: number) => void;
  /** Highlight empty languages in red (use for strictly-required translation sets). */
  showRedBorderForUnfilled?: boolean;
};

export function LanguageButtons({
  selectedLanguageId,
  isLanguageFilled,
  onLanguageChange,
  showRedBorderForUnfilled = false,
}: Props) {
  return (
    <ChipRow className='ui-command-strip @container justify-center'>
      {LANGUAGES.map((language) => {
        const isFilled = isLanguageFilled(language.id);
        const isSelected = language.id === selectedLanguageId;
        return (
          <Chip
            key={language.id}
            selected={isSelected}
            pressed={isSelected}
            tone={showRedBorderForUnfilled && !isFilled && !isSelected ? 'error' : 'default'}
            className='min-h-8 flex-1 justify-center gap-0.5 px-0.5 text-center'
            onClick={() => onLanguageChange(language.id)}
          >
            {isFilled && <CheckIcon aria-hidden className='size-2.5 shrink-0' />}
            {language.code.toUpperCase()}
          </Chip>
        );
      })}
    </ChipRow>
  );
}
