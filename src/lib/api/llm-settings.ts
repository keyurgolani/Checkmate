/**
 * The AI settings a request may use. They come from the verified account, not
 * from the request, so a saved key only goes where its owner saved it for.
 */
import { createSuperuserClient } from '@/lib/pocketbase';
import type { LLMSettings, User } from '@/lib/pocketbase-types';
import { resolveLLMSettings } from '@/lib/services/provider-keys';

const NOT_CONFIGURED: LLMSettings = { provider: null, apiKey: null, selectedModel: null };

export async function getSavedLLMSettings(user: User): Promise<LLMSettings> {
  const settings = user.preferences?.llmSettings;
  if (!settings) return NOT_CONFIGURED;
  if (!settings.hasApiKey && !settings.webResearch?.hasApiKey) return settings;
  return resolveLLMSettings(await createSuperuserClient(), user.id, settings);
}

/**
 * Settings from the settings form, before they are saved: used to list models.
 * A typed key is used as is. Without one, the saved key is used if it was
 * saved for the same provider and address.
 */
export async function getDraftLLMSettings(user: User, draft: Partial<LLMSettings>): Promise<LLMSettings> {
  const settings: LLMSettings = {
    provider: draft.provider ?? null,
    apiKey: draft.apiKey || null,
    baseUrl: draft.baseUrl ?? null,
    selectedModel: draft.selectedModel ?? null,
    selfHosted: draft.selfHosted,
  };
  if (settings.provider === 'ollama') return { ...settings, apiKey: null };
  if (settings.apiKey || !user.preferences?.llmSettings?.hasApiKey) return settings;
  return resolveLLMSettings(await createSuperuserClient(), user.id, settings);
}
