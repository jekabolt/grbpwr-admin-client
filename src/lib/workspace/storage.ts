import { isWorkspaceSlug } from 'constants/routes';
import { currentHost, type HostInfo } from 'lib/host';

// The page's workspace is fixed at boot. Keep single-tenant origins byte-compatible.
export function workspaceScope(host: HostInfo = currentHost()): string {
  switch (host.kind) {
    case 'legacy':
      return '';
    case 'root':
    case 'console':
      return `${host.kind}.`;
    case 'team':
      if (!isWorkspaceSlug(host.slug)) throw new Error('invalid workspace scope');
      return `ws.${host.slug}.`;
  }
}

export function wsKey(key: string): string {
  return workspaceScope() + key;
}

export function workspaceDbName(name: string): string {
  return wsKey(name);
}

// Keep the caller's existing quota/error path: some editors have to distinguish
// a successful write from a draft held in memory only. Access storage lazily.
function scopedStorage(area: 'localStorage' | 'sessionStorage') {
  function storage() {
    return globalThis.window?.[area] ?? globalThis[area];
  }
  return {
    getItem(key: string) {
      return storage().getItem(wsKey(key));
    },
    setItem(key: string, value: string) {
      storage().setItem(wsKey(key), value);
    },
    removeItem(key: string) {
      storage().removeItem(wsKey(key));
    },
    keys(prefix: string): string[] {
      const store = storage();
      const scope = workspaceScope();
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key?.startsWith(scope + prefix)) keys.push(key.slice(scope.length));
      }
      return keys;
    },
  };
}

export const wsLocal = scopedStorage('localStorage');
export const wsSession = scopedStorage('sessionStorage');

// All presentation preferences follow their workspace too.
export const GLOBAL_PREFERENCES: Readonly<Record<string, string>> = {};

export function openWorkspaceDb(name: string, version: number) {
  return indexedDB.open(workspaceDbName(name), version);
}
