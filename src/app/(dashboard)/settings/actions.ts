"use server";

import { revalidatePath } from "next/cache";
import { getServerAuth, getVerifiedServerAuth, toAuthCookieData } from "@/lib/server-auth";
import { setAuthCookie } from "@/lib/auth-cookies";
import { createSuperuserClient } from "@/lib/pocketbase";
import type { LLMSettings } from "@/lib/pocketbase-types";
import { SecretConfigError } from "@/lib/server-secrets";
import { saveProviderKeys } from "@/lib/services/provider-keys";

interface UpdateProfileInput {
  displayName: string;
}

interface UpdateLLMSettingsInput {
  llmSettings: LLMSettings;
}

interface SettingsActionResult {
  success: boolean;
  error?: string;
}

export async function updateDisplayName(input: UpdateProfileInput): Promise<SettingsActionResult> {
  const { isAuthenticated, pb, user } = await getServerAuth();
  
  if (!isAuthenticated || !user) {
    return { success: false, error: "Not authenticated" };
  }

  try {
    const updatedRecord = await pb.collection("users").update(user.id, {
      displayName: input.displayName,
    });

    // Update the auth cookie with new display name
    await setAuthCookie(toAuthCookieData(pb.authStore.token, updatedRecord));

    revalidatePath("/settings");
    return { success: true };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : "Failed to update display name" 
    };
  }
}

export async function updateLLMSettings(input: UpdateLLMSettingsInput): Promise<SettingsActionResult> {
  const { isAuthenticated, pb, user } = await getVerifiedServerAuth();
  
  if (!isAuthenticated || !user) {
    return { success: false, error: "Not authenticated" };
  }

  try {
    // Get current preferences
    const currentUser = await pb.collection("users").getOne(user.id);
    const currentPreferences = currentUser.preferences || {};

    // Keys go to encrypted storage; the user record only notes that they exist
    const llmSettings = await saveProviderKeys(
      await createSuperuserClient(),
      user.id,
      input.llmSettings,
      currentPreferences.llmSettings
    );

    const updatedRecord = await pb.collection("users").update(user.id, {
      preferences: { ...currentPreferences, llmSettings },
    });

    // Update the auth cookie
    await setAuthCookie(toAuthCookieData(pb.authStore.token, updatedRecord));

    revalidatePath("/settings");
    return { success: true };
  } catch (error) {
    if (error instanceof SecretConfigError) {
      console.error(`[Settings] AI settings were not saved: ${error.message}`);
    }
    return { success: false, error: settingsErrorMessage(error) };
  }
}

function settingsErrorMessage(error: unknown): string {
  if (error instanceof SecretConfigError) {
    return "This server is not set up to store API keys. Ask its administrator to set PROVIDER_KEY_SECRET.";
  }
  return error instanceof Error ? error.message : "Failed to update LLM settings";
}
