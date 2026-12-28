import { cn } from 'lib/utility';

// The input, both select triggers and the textarea share one field frame.
export const FIELD_FRAME =
  'min-w-0 w-full rounded-none border border-borderColor bg-bgColor px-[7px] py-[3px] text-textBaseSize transition-colors focus:border-textColor focus:outline-none aria-[invalid=true]:border-error aria-[invalid=true]:focus:border-error disabled:bg-pageBg disabled:text-labelColor';
// The modal field selector has higher specificity than ordinary utility classes.
// Keep native fields and their triggers on the same row height in compact dialogs.
export const MODAL_FIELD_HEIGHT =
  '[@media(pointer:coarse)]:[[data-modal-body]_&]:min-h-[var(--menu-row,2.75rem)]!';
export const FIELD_HEIGHT = `min-h-8 [@media(pointer:coarse)]:min-h-11 ${MODAL_FIELD_HEIGHT}`;

export interface InputProps
  extends Pick<
    React.InputHTMLAttributes<HTMLInputElement>,
    'onChange' | 'onBlur' | 'onFocus' | 'onKeyDown' | 'onDoubleClick'
  > {
  type?:
    | 'email'
    | 'number'
    | 'tel'
    | 'text'
    | 'file'
    | 'color'
    | 'date'
    | 'month'
    | 'datetime-local'
    | 'password'
    | 'range'
    | 'radio';
  /** Use search for standalone, live-filtered fields. Keep native text editing and one clear action. */
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  className?: string;
  name?: string;
  [k: string]: any;
}

function Input({ type = 'text', inputMode, className, name, ref, ...props }: InputProps) {
  const search = inputMode === 'search';
  const native = type === 'range' || type === 'color' || type === 'radio' || type === 'file';
  return (
    <input
      id={type === 'radio' ? undefined : name}
      // react-hook-form's register() finds the field by event.target.name
      name={name}
      type={type}
      inputMode={inputMode}
      {...(search && {
        autoComplete: 'off',
        autoCapitalize: 'none',
        autoCorrect: 'off',
        spellCheck: false,
      })}
      ref={ref}
      className={cn(
        !native && [
          FIELD_FRAME,
          FIELD_HEIGHT,
          'ui-menu-row block appearance-none select-text placeholder:text-borderColor',
        ],
        type === 'radio' && 'accent-textColor',
        type === 'range' && [
          FIELD_HEIGHT,
          'ui-range block cursor-pointer appearance-none border-0 bg-transparent p-0 text-textColor disabled:cursor-not-allowed disabled:text-borderColor',
        ],
        className,
      )}
      {...props}
    />
  );
}

Input.displayName = 'Input';

export default Input;
