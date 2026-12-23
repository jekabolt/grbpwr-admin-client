import {
  brandPayload,
  brandProblems,
  brandRefusalFields,
  emptyBrand,
} from 'lib/workspace/brand-fields';
import { useState } from 'react';

/** Follow the workspace name until the brand is edited, including an explicit clear. */
export function useBrandDraft(team: string) {
  const [override, setOverride] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const name = override ?? team.trim();
  const draft = emptyBrand(name);

  return {
    name,
    invalid,
    set: (value: string) => {
      setOverride(value);
      setInvalid(false);
    },
    check: () => {
      const bad = brandProblems(draft).includes('brandName');
      setInvalid(bad);
      return !bad;
    },
    refused: (message: string) => {
      const bad = brandRefusalFields(message, draft).includes('brandName');
      setInvalid(bad);
      return bad;
    },
    payload: () => brandPayload(draft),
  };
}
