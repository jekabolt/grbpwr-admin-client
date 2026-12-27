import {
  common_GenderEnum,
  common_OrderFactor,
  common_SortFactor,
  GetColorwaysPagedRequest,
} from 'api/proto-http/admin';

import { GENDER_MAP, ORDER_MAP, SORT_MAP_URL } from 'constants/constants';
import { DEFAULT_PRODUCT_LIMIT } from 'constants/filter';
import { ROUTES } from 'constants/routes';

export function buildCatalogSearch(
  searchParams: URLSearchParams,
  updates: { topCategory?: string; subCategory?: string; gender?: string },
): string {
  const params = new URLSearchParams(searchParams);
  if (updates.topCategory !== undefined) {
    if (updates.topCategory) params.set('topCategory', updates.topCategory);
    else params.delete('topCategory');
  }
  if (updates.subCategory !== undefined) {
    if (updates.subCategory) params.set('subCategory', updates.subCategory);
    else params.delete('subCategory');
  }
  if (updates.gender !== undefined) {
    if (updates.gender) params.set('gender', updates.gender);
    else params.delete('gender');
  }
  const q = params.toString();
  return q ? `${ROUTES.product}?${q}` : ROUTES.product;
}

const DEFAULT_SORT: common_SortFactor = 'SORT_FACTOR_CREATED_AT';
const DEFAULT_ORDER: common_OrderFactor = 'ORDER_FACTOR_DESC';

function normalizeSort(sort?: string | null): common_SortFactor {
  if (!sort) return DEFAULT_SORT;
  if (SORT_MAP_URL[sort]) return SORT_MAP_URL[sort];
  if (sort.startsWith('SORT_FACTOR_') && sort !== 'SORT_FACTOR_UNKNOWN')
    return sort as common_SortFactor;
  return DEFAULT_SORT;
}

function normalizeOrder(order?: string | null): common_OrderFactor {
  if (!order) return DEFAULT_ORDER;
  if (ORDER_MAP[order]) return ORDER_MAP[order];
  if (order.startsWith('ORDER_FACTOR_') && order !== 'ORDER_FACTOR_UNKNOWN')
    return order as common_OrderFactor;
  return DEFAULT_ORDER;
}

function isGenderFilter(gender?: string | null): gender is common_GenderEnum {
  return !!(
    gender &&
    gender.startsWith('GENDER_ENUM_') &&
    gender !== 'GENDER_ENUM_UNKNOWN' &&
    gender !== 'all'
  );
}

export function getProductPagedParans({
  sort,
  order,
  topCategory,
  subCategory,
  type,
  gender,
  sizes,
  tag,
  color,
  from,
  to,
  sale,
  preorder,
  status,
  hidden,
  archived,
  collections,
  currency,
  seasons,
}: {
  sort?: string | null;
  order?: string | null;
  topCategory?: string | null;
  subCategory?: string | null;
  type?: string | null;
  gender?: string | null;
  sizes?: string | null;
  sale?: string | null;
  tag?: string | null;
  color?: string | null;
  from?: string | null;
  to?: string | null;
  preorder?: string | null;
  status?: string | null;
  hidden?: string | null;
  archived?: string | null;
  collections?: string[];
  currency?: string | null;
  seasons?: string | null;
}): Pick<
  GetColorwaysPagedRequest,
  'sortFactors' | 'orderFactor' | 'filterConditions' | 'statuses'
> {
  const sortFactor = normalizeSort(sort);
  const orderFactor = normalizeOrder(order);
  const genderEnum =
    gender && GENDER_MAP[gender.toLowerCase()] ? GENDER_MAP[gender.toLowerCase()] : gender;
  return {
    sortFactors: [sortFactor],
    orderFactor,
    filterConditions: {
      from: from ? from : undefined, //done
      to: to ? to : undefined, //done
      gender: isGenderFilter(genderEnum) ? [genderEnum] : undefined,
      // R1/R9: catalog filters by dictionary color_code(s) now, not free-text color.
      colorCodes: color && color !== 'all' ? [color] : undefined,
      topCategoryIds: topCategory ? topCategory.split(',').map((id) => parseInt(id)) : undefined, //done
      excludeTopCategoryIds: undefined,
      subCategoryIds: subCategory ? subCategory.split(',').map((id) => parseInt(id)) : undefined, //done
      typeIds: type ? type.split(',').map((id) => parseInt(id)) : undefined, //done
      sizesIds: sizes ? sizes.split(',').map((id) => parseInt(id)) : undefined, //done
      byTag: tag ? tag : undefined,
      preorder: preorder ? preorder === 'true' : undefined,
      onSale: sale ? sale === 'true' : undefined,
      collections: collections?.length ? collections : undefined,
      currency: currency ? currency : undefined,
      seasons: undefined,
      // storefront-only tier-gated filter; unused in admin catalog.
      exclusive: undefined,
    },
    // R6/§14.6: show_hidden is replaced by an explicit lifecycle-status filter. The `status` filter
    // (all/active/hidden/archived) is the source of truth; the legacy `hidden`/`archived` params are
    // still honoured as a fallback so old links keep working. 'all' MUST send the full status set
    // explicitly — an empty/undefined `statuses` is NOT treated as "everything" by the backend, it
    // falls back to ACTIVE only (the bug this fixes: the "all" filter returned only active).
    statuses:
      status === 'active'
        ? ['COLORWAY_LIFECYCLE_STATUS_ACTIVE']
        : status === 'hidden'
          ? ['COLORWAY_LIFECYCLE_STATUS_HIDDEN']
          : status === 'archived'
            ? ['COLORWAY_LIFECYCLE_STATUS_ARCHIVED']
            : archived === 'true'
              ? ['COLORWAY_LIFECYCLE_STATUS_ARCHIVED']
              : hidden === 'false'
                ? ['COLORWAY_LIFECYCLE_STATUS_ACTIVE']
                : [
                    'COLORWAY_LIFECYCLE_STATUS_DRAFT',
                    'COLORWAY_LIFECYCLE_STATUS_ACTIVE',
                    'COLORWAY_LIFECYCLE_STATUS_HIDDEN',
                    'COLORWAY_LIFECYCLE_STATUS_ARCHIVED',
                  ],
  };
}

// Collection names can contain commas. Keep reading the former CSV URLs.
export function filterValues(params: URLSearchParams, key: 'collection' | 'size') {
  if (key === 'collection' && params.has('collection[]')) return params.getAll('collection[]');
  return (params.get(key) || params.get(key + 's') || '').split(',').filter(Boolean);
}

// All pages of a filtered list must address the same catalogue.
export function catalogQuery(search: URLSearchParams, baseCurrency: string) {
  const params = Object.fromEntries(search);
  return {
    limit: Math.max(1, parseInt(params.limit, 10) || DEFAULT_PRODUCT_LIMIT),
    ...getProductPagedParans({
      ...params,
      sizes: filterValues(search, 'size').join(','),
      collections: filterValues(search, 'collection'),
      currency: params.currency || baseCurrency,
    }),
  };
}
