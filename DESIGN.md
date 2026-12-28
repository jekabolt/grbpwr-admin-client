---
name: GRBPWR Admin
description: Brutalist monochrome control surface for store operators — white blocks on a grey ground, hierarchy drawn in rules.
colors:
  textColor: '#000000' # ink
  bgColor: '#ffffff' # block
  borderColor: '#cccccc' # edge
  labelColor: '#666666' # label
  hairline: '#e6e6e6' # rule
  pageBg: '#f2f2f2' # panel
  error: '#ff0000'
  highlightColor: '#311eee'
  success: '#0f7a34' # green
  changed: '#fff6a8'
  warning: '#2323ff'
  overlay: 'rgba(0, 0, 0, 0.4)'
  dropScrim: 'rgba(0, 0, 0, 0.55)'
typography:
  fontSizes:
    textBaseSize: '12px'
    small: '12px'
    control: '11px'
    micro: '10px'
    nano: '9px'
    stat: '16px'
    reading: '16px'
    statBig: '22px'
    lg: '18px'
    giantSmall: '110px'
    giant: '200px'
  fontFamilies:
    sans: "'FeatureMono', 'Inter', 'Helvetica Neue', Arial, sans-serif"
    mono: "'FeatureMono', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace"
  fontWeights: {}
  letterSpacing:
    pill: '0.03em'
    label: '0.04em'
    group: '0.05em'
    section: '0.06em'
  lineHeights: {}
rounded: {}
spacing:
  gutter: '24px'
  block: '16px'
  stack: '10px'
components:
  block:
    backgroundColor: '{colors.block}'
    textColor: '{colors.ink}'
    rounded: '{rounded.none}'
    padding: '{spacing.block}'
  button-main:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.block}'
    typography: '{typography.body}'
    rounded: '{rounded.none}'
    padding: '10px 16px'
  button-main-hover:
    backgroundColor: '{colors.block}'
    textColor: '{colors.ink}'
  button-main-disabled:
    backgroundColor: '{colors.block}'
    textColor: '{colors.edge}'
  button-secondary:
    backgroundColor: '{colors.block}'
    textColor: '{colors.ink}'
    typography: '{typography.label}'
    rounded: '{rounded.none}'
    padding: '4px 10px'
  button-secondary-hover:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.block}'
  input:
    backgroundColor: '{colors.block}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.none}'
    padding: '3px 7px'
    height: '32px'
  pill:
    backgroundColor: 'transparent'
    textColor: '{colors.label}'
    typography: '{typography.label}'
    rounded: '{rounded.none}'
    padding: '1px 7px'
  chip-selected:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.block}'
    typography: '{typography.label}'
    rounded: '{rounded.none}'
    padding: '1px 7px'
  stat-cell:
    backgroundColor: '{colors.block}'
    textColor: '{colors.ink}'
    typography: '{typography.stat}'
    rounded: '{rounded.none}'
    padding: '8px 10px'
  board-column-header:
    backgroundColor: '{colors.panel}'
    textColor: '{colors.ink}'
    typography: '{typography.label}'
    rounded: '{rounded.none}'
    padding: '4px 8px'
---

# Design System: GRBPWR Admin

<!-- design-sync:start primitives -->

## Primitives

