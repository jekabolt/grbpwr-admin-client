import { useQuery } from '@tanstack/react-query';
import { type ScrubMonth } from 'ui';
import { getLibraryFacets } from '../api/library';
import {
  fileTypeFromPb,
  type LibraryFileTypeKey,
  type LibraryFilter,
  type LibraryKind,
} from '../api/types';
import type { UploaderCount } from '../browser/uploaders';
import { libraryKeys } from './keys';

export type LibraryFacets = {
  /** Same filter, newest first: the scrubber's index (`useMonthIndex` / `buildMonthIndex`). */
  months: ScrubMonth[];
  /** Count per kind under the filter minus `kinds`. Missing kind = 0. */
  kinds: Partial<Record<LibraryKind, number>>;
  /**
   * Count per file type under the filter minus `types`. Missing type = 0; a server without the
   * facet (before the file-type deploy) sends none, so every type reads 0 and the window hides it.
   */
  types: Partial<Record<LibraryFileTypeKey, number>>;
  /** Under the filter minus `usage`. */
  used: number;
  free: number;
  /** Under the filter minus `access`: files without a public twin, and media rows. */
  private: number;
  public: number;
  /** Under the filter minus `ratios`, media only. `ratio` is a server key (`4:5`) or `other`. */
  ratios: { ratio: string; count: number }[];
  total: number;
  /**
   * Everyone with a row under the filter minus `uploadedById`, most rows first. Empty from a
   * server without the facet: «uploaded by» then falls back to the listed rows.
   */
  uploaders: UploaderCount[];
};

export function useLibraryFacets(filter: LibraryFilter, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: libraryKeys.facets(filter),
    queryFn: async (): Promise<LibraryFacets> => {
      const res = await getLibraryFacets(filter);
      const kinds: Partial<Record<LibraryKind, number>> = {};
      for (const k of res.kinds ?? []) {
        if (k.kind) kinds[k.kind] = (kinds[k.kind] ?? 0) + (k.count ?? 0);
      }
      const types: Partial<Record<LibraryFileTypeKey, number>> = {};
      for (const t of res.types ?? []) {
        const key = fileTypeFromPb(t.type);
        if (key) types[key] = (types[key] ?? 0) + (t.count ?? 0);
      }
      return {
        months: (res.months ?? [])
          .map((m) => ({ year: m.year ?? 0, month: m.month ?? 0, count: m.count ?? 0 }))
          .filter((m) => m.year > 0 && m.month > 0),
        kinds,
        types,
        used: res.used ?? 0,
        free: res.free ?? 0,
        private: res.accessPrivate ?? 0,
        public: res.accessPublic ?? 0,
        ratios: (res.ratios ?? [])
          .map((r) => ({ ratio: r.ratio ?? '', count: r.count ?? 0 }))
          .filter((r) => !!r.ratio),
        total: res.total ?? 0,
        uploaders: (res.uploaders ?? [])
          .map((u) => ({ id: u.adminId ?? 0, username: u.username ?? '', count: u.count ?? 0 }))
          .filter((u) => u.id > 0),
      };
    },
    enabled: opts?.enabled ?? true,
    staleTime: 60 * 1000,
  });
}
