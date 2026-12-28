import {
  Button,
  CheckIcon,
  ChevronDownIcon,
  Chip,
  ChipRow,
  GenericPopover,
  Text,
  ToggleSwitch,
} from 'ui';

import {
  ANNOTATION_COLOR_KEYS,
  CAPS_HINT,
  CAPS_LABEL,
  capsChoices,
  capsStorage,
  COLOR_LABEL,
  effectiveCaps,
  kindDef,
  type AnnotationCapsKey,
  type AnnotationKindKey,
} from './kinds';
import { CALLOUT_COLOR_HEX } from './shapes';

// Keep the editor at a fixed height. The same popover is used by the photo
// editor and the callout rail, even when the rail is narrower than the menu.
function CapGlyph({ caps }: { caps: AnnotationCapsKey }) {
  return (
    <svg
      aria-hidden
      width={27}
      height={12}
      viewBox='0 0 18 8'
      fill='none'
      stroke='currentColor'
      strokeWidth={1}
      className='shrink-0'
    >
      {caps === '' && <line x1={1} y1={4} x2={17} y2={4} />}
      {caps === 'tick' && (
        <>
          <line x1={1} y1={4} x2={17} y2={4} />
          <line x1={1} y1={0.5} x2={1} y2={7.5} />
          <line x1={17} y1={0.5} x2={17} y2={7.5} />
        </>
      )}
      {caps === 'bracket' && <path d='M1,7.5 L1,1.5 L17,1.5 L17,7.5' />}
      {caps === 'bullet' && (
        <>
          <line x1={3} y1={4} x2={15} y2={4} />
          <circle cx={2.5} cy={4} r={2} fill='currentColor' stroke='none' />
          <circle cx={15.5} cy={4} r={2} fill='currentColor' stroke='none' />
        </>
      )}
      {caps === 'arrow' && (
        <>
          <line x1={4} y1={4} x2={14} y2={4} />
          <path d='M0.5,4 L5,1.25 L5,6.75 Z' fill='currentColor' stroke='none' />
          <path d='M17.5,4 L13,1.25 L13,6.75 Z' fill='currentColor' stroke='none' />
        </>
      )}
    </svg>
  );
}

const choice = 'min-h-8 flex-1 basis-0 px-0';

export function AnnotationStyleRow({
  kind,
  color,
  dashed,
  filled,
  caps = '',
  onColor,
  onDashed,
  onFilled,
  onCaps,
}: {
  kind: string;
  color: string;
  dashed: boolean;
  filled: boolean;
  /** Наконечник КАК ХРАНИТСЯ (`''` = не задан); что показать выбранным, решает `effectiveCaps`. */
  caps?: string;
  onColor: (c: string) => void;
  onDashed: (v: boolean) => void;
  onFilled: (v: boolean) => void;
  /**
   * ВЫБОР НАКОНЕЧНИКА ОТДАЁТ ПАРУ «ВИД ХРАНЕНИЯ + caps», А НЕ ОДИН КЛЮЧ. У линии засечки и скоба
   * это два ВИДА (`dim`/`bracket`), и владелец, получивший только ключ, обязан был бы знать это
   * правило сам; здесь оно применено (`capsStorage`), владельцу остаётся записать оба поля.
   * `chosen` — то, что нажал человек: им помнит перо (`rememberPen({ caps: chosen })`), потому
   * что «скоба» в хранении выглядит как `bracket` без caps, и помнить `''` значило бы забыть выбор.
   * Отсутствует — чипов наконечников нет вовсе (владелец их не хранит).
   */
  onCaps?: (
    next: { kind: AnnotationKindKey; caps: AnnotationCapsKey },
    chosen: AnnotationCapsKey,
  ) => void;
}) {
  const d = kindDef(kind);
  const choices = d.capped && onCaps ? capsChoices(kind) : [];
  const current = effectiveCaps(kind, caps);
  const ink = (key: string) => CALLOUT_COLOR_HEX[key] || 'var(--color-textColor)';
  return (
    <GenericPopover
      noTail
      triggerProps={{ asChild: true }}
      contentProps={{ 'aria-label': 'callout style', sideOffset: 4 }}
      className='w-max max-w-[calc(100vw-1rem)]'
      openElement={
        <Button
          type='button'
          variant='secondary'
          size='sm'
          data-style-door=''
          className='inline-flex items-center gap-2'
          title={`style · ${COLOR_LABEL[color] ?? COLOR_LABEL['']}`}
        >
          <span
            aria-hidden
            className='size-4'
            style={{ backgroundColor: color === 'white' ? 'var(--color-pageBg)' : ink(color) }}
          />
          style
          <ChevronDownIcon aria-hidden className='size-3' />
        </Button>
      }
    >
      <div className='flex flex-col gap-3 py-1'>
        <div role='group' aria-label='colour' className='space-y-1'>
          <Text size='micro' variant='label' aria-hidden>
            colour
          </Text>
          <ChipRow className='ui-command-strip bg-pageBg p-1'>
            {ANNOTATION_COLOR_KEYS.map((key) => (
              <Button
                key={key}
                type='button'
                variant='surface'
                data-color={key || 'ink'}
                title={COLOR_LABEL[key]}
                aria-label={COLOR_LABEL[key]}
                aria-pressed={color === key}
                onClick={() => onColor(key)}
                className='ui-menu-row relative flex size-8 items-center justify-center hover:opacity-80'
                style={{ backgroundColor: ink(key) }}
              >
                {color === key && (
                  <CheckIcon
                    aria-hidden
                    className={
                      key === 'white' || key === 'orange' ? 'text-textColor' : 'text-bgColor'
                    }
                  />
                )}
              </Button>
            ))}
          </ChipRow>
        </div>
        {choices.length > 0 && (
          <div role='group' aria-label='line ends' className='space-y-1'>
            <Text size='micro' variant='label' aria-hidden>
              line ends
            </Text>
            <ChipRow>
              {choices.map((key) => (
                <Chip
                  key={key}
                  data-caps={key || 'plain'}
                  selected={current === key}
                  pressed={current === key}
                  onClick={() => onCaps?.(capsStorage(kind, key), key)}
                  title={`${CAPS_LABEL[key]} — ${CAPS_HINT[key]}`}
                  aria-label={CAPS_LABEL[key]}
                  className={choice}
                >
                  <CapGlyph caps={key} />
                </Chip>
              ))}
            </ChipRow>
          </div>
        )}
        {d.dashable && (
          <ChipRow>
            {[false, true].map((dash) => (
              <Chip
                key={String(dash)}
                selected={dash === dashed}
                pressed={dash === dashed}
                className={choice}
                onClick={() => onDashed(dash)}
              >
                <svg aria-hidden width={24} height={8} stroke='currentColor'>
                  <path d='M0 4h24' strokeDasharray={dash ? '4 3' : undefined} />
                </svg>
                {dash ? 'dashed' : 'solid'}
              </Chip>
            ))}
          </ChipRow>
        )}
        {d.fillable && (
          <ToggleSwitch label='hatching' checked={filled} onCheckedChange={onFilled} />
        )}
      </div>
    </GenericPopover>
  );
}
