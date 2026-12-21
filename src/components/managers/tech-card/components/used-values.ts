import { adminService } from 'api/api';
import type { UsedValue, UsedValueGroup } from 'api/proto-http/admin';
import type { ComboboxGroup } from 'ui';

/**
 * «УЖЕ ВВОДИЛИ» — чистая половина. Слова цвета свободные: словаря у них нет, а есть счёт того, что
 * люди уже писали. Порядок строк — серверный, как пришёл; набранное новое слово стоит последним
 * и только когда точного совпадения нет.
 */

export const COLOURWAY_COLOUR: UsedValueGroup = 'USED_VALUE_GROUP_COLORWAY_COLOUR';
export const MATERIAL_COLOUR: UsedValueGroup = 'USED_VALUE_GROUP_MATERIAL_COLOUR';

export const USED_VALUE_MAX = 64;

/** Слово, каким его хранит сервер: без внешних пробелов, внутренние схлопнуты. */
export function cleanUsedValue(s?: string): string {
  return (s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** Ключ сравнения: регистр и пробелы — не часть слова. */
export function usedValueKey(s?: string): string {
  return cleanUsedValue(s).toLowerCase();
}

export function usedValueGroups(
  values: readonly UsedValue[],
  query: string,
  max = USED_VALUE_MAX,
): ComboboxGroup[] {
  const used = values.filter((v) => !!v.value);
  const fresh = cleanUsedValue(query).slice(0, max).trim();
  const key = usedValueKey(fresh);
  const same = !!key && used.some((v) => (v.key || usedValueKey(v.value)) === key);
  const groups: ComboboxGroup[] = [];
  if (used.length > 0) {
    groups.push({
      key: 'used',
      label: 'used',
      options: used.map((v) => ({
        value: v.value ?? '',
        label: `${v.value} · ${v.count ?? 0}`,
      })),
    });
  }
  if (fresh && !same && !used.some((v) => v.value === fresh)) {
    groups.push({ key: 'new', label: 'new', options: [{ value: fresh, label: fresh }] });
  }
  return groups;
}

export const usedValuesKey = (group: UsedValueGroup, query: string) =>
  ['used-values', group, query] as const;

/** Нет права читать записи группы — это «подсказок нет», а не ошибка экрана. */
export async function listUsedValues(group: UsedValueGroup, query: string): Promise<UsedValue[]> {
  try {
    const res = await adminService.ListUsedValues({
      group,
      query: query || undefined,
      limit: undefined,
    });
    return res.values ?? [];
  } catch {
    return [];
  }
}

/** Сколько мест носит это написание. 0 — нигде (или спросить не дали). */
export async function usedValueCount(group: UsedValueGroup, value: string): Promise<number> {
  const key = usedValueKey(value);
  if (!key) return 0;
  const values = await listUsedValues(group, cleanUsedValue(value));
  const hit = values.find((v) => (v.key || usedValueKey(v.value)) === key);
  return hit?.count ?? 0;
}

export type RenameAsk = { from: string; to: string; count: number };

/**
 * Спросить ли «только здесь / везде»: имя сменилось, и старое написание стоит где-то ещё.
 * Смена одного регистра — тоже смена: «везде» чинит написание у остальных.
 */
export async function renameAsk(
  group: UsedValueGroup,
  from: string | undefined,
  to: string | undefined,
): Promise<RenameAsk | null> {
  const was = cleanUsedValue(from);
  const now = cleanUsedValue(to);
  if (!was || !now || was === now) return null;
  const count = await usedValueCount(group, was);
  return count > 1 ? { from: was, to: now, count } : null;
}
