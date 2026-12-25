import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedServerAuth } from '@/lib/server-auth';
import { getRelaySecret, SecretConfigError } from '@/lib/server-secrets';
import { getDraftLLMSettings, getSavedLLMSettings } from '@/lib/api/llm-settings';
import { RelayOrchestrator } from '@/lib/services/relay-orchestrator';
import { errorMessage } from '@/lib/utils';

export async function POST(request: NextRequest) {
  try {
    const { user } = await getVerifiedServerAuth();
    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'AUTH_001', message: 'Authentication required' } },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { operation, settings: draft, ...params } = body;

    if (!operation) {
      return NextResponse.json(
        { success: false, error: { code: 'VALIDATION_001', message: 'Operation is required' } },
        { status: 400 }
      );
    }

    const orchestrator = new RelayOrchestrator(getRelaySecret(), user.id);
    const settings = operation === 'models'
      ? await getDraftLLMSettings(user, draft ?? {})
      : await getSavedLLMSettings(user);
    const result = await orchestrator.startWorkflow(operation, settings, params);

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SecretConfigError) {
      console.error(`[Relay] ${error.message}`);
      return NextResponse.json(
        { relay: false, result: { success: false, error: { code: 'RELAY_CONFIG', message: 'This server is not set up for local AI services. Ask its administrator to set RELAY_TOKEN_SECRET.' } } },
        { status: 503 }
      );
    }

    console.error('Relay start error:', errorMessage(error));
    return NextResponse.json(
      { relay: false, result: { success: false, error: { code: 'RELAY_001', message: 'Failed to start relay workflow' } } },
      { status: 500 }
    );
  }
}
