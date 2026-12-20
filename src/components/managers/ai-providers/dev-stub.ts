import type {
  AiProviderInfo,
  AiPurposeInfo,
  GetAiProvidersConfigResponse,
  GetAiSpendReportResponse,
} from 'api/proto-http/admin';

// Dev-only answers for the AI providers panel under `VITE_AUTH_STUB` (reached through the console
// stub, the console being the panel's only host). No key exists here: every provider is "not set",
// the switches only flip in memory.

const provider = (key: string, capabilities: string[], enabled: boolean): AiProviderInfo => ({
  key,
  label: key,
  enabled,
  capabilities,
  keySource: '',
  keyLast4: '',
  keyUpdatedBy: '',
  keyUpdatedAt: undefined,
  adminKeySupported: false,
  adminKeySource: '',
  adminKeyLast4: '',
  breaker: 'closed',
  faultCode: '',
  note: '',
  models: [],
});

let providers: AiProviderInfo[] = [
  provider('openrouter', ['chat', 'image'], true),
  provider('apibost', ['chat', 'image'], true),
  provider('fal', ['image', '3d'], true),
  provider('runblob', ['image', '3d'], true),
  provider('openai', ['chat'], false),
  provider('anthropic', ['chat'], false),
  provider('google', ['chat'], false),
];

const purpose = (key: string, label: string, group: string, capability: string): AiPurposeInfo => ({
  key,
  label,
  hint: '',
  group,
  capability,
  primary: { providerKey: '', model: '', effectiveModel: '' },
  fallback: undefined,
});

const purposes: AiPurposeInfo[] = [
  purpose('translate', 'translate', 'text', 'chat'),
  purpose('design.image', 'design image', 'image', 'image'),
];

let version = 1;

function config(): GetAiProvidersConfigResponse {
  return {
    providers,
    purposes,
    defaultChatProviderKey: 'openrouter',
    defaultImageProviderKey: 'fal',
    configVersion: version,
    masterKeyPresent: true,
    timezone: 'UTC',
    priceVersion: 'stub',
    designGenerationEnabled: true,
  };
}

export function aiStubAnswer(method: string, body: string | null): unknown {
  const req = (body ? JSON.parse(body) : {}) as Record<string, unknown>;
  switch (method) {
    case 'GetAiProvidersConfig':
      return config();
    case 'UpdateAiProvider':
      providers = providers.map((p) =>
        p.key === req.providerKey ? { ...p, enabled: Boolean(req.enabled) } : p,
      );
      version += 1;
      return { config: config() };
    case 'GetAiSpendReport': {
      const report: GetAiSpendReportResponse = {
        fromDay: String(req.fromDay ?? ''),
        toDay: String(req.toDay ?? ''),
        timezone: 'UTC',
        totalUsd: { value: '0' },
        calls: 0,
        failed: 0,
        unpriced: 0,
        byProvider: [],
        byActor: [],
      };
      return report;
    }
    default:
      return undefined;
  }
}