| Export                     | Primitive                          | Source                                      | Variants                                                                                                                                                                                                                                                                        | UI kit                                     |
| -------------------------- | ---------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| ACCENT_FILL_OPACITY        | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ACCENT_FILL_OPACITY)        |
| Accordion                  | Bordered collapsible block         | `src/ui/components/accordion.tsx`           | tone: default\|error                                                                                                                                                                                                                                                            | [view](/ui-kit#Accordion)                  |
| AddDoor                    | Dashed «+ noun» door after a list  | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#AddDoor)                    |
| addDoorClass               | Dashed «+ noun» door after a list  | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#addDoorClass)               |
| ArchiveIcon                | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ArchiveIcon)                |
| Arrow                      | Chevron arrow icon                 | `src/ui/icons/arrow.tsx`                    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Arrow)                      |
| ArrowRightIcon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ArrowRightIcon)             |
| ArrowTopRightIcon          | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ArrowTopRightIcon)          |
| Avatar                     | Person photo or pattern avatar     | `src/ui/components/avatar.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Avatar)                     |
| AvatarPicker               | Person photo or pattern avatar     | `src/ui/components/avatar.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#AvatarPicker)               |
| BACKDROP_OPACITY           | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BACKDROP_OPACITY)           |
| BackLink                   | «← word» way back                  | `src/ui/components/button.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BackLink)                   |
| BarRow                     | Horizontal bar chart row           | `src/ui/components/bar-row.tsx`             | tone: ink\|up\|down                                                                                                                                                                                                                                                             | [view](/ui-kit#BarRow)                     |
| BlurhashImage              | BlurHash-backed image              | `src/ui/components/blurhash-image.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BlurhashImage)              |
| Board                      | Kanban columns row                 | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Board)                      |
| BoardCard                  | Kanban columns row                 | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BoardCard)                  |
| BoardColumn                | Kanban columns row                 | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BoardColumn)                |
| BoardEmpty                 | Kanban columns row                 | `src/ui/components/board.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BoardEmpty)                 |
| BorderDashedIcon           | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BorderDashedIcon)           |
| BoxIcon                    | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#BoxIcon)                    |
| buildMonthIndex            | Month to list offset index         | `src/ui/hooks/use-month-index.ts`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#buildMonthIndex)            |
| Button                     | Clickable action, all styles       | `src/ui/components/button.tsx`              | variant: surface\|default\|simpleReverse\|main\|secondary\|underline\|underlineReverse · isLoading: true\|false · size: xs\|sm\|default\|lg                                                                                                                                     | [view](/ui-kit#Button)                     |
| buttonVariants             | Clickable action, all styles       | `src/ui/components/button.tsx`              | variant: surface\|default\|simpleReverse\|main\|secondary\|underline\|underlineReverse · isLoading: true\|false · size: xs\|sm\|default\|lg                                                                                                                                     | [view](/ui-kit#buttonVariants)             |
| CalloutBox                 | Inline message box                 | `src/ui/components/callout-box.tsx`         | tone: error\|warning\|note                                                                                                                                                                                                                                                      | [view](/ui-kit#CalloutBox)                 |
| Canvas                     | Drawing with numbered pins         | `src/ui/components/canvas.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Canvas)                     |
| ChatBubbleIcon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChatBubbleIcon)             |
| CheckboxCommon             | Checkbox                           | `src/ui/components/checkbox.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CheckboxCommon)             |
| CheckboxField              | Form-bound checkbox                | `src/ui/form/fields/checkbox-field.tsx`     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CheckboxField)              |
| CheckCircledIcon           | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CheckCircledIcon)           |
| CheckIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CheckIcon)                  |
| ChecklistEditor            | Editable checklist with progress   | `src/ui/components/checklist-editor.tsx`    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChecklistEditor)            |
| ChevronDownIcon            | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChevronDownIcon)            |
| ChevronLeftIcon            | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChevronLeftIcon)            |
| ChevronRightIcon           | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChevronRightIcon)           |
| ChevronUpIcon              | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChevronUpIcon)              |
| Chip                       | Interactive filter/toggle chip     | `src/ui/components/chip.tsx`                | selected: true\|false · tone: default\|error\|attention · dashed: true\|false                                                                                                                                                                                                   | [view](/ui-kit#Chip)                       |
| ChipRow                    | Interactive filter/toggle chip     | `src/ui/components/chip.tsx`                | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ChipRow)                    |
| CircleIcon                 | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CircleIcon)                 |
| ClipboardCopyIcon          | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ClipboardCopyIcon)          |
| ClockIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ClockIcon)                  |
| Close                      | Close / remove ×                   | `src/ui/components/close.tsx`               | size: sm\|default                                                                                                                                                                                                                                                               | [view](/ui-kit#Close)                      |
| Combobox                   | Search-to-pick dropdown            | `src/ui/components/combobox.tsx`            | size: sm                                                                                                                                                                                                                                                                        | [view](/ui-kit#Combobox)                   |
| ComboField                 | Free text + datalist suggestions   | `src/ui/form/fields/combo-field.tsx`        | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ComboField)                 |
| Component1Icon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Component1Icon)             |
| ConfirmationModal          | The one modal shell                | `src/ui/components/confirmation-modal.tsx`  | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ConfirmationModal)          |
| CopyIcon                   | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CopyIcon)                   |
| CopyToClipboard            | Copy value on click                | `src/ui/components/copyToClipboard.tsx`     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CopyToClipboard)            |
| CropIcon                   | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CropIcon)                   |
| Crosshair2Icon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Crosshair2Icon)             |
| CursorArrowIcon            | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#CursorArrowIcon)            |
| DASH                       | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DASH)                       |
| DataTable                  | Table grammar wrapper              | `src/ui/components/data-table.tsx`          | variant: list\|grid · stickyHeader: false\|true · hoverRows: false\|true                                                                                                                                                                                                        | [view](/ui-kit#DataTable)                  |
| DatePicker                 | Portalled date field               | `src/ui/components/date-picker.tsx`         | boxed: false\|true                                                                                                                                                                                                                                                              | [view](/ui-kit#DatePicker)                 |
| DateRangePicker            | Portalled date field               | `src/ui/components/date-picker.tsx`         | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DateRangePicker)            |
| DateScrubber               | Date pill scroll handle (touch)    | `src/ui/components/date-scrubber.tsx`       | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DateScrubber)               |
| DecimalField               | Form-bound decimal input           | `src/ui/form/fields/decimal-field.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DecimalField)               |
| DimensionsIcon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DimensionsIcon)             |
| DotsHorizontalIcon         | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DotsHorizontalIcon)         |
| DownloadIcon               | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DownloadIcon)               |
| Drawer                     | Right-docked side panel            | `src/ui/components/drawer.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Drawer)                     |
| DrawingPinIcon             | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#DrawingPinIcon)             |
| EmptyCell                  | Table grammar wrapper              | `src/ui/components/data-table.tsx`          | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#EmptyCell)                  |
| EnterFullScreenIcon        | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#EnterFullScreenIcon)        |
| EraserIcon                 | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#EraserIcon)                 |
| ExternalLinkIcon           | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ExternalLinkIcon)           |
| EyeNoneIcon                | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#EyeNoneIcon)                |
| EyeOpenIcon                | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#EyeOpenIcon)                |
| FieldsGroupContainer       | Legacy collapsible field group     | `src/ui/components/fields-group.tsx`        | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FieldsGroupContainer)       |
| FileTextIcon               | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FileTextIcon)               |
| FlipIcon                   | Mirror (flip) icon                 | `src/ui/icons/flip-icon.tsx`                | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FlipIcon)                   |
| FoldCaret                  | Disclosure caret glyph             | `src/ui/components/fold-caret.tsx`          | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FoldCaret)                  |
| Form                       | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Form)                       |
| FormControl                | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormControl)                |
| FormDescription            | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormDescription)            |
| FormField                  | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormField)                  |
| FormItem                   | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormItem)                   |
| FormLabel                  | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormLabel)                  |
| FormMessage                | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#FormMessage)                |
| GenericPopover             | Anchored popover shell             | `src/ui/components/popover.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#GenericPopover)             |
| GHOST_OPACITY              | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#GHOST_OPACITY)              |
| Glyph                      | Empty-slot placeholder glyph       | `src/ui/icons/glyph.tsx`                    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Glyph)                      |
| GrbpwrMark                 | Brand mark logo                    | `src/ui/icons/grbpwr-mark.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#GrbpwrMark)                 |
| GRID                       | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#GRID)                       |
| GroupLabel                 | Sub-group divider inside block     | `src/ui/components/group-label.tsx`         | swatch: ReactNode · rule: below\|above · plain: false\|true                                                                                                                                                                                                                     | [view](/ui-kit#GroupLabel)                 |
| Half2Icon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Half2Icon)                  |
| HandIcon                   | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HandIcon)                   |
| HATCH                      | Shape-keeping loading placeholders | `src/ui/components/skeleton.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HATCH)                      |
| HEADER_TEXT                | Section title on ink rule          | `src/ui/components/section-header.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HEADER_TEXT)                |
| HeaderCount                | Section title on ink rule          | `src/ui/components/section-header.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HeaderCount)                |
| HeaderNext                 | Section title on ink rule          | `src/ui/components/section-header.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HeaderNext)                 |
| HeaderNote                 | Section title on ink rule          | `src/ui/components/section-header.tsx`      | tone: ink\|attention\|mut\|warn\|ok                                                                                                                                                                                                                                             | [view](/ui-kit#HeaderNote)                 |
| HeaderWarnings             | Block-header warnings door         | `src/ui/components/header-warnings.tsx`     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#HeaderWarnings)             |
| InfoCircledIcon            | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#InfoCircledIcon)            |
| initials                   | Person photo or pattern avatar     | `src/ui/components/avatar.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#initials)                   |
| Input                      | Single-line text input             | `src/ui/components/input.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Input)                      |
| InputField                 | Form-bound text input              | `src/ui/form/fields/input-field.tsx`        | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#InputField)                 |
| LayersIcon                 | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#LayersIcon)                 |
| LINE                       | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#LINE)                       |
| LINE_BOLD                  | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#LINE_BOLD)                  |
| LINE_EMPHASIS              | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#LINE_EMPHASIS)              |
| LINE_HAIRLINE              | «GRBPWR line» icon style constants | `src/ui/icons/line.ts`                      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#LINE_HAIRLINE)              |
| Loader                     | Indeterminate loading bar          | `src/ui/components/loader.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Loader)                     |
| MagicWandIcon              | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#MagicWandIcon)              |
| Media                      | Image/video in aspect box          | `src/ui/components/media.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Media)                      |
| MinusIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#MinusIcon)                  |
| Overlay                    | Bare scrim layer                   | `src/ui/components/overlay.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Overlay)                    |
| Pencil1Icon                | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Pencil1Icon)                |
| PersonName                 | Person name and                    | `src/ui/components/avatar.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#PersonName)                 |
| Pill                       | Read-only status marker            | `src/ui/components/pill.tsx`                | lowercase: false\|true · tone: ok\|warn\|attention\|mut\|ink\|gap                                                                                                                                                                                                               | [view](/ui-kit#Pill)                       |
| Pin                        | Drawing with numbered pins         | `src/ui/components/canvas.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Pin)                        |
| Placeholder                | Hatched «empty here» surface       | `src/ui/components/placeholder.tsx`         | tone: default\|error                                                                                                                                                                                                                                                            | [view](/ui-kit#Placeholder)                |
| PLACEHOLDER_SURFACE        | Hatched «empty here» surface       | `src/ui/components/placeholder.tsx`         | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#PLACEHOLDER_SURFACE)        |
| placeholderClass           | Hatched «empty here» surface       | `src/ui/components/placeholder.tsx`         | tone: default\|error                                                                                                                                                                                                                                                            | [view](/ui-kit#placeholderClass)           |
| PlusIcon                   | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#PlusIcon)                   |
| PopoverContent             | Anchored popover shell             | `src/ui/components/popover.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#PopoverContent)             |
| Progress                   | Progress with or without a total   | `src/ui/components/progress.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Progress)                   |
| RangeCalendar              | Portalled date field               | `src/ui/components/date-picker.tsx`         | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RangeCalendar)              |
| RatioGlyph                 | Aspect ratio drawn as rect         | `src/ui/components/ratio-glyph.tsx`         | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RatioGlyph)                 |
| ResetIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ResetIcon)                  |
| RichTextField              | Rich text field                    | `src/ui/form/fields/rich-text-field.tsx`    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RichTextField)              |
| RotateCounterClockwiseIcon | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RotateCounterClockwiseIcon) |
| Row                        | Label–value line with hairline     | `src/ui/components/row.tsx`                 | tone: default\|error\|label                                                                                                                                                                                                                                                     | [view](/ui-kit#Row)                        |
| RowTotal                   | Label–value line with hairline     | `src/ui/components/row.tsx`                 | tone: default\|error\|label                                                                                                                                                                                                                                                     | [view](/ui-kit#RowTotal)                   |
| RulerHorizontalIcon        | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RulerHorizontalIcon)        |
| RulerSquareIcon            | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#RulerSquareIcon)            |
| ScissorsIcon               | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ScissorsIcon)               |
| scrubLabel                 | Date pill scroll handle (touch)    | `src/ui/components/date-scrubber.tsx`       | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#scrubLabel)                 |
| Section                    | The block: bordered white panel    | `src/ui/components/section.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Section)                    |
| SectionHeader              | Section title on ink rule          | `src/ui/components/section-header.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SectionHeader)              |
| SectionStack               | The block: bordered white panel    | `src/ui/components/section.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SectionStack)               |
| SegmentedField             | Form-bound segmented choice        | `src/ui/form/fields/segmented-field.tsx`    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SegmentedField)             |
| Select                     | Dropdown pick from list            | `src/ui/components/select.tsx`              | size: sm                                                                                                                                                                                                                                                                        | [view](/ui-kit#Select)                     |
| SelectContent              | Dropdown pick from list            | `src/ui/components/select.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SelectContent)              |
| SelectField                | Form-bound select                  | `src/ui/form/fields/select-field.tsx`       | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SelectField)                |
| SelectItem                 | Dropdown pick from list            | `src/ui/components/select.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SelectItem)                 |
| SelectTrigger              | Dropdown pick from list            | `src/ui/components/select.tsx`              | size: sm                                                                                                                                                                                                                                                                        | [view](/ui-kit#SelectTrigger)              |
| SewingPinIcon              | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SewingPinIcon)              |
| SideRail                   | Sticky left nav column             | `src/ui/components/side-rail.tsx`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SideRail)                   |
| SideRailGroup              | Sticky left nav column             | `src/ui/components/side-rail.tsx`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SideRailGroup)              |
| SideRailItem               | Sticky left nav column             | `src/ui/components/side-rail.tsx`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SideRailItem)               |
| SideRailLayout             | Sticky left nav column             | `src/ui/components/side-rail.tsx`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SideRailLayout)             |
| SkeletonBlocks             | Shape-keeping loading placeholders | `src/ui/components/skeleton.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SkeletonBlocks)             |
| SkeletonLine               | Shape-keeping loading placeholders | `src/ui/components/skeleton.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SkeletonLine)               |
| SkeletonRows               | Shape-keeping loading placeholders | `src/ui/components/skeleton.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#SkeletonRows)               |
| Stat                       | KPI grid of cells                  | `src/ui/components/stat-grid.tsx`           | tone: default\|up\|down                                                                                                                                                                                                                                                         | [view](/ui-kit#Stat)                       |
| StatGrid                   | KPI grid of cells                  | `src/ui/components/stat-grid.tsx`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#StatGrid)                   |
| Stepper                    | Lifecycle as words                 | `src/ui/components/stepper.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Stepper)                    |
| TargetIcon                 | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TargetIcon)                 |
| Text                       | Typography: every piece of text    | `src/ui/components/text.tsx`                | variant: default\|error\|selected\|uppercase\|underlined\|underLineWithColor\|strikethrough\|strileTroughInactive\|inactive\|label\|errorLabel · size: default\|giant\|small\|control\|micro\|nano\|stat\|statBig\|large\|reading · tracking: none\|pill\|label\|group\|section | [view](/ui-kit#Text)                       |
| Textarea                   | Auto-growing text area             | `src/ui/components/text-area.tsx`           | variant: default\|secondary                                                                                                                                                                                                                                                     | [view](/ui-kit#Textarea)                   |
| TextareaField              | Form-bound textarea                | `src/ui/form/fields/textarea-field.tsx`     | variant: default\|secondary                                                                                                                                                                                                                                                     | [view](/ui-kit#TextareaField)              |
| TextIcon                   | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TextIcon)                   |
| Tile                       | Auto-fill grid of cards            | `src/ui/components/tiles.tsx`               | tone: default\|error                                                                                                                                                                                                                                                            | [view](/ui-kit#Tile)                       |
| TILE_CORNER                | Tile corner skin tokens            | `src/ui/components/tile-skin.ts`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TILE_CORNER)                |
| TILE_PRESS                 | Tile corner skin tokens            | `src/ui/components/tile-skin.ts`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TILE_PRESS)                 |
| TILE_QUIET                 | Tile corner skin tokens            | `src/ui/components/tile-skin.ts`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TILE_QUIET)                 |
| Tiles                      | Auto-fill grid of cards            | `src/ui/components/tiles.tsx`               | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Tiles)                      |
| ToggleField                | Form-bound switch                  | `src/ui/form/fields/toggle-field.tsx`       | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ToggleField)                |
| ToggleGroupField           | Form-bound multi-switch list       | `src/ui/form/fields/toggle-group-field.tsx` | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ToggleGroupField)           |
| ToggleSwitch               | On/off switch with label           | `src/ui/components/toggle-switch.tsx`       | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ToggleSwitch)               |
| Toolbar                    | Bordered control strip             | `src/ui/components/toolbar.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Toolbar)                    |
| ToolbarSpacer              | Bordered control strip             | `src/ui/components/toolbar.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ToolbarSpacer)              |
| Tooltip                    | Hover hint                         | `src/ui/components/tooltip.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#Tooltip)                    |
| TooltipProvider            | Hover hint                         | `src/ui/components/tooltip.tsx`             | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TooltipProvider)            |
| TotalRow                   | Table grammar wrapper              | `src/ui/components/data-table.tsx`          | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TotalRow)                   |
| TrashIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#TrashIcon)                  |
| UndoRow                    | Ghost row with undo                | `src/ui/components/undo-row.tsx`            | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#UndoRow)                    |
| useDoneFlash               | Clickable action, all styles       | `src/ui/components/button.tsx`              | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#useDoneFlash)               |
| useFormField               | react-hook-form field scaffolding  | `src/ui/form/index.tsx`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#useFormField)               |
| useListboxNavigation       | Listbox keyboard navigation        | `src/ui/hooks/use-listbox-navigation.ts`    | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#useListboxNavigation)       |
| useMonthIndex              | Month to list offset index         | `src/ui/hooks/use-month-index.ts`           | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#useMonthIndex)              |
| ValueIcon                  | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ValueIcon)                  |
| ViewSwitch                 | Exclusive view switch              | `src/ui/components/view-switch.tsx`         | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ViewSwitch)                 |
| VoiceRecorder              | Hold or tap to dictate text        | `src/ui/components/voice-recorder.tsx`      | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#VoiceRecorder)              |
| WaterfallRow               | Horizontal bar chart row           | `src/ui/components/bar-row.tsx`             | kind: pos\|neg\|final                                                                                                                                                                                                                                                           | [view](/ui-kit#WaterfallRow)               |
| ZoomInIcon                 | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ZoomInIcon)                 |
| ZoomOutIcon                | Icon set                           | `src/ui/icons/index.ts`                     | —                                                                                                                                                                                                                                                                               | [view](/ui-kit#ZoomOutIcon)                |

<!-- design-sync:end primitives -->

<!-- design-sync:start tokens -->

## Tokens

| Kind           | Token                    | Value                                                                 | Class                 |
| -------------- | ------------------------ | --------------------------------------------------------------------- | --------------------- |
| color          | `--color-textColor`      | `#000000`                                                             | `text-textColor`      |
| color          | `--color-bgColor`        | `#ffffff`                                                             | `bg-bgColor`          |
| color          | `--color-borderColor`    | `#cccccc`                                                             | `border-borderColor`  |
| color          | `--color-labelColor`     | `#666666`                                                             | `text-labelColor`     |
| color          | `--color-hairline`       | `#e6e6e6`                                                             | `border-hairline`     |
| color          | `--color-pageBg`         | `#f2f2f2`                                                             | `bg-pageBg`           |
| color          | `--color-error`          | `#ff0000`                                                             | `text-error`          |
| color          | `--color-highlightColor` | `#311eee`                                                             | `text-highlightColor` |
| color          | `--color-success`        | `#0f7a34`                                                             | `text-success`        |
| color          | `--color-changed`        | `#fff6a8`                                                             | `text-changed`        |
| color          | `--color-warning`        | `#2323ff`                                                             | `text-warning`        |
| color          | `--color-overlay`        | `rgba(0, 0, 0, 0.4)`                                                  | `bg-overlay`          |
| color          | `--color-dropScrim`      | `rgba(0, 0, 0, 0.55)`                                                 | `text-dropScrim`      |
| font size      | `--text-textBaseSize`    | `12px`                                                                | `text-textBaseSize`   |
| font size      | `--text-small`           | `12px`                                                                | `text-small`          |
| font size      | `--text-control`         | `11px`                                                                | `text-control`        |
| font size      | `--text-micro`           | `10px`                                                                | `text-micro`          |
| font size      | `--text-nano`            | `9px`                                                                 | `text-nano`           |
| font size      | `--text-stat`            | `16px`                                                                | `text-stat`           |
| font size      | `--text-reading`         | `16px`                                                                | `text-reading`        |
| font size      | `--text-statBig`         | `22px`                                                                | `text-statBig`        |
| font size      | `--text-lg`              | `18px`                                                                | `text-lg`             |
| font size      | `--text-giantSmall`      | `110px`                                                               | `text-giantSmall`     |
| font size      | `--text-giant`           | `200px`                                                               | `text-giant`          |
| font family    | `--font-family-sans`     | `'FeatureMono', 'Inter', 'Helvetica Neue', Arial, sans-serif`         | `font-family-sans`    |
| font family    | `--font-family-mono`     | `'FeatureMono', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace` | `font-family-mono`    |
| letter spacing | `--tracking-pill`        | `0.03em`                                                              | `tracking-pill`       |
| letter spacing | `--tracking-label`       | `0.04em`                                                              | `tracking-label`      |
| letter spacing | `--tracking-group`       | `0.05em`                                                              | `tracking-group`      |
| letter spacing | `--tracking-section`     | `0.06em`                                                              | `tracking-section`    |
| spacing        | `--spacing-gutter`       | `24px`                                                                | `gap-gutter`          |
| spacing        | `--spacing-block`        | `16px`                                                                | `gap-block`           |
| spacing        | `--spacing-stack`        | `10px`                                                                | `gap-stack`           |

<!-- design-sync:end tokens -->

## 1. Overview

**Creative north star: "The Machine Console"**

This is a dense operator tool: `textColor` on `bgColor`, hard rules, square controls, and literal
glyphs. `pageBg` is the page canvas; `bgColor` is the material of a logical block. The 24px
`gutter` between blocks exposes `pageBg` and acts as the divider.

- One `borderColor` outline per logical block. A bordered block also has a `bgColor` fill.
- A block never contains another block. Use the rule ladder inside it.
- Colour carries state, not decoration, and every colour signal also has a word or glyph.
- Ordinary UI uses the named type scale and has no inline shadow or decorative radius.

## 2. Colors

Use the token name in prose and the matching Tailwind class in code.

| Token name       | Value                | Typical class                  | Contract                                           |
| ---------------- | -------------------- | ------------------------------ | -------------------------------------------------- |
| `textColor`      | `#000000`            | `text-textColor`               | Body text, headings, selected fills, strongest rules |
| `bgColor`        | `#ffffff`            | `bg-bgColor`                   | Blocks, inputs, menus, and other white surfaces    |
| `pageBg`         | `#f2f2f2`            | `bg-pageBg`                    | Canvas, header strips, tracks, and inactive surfaces |
| `borderColor`    | `#cccccc`            | `border-borderColor`, `text-borderColor` | Outer outlines, disabled text, and placeholders |
| `hairline`       | `#e6e6e6`            | `border-hairline`, `bg-hairline` | Inner rules and progress rails                   |
| `labelColor`     | `#666666`            | `text-labelColor`              | Readable secondary text                            |
| `overlay`        | `rgba(0, 0, 0, 0.4)` | `bg-overlay`                   | Modal and drawer scrims                            |
| `dropScrim`      | `rgba(0, 0, 0, 0.55)` | `bg-dropScrim`                | Window-wide file drop placeholder                  |
| `error`          | `#ff0000`            | `text-error`, `border-error`   | Broken, missing, blocking, destructive             |
| `warning`        | `#2323ff`            | `text-warning`, `bg-warning`   | Mid-flight, unsaved, stale, or needing a human     |
| `success`        | `#0f7a34`            | `text-success`, `bg-success`   | Done, approved, in stock, or under budget          |
| `highlightColor` | `#311eee`            | `text-highlightColor`          | Links and the single highlight accent              |

`error`, `warning`, `success`, and `highlightColor` are the semantic accents. `warning` is
deliberately blue.

`Placeholder` and `Skeleton*` share one hatch, `HATCH`: a 1px `hairline` line every 7px at 135° on
`bgColor`, framed in `borderColor`. It marks empty or loading space, never an unpainted surface. A
word on the hatch always sits on a `bgColor` plate — `0 6px` padding, `text-micro`,
`tracking-label`, `labelColor`, lowercase — so the lines never cross the letters; no word, no plate.
Tone `error` turns the frame and the word red; the plate stays white. Technical drawings currently
use local `#dedede` fills and `#8a8a8a` strokes; these become tokens later.

Tailwind's default palette still exists, but it is not part of this system. Ordinary UI uses the
named tokens above.

### Rules

- `pageBg` is the canvas and the shared neutral fill for headers, tracks, and inactive surfaces.
- A `borderColor` outline always encloses a `bgColor` surface.
- `borderColor` is the outer rule and `hairline` is the inner rule. Do not swap them.
- Semantic colour never acts alone and is not used as decoration or category colour.

## 3. Typography

`font-family-sans` is the default FeatureMono-first stack. `font-family-mono` is the
FeatureMono-first technical stack used by codes and imported data. Neither introduces a display
face.

| Role            | Token / utility                      | Use                                            |
| --------------- | ------------------------------------ | ---------------------------------------------- |
| Body            | `textBaseSize` / `text-textBaseSize` | 12px values, cells, and running text           |
| Deprecated body | `small` / `text-small`               | 12px compatibility alias; do not add new uses  |
| Control         | `control` / `text-control`           | 11px tabs, rails, and option labels            |
| Label           | `micro` / `text-micro`               | 10px chips, buttons, pills, headers, and hints |
| Nano            | `nano` / `text-nano`                 | 9px badges, pin numbers, and band labels       |
| Stat            | `stat` / `text-stat`                 | 16px KPI values                                |
| Large stat      | `statBig` / `text-statBig`           | 22px emphasis inside stat surfaces             |
| Headline        | `lg` / `text-lg`                     | 18px page title                                |
| Compact display | `giantSmall` / `text-giantSmall`     | 110px login or hero display                    |
| Display         | `giant` / `text-giant`               | 200px login or hero display                    |

Section titles are bold 12px text with `tracking-section`; labels use the appropriate tracking
token. Type roles such as title and label are compositions, not separate size tokens.

### Rules

- Ordinary UI tops out at 12px except for page headlines and stat/display roles.
- Three surfaces are 16px, for a physical reason: the public QR pages `/p/:token` and `/r/:token`
  (read at arm's length on a phone, no pinch-zoom) and the email rich-text canvas (customer prose).
  Do not add a fourth.
- Letter spacing comes from `tracking-pill`, `tracking-label`, `tracking-group`, or
  `tracking-section`. Outside `src/ui` and the print surface, do not write px font sizes or tracking
  by hand.
- Use uppercase for short control labels. Use sentence case for help text and descriptions.

## 4. Elevation

Document-flow surfaces are flat. The only elevation tokens are:

- `--shadow-modal`: `ConfirmationModal`, `Drawer`, and modal dialog surfaces.
- `--shadow-popover`: `GenericPopover`, `DatePicker`, copy feedback, and entity/material picker
  panels that opt into the popover surface.

`Select`, `Combobox`, and `Tooltip` do not have a shadow. Nothing else gets one.

### Floating surfaces

| Surface                       | Frame         | Shadow             | Layer         |
| ----------------------------- | ------------- | ------------------ | ------------- |
| `ConfirmationModal`, `Drawer` | `textColor`   | `--shadow-modal`   | `--z-modal`   |
| `GenericPopover`              | `textColor`   | `--shadow-popover` | `--z-popover` |
| `DatePicker`                  | `textColor`   | `--shadow-popover` | `--z-popover` |
| `Select`, `Combobox`          | `borderColor` | none               | `--z-popover` |
| `Tooltip`                     | `borderColor` | none               | `--z-popover` |

`ConfirmationModal` is the modal shell: `bgColor`, a `textColor` frame, a `pageBg` header,
scrolling body, ruled footer, and `sm` / `md` / `lg` widths. `Drawer` uses the same anatomy at the
right edge.

- Use the shell header for the title and trailing Close. Keep the 10 px side inset and
  6 px vertical padding. Separate groups by 10 px, fields by 8 px and labels from fields by 4 px.
  Use 8 px between adjacent commands. Let the body scroll inside 90dvh.
- Match footer buttons and single-line fields to the shared row height. Use 32 px on
  phones and with a mouse, and 44 px on touch tablets with room for a full row. The shell sets an explicit height on native single-line
  selects for WebKit. Preserve the natural height of multi-row lists and the layout of
  tables and editing grids. Place an explanation for a disabled action in the footer where it can wrap.
- Pass `confirmLoading` during submission. Use `closeOnConfirm={false}` for validation or
  asynchronous saves and dismiss on success. Use `hideActions` for read-only content.
  Preserve focus with the original trigger. Guard uncommitted drafts on outside taps.
- Use `ConfirmationModal` with `preview` for file cards. Keep the original file name in the
  header with the menu, width control and Close. Scroll the preview inside the available
  space. Keep Open and Download in the footer and share its width equally on phones.
  Refit a single PDF page to the frame on resize. For longer documents, fit each
  sheet to the available width using its own orientation. Keep the space for
  offscreen pages while releasing their canvases. Open the tapped page in the
  reader. Fit the full spread including the gap until the user zooms manually.
  The percentage restores automatic fit. Keep thumbnail numbers inside stable
  tap targets even while images load.
- Open files, pictures and video through `LibraryPicker`. A selection tray scrolls in a single
  horizontal row. Each remove action has its own 44 px square. Keep the browser and the
  primary action reachable with 0, 1 or 69 selected items.

Use `BlockTypePicker` to add storefront, timeline and email blocks. Measure the
available width inside the dialog. Use one column below 32rem, two from 32rem
and three from 48rem. Allow labels to wrap. Use 10 px between groups, 8 px
between cards and 4 px between a label and its description. Keep search above
the results. On touch, wait for a tap before focusing the field. Arrow keys
move the selection and Enter adds it after text composition finishes.

Use native `details` and `summary` for a disclosure within a section. Keep the title
at least 32 px tall with a mouse and 44 px tall on touch. Align the label vertically
and let longer titles wrap. The common stylesheet handles sizing and selection.
Keep text inside the expanded content selectable.

### Z-index

Use semantic variables across page layers:

`--z-sticky` 20 < `--z-dock` 40 < `--z-nav` 45 < `--z-modal` 50 < `--z-popover` 60 <
`--z-toast` 70.

Values from 0 through 20 may be local to an explicitly isolated stacking context. Do not use an
arbitrary value to cross page layers.

### Motion

- Navigation menus use a 150ms open / 120ms close drop; drawers use a 180ms open / 140ms close
  slide.
- Media viewers and file readers crossfade in 160ms and out in 130ms; the media stage enters in
  200ms. Composition swaps and annotation spot rings enter in 150ms.
- `ToggleSwitch`: the square slides and fills in 160ms `cubic-bezier(0.2, 0, 0, 1)`; held down it
  stretches to 12×8 against its own edge in 100ms; disabled never stretches; nothing moves before
  the first press.
- `VoiceRecorder` opens from the mic across the toolbar in 260ms. The elapsed time and pulsing
  red dot sit between cancel and a single 1px wave driven by the microphone level.
  Release to transcribe, slide left to cancel, or slide up or right to lock. Tapping also locks.
  Six random characters mark the caret while the length is unknown. Once the transcript arrives,
  the words resolve over ten 40ms frames. Reduced motion keeps the recording indicator steady
  and shows the transcript immediately.
- `PictureBusy` uses 1.8s scan and 2.4s wipe loops to distinguish read from cut work. Selected
  annotation callouts use the 1.6s breathing halo.
- `prefers-reduced-motion` removes the transition or leaves an equivalent static state. The
  breathing halo is also omitted from print.

All ordinary controls and surfaces are square. A circle is allowed only when the circle is the
sign: `Avatar`, annotation pins, and equivalent compact marker controls.

## 5. Components

The generated catalog above is the closed primitive list. `/ui-kit#Name` is the live reference for
each primitive. Outside `src/ui`, import catalog entries only from `ui`. A new primitive needs the
owner's approval and a `[primitive-ok]` commit marker. Feature components and compositions live
with their feature, outside `src/ui`.

### Neighbours

How blocks sit next to each other. Live samples: [/ui-kit#neighbours](/ui-kit#neighbours).

1. **Under.** Blocks are siblings in `SectionStack`, 24px `gutter` apart. Nothing is drawn in the gap: no margin, `<hr>` or `border-b`.
2. **Beside.** `SectionStack row` (`lg:flex-row gap-gutter`). Two outlines never touch. _(rule, not linted)_
3. **In: never.** Structure inside a block is `GroupLabel` + `Row`, never a nested `Section`. _(rule, not linted)_
4. **Own surfaces are siblings.** `StatGrid`, `Tiles`, `Board` and preview iframes sit in the stack next to blocks, never inside a `Section`. `DataTable` is not a surface; it lives inside a block. Modals, drawers and popovers float outside the flow.
5. **Toolbar** is its own strip in the stack, directly above what it controls, the same 24px away.
6. **Inside a block:** 16px `block` padding, 10px `stack` between children. Header actions are underlined words; one main action per block.
7. **Page edge:** the shell keeps 10px (`px-2.5`) to the first block. The ground (`pageBg`) shows only in gaps.
8. **Warnings** live in the block they concern: `! N` in its header (`HeaderWarnings`) plus red text. A free `CalloutBox` between blocks is old debt (3 sites). _(rule, not linted)_

### Spacing by available width

Use the width available to the content, including split view. A wide tablet can show columns
and still needs touch targets. Choose the layout by width and the hit area by pointer type.
These are CSS pixels at the default text size. Preserve the same relationships when text grows.

| Relationship | Phone, below 768 | Tablet, 768–1023 | Wide tablet or desktop, 1024+ | Owner |
| --- | ---: | ---: | ---: | --- |
| App edge to content, each side | 10 | 10 | 10 | Shell `px-2.5`, once |
| Separate surfaces, toolbar to content, page heading to first surface | 24 | 24 | 24 | `SectionStack` or `gap-gutter` |
| Inside a bordered section, each side | 16 | 16 | 16 | `Section` or `p-block` |
| Block heading to body, groups inside a section | 10 | 10 | 10 | `gap-stack` or `space-y-stack` |
| Fields in one app form, independent toolbar actions | 8 | 8 | 8 | `gap-2` |
| Closely related view actions, icon to caption, field to hint | 4 | 4 | 4 | `gap-1` |
| Segments sharing a border | 0 | 0 | 0 | `ViewSwitch` owns the seam |
| Toolbar padding, horizontal × vertical | 10 × 8 | 10 × 8 | 10 × 8 | `Toolbar` |
| Workspace creation fields and actions | 12 | 12 | 12 | One form grid, including its footer |
| Public site side inset at 390 / 820 / 1440 | 17 | 34 | 54 | `--lk-pad` |
| Public editorial section padding at those widths | 32 | 37 | 64 | `--lk-section-pad` |

- **Phone.** Stack independent actions when their labels no longer fit. Keep the primary action
  last and full width in a stacked form. Move secondary tools into the existing menu. A canvas
  can reach the edge if its controls and the return path stay visible.
- **Tablet.** Keep one column until both panels fit their content. Allow the toolbar to wrap at
  group boundaries. Recheck with the keyboard open and at 50% split width. A scrollable panel
  needs a visible start, reachable final action and a way to scroll without drawing.
- **Wide.** `SectionStack row` starts at `lg`. Keep the same gutter across and down. Limit the
  width of reading and entry columns. Put extra room outside the content or in the canvas.
  Keep adjacent commands together. Use a flexible spacer only between distinct groups.
- **Public pages.** The two fluid values above come from `clamp(17px, 4.1cqw, 54px)` and
  `clamp(32px, 4.5cqw, 64px)`. Use the variables in site.css. The account card uses
  `--entry-pad`. Product controls embedded in a landing page keep their product metrics.
  Public navigation, article layout and print geometry have different roles.
- **One owner per gap.** A parent with a row gap sets the distance. Pass `className='mb-0'`
  to a direct `SectionHeader` there. Its normal-flow margin is for a parent without a gap.
  `design/no-double-header-gap` checks literal grid and column classes. Measure rendered
  distances for conditional classes, wrappers and CSS. Avoid spacer nodes and margin repairs.
- **Empty states.** Collapse empty hints, unmounted actions and unused columns. A live status
  may remain in the DOM with zero height and margin until it has text. Allow errors to wrap.
  Reserve room only for measured content such as an image ratio, loading skeleton or dock.
  Count the shell offset and safe area once. Test zero, one and many items before accepting
  a fixed height, `justify-between` or a growing track. Check the last action at 200% zoom.

### Choosing controls

| Purpose | Existing component | Size and placement |
| --- | --- | --- |
| Commit a page or form | `Button` main, secondary for a peer | `lg` for page actions. Put secondary first and primary last. Match both sizes. |
| Panel or dialog command | `Button` main or secondary | `sm` across the row. Use the existing footer and one primary. |
| Dense table or canvas actions | `Button`, including a popover trigger through `asChild` | `xs` across the row. A canvas view group has a 24 px minimum with a fine pointer. |
| Mutually exclusive modes | `ViewSwitch` | Equal height, shared baseline. Use equal columns for equivalent short labels. Keep independent actions outside the radio group. |
| Filter, state, binary choice | `Chip`, `Pill`, `ToggleSwitch` or `CheckboxCommon` | Chips change a filter. Pills describe state. Use the switch for an immediate preference and a checkbox for selection. |
| Text, number and selection | `InputField`, `TextareaField`, `Select`, `Combobox` | Match the bordered height of peers. Give long values the flexible column. Keep units visible. Use the label rules below. |
| Dismiss or remove | `Close` | Default in the top trailing header slot. Dense size only where its expanded hit area remains clear. Give removal a specific accessible name. |
| Navigation | `Link`, `BackLink`, existing header navigation | One visible route per local task. Retain a unique return path when the header is absent. Reserve inline link styling for links in copy. |
| Wait and completion | `Button` loading or done, shared loader or skeleton | Preserve the control width. Put feedback where the result will appear. Keep focus and prevent a second submit. |

For a live search use `Input` with `inputMode='search'`. Give the field an accessible name
that identifies its scope. Start the placeholder with lowercase “search” and omit the trailing
ellipsis. Add criteria when they help distinguish a code, style number or name. Keep a single
clear action and reserve its full width. Match adjacent filters and toolbar commands to the
same row height as the field, including the clear action. Preserve each screen’s Enter and Escape behavior.

Use `main` for a filled command and `secondary` for its outlined peer. For a selected
command paired with an outlined alternative, preserve the selected state with `aria-pressed`
and a filled treatment. Reserve `simpleReverse` for a flat action on a white surface and
`underlineReverse` for a text action on a dark background. Use the existing link style in copy.
A bordered command without a size uses the panel inset and a minimum height of 32 px with a mouse.
Use xs for dense table and list actions. Its visual label stays small, with a 24 × 24 px
minimum on a fine pointer. On a touch tablet use 44 × 44 px for commands, interactive
chips and clickable tiles. Use the compact rules below for phones and short windows.
Passive pills and labels keep their content height.

For persistent editor bars below 768 px wide or 480 px high, apply
`ui-command-strip` to the row. Use a 32 px minimum for commands,
36 × 36 px for drawing tools with flyouts, 4 px gaps, 4 px inner
padding and square corners. Keep the document controls on one line. Use the
document name, size and chevron as a single file menu trigger.
Keep the current mode, view and history as text commands. Put drawing icons in the
scrollable tool strip and keep display settings visible at the end. Use the existing
popover for additional commands. File holds document details and export, mode
holds editing tools and panels, and view holds size, colorway, Techpack and
mannequin actions. Hide unavailable split view and remove the bottom dock in
this layout. Use the same single-row layout in narrow tablet windows under
960 px with 44 px targets. Truncate long titles inside the trigger and show the
full title in the menu.
At 960 px and above with enough height, retain the dock and 44 px touch targets.
Below 768 px wide or 480 px high, the shared `--menu-row` minimum is 32 px.
Use it for menus, popovers, commands, close buttons, single-line fields, switches
and list options. Match an inline action to its field. Keep 4 px between adjacent
outlined commands. Let long labels and multiline editors grow vertically. Preserve
44 px touch targets for calendar dates, checkboxes and canvas handles.
Leave 8 px between the mobile header and the content.

Use `cad-bottom-panel` only for Patterns tools docked to the canvas. On phones
and short screens use 36 px inputs and selects, 32 px commands and 8 px between
groups. Keep 44 px controls on touch tablets and 32 px controls with a mouse.
Use 4 px between a label and its field. Align paired fields along their lower edge.
Let the actions fill the whole footer. A single button spans the row. Multiple
buttons share it equally, with secondary actions first and the primary action last.
Keep detailed comparisons in the scrollable body. Start resizable panels at
42% of the canvas and let the user expand them. Use the same 8 px grip row and
draggable title area for all these panels. Pin the shared `Close` to the top
right with the same inset as the body. Keep it 32 px square on phones and with
a mouse, 44 px square on touch tablets. Keep controls out of the drag gesture.

In the workspace header, align navigation triggers, the workspace name, search and
links with the existing 36 px Inbox and project actions. Give them a 44 px minimum
on touch. Keep menu rows at least 32 px for a mouse or phone and 44 px for a tablet. Let long
menus scroll inside the available viewport.

Keep the shared target when the pointer changes. Avoid resetting a control’s minimum
height to zero on desktop. Use the same 32 px row for adjacent task filters, field triggers
and search results. Use 44 px on touch tablets outside compact layouts.
Use `ChipRow scroll` for one horizontal row of filters. Let the row scroll before
labels start to overlap. Give a date range and its clear action separate targets.
Keep the selected value in the field while filtering. Only matches belong in the results. Keep the entire remove action inside
its own tile. Use the default `Close` at the top right with `bg-clip-content` to colour
only the glyph background. Check all four corners of the target alongside a neighbouring tile.

Use `BackLink` for both return actions and route links. Keep the arrow and label together
in one action, 32 px high for a mouse and 44 px on touch. Allow long labels to wrap.
Use the archive icon in the tile corner for archiving and `ConfirmationModal` for confirmation.
Reserve the cross for closing a panel or removing a selection.

Use the shared `ui-hit` layout rule. Allow a row to wrap or give a wide table its own scroll
area before reducing a hit area. Keep the table heading and data in the same scroller.

Reserve `Button variant="surface"` for a clickable tile, handle or graphical surface with
its own content layout. Only use `fixedGeometry` for coordinate-bound image and canvas
regions or visually hidden triggers. Keep visible overlay commands independent of the region.
For spacing overrides pass the final utility through `cn`. Keep its spacing theme in sync with
`stack`, `block` and `gutter` so an override replaces the component default.
Pick an explicit size by role for new commands. Check long text and active states at 320 px.

Every peer in a row shares font, case, line height, vertical padding, border and baseline.
Use natural widths with the same horizontal padding for different words. Give short equivalent
commands the same minimum width. Keep icons optically centred. A change of state must not
move the row. Use a single popover trigger element and preserve the component's focus behavior.

On a coarse pointer, aim for a 44 × 44 target including the associated label. Prefer real layout
space. An expanded invisible area must pass hit testing at the edges without stealing a neighbour.
Keep the glyph at its normal size. The pointer rule applies in landscape too. On a fine pointer,
keep dense controls readable and align field and action heights within each row.

Before merging, compare the live kit, the feature and its nearest equivalent. Reuse an existing
viewer, modal shell and loader before adding another rendering path. Check empty, pending,
disabled, error, success, long unbroken text and wrapped translation states. Run
`yarn lint:design`, `node scripts/design-lint-probe.mjs` and, after a build,
`node scripts/workspace-controls-probe.mjs`. Inspect the real screen in both orientations.

For adjacent controls, reserve the entire default `Close` box in the row.
The dense cross expands outside its visible box and can intercept an edit or
reorder command. Keep clear and remove actions outside the trigger they accompany.
Give both actions a keyboard stop. When clear removes itself, return focus to
the field. Test each side of the boundary with a pointer and a touch.
Run `node scripts/adjacent-actions-probe.mjs` after a build.

Use the same `BlockRail` for storefront,
timeline and campaign blocks and `BlockListActions` for nested form arrays.
Keep the drag handle separate from the row that opens the editor. Hide editing
commands in read-only lists. Keep removed blocks restorable until save, including
when their neighbours move.

### Long lists and pickers

- Show an empty state only after a successful read. Use `LoadError` on a failed read.
  For auto-loading grids use `PageEnd` below the last tile. Keep already loaded items visible
  and stop automatic loading on failure. The retry action should request only the failed page.
- Keep the selected item and search text when more results arrive. A local search must let
  people load the next page even when it finds nothing on the pages already loaded.
- Keep the page size in the query key for lists shared between screens. Include the same
  fields in a card and its picker. Reuse `Tile` with `Placeholder` for missing media.
- Keep secondary actions outside a card's link. Respect read-only access and make actions
  visible without hover. Check the first and last card at phone and tablet widths.

### Blocks and headers

`Section` is one logical block: `bgColor`, a `borderColor` outline, 16px `block` padding, and a
10px `stack` between children. `SectionStack` separates sibling blocks with the 24px `gutter`.
`Section` can collapse to one header row; `FoldCaret` is the shared disclosure mark.

`SectionHeader` owns the 2px `textColor` rule. Its `question` clause is optional.
`HeaderNote`, `HeaderCount`, and `HeaderNext` provide quiet header metadata; `HeaderWarnings`
keeps `! N warnings` and its doors in the header rather than the body. A hand-drawn `!` glyph,
`` `! ${n} blocking` `` or a red problem count fails `design/no-hand-header-warnings`.

Inside a block, the rule ladder is fixed:

| Level         | Rule                        | Primitive       |
| ------------- | --------------------------- | --------------- |
| Block title   | 2px `textColor` below       | `SectionHeader` |
| Sub-group     | 1px `borderColor` below     | `GroupLabel`    |
| List row      | 1px `hairline` between rows | `Row`           |
| Closing total | 1px `textColor` above       | `RowTotal`      |

**Between rows, never under the last.** A ruled list ends in air: the last row has no bottom rule —
the block outline or the next non-row closes it. A total draws its ink rule above itself and the row
before it drops its hairline. `Row`/`RowTotal`, `DataTable`/`TotalRow` do this themselves; a
hand-rolled list uses `divide-y divide-hairline` or `last:border-b-0`.

The final ordinary row has no bottom rule. `Row` / `RowTotal` and `DataTable` / `TotalRow`
implement this. Feature-local row helpers follow the same rule but are not primitives.

**Owner bans (06.11.26, labels & packaging review).** _(rules, not linted)_

- In a `GroupLabel` with several commands, put the `ViewSwitch` and adjacent `Chip` actions
  in one `ChipRow` in the lead slot. Keep 4 px between commands. Wrap the row when space
  runs out and keep the switch together. Check the Assembly Order header at 266 px of
  content width, including Fullscreen, Seams and Print.
- **Never two ruled headings in a row.** A `SectionHeader` must not sit straight on a `GroupLabel`
  (PACKAGING → PACK). Drop the sub-group label or put content between them.
- **No floating actions.** An action never hangs alone at the right edge of a header, a rule or
  under a form (`+ PHOTO` on a group rule, `+ NOTE · REMOVE` dangling below fields). It sits beside
  the thing it acts on, inside that thing's frame.
- **No ink-filled rows.** An open or selected list row is never filled with `textColor`. Ink fill
  is for a selected `Chip` and a `main` button only; an open row shows its expanded body and
  `FoldCaret`.
- **Numbers get numeric inputs.** Sizes and `width × height` are numeric inputs with a unit, one per
  dimension — never one free-text field.
- **Empty slots share one surface.** Use `Placeholder` for previews and `<AddDoor shape='tile'>`
  for add tiles, including subtasks, blockers, photos and files. Both use the kit's hatch and label
  plate automatically. Row and inline actions keep their plain background. Keep file slots
  keyboard accessible and preserve their drop targets. Registration and settings share the solid
  square `LogoPicker`.
- In fitting photo strips use the same dimensions for every photo and the `AddDoor` tile.
  Use 64 × 80 px for a mouse and 72 × 96 px for touch. Keep the full `Close` target
  inside the top right of the active tile, clear of its centre and the neighbouring photo.
- **Badges stay inside their tile.** A warning on a tile fits the tile; it never overflows the
  frame.
- **The output is visible.** If a block builds something that gets printed or sent to a factory
  (a label, a sheet), its live preview sits on the block, not behind a modal or an `EDIT` button.
- **Every choice can be undone.** Anything picked (stock item, hanger, box, photo, file, option)
  has a visible way to unpick it in the same place.

### Buttons

Button and menu commands have two permitted forms across the app and public site.
Use UPPERCASE for toolbars, tabs, dialogs and editor commands. Use lowercase for
navigation or a group of inline actions that already uses lowercase. Keep one
case throughout a group, including loading, disabled and confirmation states.
Never use title case or sentence case for a command. Use the existing Button
size or text transform. Keep the underlying accessible name readable.
Preserve the spelling of user content, filenames, units, document titles and codes
when a control displays a value.

Variant and size are independent. Choose one main action in a group. Use secondary for
alternative commands, underline for inline actions, Close for dismissal, Chip for a choice
and Pill for a status. `Button variant='surface'` owns interaction for a tile, marker or
custom-shaped hit area. Its parent owns placement and size. Use the existing command variants
for ordinary actions. Keep related actions together when the available width changes.

- `main` uses a `textColor` fill, `bgColor` text, and a `textColor` frame. It inverts on hover.
- `secondary` is transparent with a `borderColor` frame and `textColor` text. It fills
  `textColor` on hover.
- Disabled `main` and `secondary` buttons become `bgColor` outlines with
  `borderColor` text and frame.
- `xs` and `sm` are 10px uppercase sizes for dense rows and panels. The default is
  `size='default'`: 12px with no padding added by the size. `lg` adds 10px / 16px padding at 12px
  for page actions.

### Pills and Chips

A `Pill` is read-only; a `Chip` is interactive.

- `Pill` has a transparent background and matching border/text tones: `ok` uses `success`, `warn`
  uses `error`, `attention` uses `warning`, `mut` uses `borderColor` / `labelColor`, and `ink` uses
  `textColor`. `gap` is the dashed `mut` treatment for something not present yet.
- `Chip` rests on `bgColor` with a `borderColor` frame and `labelColor` text. Selection fills
  `textColor`; `error` and `attention` use their semantic tokens. `quiet` removes the frame for
  block and group headers.
- A removable `Chip` uses the shared `Close` control. Give the label its own focus stop
  only when it has an action. Keep the 32 px mouse or 44 px touch target inside the frame.
  Long text truncates before the remove control. Enter and Space remove only that item.

### Inputs and Selects

- `Input`, `Select`, `Combobox` and `Textarea` share the field frame. Keep the 1px border,
  3px / 7px padding, 12px type and the same focus and error states. Standalone fields have
  a 32px minimum with a mouse and 44px on touch. Use compact rows only for a dense table or
  inspector with its own interaction area.
- Use `Textarea` for descriptions, translations and notes. It starts at a minimum of 44px,
  keeps three spare lines and scrolls inside the field after 480px. For a compact composer,
  use `spareLines={0}` and a height limit such as `max-h-30` in fittings. Reserve
  `autoGrow={false}` for fixed geometry in cells, canvas objects and annotation strips.
- Language selectors use `ChipRow` and 44px wide `Chip` controls. Reserve room for the check
  so completing a translation keeps the next language under the same pointer position.
- Use `Select native` for option elements, browser form submission and the system picker.
  Use `Select items` for rich options and `Combobox` for searchable lists. Keep multi-row
  selects at their native height. Set only layout constraints at the call site.
- For a labelled dropdown give the trigger an accessible name. Use the same 32px or
  44px field height as the adjacent inputs. Truncate the closed value, keep the full
  option readable in the scrolling list and leave the arrow visible.
- Keep option rows at least 32px tall with a pointer and 44px on touchscreens.
  Compact text uses the same row heights. Use useListboxNavigation in searchable
  lists. After a search, bring the first match into view. Arrow keys move the
  active row while the field keeps focus. Clear the active row on an empty query.
- Preserve selection in field values, comments, descriptions and editable content. Disable
  selection and touch callouts on board headers, drag handles and command buttons only.
- Focus changes the frame to `textColor`. `aria-invalid` changes it to `error`; the primitive owns
  this styling, not the screen or form wrapper.
- Use the floating-surface table above for dropdown frames and shadows.
- **A text field names itself.** Its label is the `placeholder` (plus `aria-label` and `title`),
  never a line above or beside the box, and no rule is drawn between fields: a column of fields is
  `flex flex-col gap-2`. `InputField` and `TextareaField` do this from `label`. Only a field whose
  value alone does not say what it is (number, measure, percent, price, code, date) keeps its label
  outside (`labelOutside`). Selects, toggles and pickers are not text fields and keep theirs.

### Stat Grid

`StatGrid` fills `bgColor` once at the container and divides cells with `borderColor`; cells remain
white. `Stat` is a label / value / sub triple with `success` and `error` as the only tones. Missing
data renders `—`, never `0`.

### Board (kanban / fulfilment lanes)

`Board` is a horizontal row of `BoardColumn` surfaces. A column has a `borderColor` outline and
`bgColor` fill; its header uses `pageBg`. `BoardCard` has a full `borderColor` frame, not only
a bottom rule. `BoardEmpty` is the dashed empty/add door.

### Callout Box

`CalloutBox` uses 10px horizontal and 8px vertical padding. `error` has an `error` frame with
`textColor` body copy; `warning` has `warning` text, frame, and a 5% `warning` wash; `note` has a
`borderColor` frame and `labelColor` text. A persistent problem is a callout, not a toast.

### Tables and compact data

`DataTable` owns scrolling, tabular numbers, right-aligned numeric columns, `borderColor` headers,
and `hairline` body rows. Put `data-align="left"` on both `th` and `td` for a word column.
`TotalRow` closes with a `textColor` rule above; `EmptyCell` renders `—`. The `grid` variant frames
every cell without adding a first-column fill. An absent value in a table cell, `Row` value or
`Stat` value is `<EmptyCell />`; a literal `'—'`, `'-'` or `'n/a'` there fails
`design/no-hand-empty-cell` (print documents keep their own dash).

`BarRow` and `WaterfallRow` use `pageBg` with `textColor`, `success`, or `error` fills. `Stepper`
shows a lifecycle as words and `›`, not as a percentage.

### Repeated and transient surfaces

- `Tiles` / `Tile` are the auto-fill visual picker. Tile corner/menu marks come from
  `TILE_CORNER` and `TILE_QUIET`. Use the same `min` with `loading` for the first page of cards.
  A track can shrink to the container width in a narrow pane.
- Use `Loader` for an unknown wait, including pagination below an existing list. Use `Progress`
  for work in a tile, an upload, or a job. Pass `value` only for measured percentages, and omit it
  for indeterminate work. Both share the same 2px compact track and respect reduced motion.
  Use the 4px default for a standalone percentage. Pass the operation as `Loader label` when the context is unclear.
  The caption and its 2 px track are 4 px apart with an 8 px inset. Do not wrap the loader
  in an extra spacer. For a known row or card shape, keep its dimensions with `SkeletonLine`,
  `SkeletonRows` or `SkeletonBlocks`. Keep empty prompts still.
- Use `Button loading` while a command runs. Keep its label and icon mounted to reserve the width.
  For a receipt, pass `done` in all states so the widest of the action and receipt sets the size.
- `Placeholder` marks empty space with the hatch; its `label` lands on the plate by itself. A
  caller that paints the surface on its own button (`PLACEHOLDER_SURFACE` + `placeholderClass()`)
  wraps its words in `placeholderClass({ part: 'plate' })`. `SkeletonLine`, `SkeletonRows`, and
  `SkeletonBlocks` keep the shape of the result while it loads, in the same hatch.
- `Toolbar` is the bordered control strip; its sticky form uses `pageBg`. `ViewSwitch` is the
  exclusive view selector.
- `Accordion` is a bordered `bgColor` surface with a white header and `FoldCaret`.

### Navigation and shell

`SideRail` is a 150px bordered `bgColor` rail by default. `SideRailItem` supports selected, count,
badge, and completion states. `HeaderNext` and feature rails use `›` for the next door. The tech
card's sticky responsive rail and the desktop/mobile top navigation are feature or shell
compositions outside `src/ui`.

The shell `SnackBar` is also outside the primitive catalog. It is one inverted `textColor` column
with internal rules, not a stack of separately framed cards.

### Range inputs

Use Input with type range. Keep the native keyboard and drag behavior. Use a square 14 px
thumb and a 2 px track with a 32 px minimum target, 44 px on touch. For a vertical slider,
apply that minimum to the width. Use text-bgColor for contrast on a dark panel. Hue inputs
carry data-colour-hue and keep the spectrum behind the thumb. Tick labels align with the
thumb center using half of --range-thumb-size. Keep slider styles in one place in global.css.

### Zoom

Use the shared ZoomControls in Whiteboards, the PDF reader, the media viewer,
seam selection and pattern import. Keep minus on the left and plus on the right,
with a 4 px gap and 32 px square targets on desktop, 44 px on touch. Keep the
group together as the toolbar wraps. Put the optional percent between them.
Keep fit and reset view beside the group. Use ViewerAction on the dark stage.

### Pattern workspace

Leave 8 px between the site navigation and the editor on all screens. The canvas
uses the rest of the viewport down to the dock. Keep the document bar in one row.
Use compact controls in windows narrower than
960 px or shorter than 480 px. On desktop keep the document menu and the mirrored
Undo and Redo glyphs together on the left. Center the two editing modes whenever space
permits. Shift them only as far as the panel controls require. Underline the
active mode and use pageBg for open panels. Keep panel toggles and export on the
right. Use PATTERN and FINISHING with matching uppercase panel commands.
Preserve the sheet scale and position when changing modes. Anchor selected piece
commands to the center of the whole toolbar and size the menu to its longest entry.
Keep MANNEQUIN with the 3D playback controls. Use trailing chevrons for menus. Keep
4 px within groups, 12 px on each side of a divider,
8 px at the outer edges and 4 px above and below the controls. Use 32 px commands
with a mouse and 44 px on touch. Only the title truncates.

Use square icon buttons for canvas tools. Provide names via aria-label and show them on
hover and keyboard focus. Keep text in opened panels and menus. Use a single
horizontally scrollable row at all widths, with the display menu fixed at the end.
Keep the tool row locked vertically, including during a press. Allow horizontal
panning and pinch zoom. The wheel scrolls the tools only when they overflow. Use the same vertical divider
for the side panels, 2D and 3D views, and docked Tech Pack. Reserve a 44 px touch
target around its grip. Dragging 40 px past the minimum and releasing closes the
panel. Cancelling restores the starting size. Keep separate widths for Summary
and Assembly Order and restore them when reopened.

Use the shared `data-cad-resize` grip for the pattern canvas, the pieces shelf
and the step dock in fullscreen assembly. Centre the straight 32 × 2 px grip on both axes. Rotate it for side
panels. Darken it on hover and increase its thickness to 3 px during a drag or
keyboard focus. For bottom sheets the title also accepts a drag, except on
interactive controls. Use the existing `CanvasBottomPanel` header and its trailing
`Close`. Pass a `back` action for a nested check. Keep the 8 px phone inset
and 12 px tablet and desktop inset clear of the title. Long size names wrap
inside the remaining width. Keep the grip visible when the panel scrolls.
Use the release position for the final size. A cancelled drag, loss of pointer
capture or Escape during a drag restores the previous size without closing the panel.
Opening a bottom panel hides the workspace view controls
and releases their height. Keep the device safe area. Restore the controls on close.
Match the height of number fields, selects and comboboxes in the bottom panels.
Use the panel field size of 32 px with a mouse, 44 px on touch and 36 px in windows
below 768 px wide or 480 px high. The compact command size applies to actions only.
Keep a seam detail header to back, centred name and close. Put tolerance on the
list and FIT SEAM below the readings. Show measurements directly without nested
help menus. Only show the adjacent list when it has its own scrolling area.
Keep the piece and line selectors visible in Graded lengths. Separate adjacent
measurement values by at least 8 px and keep each number on one line.

At the fitted scale, leave the 2D sheet clear of measurement and callout markers,
their paths, edge lengths and seam differences. Show these details from 1.65×
when enabled. Use a 20 px square for a single character in 2D and 3D. Widen it
for longer codes. Reserve the full 32 px mouse or 44 px touch target for hit testing.
Check collisions across all pieces. Keep labels attached to the piece when zooming or panning.
Dim marks and measurement lines with their owning piece. Use 1 px lines for
measurements in 2D and 3D, 1.75 px for a selected route and 1.5 px for drafts.
Preserve the 12 px transparent route hit area.
On compact screens, place colour and size in the view menu.

Use the shared ToolHelp for inline explanations. Put the command, help action and shortcut
in that order, with a 4 px gap. Size the column from the actual control. Leave 32 px for
a mouse or 44 px on touch, then show the 20 px keycap. Preserve the command name.

### Library colour menu

Use square swatches in the shared item menu for files, folders and bulk selections.
Place the clear action first, followed by the seven colours in storage order. Use an
eight-column grid with a 4 px gap and 32 px rows for a mouse. On touch use four
columns and two 44 px rows even in landscape. Keep the whole palette in view.
Use the same pressed outline for the clear action and the colours. Keep small round
metadata dots beside file names. Use Chip with onRemove for tags.

### Whiteboard editor

Use the application controls in Whiteboards. Keep toolbars white, square and flat on pageBg,
with a borderColor frame. Give menus a textColor frame. Group controls with a 4 px gap and
4 px bar inset. Center the properties bar on the selection, with 8 px of clearance
at the viewport edges. Omit the bar when the selection has no editable properties.

Frame the main tool dock in textColor, with 6 px horizontal padding and gaps.
Use 36 px for ordinary dock tools and 44 px on touch tablets. Wrap at narrow widths.
Let the marker and sticky stack rise above the dock, with hit areas covering the
entire visible tool. Use a black fill for selected icons and underline the selected
marker or sticky. A second press on either folds its palette while keeping the tool
active. Tapping existing ink selects it. Dragging across ink draws a new stroke.
Use Glyph and the UI icon set for common commands like table, photo, folder, link
and code. Keep previews of shapes, line types and strokes tied to the
drawing model. Use the shared Tooltip, Close and Input. Use GenericPopover with anchorToToolbar and noTail
for panels above a wrapped toolbar. A panel without a tail stays within the 8 px
viewport inset even when resizing or scrolling the toolbar moves its trigger out of view. Keep document colours in artwork, previews and
swatches. Selection guides use highlightColor. The editor follows the same design checks
as the rest of the app. Keep square corners in normal, selected and pressed
states, including the add button and palette triggers. Preserve legacy shapes on existing boards.

Show Delete in the properties bar for an editable selection with a mouse, pen or touch.
Keep locked items and read-only documents protected. A hold highlights the action and
still allows dragging. In a selected sticky, move the author into its top strip.
Keep filled shapes borderless by default. Start text at the top left of the usable
area inside each silhouette. Use Text alignment for both axes.

On touchscreens below 84rem, keep the separate zoom and history bar above
the dock. Leave at least 8 px between them so a tap on More cannot undo an edit.
In read-only mode show only Select and Hand in the dock. Set command labels
in uppercase. Preserve the case of document content, hints and shortcuts.
Keep the active search result visible when navigating with arrow keys.
Wheel and touch scrolling inside a command list must leave the camera still.

Use BoardMenu for commands on the canvas, selection and table. Keep an 8 px
viewport inset. In narrow or short windows and on touchscreens, show one
level at a time with a Back row. Scroll within the list. Keep the parent
command focused on return. Pressing a trigger again closes its menu.
Dismissing a tool panel on the canvas must leave the document unchanged.

## 6. Print documents

Print documents are a separate physical surface. The exact scope is the `lint:print` list in
`package.json`:

- `src/components/managers/print`
- `src/components/managers/tech-card/components/tech-pack-document.tsx`
- `src/components/managers/tech-card/print-page.tsx`
- `src/components/managers/production-runs/components/run-pack-document.tsx`
- `src/components/managers/production-runs/print-page.tsx`

These paths may use local hex colours and px sizes for paper geometry, callouts, swatches, and
preview treatment. No other path inherits that exemption. Under print media, the page becomes
`bgColor` and `hairline` is promoted to `borderColor` so rules survive on paper.

## 7. Enforcement

`yarn lint:design` is a ratchet: existing debt may remain at its baseline, but new design
violations fail. Fix the feature or change the token, this document, and the live UI kit together
with the owner's approval.

- Import primitives only from `ui`; do not deep-import their files.
- Do not add a primitive or a file under `src/ui` without owner approval and `[primitive-ok]`.
- Do not hand-roll blocks, type sizes, tracking, colour, radius, shadow, or cross-layer z-index.
- No frame around a focused control: no `focus-visible:outline-*` and no `focus:ring-*`, in any
  colour (owner, 20.12.26: «она нигде не нужна она всегда только портит»). A field shows focus by
  its own frame turning `textColor`; a row or door reached from the keyboard may take its hover
  look. `global.css` clears the browser's ring and `design/no-focus-ring` keeps the classes out.
- Keep a reduced-motion equivalent when changing an interaction.
