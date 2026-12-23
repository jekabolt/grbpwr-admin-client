import { cn } from 'lib/utility';

import { HATCH } from './skeleton';

/**
 * Полосатая поверхность «здесь пока пусто». Вынесена из компонента, потому что слот медиа рисует
 * её НА САМОЙ КНОПКЕ, а не внутри неё: обёртка вокруг ребёнка с `w-full` считает ширину по кругу и
 * схлопывается там, где размер задан ростом (`w-fit` + высота + пропорции).
 *
 * Штриховка одна на всю админку — тонкая, из макета accounts-flow (`.stripe`): белое поле и
 * волосяная линия `hairline` раз в 7 px под 135°. Она же у загрузки (`HATCH`).
 */
export const PLACEHOLDER_SURFACE: React.CSSProperties = {
  backgroundImage: HATCH,
};

/**
 * ПЛАШКА ПОДПИСИ. Слово на штриховке всегда лежит на белом поле — линии буквы не пересекают. Поля
 * только по бокам (6 px): высоту даёт строка. Цвет и кегль приходят с поверхности.
 */
const PLATE = 'bg-bgColor px-1.5';

/**
 * Рамка и типографика полосатой поверхности — то же, чем пользуется `Placeholder`.
 * `part: 'plate'` — классы плашки: ими оборачивает подпись тот, кто красит поверхностью свою
 * кнопку (`placeholderClass()` на триггере), а не берёт `Placeholder` целиком.
 */
export function placeholderClass(opts?: {
  dashed?: boolean;
  tone?: 'default' | 'error';
  part?: 'surface' | 'plate';
}) {
  if (opts?.part === 'plate') return PLATE;
  return cn(
    'flex items-center justify-center border text-micro tracking-label',
    opts?.dashed ? 'border-dashed' : '',
    opts?.tone === 'error' ? 'border-error text-error' : 'border-borderColor text-labelColor',
  );
}

/**
 * The striped "nothing here yet" surface. Every image slot and every unset tile uses
 * it — an empty white box reads as a bug, a striped one reads as a slot.
 *
 * A `label` (or plain-text children) always sits on the white plate; no label, no plate.
 * Element children are the caller's — wrap their words in `placeholderClass({ part: 'plate' })`.
 */
export function Placeholder({
  component: Component = 'div',
  'aria-hidden': ariaHidden,
  label,
  aspect = 'auto',
  tone = 'default',
  dashed,
  className,
  style,
  children,
}: {
  component?: 'div' | 'span';
  'aria-hidden'?: React.AriaAttributes['aria-hidden'];
  label?: React.ReactNode;
  aspect?: 'auto' | 'square' | '3/4' | '4/3';
  tone?: 'default' | 'error';
  dashed?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}) {
  const aspectClass =
    aspect === 'square'
      ? 'aspect-square'
      : aspect === '3/4'
        ? 'aspect-[3/4]'
        : aspect === '4/3'
          ? 'aspect-[4/3]'
          : '';
  const words = children ?? label;
  const plated =
    children == null
      ? label != null && label !== '' && label !== false
      : typeof children === 'string' || typeof children === 'number';
  return (
    <Component
      aria-hidden={ariaHidden}
      style={{ ...PLACEHOLDER_SURFACE, ...style }}
      className={cn(placeholderClass({ dashed, tone }), aspectClass, className)}
    >
      {plated ? <span className={PLATE}>{words}</span> : words}
    </Component>
  );
}
