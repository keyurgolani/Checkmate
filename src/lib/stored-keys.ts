/**
 * Provider keys never belong in a page, a cookie or an API answer. Earlier
 * versions stored them inside `preferences`, so every place that hands
 * preferences on passes them through here.
 */
import type { LLMSettings, WebResearchSettings } from './pocketbase-types';

type KeyHolder = LLMSettings | WebResearchSettings;

function hideKey<T extends KeyHolder>(holder: T): T {
  const hasApiKey = Boolean(holder.hasApiKey || holder.apiKey);
  return { ...holder, apiKey: null, hasApiKey };
}

export function hideLLMKeys(settings: LLMSettings): LLMSettings {
  const hidden = hideKey(settings);
  return settings.webResearch ? { ...hidden, webResearch: hideKey(settings.webResearch) } : hidden;
}

export function hidePreferenceKeys<T>(preferences: T): T {
  const llmSettings = (preferences as { llmSettings?: LLMSettings } | null | undefined)?.llmSettings;
  return llmSettings ? { ...preferences, llmSettings: hideLLMKeys(llmSettings) } : preferences;
}
