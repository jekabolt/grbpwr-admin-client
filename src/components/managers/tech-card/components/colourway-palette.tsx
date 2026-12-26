import type { common_ColorwayColour, common_Language } from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { useMemo, useState, type JSX } from 'react';
import { Button, AddDoor, Input, Text, FoldCaret, EmptyCell, Close } from 'ui';

import {
  blankRow,
  NAME_I18N_MAX,
  PALETTE_MAX,
  paletteFromWire,
  rowText,
  TOKEN_CAPTION,
  withHex,
  withText,
  type PaletteRow,
} from './colourway-palette-model';
import { PantonePicker } from './pantone-picker';
import { UsedValueField } from './used-value-field';
import { COLOURWAY_COLOUR } from './used-values';

/**
 * ═══ ОДИН РЕДАКТОР ПАЛИТРЫ НА ТРИ ЭКРАНА (T45) ═════════════════════════════════════════════════
 *
 * Окно рождения колорвея в студии, предложение ИИ под черновиком конструкции и форма продукта
 * задают ОДНИ И ТЕ ЖЕ вопросы в одном порядке: имя (свободное слово с подсказкой «уже вводили»)
 * → палитра (ряды «pantone или метка · hex», первый — main, «+ colour» под списком, до 8) →
 * свёрнутые переводы имени по языкам сторфронта.
 *
 * СЕМЕЙСТВО ЗДЕСЬ НЕ СПРАШИВАЕТСЯ И НЕ ОТПРАВЛЯЕТСЯ: сервер сам кладёт колорвей в ближайшее к
 * главному hex семейство словаря и держит его при обычных сохранениях. Присланный код он читает
 * как выбор рукой — поэтому редактор его не знает вовсе.
 *
 * Токен SKU здесь НЕ вводится: его чеканит сервер (решение владельца 1), редактор его не знает.
 * Показ токена — `SkuToken` ниже, только чтение.
 */

export type PaletteValue = {
  name: string;
  rows: PaletteRow[];
  /** Переводы имени по Language.id (строкой, как на проводе); '' = перевода нет. */
  nameI18n: Record<string, string>;
};

export function emptyPaletteValue(): PaletteValue {
  return { name: '', rows: [], nameI18n: {} };
}

/** Значение из прочитанного колорвея: палитра с провода. */
export function paletteValueFromRead(read: {
  name?: string;
  colours?: readonly common_ColorwayColour[] | null;
  nameI18n?: Readonly<Record<string, string>> | null;
}): PaletteValue {
  return {
    name: (read.name ?? '').trim(),
    rows: paletteFromWire(read.colours),
    nameI18n: { ...(read.nameI18n ?? {}) },
  };
}

function Label({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <Text size='micro' variant='label' component='span' className='uppercase'>
      {children}
    </Text>
  );
}

function Hint({ children, ...rest }: { children: React.ReactNode; [k: string]: unknown }) {
  return (
    <Text size='micro' variant='label' component='span' className='block min-w-0' {...rest}>
      {children}
    </Text>
  );
}

/** Свотч ряда: цвет превью или пунктирный квадрат, когда hex не назван. */
function Swatch({ hex, title, size = 3 }: { hex?: string; title?: string; size?: 3 | 4 }) {
  return (
    <span
      aria-hidden
      title={title || hex || undefined}
      className={cn(
        'inline-block shrink-0 border',
        size === 4 ? 'size-4' : 'size-3',
        hex ? 'border-textColor' : 'border-dashed border-borderColor',
      )}
      style={hex ? { backgroundColor: hex } : undefined}
    />
  );
}

/** Палитра в ряд — на плитке колорвея, в предложении ИИ, в шапке продукта. Только чтение. */
export function PaletteSwatches({
  colours,
  size = 3,
  className,
  ...rest
}: {
  colours: readonly common_ColorwayColour[] | readonly PaletteRow[] | undefined;
  size?: 3 | 4;
  className?: string;
  [k: string]: unknown;
}): JSX.Element | null {
  const rows = colours ?? [];
  if (rows.length === 0) return null;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)} {...rest}>
      {rows.map((c, i) => (
        <Swatch
          key={i}
          hex={(c.hex ?? '').trim() || undefined}
          title={(c.pantone ?? '').trim() || (c.label ?? '').trim() || undefined}
          size={size}
        />
      ))}
    </span>
  );
}

