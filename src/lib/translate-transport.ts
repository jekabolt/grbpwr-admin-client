import { adminService } from 'api/api';
import { blockedRequest, requestHeaders } from 'api/session';
import type { TranslateContext, TranslateFieldsResponse } from 'api/proto-http/admin';

// The one way to the translation model. `VITE_TRANSLATE_RPC` unset → the legacy `/api/translate`
// (Vercel function / Vite dev middleware) with the session token. '1' → the backend RPC
// `AdminService.TranslateFields` (POST /api/admin/ai/translate), whose answer sits one level
// deeper (`translations[code].fields`); it is mapped back to the legacy shape here, so callers see
// `{ [code]: { [field]: text } }` either way.

export type TranslateBody = {
  source: { langName: string; fields: Record<string, string> };
  targets: Array<{ code: string; langName: string }>;
  constraints: Record<string, { maxLength: number }>;
  /** Tech pack sheet: factory vocabulary, not shop copy. */
  context?: 'techpack';
};

/** The legacy `context` → the RPC enum; none = shop copy (the field is left out). */
export function rpcTranslateContext(
  context: TranslateBody['context'],
): TranslateContext | undefined {
  return context === 'techpack' ? 'TRANSLATE_CONTEXT_TECHPACK' : undefined;
}

/** Translations by target code, then by field name. */
export type TranslationsByCode = Record<string, Record<string, string>>;

/** Read per call (tests stub it). */
export function translateViaRpc(): boolean {
  return import.meta.env.VITE_TRANSLATE_RPC === '1';
}

/** `{translations:{code:{fields:{…}}}}` → `{code:{…}}`; a language without fields is dropped. */
export function translationsFromRpc(res: TranslateFieldsResponse | undefined): TranslationsByCode {
  const out: TranslationsByCode = {};
  for (const [code, entry] of Object.entries(res?.translations ?? {})) {
    const fields = entry?.fields;
    if (fields && typeof fields === 'object') out[code] = fields;
  }
  return out;
}

/**
 * Sends one translate request. `failMessage(status)` is the caller's legacy error text for an HTTP
 * failure without an `error` field; the RPC path throws the backend's own message.
 */
export async function requestTranslations(
  body: TranslateBody,
  failMessage: (status: number) => string,
): Promise<TranslationsByCode> {
  if (translateViaRpc()) {
    const res = await adminService.TranslateFields({
      source: body.source,
      targets: body.targets,
      constraints: body.constraints,
      context: rpcTranslateContext(body.context),
    });
    return translationsFromRpc(res);
  }

  // The Vercel function spends our OpenRouter key only for a signed-in admin: it checks this token.
  const headers = requestHeaders();
  if (!headers) return blockedRequest;
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    translations?: TranslationsByCode;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || failMessage(res.status));
  return data.translations || {};
}
