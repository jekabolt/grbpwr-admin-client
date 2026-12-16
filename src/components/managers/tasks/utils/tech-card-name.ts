import { adminService } from 'api/api';

// Имя техкарты для подписей, где у записи своего имени нет (образец, партия): владелец
// узнаёт вещь по артикулу и имени, а не по номеру записи. Один запрос на карту за сессию —
// пикер образцов спрашивает сразу десятки, и почти все они про одни и те же карты.
const cache = new Map<number, Promise<string>>();

export function techCardName(id: number | undefined): Promise<string> {
  if (!id) return Promise.resolve('');
  let p = cache.get(id);
  if (!p) {
    p = adminService
      .GetTechCard({
        id,
        vatCountryCode: undefined,
        clothFormSizeId: undefined,
        clothFormModelId: undefined,
      })
      .then((r) => {
        const h = r?.techCard?.techCard;
        return [h?.styleNumber, h?.name].filter(Boolean).join(' · ');
      })
      .catch(() => {
        cache.delete(id);
        return '';
      });
    cache.set(id, p);
  }
  return p;
}