/**
 * ТОКЕН SKU — ТОЛЬКО ЧТЕНИЕ, С ПОДПИСЬЮ. Чеканится сервером при создании и не меняется никогда
 * (решение владельца 1); поля ввода у него нет ни на одном экране. Пустой токен (колорвей ещё
 * не создан, старый список без поля) — прочерк, а не пустота: строка обязана сказать, что
 * здесь стоит, даже когда стоять ещё нечему.
 */
export function SkuToken({
  token,
  className,
  ...rest
}: {
  token?: string;
  className?: string;
  [k: string]: unknown;
}): JSX.Element {
  const t = (token ?? '').trim();
  return (
    <span className={cn('flex min-w-0 flex-col gap-0.5', className)} {...rest}>
      <Text component='span' className='tabular-nums uppercase' data-cw-token=''>
        {t || <EmptyCell />}
      </Text>
      <Text size='micro' variant='label' component='span'>
        {TOKEN_CAPTION}
      </Text>
    </span>
  );
}

export function ColourwayPaletteEditor({
  value,
  onChange,
  name,
  languages,
  readOnly = false,
  withName = true,
  autoFocusName = false,
}: {
  value: PaletteValue;
  onChange: (next: PaletteValue) => void;
  /** Якорь проб и имён пикеров — один на редактор; ряды получают `${name}-${i}`. */
  name: string;
  /** Языки сторфронта из словаря; неактивные не предлагаются. */
  languages: readonly common_Language[] | undefined;
  readOnly?: boolean;
  /** Имя спрашивает этот редактор (по умолчанию) — или строка вызывающего рядом. */
  withName?: boolean;
  autoFocusName?: boolean;
}): JSX.Element {
  const [i18nOpen, setI18nOpen] = useState(false);

  const setRows = (rows: PaletteRow[]) => onChange({ ...value, rows });
  const setRow = (i: number, row: PaletteRow) =>
    setRows(value.rows.map((r, j) => (j === i ? row : r)));

  const langs = useMemo(
    () => (languages ?? []).filter((l) => l.isActive !== false && l.id != null),
    [languages],
  );
  const filled = langs.filter((l) => (value.nameI18n[String(l.id)] ?? '').trim()).length;

  if (readOnly) {
    return (
      <div className='flex flex-col gap-5' data-cw-palette={name} data-readonly=''>
        {withName && (
          <div className='flex flex-col gap-0.5'>
            <Label>name</Label>
            <Text component='span' className='uppercase' data-cw-name-read=''>
              {value.name || <EmptyCell />}
            </Text>
          </div>
        )}
        <div className='flex flex-col gap-0.5'>
          <Label>palette</Label>
          {value.rows.length === 0 ? (
            <EmptyCell />
          ) : (
            <div className='flex flex-col'>
              {value.rows.map((r, i) => (
                <span
                  key={i}
                  className='flex items-center gap-2 border-b border-hairline py-1.5 last:border-b-0'
                  data-cw-row={i}
                >
                  <Swatch hex={r.hex || undefined} title={rowText(r)} />
                  <Text component='span' size='micro' className='uppercase'>
                    {rowText(r)}
                  </Text>
                  {r.hex && (
                    <Text component='span' size='micro' variant='label' className='uppercase'>
                      {r.hex}
                    </Text>
                  )}
                  {i === 0 && (
                    <Text component='span' size='micro' variant='label' className='ml-auto'>
                      main
                    </Text>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
        {filled > 0 && (
          <div className='flex flex-col gap-0.5'>
            <Label>name in other languages</Label>
            {langs
              .filter((l) => (value.nameI18n[String(l.id)] ?? '').trim())
              .map((l) => (
                <span key={l.id} className='flex items-baseline gap-2'>
                  <Text size='micro' variant='label' component='span' className='w-20 shrink-0'>
                    {(l.name ?? l.code ?? '').toLowerCase()}
                  </Text>
                  <Text component='span' size='micro'>
                    {value.nameI18n[String(l.id)]}
                  </Text>
                </span>
              ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-5' data-cw-palette={name}>
      {withName && (
        <div className='flex flex-col gap-0.5'>
          <Label>name</Label>
          <UsedValueField
            group={COLOURWAY_COLOUR}
            name={`${name}-name`}
            value={value.name}
            placeholder='name this colourway'
            autoFocus={autoFocusName}
            onChange={(next) => onChange({ ...value, name: next })}
          />
        </div>
      )}

      {/* ═══ ПАЛИТРА: ряды «pantone или метка · hex», первый — main, дверь «+ colour» под списком.
          Линейка — МЕЖДУ рядами, не под последним (DESIGN.md, Between-Rows Rule); дверь стоит на
          шаг (mt-4) от последнего ряда и только когда ряды есть — в пустом списке она первый ряд. */}
      <div className='flex flex-col gap-0.5'>
        <Label>palette</Label>
        {value.rows.length > 0 && (
          <div className='flex flex-col' data-cw-rows=''>
            {value.rows.map((r, i) => (
              <div
                key={i}
                className='flex flex-wrap items-center gap-2 border-b border-hairline py-1.5 last:border-b-0'
                data-cw-row={i}
              >
                {/* Ячейка «pantone или метка» — одной ширины на все ряды, чтобы колонка hex стояла
                    ровно; сам пикер — тот же, что в рецепте и на палитре рендера, плюс дверь для
                    своих слов (`freeText`) и свотч метки по её hex (`previewHex`). */}
                <span className='w-48 shrink-0'>
                  <PantonePicker
                    name={`${name}-${i}`}
                    value={rowText(r)}
                    label='pantone or label'
                    previewHex={r.hex || undefined}
                    freeText
                    fill
                    onPick={(code) => setRow(i, withText(r, code))}
                  />
                </span>
                <Input
                  value={r.hex}
                  maxLength={7}
                  placeholder='#RRGGBB'
                  aria-label={`preview hex of colour ${i + 1}`}
                  className='w-24 uppercase'
                  data-cw-hex={i}
                  onChange={(e: { target: { value: string } }) =>
                    setRow(i, withHex(r, e.target.value))
                  }
                />
                {i === 0 && (
                  <Text size='micro' variant='label' component='span' data-cw-main=''>
                    main
                  </Text>
                )}
                <Close
                  size='sm'
                  aria-label={`remove colour ${i + 1}`}
                  title='remove this colour'
                  data-cw-remove={i}
                  className='ml-auto'
                  onClick={() => setRows(value.rows.filter((_, j) => j !== i))}
                />
              </div>
            ))}
          </div>
        )}
        {value.rows.length < PALETTE_MAX ? (
          <AddDoor
            afterRows={value.rows.length > 0}
            data-cw-add=''
            onClick={() => setRows([...value.rows, blankRow()])}
          >
            colour
          </AddDoor>
        ) : (
          <Hint>a palette holds up to {PALETTE_MAX} colours</Hint>
        )}
      </div>

      {/* ═══ ПЕРЕВОДЫ ИМЕНИ — СВЁРНУТЫ: нужны не каждому колорвею. Пусто = имя оператора. */}
      <div className='flex flex-col gap-1.5'>
        <Button
          variant='surface'
          data-cw-i18n-toggle=''
          aria-expanded={i18nOpen}
          className='flex items-center gap-1.5 self-start text-left'
          onClick={() => setI18nOpen((o) => !o)}
        >
          <Label>name in other languages</Label>
          {filled > 0 && (
            <Text size='micro' variant='label' component='span' data-cw-i18n-count=''>
              · {filled}
            </Text>
          )}
          <FoldCaret open={i18nOpen} className='ml-0 text-labelColor' />
        </Button>
        {i18nOpen &&
          (langs.length === 0 ? (
            <Hint>no other storefront languages are configured</Hint>
          ) : (
            <div className='flex flex-col gap-1.5' data-cw-i18n-list=''>
              {langs.map((l) => {
                const key = String(l.id);
                return (
                  <label key={key} className='flex items-center gap-2'>
                    <Text size='micro' variant='label' component='span' className='w-20 shrink-0'>
                      {(l.name ?? l.code ?? key).toLowerCase()}
                    </Text>
                    <Input
                      value={value.nameI18n[key] ?? ''}
                      maxLength={NAME_I18N_MAX}
                      placeholder={value.name.trim() || 'as the name'}
                      data-cw-i18n={key}
                      onChange={(e: { target: { value: string } }) =>
                        onChange({
                          ...value,
                          nameI18n: { ...value.nameI18n, [key]: e.target.value },
                        })
                      }
                    />
                  </label>
                );
              })}
            </div>
          ))}
      </div>
    </div>
  );
}
